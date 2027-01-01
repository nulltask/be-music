import { resolve } from 'node:path';
import { expect, test } from 'vite-plus/test';
import {
  decodeVideoFramesStreamDirect,
  decodeVideoFramesToSourceFramesInWorker,
  type DecodedSourceVideoFrame,
} from './bga-video.ts';

test.each([
  ['bga-hevc.mp4', 'hevc'],
  ['bga-vp9.webm', 'vp9'],
])('decodes %s using the bundled decoder instead of rejecting its codec name', async (file, codecName) => {
  const frames: Array<{ width: number; height: number; rgba: Uint8Array }> = [];
  const decoded = await decodeVideoFramesStreamDirect(
    resolve(import.meta.dirname, '../../../test/fixtures', file),
    (frame) => frames.push(frame),
    undefined,
    { stopAfterFirstFrame: true },
  );
  expect(decoded).toMatchObject({ codecName, frameCount: 1 });
  expect(frames[0]).toMatchObject({ width: 16, height: 16 });
  expect(frames[0]!.rgba[0]).toBeGreaterThan(240);
  expect(frames[0]!.rgba[1]).toBeLessThan(10);
  expect(frames[0]!.rgba[2]).toBeLessThan(10);
});

test('reads the length an MP4 states', async () => {
  const lengths: unknown[] = [];
  const decoded = await decodeVideoFramesStreamDirect(
    resolve(import.meta.dirname, '../../../test/fixtures/bga-hevc.mp4'),
    () => undefined,
    undefined,
    { onReady: (info) => lengths.push(info.durationSeconds) },
  );
  expect([...lengths, decoded?.durationSeconds]).toEqual([2, 2]);
});

// 20 frames at 25 fps, the first half red and the rest blue, with B-frames: bare MPEG streams time few of their frames
// or none, and an MPEG file or AVI only some.
test.each([
  ['bga-mpeg1.mpg', 'mpeg1video'],
  ['bga-mpeg2.m2v', 'mpeg2video'],
])('plays every frame of %s at the rate of the video', async (file, codecName) => {
  const frames: Array<{ seconds: number; red: boolean }> = [];
  const decoded = await decodeVideoFramesStreamDirect(
    resolve(import.meta.dirname, '../../../test/fixtures', file),
    ({ seconds, rgba }) => frames.push({ seconds: Number(seconds.toFixed(3)), red: rgba[0]! > 128 }),
  );
  expect(decoded).toMatchObject({ codecName, frameCount: 20 });
  expect(frames).toEqual(
    Array.from({ length: 20 }, (_, index) => ({ seconds: Number((index / 25).toFixed(3)), red: index < 10 })),
  );
});

test('plays a bare MPEG-1 stream on, past the frames it times', async () => {
  const seconds: number[] = [];
  const decoded = await decodeVideoFramesStreamDirect(
    resolve(import.meta.dirname, '../../../test/fixtures/bga-mpeg1.m1v'),
    (frame) => seconds.push(frame.seconds),
  );
  expect(decoded).toMatchObject({ codecName: 'mpeg1video', frameCount: 20 });
  // The stream itself times its first frame two early, so it takes one frame longer.
  expect(seconds.at(-1)).toBeCloseTo(20 / 25, 6);
  expect(new Set(seconds.slice(4)).size).toBe(16);
});

test.each([false, true])(
  'video worker preserves authored source geometry when requested (%s)',
  async (preserveVideoBorders) => {
    const frames: DecodedSourceVideoFrame[] = [];
    const decoded = await decodeVideoFramesToSourceFramesInWorker(
      resolve(import.meta.dirname, '../../../test/fixtures/bga-bordered.webm'),
      'base',
      (frame) => frames.push(frame),
      undefined,
      { preserveVideoBorders },
    );
    expect(decoded).toMatchObject({ codecName: 'vp9', frameCount: 2 });
    expect(frames).toHaveLength(2);
    for (const [index, frame] of frames.entries()) {
      expect([frame.width, frame.height]).toEqual(preserveVideoBorders ? [32, 32] : [16, 16]);
      if (preserveVideoBorders) expect(frame.rgb[0]).toBe(0);
      else expect(frame.rgb[index === 0 ? 0 : 1]).toBeGreaterThan(240);
    }
  },
);

test.each([
  ['bga-mpeg1.mpg', 25],
  ['bga-mpeg2.m2v', 25],
  // The packets of these two are timed, and their decoders know no rate.
  ['bga-crop-colors.webm', 10],
  ['bga-vp9.webm', 1],
])('knows the frame rate of %s after its first frame', async (file, framesPerSecond) => {
  const decoded = await decodeVideoFramesStreamDirect(
    resolve(import.meta.dirname, '../../../test/fixtures', file),
    () => undefined,
    undefined,
    { stopAfterFirstFrame: true },
  );
  expect(decoded?.frameCount).toBe(1);
  expect(decoded?.framesPerSecond).toBeCloseTo(framesPerSecond, 3);
});
