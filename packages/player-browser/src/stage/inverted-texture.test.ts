import { describe, expect, it } from 'vite-plus/test';
import { Rectangle, Texture } from 'pixi.js';
import { invertRGBAPixels, resolveInvertedCrop, resolveInvertedTexture } from './inverted-texture.ts';

describe('invertRGBAPixels', () => {
  it('inverts the colour and keeps the alpha', () => {
    const pixels = new Uint8ClampedArray([0, 128, 255, 10, 200, 100, 50, 255]);
    invertRGBAPixels(pixels);
    expect([...pixels]).toEqual([255, 127, 0, 10, 55, 155, 205, 255]);
  });
});

describe('resolveInvertedTexture', () => {
  it('gives nothing for a missing texture', () => {
    expect(resolveInvertedTexture(undefined)).toBeUndefined();
  });
});

describe('resolveInvertedCrop', () => {
  it('gives nothing for a sheet that cannot be read back', () => {
    const crop = new Texture({ source: Texture.EMPTY.source, frame: new Rectangle(0, 0, 1, 1) });
    expect(resolveInvertedCrop(crop)).toBeUndefined();
  });
});
