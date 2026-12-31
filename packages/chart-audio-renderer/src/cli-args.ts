import {
  cliNumberOption,
  cliPathOption,
  describeCLIOptions,
  parseCLIOptions,
  type CLIOptionSection,
} from '@be-music/shared-utils/cli';

export interface CLIArgs {
  help: boolean;
  input?: string;
  output?: string;
  sampleRate?: number;
  normalize?: boolean;
  tailSeconds?: number;
  baseDir?: string;
  soundFont?: string;
}

const showHelp = (args: CLIArgs): void => {
  args.help = true;
};

const CLI_OPTIONS: readonly CLIOptionSection<CLIArgs>[] = [
  {
    title: 'Essential options:',
    options: [
      cliNumberOption(['--sample-rate', '-r'], '<hz>', 'sampleRate', 'Output sample rate (default: 44100)', {
        integer: true,
        above: 0,
      }),
      cliNumberOption('--tail', '<seconds>', 'tailSeconds', 'Tail silence duration (default: 2)', { min: 0 }),
      { switches: { '--help': showHelp, '-h': showHelp }, help: 'Show this help' },
    ],
  },
  {
    title: 'Advanced options:',
    options: [
      cliPathOption('--base-dir', 'baseDir', 'Base directory to resolve audio samples'),
      cliPathOption(
        '--soundfont',
        'soundFont',
        'SoundFont for a .bmd chart or #MIDIFILE without one (default: fetched once and cached)',
      ),
      {
        switches: {
          '--normalize': (args) => void (args.normalize = true),
          '--no-normalize': (args) => void (args.normalize = false),
        },
        help: 'Enable or disable peak normalization (default: on)',
      },
    ],
  },
];

/** Reads the command line. Throws for an option it does not know and for a value the option does not take. */
export function parseArgs(rawArgs: readonly string[]): CLIArgs {
  const args: CLIArgs = { help: false };
  const { positional } = parseCLIOptions(rawArgs, CLI_OPTIONS, args, 2);
  return { ...args, input: positional[0], output: positional[1] };
}

export function usage(): string {
  return (
    [
      'Usage: bms-audio-render <input.(bms|bmd|bmson|json)> <output.(wav|aiff)> [options]',
      ...describeCLIOptions(CLI_OPTIONS),
    ].join('\n') + '\n'
  );
}
