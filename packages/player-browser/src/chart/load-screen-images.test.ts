import { describe, expect, it } from 'vite-plus/test';
import { readLoadScreenImagePaths, resolveLoadScreenImage } from './load-screen-images.ts';

describe('resolveLoadScreenImage', () => {
  it("shows the phase's own image in place of the stage file", () => {
    const images = { stageFile: 'stage', loadingFile: 'loading', readyFile: 'ready' };
    expect(resolveLoadScreenImage(images, 'loading')).toBe('loading');
    expect(resolveLoadScreenImage(images, 'ready')).toBe('ready');
  });

  it('falls back to the stage file, and to nothing without one', () => {
    expect(resolveLoadScreenImage({ stageFile: 'stage', loadingFile: 'loading' }, 'ready')).toBe('stage');
    expect(resolveLoadScreenImage({ readyFile: 'ready' }, 'loading')).toBeUndefined();
  });
});

describe('readLoadScreenImagePaths', () => {
  it('reads the two headers, an empty one naming none', () => {
    expect(readLoadScreenImagePaths({ loadingFile: ' l.gif ', readyFile: '' })).toEqual({ loadingFile: 'l.gif' });
    expect(readLoadScreenImagePaths(undefined)).toEqual({});
  });
});
