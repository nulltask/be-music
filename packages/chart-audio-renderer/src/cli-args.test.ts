import { expect, test } from 'vite-plus/test';
import { parseArgs, usage } from './cli-args.ts';

test('reads the files and the options', () => {
  expect(parseArgs(['a.bms', '-r', '48000', 'a.wav', '--tail=0', '--no-normalize'])).toEqual({
    help: false,
    input: 'a.bms',
    output: 'a.wav',
    sampleRate: 48000,
    tailSeconds: 0,
    normalize: false,
  });
  expect(parseArgs(['--help']).help).toBe(true);
});

test.each([
  [['a.bms', 'a.wav', '--sample-rate', '44.1'], '--sample-rate expects an integer value'],
  [['a.bms', 'a.wav', '--tail', '2s'], '--tail expects a numeric value'],
  [['a.bms', 'a.wav', '--no-normalise'], 'Unknown option "--no-normalise"'],
  [['a.bms', 'a.wav', '--base-dir'], '--base-dir expects a path'],
  [['My', 'Song.bms', 'a.wav'], 'Unexpected argument "a.wav"'],
])('refuses %j instead of rendering without it', (rawArgs, message) => {
  expect(() => parseArgs(rawArgs)).toThrow(message);
});

test('lists the options in the usage', () => {
  expect(usage()).toContain('  --sample-rate, -r <hz>    Output sample rate (default: 44100)\n');
});
