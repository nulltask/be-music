import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vite-plus/test';
import { parseVideoFrameRate, readVideoFrameRate } from './video-frame-rate.ts';

const fixture = async (name: string): Promise<Blob> =>
  new Blob([new Uint8Array(await readFile(resolve(import.meta.dirname, '../../../../test/fixtures', name)))]);

/** The start of an AVI file: `avih` at `microSecondsPerFrame`, then an audio stream and the video stream. */
function aviHead(microSecondsPerFrame: number, video?: { rate: number; scale: number }): Uint8Array {
  const text = (value: string) => Array.from(value, (char) => char.charCodeAt(0));
  const uint32 = (value: number) => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];
  const strh = (type: string, scale: number, rate: number) => [
    ...text('strh'),
    ...uint32(56),
    ...text(type),
    ...Array.from({ length: 16 }, () => 0),
    ...uint32(scale),
    ...uint32(rate),
    ...Array.from({ length: 28 }, () => 0),
  ];
  return Uint8Array.from([
    ...text('RIFF'),
    ...uint32(1000),
    ...text('AVI LIST'),
    ...uint32(500),
    ...text('hdrlavih'),
    ...uint32(56),
    ...uint32(microSecondsPerFrame),
    ...Array.from({ length: 52 }, () => 0),
    ...strh('auds', 1, 44100),
    ...(video === undefined ? [] : strh('vids', video.scale, video.rate)),
  ]);
}

describe('parseVideoFrameRate', () => {
  test('reads the video stream of an AVI, and its file header when the stream does not tell', () => {
    expect(parseVideoFrameRate(aviHead(66667, { rate: 30000, scale: 1001 }))).toBeCloseTo(29.97, 2);
    expect(parseVideoFrameRate(aviHead(66667))).toBeCloseTo(15, 3);
    expect(parseVideoFrameRate(aviHead(0))).toBeUndefined();
  });

  test('multiplies an MPEG-2 rate by its sequence extension', () => {
    const sequence = [0, 0, 1, 0xb3, 0x16, 0x00, 0xf0, 0x15, 0, 0, 0, 0];
    expect(parseVideoFrameRate(Uint8Array.from(sequence))).toBe(30);
    // `frame_rate_extension_n` 1 and `_d` 2: 30 × 2 / 3.
    const extension = [0, 0, 1, 0xb5, 0x14, 0, 0, 0, 0, (1 << 5) | 2];
    expect(parseVideoFrameRate(Uint8Array.from([...sequence, ...extension]))).toBe(20);
    // A forbidden rate code.
    expect(parseVideoFrameRate(Uint8Array.from([0, 0, 1, 0xb3, 0x16, 0, 0xf0, 0x10, 0]))).toBeUndefined();
  });

  test('is undefined for a file of another kind', () => {
    expect(parseVideoFrameRate(new Uint8Array())).toBeUndefined();
    expect(parseVideoFrameRate(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]))).toBeUndefined();
  });
});

describe('readVideoFrameRate', () => {
  test.each(['bga-mpeg1.mpg', 'bga-mpeg1.m1v', 'bga-mpeg2.m2v'])('reads %s', async (name) => {
    expect(await readVideoFrameRate(await fixture(name))).toBe(25);
  });

  test.each(['bga-hevc.mp4', 'bga-vp9.webm'])('reads the packets of %s', async (name) => {
    // Two frames, a second apart.
    expect(await readVideoFrameRate(await fixture(name))).toBeCloseTo(1, 3);
  });

  test('is undefined for bytes that are no video', async () => {
    expect(await readVideoFrameRate(new Blob(['not a video']))).toBeUndefined();
  });
});
