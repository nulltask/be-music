/**
 * What the prepare job reads of a source file before it converts it (docs/registry-spec.md section 5.3): only enough
 * of the header to tell whether a conversion keeps the file's meaning. Anything it cannot read is `undefined`, and the
 * file is then delivered as it is.
 */

const ascii = (bytes: Uint8Array, offset: number, length: number) =>
  String.fromCharCode(...bytes.subarray(offset, offset + length));

/**
 * How long a RIFF/WAVE or FLAC sound plays, in milliseconds, from its header: the WAVE `data` chunk's size over the
 * `fmt ` chunk's byte rate, or the FLAC STREAMINFO's sample count over its sample rate.
 */
export function soundDurationMs(bytes: Uint8Array): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') {
    let byteRate: number | undefined;
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const id = ascii(bytes, offset, 4);
      const size = view.getUint32(offset + 4, true);
      if (id === 'fmt ' && offset + 20 <= bytes.length) byteRate = view.getUint32(offset + 16, true);
      if (id === 'data') {
        if (byteRate === undefined || byteRate === 0) return undefined;
        // A writer that did not know the length leaves a size past the file's end: the bytes present are the sound.
        return (Math.min(size, bytes.length - offset - 8) / byteRate) * 1000;
      }
      offset += 8 + size + (size % 2);
    }
    return undefined;
  }
  if (bytes.length >= 26 && ascii(bytes, 0, 4) === 'fLaC' && (bytes[4]! & 0x7f) === 0) {
    const sampleRate = (bytes[18]! << 12) | (bytes[19]! << 4) | (bytes[20]! >> 4);
    const samples = (bytes[21]! & 0x0f) * 2 ** 32 + view.getUint32(22, false);
    return sampleRate === 0 || samples === 0 ? undefined : (samples / sampleRate) * 1000;
  }
  return undefined;
}

/** The channels of a WAV or FLAC sound, from its header; `undefined` for anything else. */
export function soundChannels(bytes: Uint8Array): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') {
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const id = ascii(bytes, offset, 4);
      const size = view.getUint32(offset + 4, true);
      if (id === 'fmt ')
        return offset + 12 <= bytes.length ? view.getUint16(offset + 10, true) || undefined : undefined;
      offset += 8 + size + (size % 2);
    }
    return undefined;
  }
  if (bytes.length >= 26 && ascii(bytes, 0, 4) === 'fLaC' && (bytes[4]! & 0x7f) === 0) {
    // STREAMINFO: 20 bits of sample rate, then 3 bits of channels minus one.
    return ((bytes[20]! >> 1) & 0x07) + 1;
  }
  return undefined;
}

/** The bits per pixel of a BMP with a Windows header, from that header. */
export function bmpBitsPerPixel(bytes: Uint8Array): number | undefined {
  if (bytes.length < 30 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(14, true) >= 40 ? view.getUint16(28, true) : undefined;
}
