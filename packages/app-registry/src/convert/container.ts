import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { CONVERSION_RECIPES, conversionArgs, MAX_CONVERSION_INPUT_BYTES } from './recipes.ts';

/** How long a container may sit idle before it stops. */
const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;

/** How long one FFmpeg run may take. */
const CONVERSION_TIMEOUT_MS = 2 * 60 * 1000;

/** Attempts at the first command while a container that was just started comes up. */
const STARTUP_ATTEMPTS = 20;

const SAFE_EXTENSION = /^[a-z0-9]{1,8}$/;

/**
 * The Durable Object that owns one conversion Container (`container/Dockerfile`): it starts the container with no
 * network, writes the input into a fresh directory, runs the recipe's FFmpeg arguments with `exec` (no shell takes
 * user input) and returns the output. Nothing stays in the container between calls; state lives in R2 and D1.
 */
export class ConverterContainer extends DurableObject<Env> {
  async convert(recipeId: string, inputExtension: string, bytes: Uint8Array): Promise<Uint8Array> {
    const recipe = CONVERSION_RECIPES[recipeId];
    if (recipe === undefined) throw new Error(`No such recipe: ${recipeId}`);
    if (!SAFE_EXTENSION.test(inputExtension)) throw new Error('The input extension is not valid.');
    if (bytes.length > MAX_CONVERSION_INPUT_BYTES) throw new Error('The input is too large to convert.');
    const container = this.ctx.container;
    if (container === undefined) throw new Error('No container is attached to the converter.');
    if (!container.running) {
      container.start({ enableInternet: false });
      await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    }
    const directory = `/tmp/convert-${crypto.randomUUID()}`;
    const input = `${directory}/in.${inputExtension}`;
    const output = `${directory}/out.${recipe.outputExtension}`;
    await this.run(['mkdir', '-p', directory], { retryWhileStarting: true });
    try {
      await this.run(['sh', '-c', 'cat > "$1"', 'sh', input], { stdin: new Blob([new Uint8Array(bytes)]).stream() });
      await this.run(['ffmpeg', ...conversionArgs(recipe, input, output)], {
        signal: AbortSignal.timeout(CONVERSION_TIMEOUT_MS),
      });
      return new Uint8Array(await this.run(['cat', output]));
    } finally {
      await this.run(['rm', '-rf', directory]).catch(() => undefined);
    }
  }

  /** Runs a command to its end and returns its standard output; a non-zero exit is an error with its stderr. */
  private async run(
    command: string[],
    options: { stdin?: ReadableStream; signal?: AbortSignal; retryWhileStarting?: boolean } = {},
  ): Promise<ArrayBuffer> {
    const container = this.ctx.container!;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const process = await container.exec(command, {
          stdout: 'pipe',
          stderr: 'pipe',
          ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        });
        const result = await process.output();
        if (result.exitCode !== 0) {
          const stderr = new TextDecoder().decode(result.stderr).slice(0, 500);
          throw new Error(`${command[0]} exited with ${result.exitCode}: ${stderr}`);
        }
        return result.stdout;
      } catch (error) {
        if (!options.retryWhileStarting || attempt >= STARTUP_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }
}
