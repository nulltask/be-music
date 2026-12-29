import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import {
  chartVideoFileKey,
  needsVideoFrameRate,
  reduceVideoColors,
  resolveChartVideoFile,
  resolveVideoColorDepth,
  resolveVideoFilePlayback,
  resolveVideoFilePosition,
} from './video-file.ts';

describe('resolveChartVideoFile', () => {
  test('is undefined for a chart that names none', () => {
    const chart = createEmptyJSON('bms');
    expect(resolveChartVideoFile(chart)).toBeUndefined();
    Object.assign(chart.bms, { videoFile: '  ', movie: ' ', videoFPS: 30 });
    expect(resolveChartVideoFile(chart)).toBeUndefined();
  });

  test('gives #VIDEOFILE with the headers that change how it plays', () => {
    const chart = createEmptyJSON('bms');
    chart.bms.videoFile = ' movie\\op.avi ';
    expect(resolveChartVideoFile(chart)).toEqual({ command: 'VIDEOFILE', path: 'movie\\op.avi' });
    Object.assign(chart.bms, { videoFPS: 29.97, videoDelay: 15, videoColors: 16 });
    expect(resolveChartVideoFile(chart)).toEqual({
      command: 'VIDEOFILE',
      path: 'movie\\op.avi',
      framesPerSecond: 29.97,
      startFrame: 15,
      colorBits: 16,
    });
    chart.bms.videoDelay = 0;
    expect(resolveChartVideoFile(chart)).not.toHaveProperty('startFrame');
  });

  test('gives #MOVIE without them, and only when there is no #VIDEOFILE', () => {
    const chart = createEmptyJSON('bms');
    Object.assign(chart.bms, { movie: 'movie.mpg', videoFPS: 30, videoDelay: 3, videoColors: 8 });
    expect(resolveChartVideoFile(chart)).toEqual({ command: 'MOVIE', path: 'movie.mpg' });
    chart.bms.videoFile = 'loop.avi';
    expect(resolveChartVideoFile(chart)).toMatchObject({ command: 'VIDEOFILE', path: 'loop.avi' });
  });
});

test('chartVideoFileKey names no #BMPxx slot, and is one key per stage', () => {
  expect(chartVideoFileKey()).toBe(chartVideoFileKey(0));
  expect(chartVideoFileKey(1)).not.toBe(chartVideoFileKey(2));
  expect(chartVideoFileKey().length).toBeGreaterThan(2);
});

describe('resolveVideoFilePlayback', () => {
  const file = { command: 'VIDEOFILE', path: 'a.avi' } as const;

  test('counts #VIDEOf/s and #VIDEODLY in the frames of the file', () => {
    // The example of the command memo: a 15 fps file with `#VIDEOf/s 30` plays twice as fast.
    expect(resolveVideoFilePlayback({ ...file, framesPerSecond: 30 }, 15)).toEqual({
      command: 'VIDEOFILE',
      rate: 2,
      startSeconds: 0,
    });
    expect(resolveVideoFilePlayback({ ...file, startFrame: 30 }, 15, 1.5)).toEqual({
      command: 'VIDEOFILE',
      rate: 1.5,
      startSeconds: 2,
    });
  });

  test('plays the file as it is when its frame rate is not known', () => {
    for (const frameRate of [undefined, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(resolveVideoFilePlayback({ ...file, framesPerSecond: 30, startFrame: 10 }, frameRate)).toEqual({
        command: 'VIDEOFILE',
        rate: 1,
        startSeconds: 0,
      });
    }
  });

  test('asks for a frame rate only where one matters', () => {
    const movie = { command: 'MOVIE', path: 'a.mpg' } as const;
    expect(needsVideoFrameRate(movie)).toBe(false);
    expect(needsVideoFrameRate({ ...file, colorBits: 16 })).toBe(false);
    expect(needsVideoFrameRate({ ...file, startFrame: 1 })).toBe(true);
    expect(needsVideoFrameRate({ ...file, framesPerSecond: 1 })).toBe(true);
  });
});

test('resolveVideoFilePosition wraps a looping video and runs a #MOVIE past its end', () => {
  const loop = { command: 'VIDEOFILE', rate: 2, startSeconds: 1 } as const;
  expect(resolveVideoFilePosition(loop, -1, 10)).toBe(1);
  expect(resolveVideoFilePosition(loop, 4, 10)).toBe(9);
  expect(resolveVideoFilePosition(loop, 5, 10)).toBe(1);
  expect(resolveVideoFilePosition(loop, 5, Number.NaN)).toBe(11);
  expect(resolveVideoFilePosition({ ...loop, command: 'MOVIE' }, 5, 10)).toBe(11);
});

describe('#VIDEOCOLORS', () => {
  test('keeps the bits of the depth it names', () => {
    expect([15, 16, 8].map(resolveVideoColorDepth)).toEqual([
      [5, 5, 5],
      [5, 6, 5],
      [3, 3, 2],
    ]);
    for (const bits of [undefined, 1, 4, 24, 32]) expect(resolveVideoColorDepth(bits)).toBeUndefined();
  });

  test('reduces the colours of each pixel and leaves black, white and alpha', () => {
    const pixels = Uint8ClampedArray.from([0, 0, 0, 10, 255, 255, 255, 20, 100, 101, 102, 30]);
    reduceVideoColors(pixels, [5, 6, 5]);
    expect([...pixels]).toEqual([0, 0, 0, 10, 255, 255, 255, 20, 99, 101, 99, 30]);
    reduceVideoColors(pixels, [3, 3, 2]);
    expect([...pixels.subarray(8)]).toEqual([109, 109, 85, 30]);
  });
});
