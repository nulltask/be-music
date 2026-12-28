import { Texture, TextureSource } from 'pixi.js';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { loadTextureFromBytes, registerImageDecoder } from './textures.ts';

class Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray | number, width: number, height?: number) {
    this.width = typeof data === 'number' ? data : width;
    this.height = typeof data === 'number' ? width : height!;
    this.data = typeof data === 'number' ? new Uint8ClampedArray(data * width * 4) : data;
  }
}

let nativePixels: Pixels;
let uploaded: Pixels[];
beforeEach(() => {
  uploaded = [];
  nativePixels = new Pixels(new Uint8ClampedArray([127, 127, 127, 255, 0, 0, 0, 255]), 2, 1);
  vi.stubGlobal('ImageData', Pixels);
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async (input: Pixels | Blob) => {
      const pixels = input instanceof Blob ? nativePixels : input;
      const bitmap = { width: pixels.width, height: pixels.height, data: pixels.data.slice(), close: vi.fn() };
      return bitmap;
    }),
  );
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = new Pixels(1, 1);
      return Object.assign(canvas, {
        getContext: () => ({
          drawImage: (image: Pixels) => {
            canvas.data = image.data.slice();
          },
          getImageData: () => new Pixels(canvas.data.slice(), canvas.width, canvas.height),
          putImageData: (image: Pixels) => {
            canvas.data = image.data.slice();
          },
        }),
      });
    },
  });
  vi.spyOn(Texture, 'from').mockImplementation((input) => {
    const pixels = input as unknown as Pixels;
    uploaded.push(pixels);
    return new Texture({ source: new TextureSource({ resource: pixels, width: pixels.width, height: pixels.height }) });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('keys exact low-alpha PNG pixels before any ImageBitmap/Canvas premultiplication', async () => {
  const bytes = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEElEQVR4nGP4/2QtIxAzAQAaVAUktbc+swAAAABJRU5ErkJggg=='),
    (c) => c.charCodeAt(0),
  );
  const original = bytes.slice();
  const texture = await loadTextureFromBytes('alpha.png', bytes, { bmsColorKey: { a: 1, r: 255, g: 228, b: 173 } });
  expect(texture).toBeDefined();
  expect([...uploaded[0]!.data]).toEqual([255, 228, 173, 0, 255, 228, 173, 2]);
  expect(bytes).toEqual(original);
  texture!.destroy(true);
});

test('uses encoded PNG alpha metadata instead of inserted RGBA alpha', async () => {
  const bytes = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAMAAAAoyzS7AAAAA1BMVEV/f3+QyhsjAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
    ),
    (c) => c.charCodeAt(0),
  );
  const texture = await loadTextureFromBytes('palette.png', bytes, {
    keyOutBlack: true,
    bmsColorKey: { a: 0, r: 127, g: 127, b: 127 },
  });
  expect([...uploaded[0]!.data]).toEqual([127, 127, 127, 0]);
  texture!.destroy(true);
});

test.each(['bmp', 'jpg'])(
  'replaces ordinary black keying and uses alpha zero for native %s pixels',
  async (extension) => {
    const bytes = extension === 'bmp' ? new Uint8Array(70) : new Uint8Array([255, 216, 255, 224]);
    if (extension === 'bmp') {
      bytes.set([66, 77]);
      const view = new DataView(bytes.buffer);
      view.setUint32(14, 40, true);
      view.setUint16(28, 24, true);
    }
    let texture = await loadTextureFromBytes(`colors.${extension}`, bytes, {
      keyOutBlack: true,
      bmsColorKey: { a: 0, r: 127, g: 127, b: 127 },
    });
    expect([...uploaded[0]!.data]).toEqual([127, 127, 127, 0, 0, 0, 0, 255]);
    texture!.destroy(true);
    texture = await loadTextureFromBytes(`colors.${extension}`, bytes, {
      keyOutBlack: true,
      bmsColorKey: { a: 0, r: 0, g: 0, b: 0 },
    });
    expect([...uploaded[1]!.data]).toEqual([...nativePixels.data]);
    texture!.destroy(true);
  },
);

/** A WebP header of the given first chunk, enough for the alpha check; the decoder is stubbed. */
function webP(chunk: 'VP8 ' | 'VP8L' | 'VP8X', alpha: boolean): Uint8Array {
  const bytes = new Uint8Array(30);
  bytes.set(Array.from('RIFF', (c) => c.charCodeAt(0)));
  bytes.set(
    Array.from('WEBP', (c) => c.charCodeAt(0)),
    8,
  );
  bytes.set(
    Array.from(chunk, (c) => c.charCodeAt(0)),
    12,
  );
  if (chunk === 'VP8L') {
    bytes[20] = 0x2f;
    // alpha_is_used is bit 28 of the 32 bits after the signature.
    if (alpha) bytes[24] = 0x10;
  }
  if (chunk === 'VP8X' && alpha) bytes[20] = 0x10;
  return bytes;
}

test.each([
  ['lossy', webP('VP8 ', false)],
  ['lossless', webP('VP8L', false)],
  ['extended', webP('VP8X', false)],
])('keys an alpha-less %s WebP as the BMP it was converted from', async (_, bytes) => {
  // The Registry delivers a converted BMP under its own path.
  const texture = await loadTextureFromBytes('colors.bmp', bytes, {
    keyOutBlack: true,
    bmsColorKey: { a: 0, r: 127, g: 127, b: 127 },
  });
  expect([...uploaded[0]!.data]).toEqual([127, 127, 127, 0, 0, 0, 0, 255]);
  texture!.destroy(true);
});

test.each([
  ['lossless', webP('VP8L', true)],
  ['extended', webP('VP8X', true)],
])('matches the alpha of a %s WebP that declares it', async (_, bytes) => {
  const texture = await loadTextureFromBytes('colors.webp', bytes, {
    bmsColorKey: { a: 0, r: 127, g: 127, b: 127 },
  });
  // The decoded pixels are opaque, so a key of alpha zero matches none of them.
  expect([...uploaded[0]!.data]).toEqual([...nativePixels.data]);
  texture!.destroy(true);
});

test('keys TGA source alpha before conversion while keeping the adjacent alpha value', async () => {
  const bytes = new Uint8Array(26);
  bytes[2] = 2;
  bytes[12] = 2;
  bytes[14] = 1;
  bytes[16] = 32;
  bytes[17] = 0x28;
  bytes.set([173, 228, 255, 1, 173, 228, 255, 2], 18);
  const texture = await loadTextureFromBytes('alpha.tga', bytes, { bmsColorKey: { a: 1, r: 255, g: 228, b: 173 } });
  expect([...uploaded[0]!.data]).toEqual([255, 228, 173, 0, 255, 228, 173, 2]);
  texture!.destroy(true);
});

test.each([false, true])(
  'keys registered DDS RGBA buffers without mutating decoder-owned pixels (alpha=%s)',
  async (alpha) => {
    const bytes = new Uint8Array(128);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x20534444, true);
    view.setUint32(80, alpha ? 0x41 : 0x40, true);
    view.setUint32(104, alpha ? 0xff000000 : 0, true);
    const rgba = new Uint8ClampedArray([127, 127, 127, alpha ? 1 : 255, 0, 0, 0, 255]);
    const original = rgba.slice();
    registerImageDecoder('.keydds', () => ({ rgba, width: 2, height: 1 }));
    const texture = await loadTextureFromBytes('colors.keydds', bytes, {
      bmsColorKey: { a: alpha ? 1 : 0, r: 127, g: 127, b: 127 },
    });
    expect([...uploaded[0]!.data]).toEqual([127, 127, 127, 0, 0, 0, 0, 255]);
    expect(rgba).toEqual(original);
    texture!.destroy(true);
  },
);

test('SWBGA keys decoded opaque alpha, keeps black and distinguishes adjacent source alpha before Canvas', async () => {
  const bytes = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAYAAAAb4BS0AAAAEUlEQVR4nGP4DwH/GBgY/gMARMMI9xN1CmIAAAAASUVORK5CYII='),
    (c) => c.charCodeAt(0),
  );
  const texture = await loadTextureFromBytes('sw.png', bytes, {
    keyOutBlack: true,
    swBGAColorKey: { a: 255, r: 255, g: 255, b: 255 },
  });
  expect([...uploaded[0]!.data]).toEqual([255, 255, 255, 0, 255, 255, 255, 254, 0, 0, 0, 255]);
  texture!.destroy(true);
});

test('SWBGA composes its key with EXBMP on an alpha-less source without restoring keyed pixels', async () => {
  const bytes = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAIAAACUgoPjAAAAEklEQVR4nGP4////W3FvBgYGAB8fBE1J2Gx0AAAAAElFTkSuQmCC'),
    (c) => c.charCodeAt(0),
  );
  const texture = await loadTextureFromBytes('sw.png', bytes, {
    bmsColorKey: { a: 0, r: 237, g: 23, b: 75 },
    swBGAColorKey: { a: 255, r: 255, g: 255, b: 255 },
  });
  expect([...uploaded[0]!.data]).toEqual([255, 255, 255, 0, 237, 23, 75, 0, 0, 0, 0, 255]);
  texture!.destroy(true);
});

/** A PNG header of the given colour type, with a `tRNS` chunk when `keyed`; the decoder is stubbed. */
function png(colorType: number, keyed = false): Uint8Array {
  const bytes = new Uint8Array(80);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x89504e47);
  view.setUint8(25, colorType);
  if (keyed) {
    view.setUint32(33, 6);
    view.setUint32(37, 0x74524e53);
  }
  view.setUint32(keyed ? 55 : 37, 0x49444154);
  return bytes;
}

test.each([
  ['an RGB PNG', png(2), 0],
  ['a palette PNG', png(3), 0],
  ['an RGBA PNG', png(6), 255],
  ['a palette PNG with alpha', png(3, true), 255],
])("applies an LR2 skin's transparent colour to %s only without alpha", async (_, bytes, alpha) => {
  const texture = await loadTextureFromBytes('parts.png', bytes, { r: 127, g: 127, b: 127 });
  expect([...uploaded[0]!.data]).toEqual([127, 127, 127, alpha, 0, 0, 0, 255]);
  texture!.destroy(true);
});

test("applies an LR2 skin's transparent colour to a TGA only without alpha", async () => {
  const tga = (bits: 24 | 32) => {
    const bytes = new Uint8Array(18 + bits / 8).fill(255, 18);
    bytes[2] = 2;
    bytes[12] = 1;
    bytes[14] = 1;
    bytes[16] = bits;
    if (bits === 32) bytes[17] = 8;
    return bytes;
  };
  for (const bits of [24, 32] as const) {
    const texture = await loadTextureFromBytes('parts.tga', tga(bits), { r: 255, g: 255, b: 255 });
    texture!.destroy(true);
  }
  expect(uploaded.map((pixels) => pixels.data[3])).toEqual([0, 255]);
});

test('keys the colour of an LR2 skin and black, and no colour next to them', async () => {
  // Each pixel but the first two differs from the key or from black in one channel.
  const colors = [
    [10, 255, 20],
    [0, 0, 0],
    [11, 255, 20],
    [10, 254, 20],
    [10, 255, 21],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  nativePixels = new Pixels(Uint8ClampedArray.from(colors.flatMap((color) => [...color, 255])), colors.length, 1);
  const bytes = new Uint8Array([255, 216, 255, 224]);
  const keyed = async (options: Parameters<typeof loadTextureFromBytes>[2]) => {
    const texture = await loadTextureFromBytes('sheet.jpg', bytes, options);
    texture!.destroy(true);
    const { data } = uploaded.pop()!;
    expect([...data].filter((_, index) => index % 4 !== 3)).toEqual(colors.flat());
    return colors.flatMap((_, index) => (data[index * 4 + 3] === 0 ? [index] : []));
  };
  const transparentColor = { r: 10, g: 255, b: 20 };
  expect(await keyed({ transparentColor })).toEqual([0]);
  expect(await keyed({ keyOutBlack: true })).toEqual([1]);
  expect(await keyed({ transparentColor, keyOutBlack: true })).toEqual([0, 1]);
  expect(await keyed({ transparentColor: { r: 0, g: 0, b: 0 } })).toEqual([1]);
});
