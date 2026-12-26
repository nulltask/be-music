import type { DecodedImageData } from './textures.ts';

/** Bytes per pixel of libGDX's pixmap formats, by their code in the file. */
const BYTES_PER_PIXEL: readonly (number | undefined)[] = [undefined, 1, 2, 3, 4, 2, 2];

/** Largest side a texture can have, so that a broken header does not ask for gigabytes. */
const MAX_SIDE = 16_384;

/**
 * Decodes a `.cim` file, the picture format of libGDX (`PixmapIO.writeCIM`), which skins written for beatoraja may ship
 * instead of PNG: a zlib stream with the width, the height and the pixel format as big-endian integers, then the rows
 * from the top. Returns `undefined` for a broken file.
 */
export async function decodeCIM(bytes: Uint8Array): Promise<DecodedImageData | undefined> {
  const data = await inflate(bytes);
  if (data === undefined || data.length < 12) {
    return undefined;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getInt32(0);
  const height = view.getInt32(4);
  const format = view.getInt32(8);
  const stride = BYTES_PER_PIXEL[format];
  if (stride === undefined || width <= 0 || height <= 0 || width > MAX_SIDE || height > MAX_SIDE) {
    return undefined;
  }
  const count = width * height;
  if (data.length < 12 + count * stride) {
    return undefined;
  }
  const pixels = data.subarray(12, 12 + count * stride);
  if (format === 4) {
    return { rgba: new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), width, height };
  }
  const rgba = new Uint8ClampedArray(count * 4);
  for (let index = 0; index < count; index += 1) {
    writePixel(rgba, index * 4, pixels, index * stride, format);
  }
  return { rgba, width, height };
}

function writePixel(target: Uint8ClampedArray, at: number, pixels: Uint8Array, from: number, format: number): void {
  const first = pixels[from]!;
  const second = pixels[from + 1] ?? 0;
  switch (format) {
    case 1: // Alpha
      target.set([255, 255, 255, first], at);
      return;
    case 2: // LuminanceAlpha
      target.set([first, first, first, second], at);
      return;
    case 3: // RGB888
      target.set([first, second, pixels[from + 2]!, 255], at);
      return;
    case 5: {
      // RGB565, in the byte order of the machine that wrote it
      const value = first | (second << 8);
      const red = value >> 11;
      const green = (value >> 5) & 0x3f;
      const blue = value & 0x1f;
      target.set([(red * 255) / 31, (green * 255) / 63, (blue * 255) / 31, 255], at);
      return;
    }
    default: {
      // RGBA4444
      const value = first | (second << 8);
      target.set([(value >> 12) * 17, ((value >> 8) & 0xf) * 17, ((value >> 4) & 0xf) * 17, (value & 0xf) * 17], at);
    }
  }
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array | undefined> {
  try {
    // The browser inflates off the main thread; a skin sheet can hold 16 MB of pixels.
    const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return undefined;
  }
}
