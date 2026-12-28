import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { parseChartFile } from '@be-music/chart-parser';
import { buildTestSoundFont } from '../../audio-synth/src/test-sound-font.ts';
import { renderJSON } from './index.ts';

const frogSong = resolve(dirname(fileURLToPath(import.meta.url)), '../../../test/fixtures/kaleidbeat-frog-song.bmd');

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'be-music-render-bmd-'));
  await writeFile(join(dir, 'font.sf2'), buildTestSoundFont());
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

function rms(channel: Float32Array, fromSeconds: number, toSeconds: number, sampleRate: number): number {
  let sum = 0;
  const from = Math.round(fromSeconds * sampleRate);
  const to = Math.round(toSeconds * sampleRate);
  for (let index = from; index < to; index += 1) sum += channel[index]! ** 2;
  return Math.sqrt(sum / (to - from));
}

test('renders the synthesizer sounds of a .bmd chart with a SoundFont', async () => {
  const json = await parseChartFile(frogSong);
  const result = await renderJSON(json, {
    sampleRate: 22050,
    tailSeconds: 1,
    normalize: false,
    baseDir: dir,
    soundFontPath: join(dir, 'font.sf2'),
  });
  // Eight measures at 120 BPM are sixteen seconds.
  expect(result.durationSeconds).toBeGreaterThan(16);
  expect(result.durationSeconds).toBeLessThan(18);
  expect(result.peak).toBeGreaterThan(0.05);
  // The melody sounds from the first beat to the last half note; the tail after the last drum hit is silent.
  expect(rms(result.left, 0, 0.4, 22050)).toBeGreaterThan(0.01);
  expect(rms(result.left, 15, 15.4, 22050)).toBeGreaterThan(0.01);
  expect(rms(result.left, 16.5, 17, 22050)).toBeLessThan(0.001);
  // The hi-hat sits to the right and the crash to the left, so the channels differ.
  expect(result.left).not.toEqual(result.right);
});

test('leaves the synthesizer sounds silent, with a warning, when no SoundFont can be loaded', async () => {
  const json = await parseChartFile(frogSong);
  const warnings: string[] = [];
  // The default font is looked for where this names it, so the test never reaches the network.
  vi.stubEnv('BE_MUSIC_SOUNDFONT', join(dir, 'no-default.sf2'));
  const result = await renderJSON(json, {
    sampleRate: 22050,
    tailSeconds: 1,
    baseDir: dir,
    soundFontPath: join(dir, 'missing.sf2'),
    onWarning: (message) => warnings.push(message),
  });
  expect(result.peak).toBe(0);
  expect(warnings.at(-1)).toBe('No SoundFont is available: the synthesizer sounds of this .bmd chart stay silent.');
});
