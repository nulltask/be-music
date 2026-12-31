import { expect, test } from 'vite-plus/test';
import { parseArgs, usage } from './cli-args.ts';

test('reads the files and the format', () => {
  expect(parseArgs(['chart.json', 'chart.bmson', '--format=bmson'])).toEqual({
    help: false,
    input: 'chart.json',
    output: 'chart.bmson',
    format: 'bmson',
  });
  expect(parseArgs(['chart.json', 'chart.bms']).format).toBe('bms');
  expect(usage()).toContain('--format, -f <bms|bmson>');
});

test.each([
  // It wrote a BMS file for these.
  [['chart.json', 'out', '--format', 'bmsn'], 'Unknown --format "bmsn"'],
  [['chart.json', 'out', '--fromat=bmson'], 'Unknown option "--fromat"'],
  [['chart.json', 'out', '-f'], '-f expects one of: bms, bmson'],
])('refuses %j', (rawArgs, message) => {
  expect(() => parseArgs(rawArgs)).toThrow(message);
});
