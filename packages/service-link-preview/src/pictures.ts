import { encode as encodePNG } from 'fast-png';

/** The pictures a card shows, as the files they are kept in: PNG, JPEG, GIF, WebP, BMP or, for an avatar, SVG. */
export interface LinkCardPictures {
  /** Whom the page is about, shown large. */
  avatar?: Uint8Array | undefined;
  /** Who made what the page is about, shown beside the subtitle. */
  icon?: Uint8Array | undefined;
  /** A Team's avatar is a squircle, a person's a circle, as on the services' pages. */
  avatarShape?: 'circle' | 'squircle' | undefined;
  /** The chart's `#STAGEFILE`. */
  stageFile?: Uint8Array | undefined;
  /** The chart's `#BANNER`. */
  banner?: Uint8Array | undefined;
}

/** A picture ready to stand in a card's SVG. */
export interface CardPicture {
  href: string;
  width: number;
  height: number;
}

/** RGBA pixels, 8 bits a channel. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/** Decodes a WebP file. */
export type DecodeWebP = (file: Uint8Array) => Promise<Pixels>;

/** A larger file or picture is left out of the card: a Worker holds 128 MB, and a card shows it small anyway. */
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 4096 * 2160;
/** Decoded pictures are shrunk while they stay at least this large, twice what a card shows. */
const ENOUGH_PIXELS = 960;

type PictureType = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'svg';

interface PictureHeader {
  type: PictureType;
  width: number;
  height: number;
}

const latin = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** A picture's format and size as its header gives them, or `undefined` for anything else. */
export function pictureHeader(bytes: Uint8Array): PictureHeader | undefined {
  if (bytes.length < 30) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = latin(bytes, 0, 4);
  if (start === '\x89PNG') return { type: 'png', width: view.getUint32(16), height: view.getUint32(20) };
  if (start === 'GIF8') return { type: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (start.startsWith('BM'))
    return { type: 'bmp', width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) };
  if (start === 'RIFF' && latin(bytes, 8, 12) === 'WEBP') return webPHeader(bytes, view);
  if (view.getUint16(0) === 0xffd8) return jpegHeader(view);
  // Only the services' own generated avatars are SVG: an upload is checked by its signature. They are square.
  if (/^\s*<svg\s/.test(latin(bytes, 0, 30))) return { type: 'svg', width: 256, height: 256 };
  return undefined;
}

function webPHeader(bytes: Uint8Array, view: DataView): PictureHeader | undefined {
  const chunk = latin(bytes, 12, 16);
  if (chunk === 'VP8X') {
    const uint24 = (at: number) => view.getUint16(at, true) | (bytes[at + 2]! << 16);
    return { type: 'webp', width: uint24(24) + 1, height: uint24(27) + 1 };
  }
  if (chunk === 'VP8L') {
    const bits = view.getUint32(21, true);
    return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk !== 'VP8 ') return undefined;
  return { type: 'webp', width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
}

function jpegHeader(view: DataView): PictureHeader | undefined {
  for (let at = 2; at + 9 < view.byteLength;) {
    if (view.getUint8(at) !== 0xff) return undefined;
    const marker = view.getUint8(at + 1);
    // A marker may be padded with any number of 0xFF.
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // SOF0 to SOF15 give the size; DHT, JPG and DAC share their range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { type: 'jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    at += 2 + view.getUint16(at + 2);
  }
  return undefined;
}

/** Decodes an uncompressed BMP of 1, 4, 8, 24 or 32 bits a pixel as opaque; throws for any other. */
export function decodeBMP(bytes: Uint8Array): Pixels {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pixelsAt = view.getUint32(10, true);
  const headerSize = view.getUint32(14, true);
  const width = view.getInt32(18, true);
  const rows = view.getInt32(22, true);
  const height = Math.abs(rows);
  const depth = view.getUint16(28, true);
  const compression = view.getUint32(30, true);
  // 3 is BITFIELDS, whose masks are the plain BGRA order in the 32-bit files tools write.
  if (
    headerSize < 40 ||
    ![1, 4, 8, 24, 32].includes(depth) ||
    (compression !== 0 && !(compression === 3 && depth === 32))
  )
    throw new Error(`Unsupported BMP: ${depth} bits, compression ${compression}`);
  const stride = Math.ceil((width * depth) / 32) * 4;
  if (width <= 0 || pixelsAt + stride * height > bytes.length) throw new Error('Truncated BMP');
  const paletteAt = 14 + headerSize;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const row = pixelsAt + stride * (rows < 0 ? y : height - 1 - y);
    for (let x = 0; x < width; x += 1) {
      let color = row + (x * depth) / 8;
      if (depth <= 8) {
        const bit = x * depth;
        const index = (bytes[row + (bit >> 3)]! >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
        color = paletteAt + index * 4;
      }
      const target = (y * width + x) * 4;
      data[target] = bytes[color + 2]!;
      data[target + 1] = bytes[color + 1]!;
      data[target + 2] = bytes[color]!;
      data[target + 3] = 255;
    }
  }
  return { width, height, data };
}

/** `pixels` at 1/n of their size, each pixel the mean of n x n, where they have far more than a card shows. */
function shrink(pixels: Pixels): Pixels {
  const factor = Math.floor(Math.max(pixels.width, pixels.height) / ENOUGH_PIXELS);
  const width = Math.floor(pixels.width / factor);
  const height = Math.floor(pixels.height / factor);
  if (factor < 2 || width === 0 || height === 0) return pixels;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      for (let channel = 0; channel < 4; channel += 1) {
        let sum = 0;
        for (let row = 0; row < factor; row += 1)
          for (let column = 0; column < factor; column += 1)
            sum += pixels.data[((y * factor + row) * pixels.width + x * factor + column) * 4 + channel]!;
        data[(y * width + x) * 4 + channel] = Math.round(sum / factor ** 2);
      }
  return { width, height, data };
}

function dataURL(type: string, bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
  return `data:image/${type};base64,${btoa(parts.join(''))}`;
}

/**
 * A picture for a card's SVG. resvg reads PNG, JPEG, GIF and SVG; WebP and BMP become PNG. A file it cannot show is
 * `undefined`: a card without one of its pictures still says what the page is.
 */
export async function cardPicture(
  bytes: Uint8Array | undefined,
  decodeWebP: DecodeWebP,
): Promise<CardPicture | undefined> {
  if (bytes === undefined || bytes.length > MAX_FILE_BYTES) return undefined;
  const header = pictureHeader(bytes);
  if (header === undefined || !(header.width > 0 && header.height > 0)) return undefined;
  const { type, width, height } = header;
  if (width * height > MAX_PIXELS) return undefined;
  if (type === 'svg') return { href: dataURL('svg+xml', bytes), width, height };
  if (type !== 'webp' && type !== 'bmp') return { href: dataURL(type, bytes), width, height };
  try {
    const pixels = shrink(type === 'webp' ? await decodeWebP(bytes) : decodeBMP(bytes));
    const data = new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength);
    const png = encodePNG({ width: pixels.width, height: pixels.height, data, channels: 4 }, { zlib: { level: 1 } });
    return { href: dataURL('png', png), width, height };
  } catch (error) {
    console.warn('A picture was left out of a link card', error);
    return undefined;
  }
}
