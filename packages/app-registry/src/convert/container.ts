import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env.ts';
import { commandFailure, unknownRecipe } from './failures.ts';
import { runConversionBatch, type ContainerExec, type ConversionOutcome, type ConversionSource } from './batch.ts';
import { CONVERSION_RECIPES, DETACHED_RECIPE_IDS, MAX_CONVERSION_INPUT_BYTES } from './recipes.ts';

/** How long a container may sit idle before it stops. */
export const INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;

/** Attempts at the first command while a container that was just started comes up. */
const STARTUP_ATTEMPTS = 20;

const SAFE_EXTENSION = /^[a-z0-9]{1,8}$/;

/**
 * The Durable Object that owns one conversion Container (`container/Dockerfile`): it starts the container with no
 * network, writes the inputs into a fresh directory, runs the recipes' FFmpeg arguments with `exec` (no shell takes
 * user input) and returns the outputs. Nothing stays in the container between calls; state lives in R2 and D1.
 */
export class ConverterContainer extends DurableObject<Env> {
  /** Converts one file by one recipe; FFmpeg refusing it is an error that says `ffmpeg exited with`. */
  async convert(recipeId: string, inputExtension: string, bytes: Uint8Array): Promise<Uint8Array> {
    const [[outcome]] = (await this.convertBatch([{ inputExtension, bytes, recipeIds: [recipeId] }])) as [
      [ConversionOutcome],
    ];
    if (!(outcome instanceof Uint8Array)) throw new Error(outcome.failed);
    return outcome;
  }

  /**
   * Converts several files, each by its recipes, in one FFmpeg process (`runConversionBatch`), and returns what each
   * recipe made, in the order given. Together the inputs are at most `MAX_CONVERSION_INPUT_BYTES`.
   */
  async convertBatch(sources: readonly ConversionSource[]): Promise<ConversionOutcome[][]> {
    let total = 0;
    for (const source of sources) {
      for (const recipeId of source.recipeIds) {
        if (CONVERSION_RECIPES[recipeId] === undefined) throw unknownRecipe(recipeId);
        if (DETACHED_RECIPE_IDS.has(recipeId)) throw new Error(`The recipe ${recipeId} runs in the video Container.`);
      }
      if (!SAFE_EXTENSION.test(source.inputExtension)) throw new Error('The input extension is not valid.');
      total += source.bytes.length;
    }
    if (total > MAX_CONVERSION_INPUT_BYTES) throw new Error('The input is too large to convert.');
    const container = this.ctx.container;
    if (container === undefined) throw new Error('No container is attached to the converter.');
    await this.ensureRunning(container);
    const exec: ContainerExec = async (command, options = {}) =>
      new Uint8Array(
        await this.run(command, {
          ...(options.stdin === undefined ? {} : { stdin: () => new Blob([new Uint8Array(options.stdin!)]).stream() }),
          ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
          ...(options.retryWhileStarting === undefined ? {} : { retryWhileStarting: options.retryWhileStarting }),
        }),
      );
    return runConversionBatch(exec, `/tmp/convert-${crypto.randomUUID()}`, sources);
  }

  /** Starts the container when it is not running. */
  protected async ensureRunning(container: Container): Promise<void> {
    if (container.running) return;
    container.start({ enableInternet: false });
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
  }

  /** The error to end on when a command failed because the container did not start; undefined to try it again. */
  protected startFailure(_error: unknown): Error | undefined {
    return undefined;
  }

  /** Runs a command to its end and returns its standard output; a non-zero exit is an error with its stderr. */
  private async run(
    command: string[],
    options: { stdin?: () => ReadableStream; timeoutMs?: number; retryWhileStarting?: boolean } = {},
  ): Promise<ArrayBuffer> {
    const container = this.ctx.container!;
    for (let attempt = 1; ; attempt += 1) {
      let process: ExecProcess | undefined;
      try {
        process = await container.exec(command, {
          stdout: 'pipe',
          stderr: 'pipe',
          ...(options.stdin === undefined ? {} : { stdin: options.stdin() }),
          ...(options.timeoutMs === undefined ? {} : { signal: AbortSignal.timeout(options.timeoutMs) }),
        });
        const result = await process.output();
        if (result.exitCode !== 0) {
          const stderr = new TextDecoder().decode(result.stderr).slice(0, 500);
          throw new Error(commandFailure(command[0]!, result.exitCode, stderr));
        }
        return result.stdout;
      } catch (error) {
        // A command that ran out of time must not keep the instance's CPU from the next one.
        try {
          process?.kill();
        } catch {
          // It has ended already.
        }
        if (!options.retryWhileStarting) throw error;
        const failure = this.startFailure(error);
        if (failure !== undefined) throw failure;
        if (attempt >= STARTUP_ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }
}
