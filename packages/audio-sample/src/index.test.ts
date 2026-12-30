import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChartFolder } from '@be-music/chart-model';
import { afterEach, beforeEach, expect, test } from 'vite-plus/test';
import { createSampleLoader, measurePeak, renderSingleSample, type RenderSampleLoadProgress } from './index.ts';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'be-music-sample-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** A mono 8 kHz WAV file of 16-bit samples. */
function wave(samples: readonly number[]): Uint8Array {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write('RIFF', 0, 'latin1');
  file.writeUInt32LE(36 + samples.length * 2, 4);
  file.write('WAVEfmt ', 8, 'latin1');
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(8000, 24);
  file.writeUInt32LE(16000, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36, 'latin1');
  file.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((sample, index) => file.writeInt16LE(sample, 44 + index * 2));
  return file;
}

test('reuses the same sample key within one render', async () => {
  const stages: RenderSampleLoadProgress['stage'][] = [];
  const load = createSampleLoader({
    sampleRate: 8000,
    chartFolder: openChartFolder('.'),
    fallbackToneSeconds: 0,
    onSampleLoadProgress: ({ stage }) => stages.push(stage),
  });
  const first = await load('01');
  expect(await load('01')).toBe(first);
  expect(stages).toEqual(['fallback', 'cached']);
});

test('reports the stereo peak across both channels', () => {
  expect(measurePeak(Float32Array.of(-0.25, 0.5), Float32Array.of(-0.75, 0))).toBe(0.75);
});

test('missing samples default to one silent frame', async () => {
  const sample = await renderSingleSample('01', undefined, { sampleRate: 8000 });
  expect(sample).toEqual({
    sampleRate: 8000,
    left: Float32Array.of(0),
    right: Float32Array.of(0),
    peak: 0,
    durationSeconds: 1 / 8000,
  });
});

test('passes over a file that does not decode for the next one that does', async () => {
  await mkdir(join(dir, 'sub'));
  await writeFile(join(dir, 'sub', 'kick.ogg'), 'not a sound');
  await writeFile(join(dir, 'kick.wav'), wave([16384, 0]));
  const read: (string | undefined)[] = [];
  const sample = await renderSingleSample('01', 'kick.ogg', {
    sampleRate: 8000,
    baseDir: join(dir, 'sub'),
    onSampleLoadProgress: ({ stage, resolvedPath }) => read.push(`${stage} ${resolvedPath ?? ''}`.trim()),
  });
  expect(sample.peak).toBeCloseTo(0.5, 3);
  expect(read).toEqual([
    'resolving',
    `reading ${join(dir, 'sub', 'kick.ogg')}`,
    `reading ${join(dir, 'kick.wav')}`,
    `decoded ${join(dir, 'kick.wav')}`,
  ]);
});

test('is silent, and names the last file it tried, when none of them decodes', async () => {
  await writeFile(join(dir, 'kick.wav'), 'not a sound');
  await writeFile(join(dir, 'kick.ogg'), 'nor this');
  const read: (string | undefined)[] = [];
  const sample = await renderSingleSample('01', 'kick.wav', {
    sampleRate: 8000,
    chartFolder: openChartFolder(dir),
    onSampleLoadProgress: ({ stage, resolvedPath }) => read.push(`${stage} ${resolvedPath ?? ''}`.trim()),
  });
  expect(sample.peak).toBe(0);
  expect(read.at(-1)).toBe(`fallback ${join(dir, 'kick.ogg')}`);
});
