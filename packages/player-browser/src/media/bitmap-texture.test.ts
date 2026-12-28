import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fitTextureSize, MAX_TEXTURE_DIMENSION_PX, textureFromBitmap } from './bitmap-texture.ts';

class FakeBitmap {
  readonly close = vi.fn();
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
}

describe('fitTextureSize', () => {
  it('leaves an image the GPU takes', () => {
    expect(fitTextureSize(MAX_TEXTURE_DIMENSION_PX, 720)).toBeUndefined();
  });

  it('scales the longest side to the limit and keeps the shape', () => {
    expect(fitTextureSize(32000, 800)).toEqual({ width: 16000, height: 400, resolution: 0.5 });
    expect(fitTextureSize(10, 40, 20)).toEqual({ width: 5, height: 20, resolution: 0.5 });
  });

  it('keeps at least one pixel of a thin strip', () => {
    expect(fitTextureSize(64000, 1)?.height).toBe(1);
  });
});

describe('textureFromBitmap', () => {
  beforeEach(() => {
    vi.stubGlobal('ImageBitmap', FakeBitmap);
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async (_: unknown, size: { resizeWidth: number; resizeHeight: number }) => {
        return new FakeBitmap(size.resizeWidth, size.resizeHeight);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uploads a bitmap that fits as it is', async () => {
    const bitmap = new FakeBitmap(640, 480);
    const texture = await textureFromBitmap(bitmap as unknown as ImageBitmap, 'fits.png');
    expect(texture.source.resource).toBe(bitmap);
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(bitmap.close).not.toHaveBeenCalled();
  });

  it('keeps the size a skin crops by when it draws a large bitmap smaller', async () => {
    const bitmap = new FakeBitmap(32000, 800);
    const texture = await textureFromBitmap(bitmap as unknown as ImageBitmap, 'cells.png');
    expect([texture.source.pixelWidth, texture.source.pixelHeight]).toEqual([16000, 400]);
    expect([texture.width, texture.height]).toEqual([32000, 800]);
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it('closes the bitmap when it cannot be drawn smaller', async () => {
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error('no memory'));
    const bitmap = new FakeBitmap(32000, 800);
    await expect(textureFromBitmap(bitmap as unknown as ImageBitmap, 'cells.png')).rejects.toThrow('no memory');
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it('keeps the bitmap open until its texture is destroyed: Pixi may upload it again', async () => {
    const bitmap = new FakeBitmap(640, 480);
    const texture = await textureFromBitmap(bitmap as unknown as ImageBitmap, 'sheet.png');
    texture.source.unload();
    expect(bitmap.close).not.toHaveBeenCalled();
    texture.destroy(true);
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it('closes the smaller bitmap it drew with the texture as well', async () => {
    const texture = await textureFromBitmap(new FakeBitmap(32000, 800) as unknown as ImageBitmap, 'cells.png');
    const drawn = texture.source.resource as FakeBitmap;
    expect(drawn.close).not.toHaveBeenCalled();
    texture.destroy(true);
    expect(drawn.close).toHaveBeenCalledOnce();
  });
});
