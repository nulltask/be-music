import { describe, expect, test } from 'vite-plus/test';
import {
  cliNumberOption,
  cliPathOption,
  describeCLIOptions,
  parseCLINumber,
  parseCLIOptions,
  type CLIOptionSection,
} from './cli-options.ts';

interface Args {
  audio: boolean;
  volume?: number;
  tries?: number;
  log?: string;
}
const SECTIONS: readonly CLIOptionSection<Args>[] = [
  {
    title: 'Options:',
    options: [
      {
        switches: {
          '--audio': (args) => void (args.audio = true),
          '--no-audio': (args) => void (args.audio = false),
        },
        help: ['Play sound', '(default: on)'],
      },
      cliNumberOption(['--volume', '-v'], '<value>', 'volume', 'Volume', { min: 0 }),
      cliNumberOption('--a-rather-long-name', '<count>', 'tries', 'Tries', { integer: true, above: 0 }),
    ],
  },
  {
    title: 'Hidden:',
    options: [
      { names: ['--backend', '--driver'], removed: 'there is only one' },
      cliNumberOption('--secret', '<n>', 'tries', undefined),
    ],
  },
  { title: 'Files:', options: [cliPathOption('--log', 'log', 'Write a log')] },
];
const parse = (...rawArgs: string[]) => {
  const args: Args = { audio: true };
  const { positional, given } = parseCLIOptions(rawArgs, SECTIONS, args, 2);
  return { args, positional, given: [...given] };
};

describe('parseCLIOptions', () => {
  test('reads switches, values in both spellings and the other arguments', () => {
    expect(parse('a.bms', '--no-audio', '--volume', '0.5e-3', '--log=--x=1', 'b.wav')).toEqual({
      args: { audio: false, volume: 0.0005, log: '--x=1' },
      positional: ['a.bms', 'b.wav'],
      given: ['--no-audio', '--volume', '--log'],
    });
    expect(parse('-v', '2', '--volume=3').args.volume).toBe(3);
    expect(parse('-').positional).toEqual(['-']);
  });

  test('takes what follows -- as it is', () => {
    expect(parse('--no-audio', '--', '--volume', '--')).toMatchObject({
      args: { audio: false },
      positional: ['--volume', '--'],
      given: ['--no-audio'],
    });
  });

  test.each([
    [['--volum', '1'], 'Unknown option "--volum"'],
    [['--volum=1'], 'Unknown option "--volum"'],
    [['-x'], 'Unknown option "-x"'],
    [['--driver', 'x'], '--driver is no longer supported; there is only one'],
    [['--audio=1'], '--audio takes no value'],
    [['--volume'], '--volume expects a numeric value'],
    [['--volume='], '--volume expects a numeric value'],
    [['--volume', '--audio'], '--volume expects a numeric value'],
    [['-v', '1x'], '-v expects a numeric value'],
    [['--volume', '-1'], '--volume must be at least 0'],
    [['--a-rather-long-name', '1.5'], '--a-rather-long-name expects an integer value'],
    [['--a-rather-long-name', '0'], '--a-rather-long-name must be greater than 0'],
    [['--log'], '--log expects a path'],
    [['a', 'b', 'c d'], 'Unexpected argument "c d"'],
  ])('refuses %j', (rawArgs, message) => {
    expect(() => parse(...rawArgs)).toThrow(message);
  });
});

test('describeCLIOptions lists every option that has a description', () => {
  expect(describeCLIOptions(SECTIONS)).toEqual([
    '',
    'Options:',
    '  --audio / --no-audio      Play sound',
    '                            (default: on)',
    '  --volume, -v <value>      Volume',
    '  --a-rather-long-name <count>',
    '                            Tries',
    '',
    'Files:',
    '  --log <path>              Write a log',
  ]);
});

test('parseCLINumber takes numbers alone', () => {
  expect(parseCLINumber(' 1.5 ', 'x')).toBe(1.5);
  for (const raw of ['', ' ', '12ms', 'NaN', 'Infinity', 'abc'])
    expect(() => parseCLINumber(raw, 'measure'), raw).toThrow('measure expects a numeric value');
  expect(parseCLINumber('0', 'x', { min: 0, max: 0 })).toBe(0);
  expect(() => parseCLINumber('1', 'x', { max: 0 })).toThrow('x must be at most 0');
  expect(() => parseCLINumber('3', 'x', { min: 1, max: 2 })).toThrow('x must be between 1 and 2');
});
