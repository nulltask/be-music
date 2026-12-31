import { describeCLIOptions, parseCLIOptions, type CLIOptionSection } from '@be-music/shared-utils/cli';

export const FORMAT_HINTS = ['bms', 'bmson', 'json'] as const;

export interface CLIArgs {
  help: boolean;
  input?: string;
  output?: string;
  formatHint?: (typeof FORMAT_HINTS)[number];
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
        value: `<${FORMAT_HINTS.join('|')}>`,
        expects: `one of: ${FORMAT_HINTS.join(', ')}`,
        read: (args, raw, name) => {
          args.formatHint = FORMAT_HINTS.find((format) => format === raw);
          if (args.formatHint === undefined)
            throw new Error(`Unknown ${name} "${raw}". Expected one of: ${FORMAT_HINTS.join(', ')}.`);
        },
        help: 'Force input format hint',
      },
      { switches: { '--help': showHelp, '-h': showHelp }, help: 'Show this help' },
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
      'Usage: bms-parse <input> [output.json] [options]',
      ...describeCLIOptions(CLI_OPTIONS),
      '',
      'Examples:',
      '  bms-parse chart.bms chart.json',
      '  bms-parse chart.bmson --format bmson',
    ].join('\n') + '\n'
  );
}
