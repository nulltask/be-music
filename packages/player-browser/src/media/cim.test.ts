import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vite-plus/test';
import { decodeCIM } from './cim.ts';

function cim(width: number, height: number, format: number, pixels: number[]): Uint8Array {
  const data = new Uint8Array(12 + pixels.length);
  const view = new DataView(data.buffer);
  view.setInt32(0, width);
  view.setInt32(4, height);
  view.setInt32(8, format);
  data.set(pixels, 12);
  return new Uint8Array(deflateSync(data));
}

const rgbaOf = async (bytes: Uint8Array): Promise<number[] | undefined> => {
  const image = await decodeCIM(bytes);
  return image && [...image.rgba];
};

describe('decodeCIM', () => {
  it('reads the size and the rows of an RGBA picture', async () => {
    const pixels = [1, 2, 3, 4, 5, 6, 7, 8];
    const image = await decodeCIM(cim(1, 2, 4, pixels));
    expect(image).toMatchObject({ width: 1, height: 2 });
    expect([...image!.rgba]).toEqual(pixels);
  });

  it('expands the other pixel formats to RGBA', async () => {
    expect(await rgbaOf(cim(1, 1, 1, [90]))).toEqual([255, 255, 255, 90]);
    expect(await rgbaOf(cim(1, 1, 2, [80, 90]))).toEqual([80, 80, 80, 90]);
    expect(await rgbaOf(cim(1, 1, 3, [10, 20, 30]))).toEqual([10, 20, 30, 255]);
    expect(await rgbaOf(cim(2, 1, 5, [0x00, 0xf8, 0x1f, 0x00]))).toEqual([255, 0, 0, 255, 0, 0, 255, 255]);
    expect(await rgbaOf(cim(1, 1, 6, [0x4f, 0xa0]))).toEqual([170, 0, 68, 255]);
  });

  it('refuses a broken file', async () => {
    expect(await decodeCIM(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(await decodeCIM(cim(4, 4, 4, [0, 0, 0, 0]))).toBeUndefined();
    expect(await decodeCIM(cim(1, 1, 9, [0, 0, 0, 0]))).toBeUndefined();
    expect(await decodeCIM(cim(-1, 1, 4, []))).toBeUndefined();
  });
});
