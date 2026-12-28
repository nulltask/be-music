import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { BeatorajaSourceAsset } from '@be-music/skin-beatoraja';
import { loadBeatorajaTexturesFromBundle } from './textures.ts';

const { loadVideoTexture } = vi.hoisted(() => ({ loadVideoTexture: vi.fn() }));
vi.mock(import('../../media/textures.ts'), async (original) => ({ ...(await original()), loadVideoTexture }));

class FakeImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

class FakeBitmap {
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  close(): void {}
}

/** A libGDX `.cim` picture of opaque white: deflated big-endian width, height and format (4 is RGBA), then the pixels. */
function cim(width: number, height: number): Uint8Array {
  const data = new Uint8Array(12 + width * height * 4).fill(255);
  const view = new DataView(data.buffer);
  view.setInt32(0, width);
  view.setInt32(4, height);
  view.setInt32(8, 4);
  return new Uint8Array(deflateSync(data));
}

/** An uncompressed 24-bit `.tga` picture. */
function tga(width: number, height: number): Uint8Array {
  const data = new Uint8Array(18 + width * height * 3);
  data[2] = 2;
  data[12] = width;
  data[14] = height;
  data[16] = 24;
  return data;
}

describe('loadBeatorajaTexturesFromBundle', () => {
  beforeEach(() => {
    vi.stubGlobal('ImageData', FakeImageData);
    vi.stubGlobal('ImageBitmap', FakeBitmap);
    // As a browser: it takes decoded pixels, and none of these files.
    vi.stubGlobal('createImageBitmap', async (source: unknown) => {
      if (source instanceof FakeImageData) return new FakeBitmap(source.width, source.height);
      throw new Error('The source image could not be decoded.');
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('decodes the formats beatoraja reads and browsers do not', async () => {
    const assets = [
      { id: 'cim', path: 'skin/parts.cim', bytes: cim(3, 2) },
      { id: 'tga', path: 'skin/PARTS.TGA', bytes: tga(4, 5) },
    ] as unknown as BeatorajaSourceAsset[];
    const textures = await loadBeatorajaTexturesFromBundle({ assets } as never);
    expect([textures.get('cim')?.width, textures.get('cim')?.height]).toEqual([3, 2]);
    expect([textures.get('tga')?.width, textures.get('tga')?.height]).toEqual([4, 5]);
  });

  it('hands a movie to the video decoder as the file the theme holds, and reads it only without a Blob', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    loadVideoTexture.mockResolvedValue(undefined);
    const blob = new Blob(['movie']);
    const archived = { arrayBuffer: async () => new Uint8Array([7, 8]).buffer };
    const assets = [
      { id: 'blob', path: 'skin/a.mp4', movie: true, file: blob },
      { id: 'archived', path: 'skin/b.mp4', movie: true, file: archived },
    ] as unknown as BeatorajaSourceAsset[];
    await loadBeatorajaTexturesFromBundle({ assets } as never);
    expect(loadVideoTexture).toHaveBeenCalledWith('skin/a.mp4', blob);
    expect(loadVideoTexture).toHaveBeenCalledWith('skin/b.mp4', new Uint8Array([7, 8]));
  });

  it('leaves out a source that is no image', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const assets = [
      { id: 'bad', path: 'skin/bad.png', bytes: new Uint8Array([1]) },
    ] as unknown as BeatorajaSourceAsset[];
    const textures = await loadBeatorajaTexturesFromBundle({ assets } as never);
    expect(textures.get('bad')).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });
});
