import { describe, expect, it } from 'vite-plus/test';
import { decodeTGA, isTGAImage } from './tga.ts';

const TOP_LEFT = 0x20;

interface TGASource {
  readonly type: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly descriptor?: number;
  readonly body: readonly number[];
}

const tga = ({ type, width, height, depth, descriptor = TOP_LEFT, body }: TGASource) =>
  Uint8Array.from([0, 0, type, 0, 0, 0, 0, 0, 0, 0, 0, 0, width, 0, height, 0, depth, descriptor, ...body]);

const pixels = (source: TGASource) => {
  const image = decodeTGA(tga(source));
  return image && [...image.data];
};

describe('decodeTGA', () => {
  it('turns stored BGRA into RGBA', () => {
    const body = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(pixels({ type: 2, width: 2, height: 1, depth: 32, body })).toEqual([3, 2, 1, 4, 7, 6, 5, 8]);
  });

  it('gives a 24-bit picture an opaque alpha', () => {
    const body = [1, 2, 3, 4, 5, 6];
    expect(pixels({ type: 2, width: 2, height: 1, depth: 24, body })).toEqual([3, 2, 1, 255, 6, 5, 4, 255]);
  });

  it('decodes pixels that start anywhere in a larger buffer', () => {
    const bytes = tga({ type: 2, width: 1, height: 1, depth: 32, body: [1, 2, 3, 4] });
    const shifted = new Uint8Array(bytes.length + 1);
    shifted.set(bytes, 1);
    expect([...decodeTGA(shifted.subarray(1))!.data]).toEqual([3, 2, 1, 4]);
  });

  it('turns a picture stored from the bottom up', () => {
    const body = [1, 1, 1, 2, 2, 2, 3, 3, 3];
    expect(pixels({ type: 2, width: 1, height: 3, depth: 24, descriptor: 0, body })).toEqual([
      3, 3, 3, 255, 2, 2, 2, 255, 1, 1, 1, 255,
    ]);
  });

  it('repeats a run of an RLE picture and copies its raw packets', () => {
    const body = [0x81, 1, 2, 3, 0x01, 4, 5, 6, 7, 8, 9];
    expect(pixels({ type: 10, width: 4, height: 1, depth: 24, body })).toEqual([
      3, 2, 1, 255, 3, 2, 1, 255, 6, 5, 4, 255, 9, 8, 7, 255,
    ]);
  });

  it('ends a run at the last pixel', () => {
    expect(pixels({ type: 10, width: 2, height: 1, depth: 32, body: [0xff, 1, 2, 3, 4] })).toEqual([
      3, 2, 1, 4, 3, 2, 1, 4,
    ]);
  });

  it('spreads a grayscale value over the channels', () => {
    expect(pixels({ type: 3, width: 2, height: 1, depth: 8, body: [7, 9] })).toEqual([7, 7, 7, 255, 9, 9, 9, 255]);
  });

  it('reads the missing end of an uncompressed picture as black, and rejects a cut RLE one', () => {
    expect(pixels({ type: 2, width: 2, height: 1, depth: 24, body: [1, 2, 3] })).toEqual([3, 2, 1, 255, 0, 0, 0, 255]);
    expect(pixels({ type: 10, width: 2, height: 1, depth: 24, body: [0x81, 1] })).toBeUndefined();
  });

  it('rejects a colour-mapped picture', () => {
    const bytes = tga({ type: 1, width: 1, height: 1, depth: 8, body: [0] });
    bytes[1] = 1;
    expect(decodeTGA(bytes)).toBeUndefined();
  });
});

describe('isTGAImage', () => {
  it('tells a TGA by its footer or its header', () => {
    const plain = tga({ type: 2, width: 1, height: 1, depth: 24, body: [1, 2, 3] });
    expect(isTGAImage(plain)).toBe(true);
    expect(
      isTGAImage(Uint8Array.from([...new Uint8Array(20), ...new TextEncoder().encode('TRUEVISION-XFILE.\0')])),
    ).toBe(true);
    expect(isTGAImage(new Uint8Array(32))).toBe(false);
  });
});
