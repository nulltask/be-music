import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { Cache, Rectangle, Texture } from 'pixi.js';
import { invertRGBAPixels, resolveInvertedCrop, resolveInvertedTexture } from './inverted-texture.ts';

afterEach(() => vi.unstubAllGlobals());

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

  it('shares one inverted sheet among the views into a sheet, and frees it with the sheet', () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    const sheet = Texture.from(new FakeCanvas(64, 32) as unknown as HTMLCanvasElement, true);
    const [left, right] = [0, 32].map((x) =>
      resolveInvertedCrop(new Texture({ source: sheet.source, frame: new Rectangle(x, 0, 32, 32) }))!,
    );
    const inverted = left!.source;
    expect(right!.source).toBe(inverted);
    const canvas = inverted.resource as object;
    expect(canvas).toBeInstanceOf(FakeCanvas);
    expect(canvas).not.toBe(sheet.source.resource);
    expect(Cache.has(canvas)).toBe(false);
    sheet.destroy(true);
    expect(inverted.destroyed).toBe(true);
  });
});

/** As much of an `OffscreenCanvas` as inverting an image takes. */
class FakeCanvas {
  public readonly width: number;
  public readonly height: number;

  public constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  public getContext() {
    return {
      drawImage: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4) }),
      putImageData: () => {},
    };
  }
}
