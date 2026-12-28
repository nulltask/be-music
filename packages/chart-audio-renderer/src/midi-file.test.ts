import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmptyJSON, type BeMusicJSON } from '@be-music/chart-source';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { buildTestMIDIFile } from '../../audio-synth/src/test-midi-file.ts';
import { buildTestSoundFont } from '../../audio-synth/src/test-sound-font.ts';
import { renderJSON, type RenderOptions } from './index.ts';

const sampleRate = 22050;
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'be-music-render-midi-'));
  await writeFile(join(dir, 'font.sf2'), buildTestSoundFont());
  // One second of A4 from the third second.
  await writeFile(join(dir, 'song.mid'), buildTestMIDIFile({ notes: [{ beat: 4, beats: 2, note: 69 }] }));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function chart(volWAV?: number): BeMusicJSON {
  const json = createEmptyJSON('bms');
  json.metadata.bpm = 120;
  json.bms.midiFile = 'song.mid';
  if (volWAV !== undefined) json.bms.volWAV = volWAV;
  return json;
}

function render(json: BeMusicJSON, options: RenderOptions = {}) {
  const base = { sampleRate, tailSeconds: 0, normalize: false, gain: 1, baseDir: dir };
  return renderJSON(json, { ...base, soundFontPath: join(dir, 'font.sf2'), ...options });
}

function rms(channel: Float32Array, fromSeconds: number, toSeconds: number): number {
  const part = channel.subarray(Math.round(fromSeconds * sampleRate), Math.round(toSeconds * sampleRate));
  return Math.sqrt(part.reduce((sum, value) => sum + value ** 2, 0) / part.length);
}

test('the chart’s MIDI file plays from the start of the chart, past the last object', async () => {
  const { left } = await render(chart());
  expect(rms(left, 0, 1.9)).toBe(0);
  expect(rms(left, 2.1, 2.9)).toBeGreaterThan(0.02);
});

test('a render that starts inside the chart takes the MIDI file from there', async () => {
  const whole = await render(chart());
  const part = await render(chart(), { startSeconds: 2.5 });
  // The first instants fade in, so the cut does not click.
  const [from, to] = [0.05 * sampleRate, 0.1 * sampleRate].map(Math.round) as [number, number];
  const offset = 2.5 * sampleRate;
  expect(part.left.subarray(from, to)).toEqual(whole.left.subarray(offset + from, offset + to));
  expect(Math.abs(part.left.length - (whole.left.length - offset))).toBeLessThan(1000);
});

test('#VOLWAV and the BGM gain apply to the MIDI file', async () => {
  const plain = await render(chart());
  const halved = await render(chart(50), { resolveTriggerGain: ({ channel }) => (channel === '01' ? 0.5 : 0) });
  expect(halved.peak / plain.peak).toBeCloseTo(0.25, 5);
});

test('a missing MIDI file leaves the rest of the chart, with a warning', async () => {
  const json = chart();
  json.bms.midiFile = 'missing.mid';
  const warnings: string[] = [];
  const result = await render(json, { onWarning: (message) => warnings.push(message) });
  expect(result.peak).toBe(0);
  expect(warnings).toEqual(['The MIDI file missing.mid was not found: the chart plays without it.']);
});
