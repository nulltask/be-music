import { expect, test } from 'vite-plus/test';
import { parseArgs, usage } from './cli-args.ts';

test('reads the files and the format', () => {
  expect(parseArgs(['chart.txt', 'chart.json', '-f', 'bmson'])).toEqual({
    help: false,
    input: 'chart.txt',
    output: 'chart.json',
    formatHint: 'bmson',
  });
  expect(usage()).toContain('--format, -f <bms|bmson|json>');
});

test.each([
  [['chart.txt', '--format', 'bmx'], 'Unknown --format "bmx"'],
  [['chart.txt', '--format'], '--format expects one of: bms, bmson, json'],
  [['chart.txt', '--fromat', 'bms'], 'Unknown option "--fromat"'],
  [['a', 'b', 'c'], 'Unexpected argument "c"'],
])('refuses %j', (rawArgs, message) => {
  expect(() => parseArgs(rawArgs)).toThrow(message);
});
