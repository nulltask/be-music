/** Whether a 32-bit word reads its first byte as the lowest, as on every platform a browser runs on. */
const LITTLE_ENDIAN = new Uint8Array(Uint32Array.of(1).buffer)[0] === 1;

/**
 * Writes `count` pixels stored as blue, green, red, alpha from `offset` in `source` into `target` as RGBA; an `opaque`
 * picture's fourth byte holds no alpha. The word-wide loop runs several times as fast as one over the bytes: a skin's
 * sheet holds millions of pixels.
 */
export function copyBGRAPixels(
  source: Uint8Array,
  offset: number,
  target: Uint8ClampedArray,
  count: number,
  opaque: boolean,
): void {
  if (!LITTLE_ENDIAN || target.byteOffset % 4 !== 0) {
    for (let from = offset, to = 0; to < count * 4; from += 4, to += 4) {
      target[to] = source[from + 2]!;
      target[to + 1] = source[from + 1]!;
      target[to + 2] = source[from]!;
      target[to + 3] = opaque ? 0xff : source[from + 3]!;
    }
    return;
  }
  // The bytes are copied into place first: a file's pixels seldom start on a word, and the target's do.
  target.set(source.subarray(offset, offset + count * 4));
  const words = new Uint32Array(target.buffer, target.byteOffset, count);
  const alpha = opaque ? 0xff000000 | 0 : 0;
  for (let index = 0; index < count; index += 1) {
    const word = words[index]!;
    words[index] = (word & 0xff00ff00) | ((word >>> 16) & 0xff) | ((word & 0xff) << 16) | alpha;
  }
}
