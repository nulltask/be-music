import { describeCLIOptions, parseCLIOptions, type CLIOptionSection } from '@be-music/shared-utils/cli';

export const FORMATS = ['bms', 'bmson'] as const;

export interface CLIArgs {
  help: boolean;
  input?: string;
  output?: string;
  format: (typeof FORMATS)[number];
}

const showHelp = (args: CLIArgs): void => {
  args.help = true;
};

const CLI_OPTIONS: readonly CLIOptionSection<CLIArgs>[] = [
  {
    title: 'Options:',
    options: [
      {
        names: ['--format', '-f'],
        value: `<${FORMATS.join('|')}>`,
        expects: `one of: ${FORMATS.join(', ')}`,
        read: (args, raw, name) => {
          const format = FORMATS.find((known) => known === raw);
          if (format === undefined)
            throw new Error(`Unknown ${name} "${raw}". Expected one of: ${FORMATS.join(', ')}.`);
          args.format = format;
        },
        help: 'Select output format (default: bms)',
      },
      { switches: { '--help': showHelp, '-h': showHelp }, help: 'Show this help' },
    ],
  },
];

/** Reads the command line. Throws for an option it does not know and for a value the option does not take. */
export function parseArgs(rawArgs: readonly string[]): CLIArgs {
  const args: CLIArgs = { help: false, format: 'bms' };
  const { positional } = parseCLIOptions(rawArgs, CLI_OPTIONS, args, 2);
  return { ...args, input: positional[0], output: positional[1] };
}

export function usage(): string {
  return (
    [
      'Usage: bms-stringify <input.json> <output> [options]',
      ...describeCLIOptions(CLI_OPTIONS),
      '',
      'Examples:',
      '  bms-stringify chart.json chart.bms --format bms',
      '  bms-stringify chart.json chart.bmson --format bmson',
    ].join('\n') + '\n'
  );
}
