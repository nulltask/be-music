import { isCLIEntryPoint } from '@be-music/shared-utils/cli';
import { resolveCLIPath } from '@be-music/shared-utils/cli-path';
import { parseArgs, usage } from './cli-args.ts';
import { renderChartFile } from './index.ts';

export async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(usage());
    return;
  }
  if (!args.input || !args.output) {
    process.stdout.write(usage());
    process.exitCode = 1;
    return;
  }

  const input = resolveCLIPath(args.input);
  const output = resolveCLIPath(args.output);

  const audioRenderResult = await renderChartFile(input, output, {
    sampleRate: args.sampleRate,
    normalize: args.normalize,
    tailSeconds: args.tailSeconds,
    baseDir: args.baseDir ? resolveCLIPath(args.baseDir) : undefined,
    soundFontPath: args.soundFont ? resolveCLIPath(args.soundFont) : undefined,
    onWarning: (message) => {
      process.stderr.write(`${message}\n`);
    },
  });

  process.stdout.write(
    [
      `Rendered: ${output}`,
      `Duration: ${audioRenderResult.durationSeconds.toFixed(2)}s`,
      `SampleRate: ${audioRenderResult.sampleRate}Hz`,
      `Peak: ${audioRenderResult.peak.toFixed(4)}`,
    ].join('\n') + '\n',
  );
}

if (isCLIEntryPoint(() => (import.meta as { url?: unknown }).url, { allowExecutableFallback: true })) {
  void main().catch((error) => {
    const message = error instanceof Error && error.message ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });
}
