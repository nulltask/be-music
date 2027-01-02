import { encode as encodePNG } from 'fast-png';
import { expect, test, vi } from 'vite-plus/test';
import { linkCardSVG, type CardArt, type LinkCard } from './card.ts';
import { drawLinkCard, loadFontPack } from './node.ts';
import { cardPicture, decodeBMP, pictureHeader, type Pixels } from './pictures.ts';

const CARD: LinkCard = { service: 'Registry', kind: 'Track', title: 'Air', subtitle: 'Ann' };
const noWebP = async (): Promise<Pixels> => Promise.reject(new Error('not a WebP'));
const fonts = await loadFontPack();

/** A 1 x 1 red lossy WebP. */
const WEBP = Uint8Array.from(atob('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAgA0JaQAA3AA/vuUAAA='), (character) =>
  character.charCodeAt(0),
);

function png(width: number, height: number, [red, green, blue]: number[]): Uint8Array {
  const data = Uint8Array.from({ length: width * height * 4 }, (_, i) => [red!, green!, blue!, 255][i % 4]!);
  return encodePNG({ width, height, data, channels: 4 });
}

/** An uncompressed BMP; `rows` are its stored bytes from the top, padded to four. */
function bmp(width: number, height: number, depth: number, rows: number[][], palette: number[] = []): Uint8Array {
  const pixelsAt = 54 + palette.length;
  const stride = Math.ceil((width * depth) / 32) * 4;
  const bytes = new Uint8Array(pixelsAt + stride * Math.abs(height));
  const view = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d]);
  view.setUint32(10, pixelsAt, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(28, depth, true);
  bytes.set(palette, 54);
  const stored = height < 0 ? rows : [...rows].reverse();
  stored.forEach((row, index) => bytes.set(row, pixelsAt + stride * index));
  return bytes;
}

test('the header gives the format and size of every kind of picture', () => {
  expect(pictureHeader(png(3, 2, [0, 0, 0]))).toEqual({ type: 'png', width: 3, height: 2 });
  expect(pictureHeader(bmp(4, -2, 24, [[], []]))).toEqual({ type: 'bmp', width: 4, height: 2 });
  expect(pictureHeader(WEBP)).toEqual({ type: 'webp', width: 1, height: 1 });
  // APP0, then a progressive frame of 640 x 480.
  const jpeg = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 17, 8, 1, 0xe0, 2, 0x80, 3];
  expect(pictureHeader(Uint8Array.from([...jpeg, ...Array<number>(20).fill(0)]))).toEqual({
    type: 'jpeg',
    width: 640,
    height: 480,
  });
  expect(pictureHeader(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))?.type).toBe('svg');
  expect(pictureHeader(new TextEncoder().encode('just some text that is no picture'))).toBeUndefined();
  expect(pictureHeader(new Uint8Array(4))).toBeUndefined();
});

test('a BMP is decoded from its palette or its colours, whichever way its rows run', () => {
  const red = [255, 0, 0, 255];
  const blue = [0, 0, 255, 255];
  const palette = [0, 0, 255, 0, 255, 0, 0, 0];
  const expected = [...red, ...blue, ...blue, ...red];
  expect([
    ...decodeBMP(
      bmp(
        2,
        2,
        8,
        [
          [0, 1],
          [1, 0],
        ],
        palette,
      ),
    ).data,
  ]).toEqual(expected);
  expect([
    ...decodeBMP(
      bmp(
        2,
        -2,
        8,
        [
          [0, 1],
          [1, 0],
        ],
        palette,
      ),
    ).data,
  ]).toEqual(expected);
  expect([...decodeBMP(bmp(2, 2, 4, [[0x01], [0x10]], palette)).data]).toEqual(expected);
  expect([...decodeBMP(bmp(2, 2, 1, [[0x40], [0x80]], palette)).data]).toEqual(expected);
  const rows = [
    [0, 0, 255, 255, 0, 0],
    [255, 0, 0, 0, 0, 255],
  ];
  expect([...decodeBMP(bmp(2, 2, 24, rows)).data]).toEqual(expected);
  expect(() => decodeBMP(bmp(2, 2, 8, [[], []]).subarray(0, 56))).toThrow('Truncated');
});

test('a file a card cannot show is left out', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await cardPicture(undefined, noWebP)).toBeUndefined();
  expect(await cardPicture(new TextEncoder().encode('just some text that is no picture'), noWebP)).toBeUndefined();
  expect(await cardPicture(WEBP, noWebP)).toBeUndefined();
  expect(warn).toHaveBeenCalledOnce();
  // A header that claims more than a Worker holds is not decoded.
  const oversized = bmp(1, 1, 24, [[]]);
  new DataView(oversized.buffer).setInt32(18, 100_000, true);
  new DataView(oversized.buffer).setInt32(22, 100_000, true);
  expect(await cardPicture(oversized, noWebP)).toBeUndefined();
  warn.mockRestore();
});

test('a far larger picture is shrunk before it is encoded', async () => {
  const large = async (): Promise<Pixels> => ({
    width: 2000,
    height: 1000,
    data: new Uint8Array(2000 * 1000 * 4).fill(255),
  });
  const picture = await cardPicture(WEBP, large);
  const file = Uint8Array.from(atob(picture!.href.split(',')[1]!), (character) => character.charCodeAt(0));
  expect(pictureHeader(file)).toEqual({ type: 'png', width: 1000, height: 500 });
});

test.each<[string, CardArt]>([
  ['a stage file and a banner', { stageFile: size(640, 480), banner: size(300, 80) }],
  ['a tall stage file', { stageFile: size(100, 900) }],
  ['a wide banner', { banner: size(1000, 50) }],
  ['an avatar', { avatar: size(256, 256) }],
  ['an icon', { icon: size(256, 256) }],
])('%s keeps clear of the text, the margins and the judge line', (_name, art) => {
  const long = 'A Long Title 響きの彼方へ '.repeat(6);
  const svg = linkCardSVG(
    {
      ...CARD,
      title: long,
      subtitle: long,
      facts: Array.from({ length: 6 }, () => ({ label: 'Genre', value: 'TRANCE' })),
    },
    fonts,
    art,
  );
  const images = [...svg.matchAll(/<image x="([\d.]+)" y="([\d.]+)" width="(\d+)" height="(\d+)"/g)].map((match) => {
    const [x, y, width, height] = match.slice(1).map(Number) as [number, number, number, number];
    return { left: x, top: y, right: x + width, bottom: y + height };
  });
  expect(images).toHaveLength(Object.keys(art).length);
  const texts = [...svg.matchAll(/<text x="(\d+)" y="(\d+)" font-size="(\d+)"([^>]*)>(.*?)<\/text>/g)]
    .filter(([, , , , attributes]) => !attributes!.includes('"end"'))
    .map(([, x, y, fontSize, attributes, body]) => {
      const width = fonts.measure(body!.replace(/<[^>]+>/g, ''), Number(fontSize));
      const left = Number(x) - (attributes!.includes('"middle"') ? width / 2 : 0);
      const baseline = Number(y);
      return { left, right: left + width, top: baseline - Number(fontSize) * 0.75, bottom: baseline };
    });
  for (const image of images) {
    expect(image.right).toBeLessThanOrEqual(1128);
    expect(image.top).toBeGreaterThanOrEqual(36);
    expect(image.bottom).toBeLessThanOrEqual(500);
    for (const text of texts) {
      const apart =
        text.right <= image.left || text.left >= image.right || text.bottom <= image.top || text.top >= image.bottom;
      expect(apart, JSON.stringify({ text, image })).toBe(true);
    }
  }
});

function size(width: number, height: number) {
  return { href: 'data:,', width, height };
}

test('pictures of every format are drawn', async () => {
  const plain = Buffer.from(await drawLinkCard(CARD)).toString('base64');
  const files = [
    png(4, 3, [255, 0, 0]),
    bmp(1, 1, 24, [[0, 255, 0]]),
    WEBP,
    new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>',
    ),
  ];
  const drawn = await Promise.all(
    files.map(async (stageFile) => Buffer.from(await drawLinkCard(CARD, { stageFile })).toString('base64')),
  );
  expect(new Set([plain, ...drawn]).size).toBe(files.length + 1);
});
