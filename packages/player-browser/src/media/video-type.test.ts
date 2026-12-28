import { describe, expect, it } from 'vite-plus/test';
import { guessVideoMIMEType, sniffVideoMIMEType, videoMIMETypeOf } from './video-type.ts';

const bytes = (...values: number[]) => new Uint8Array(values);
const ftyp = (brand: string) =>
  bytes(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, ...Array.from(brand, (c) => c.charCodeAt(0)));

describe('sniffVideoMIMEType', () => {
  it('reads the container from the first bytes', () => {
    expect(sniffVideoMIMEType(bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f))).toBe('video/webm');
    expect(sniffVideoMIMEType(ftyp('isom'))).toBe('video/mp4');
    expect(sniffVideoMIMEType(ftyp('mp42'))).toBe('video/mp4');
    expect(sniffVideoMIMEType(ftyp('qt  '))).toBe('video/quicktime');
    expect(sniffVideoMIMEType(bytes(0x4f, 0x67, 0x67, 0x53, 0, 2))).toBe('video/ogg');
  });

  it('knows no type for an MPEG program stream, an AVI, an ASF or a short file', () => {
    expect(sniffVideoMIMEType(bytes(0, 0, 1, 0xba, 0x21, 0, 1, 0, 1, 0x80, 0x1b, 0x91))).toBeUndefined();
    expect(sniffVideoMIMEType(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20))).toBeUndefined();
    expect(
      sniffVideoMIMEType(bytes(0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0, 0xaa)),
    ).toBeUndefined();
    expect(sniffVideoMIMEType(bytes(0x1a, 0x45))).toBeUndefined();
    expect(sniffVideoMIMEType(bytes())).toBeUndefined();
  });
});

describe('guessVideoMIMEType', () => {
  it('names the type of the extension', () => {
    expect(guessVideoMIMEType('bga/MOVIE.MP4')).toBe('video/mp4');
    expect(guessVideoMIMEType('a.webm')).toBe('video/webm');
    expect(guessVideoMIMEType('a.ogv')).toBe('video/ogg');
    expect(guessVideoMIMEType('a.mov')).toBe('video/quicktime');
    for (const path of ['a.mpg', 'a.mpeg', 'a.m1v', 'a.M2V']) expect(guessVideoMIMEType(path)).toBe('video/mpeg');
    expect(guessVideoMIMEType('a.wmv')).toBe('video/mp4');
  });
});

describe('videoMIMETypeOf', () => {
  it('prefers what the bytes show over the path', async () => {
    const webm = new Blob([bytes(0x1a, 0x45, 0xdf, 0xa3, 1, 0, 0, 0, 0, 0, 0, 0x1f)]);
    expect(await videoMIMETypeOf('bga.mpg', webm)).toBe('video/webm');
    expect(await videoMIMETypeOf('bga.mpg', new Blob([ftyp('isom')]))).toBe('video/mp4');
  });

  it('falls back to the path', async () => {
    expect(await videoMIMETypeOf('bga.mpg', new Blob([bytes(0, 0, 1, 0xba)]))).toBe('video/mpeg');
    expect(await videoMIMETypeOf('bga.webm', new Blob([]))).toBe('video/webm');
  });
});
