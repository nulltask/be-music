import { describe, expect, it } from 'vite-plus/test';
import { decodeTGAPixels, type TGADecodeOptions } from './tga.ts';

const TOP_LEFT = 0x20;
const TOP_RIGHT = 0x30;
const BOTTOM_LEFT = 0;
const BOTTOM_RIGHT = 0x10;
const ALPHA_BITS = 8;

interface TGASource {
  readonly type?: number;
  readonly width: number;
  readonly height?: number;
  readonly depth?: number;
  readonly descriptor?: number;
  readonly body: readonly number[];
}

const tga = ({ type = 2, width, height = 1, depth = 24, descriptor = TOP_LEFT, body }: TGASource) =>
  Uint8Array.from([0, 0, type, 0, 0, 0, 0, 0, 0, 0, 0, 0, width, 0, height, 0, depth, descriptor, ...body]);

const pixels = (source: TGASource, options?: TGADecodeOptions) => {
  const image = decodeTGAPixels(tga(source), options);
  return image && [...image.data];
};

/** A grayscale picture's values, in the order it is shown in. */
const values = (source: TGASource) => pixels({ type: 3, depth: 8, ...source })?.filter((_, index) => index % 4 === 0);

describe('decodeTGAPixels', () => {
  it('turns stored BGR and BGRA into RGBA', () => {
    expect(pixels({ width: 2, body: [1, 2, 3, 4, 5, 6] })).toEqual([3, 2, 1, 255, 6, 5, 4, 255]);
    expect(pixels({ width: 1, depth: 32, body: [1, 2, 3, 4] })).toEqual([3, 2, 1, 4]);
  });

  it('starts from the corner the descriptor names', () => {
    const picture = { width: 2, height: 3, body: [1, 2, 3, 4, 5, 6] };
    expect(values({ ...picture, descriptor: TOP_LEFT })).toEqual([1, 2, 3, 4, 5, 6]);
    expect(values({ ...picture, descriptor: TOP_RIGHT })).toEqual([2, 1, 4, 3, 6, 5]);
    expect(values({ ...picture, descriptor: BOTTOM_LEFT })).toEqual([5, 6, 3, 4, 1, 2]);
    expect(values({ ...picture, descriptor: BOTTOM_RIGHT })).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it('carries an RLE packet over the end of a row', () => {
    const picture = { type: 11, width: 2, height: 2, body: [0x82, 7, 0x00, 9] };
    expect(values(picture)).toEqual([7, 7, 7, 9]);
    expect(values({ ...picture, descriptor: BOTTOM_LEFT })).toEqual([7, 9, 7, 7]);
  });

  it('makes the transparent colour and pure black transparent when asked to', () => {
    const picture = { width: 3, body: [1, 2, 3, 0, 0, 0, 9, 9, 9] };
    const alpha = (options: TGADecodeOptions) => pixels(picture, options)!.filter((_, index) => index % 4 === 3);
    expect(alpha({})).toEqual([255, 255, 255]);
    expect(alpha({ transparentColor: { r: 3, g: 2, b: 1 } })).toEqual([0, 255, 255]);
    expect(alpha({ keyOutBlack: true })).toEqual([255, 0, 255]);
  });

  it('takes alpha the descriptor does not declare as opaque only when asked to', () => {
    const picture = { width: 1, depth: 32, body: [1, 2, 3, 4] };
    const alpha = (descriptor: number, options?: TGADecodeOptions) => pixels({ ...picture, descriptor }, options)![3];
    expect(alpha(TOP_LEFT)).toBe(4);
    expect(alpha(TOP_LEFT, { ignoreUndeclaredAlpha: true })).toBe(255);
    expect(alpha(TOP_LEFT | ALPHA_BITS, { ignoreUndeclaredAlpha: true })).toBe(4);
  });

  it('rejects a file cut within its pixels, and keeps the packets of one cut between them', () => {
    expect(pixels({ width: 2, body: [1, 2, 3, 4] })).toBeUndefined();
    expect(values({ type: 11, width: 4, body: [0x81, 7, 0x01, 1] })).toBeUndefined();
    expect(values({ type: 11, width: 4, body: [0x81, 7] })).toEqual([7, 7, 0, 0]);
  });

  it('rejects a packet longer than the picture and the variants it has no decoder for', () => {
    expect(values({ type: 11, width: 1, body: [0x81, 7] })).toBeUndefined();
    expect(pixels({ width: 1, depth: 16, body: [1, 2] })).toBeUndefined();
    expect(pixels({ type: 1, width: 1, depth: 8, body: [1] })).toBeUndefined();
    expect(decodeTGAPixels(new Uint8Array(17))).toBeUndefined();
  });
});
