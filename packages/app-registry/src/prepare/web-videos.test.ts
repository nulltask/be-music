import { describe, expect, test } from 'vite-plus/test';
import { isWebVideoSource } from './web-videos.ts';

describe('isWebVideoSource', () => {
  test('names the formats no browser plays as they are', () => {
    for (const path of ['bga.mpg', 'song/BGA.MPEG', 'a.m1v', 'a.m2v', 'a.avi', 'movie.WMV']) {
      expect(isWebVideoSource(path), path).toBe(true);
    }
  });

  test('leaves the formats a browser plays, and what is no video', () => {
    for (const path of ['a.mp4', 'a.m4v', 'a.webm', 'a.mov', 'a.mkv', 'a.bmp', 'a.wav', 'mpg', 'a.mpg/b.png']) {
      expect(isWebVideoSource(path), path).toBe(false);
    }
  });
});
