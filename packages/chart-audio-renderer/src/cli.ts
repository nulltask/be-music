import { isCLIEntryPoint } from '@be-music/shared-utils/cli';
import { resolveCLIPath } from '@be-music/shared-utils/cli-path';
import { renderChartFile } from './index.ts';

interface CLIArgs {
  input?: string;
  output?: string;
  sampleRate?: number;
  normalize?: boolean;
  tailSeconds?: number;
  baseDir?: string;
  soundFont?: string;
}

export async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes('--help') || rawArgs.includes('-h')) {
    printUsage();
    return;
  }
  const args = parseArgs(rawArgs);
  if (!args.input || !args.output) {
    printUsage();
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

function parseArgs(rawArgs: string[]): CLIArgs {
  const args: CLIArgs = {};
  const positional: string[] = [];

  for (let index = 0; index < rawArgs.length; index += 1) {
    const token = rawArgs[index];
    if (token === '--sample-rate' || token === '-r') {
      args.sampleRate = Number.parseInt(rawArgs[index + 1], 10);
      index += 1;
      continue;
    }
    if (token === '--tail') {
      args.tailSeconds = Number.parseFloat(rawArgs[index + 1]);
      index += 1;
      continue;
    }
    if (token === '--base-dir') {
      args.baseDir = rawArgs[index + 1];
      index += 1;
      continue;
    }
    if (token === '--soundfont') {
      args.soundFont = rawArgs[index + 1];
      index += 1;
      continue;
    }
    if (token === '--no-normalize') {
      args.normalize = false;
      continue;
    }
    if (token === '--normalize') {
      args.normalize = true;
      continue;
    }
    positional.push(token);
  }

  args.input = positional[0];
  args.output = positional[1];
  return args;
}

function printUsage(): void {
  process.stdout.write(
    [
      'Usage: bms-audio-render <input.(bms|bmd|bmson|json)> <output.(wav|aiff)> [options]',
      '',
      'Essential options:',
      '  --sample-rate, -r <hz>   Output sample rate (default: 44100)',
      '  --tail <seconds>          Tail silence duration (default: 2)',
      '',
      'Advanced options:',
      '  --base-dir <path>         Base directory to resolve audio samples',
      '  --soundfont <path>        SoundFont for a .bmd chart or #MIDIFILE without one (default: fetched once and cached)',
      '  --normalize               Enable peak normalization (default)',
      '  --no-normalize            Disable normalization',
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
