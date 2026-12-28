import { afterEach, expect, it, vi } from 'vite-plus/test';
import { Cache, Texture } from 'pixi.js';
import { loadTextureFromBytes } from '../../media/textures.ts';
import type { BeatorajaBitmapFont, BeatorajaFallbackBitmapFont } from './bitmap-font.ts';
import { loadBeatorajaFonts } from './fonts.ts';

const { constructFont } = vi.hoisted(() => ({ constructFont: vi.fn() }));
vi.mock('../../media/textures.ts', () => ({ loadTextureFromBytes: vi.fn() }));
vi.mock('pixi.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pixi.js')>();
  return {
    ...actual,
    BitmapFont: class {
      constructor(options: unknown) {
        constructFont(options);
      }
      destroy() {}
    },
  };
});
afterEach(() => vi.clearAllMocks());

it('decodes TGA and PNG bitmap font pages through the shared image loader in page order', async () => {
  const first = new Texture();
  const second = new Texture();
  vi.mocked(loadTextureFromBytes).mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  const tga = new Uint8Array([1]);
  const png = new Uint8Array([2]);
  const cache = await loadBeatorajaFonts({
    entryPath: 'skin/play.json',
    fonts: [{ id: 0, path: 'font/font.fnt' }],
    files: new Map([
      [
        'skin/font/font.fnt',
        new TextEncoder().encode(`info face="Test" size=16
common lineHeight=16 base=12 scaleW=16 scaleH=16 pages=2 packed=0
page id=0 file="font_00.tga"
page id=1 file="font_01.png"
chars count=2
char id=65 x=0 y=0 width=8 height=8 xoffset=0 yoffset=0 xadvance=8 page=0 chnl=15
char id=66 x=0 y=0 width=8 height=8 xoffset=0 yoffset=0 xadvance=8 page=1 chnl=15`),
      ],
      ['skin/font/font_00.tga', tga],
      ['skin/font/font_01.png', png],
    ]),
  });
  expect(loadTextureFromBytes).toHaveBeenNthCalledWith(1, 'skin/font/font_00.tga', tga);
  expect(loadTextureFromBytes).toHaveBeenNthCalledWith(2, 'skin/font/font_01.png', png);
  expect(constructFont).toHaveBeenCalledWith(expect.objectContaining({ textures: [first, second] }));
  expect(cache.kind(0)).toBe('bitmap');
  cache.dispose();
});

const FNT = `info face="Test" size=16
common lineHeight=16 base=12 scaleW=16 scaleH=16 pages=1 packed=0
page id=0 file="page.png"
char id=65 x=0 y=0 width=8 height=8 xoffset=0 yoffset=0 xadvance=8 page=0 chnl=15`;

it('loads the pages of a fallback only when a letter on them is needed', async () => {
  const page = new Texture();
  vi.mocked(loadTextureFromBytes).mockResolvedValue(page);
  const fnt = new TextEncoder().encode(FNT);
  const fallback = [
    { path: 'other/other.fnt', type: 1 as const },
    { path: 'missing.fnt', type: 0 as const },
  ];
  const cache = await loadBeatorajaFonts({
    entryPath: 'skin/play.json',
    fonts: [{ id: 0, path: 'font/font.fnt', type: 1, fallback }],
    files: new Map([
      ['skin/font/font.fnt', fnt],
      ['skin/font/page.png', new Uint8Array([1])],
      ['skin/other/other.fnt', fnt],
      ['skin/other/page.png', new Uint8Array([2])],
    ]),
  });
  expect(loadTextureFromBytes).toHaveBeenCalledTimes(1);
  expect(cache.kind(0)).toBe('bitmap');
  const font = Cache.get<BeatorajaBitmapFont>(`${cache.family(0)}-bitmap`);
  expect(font.type).toBe(1);
  const { fallbacks } = font as unknown as { fallbacks: readonly BeatorajaFallbackBitmapFont[] };
  expect(fallbacks).toMatchObject([{ type: 1, data: { chars: { A: { id: 65 } } } }]);
  await expect(fallbacks[0]!.loadPage(0)).resolves.toBe(page);
  expect(loadTextureFromBytes).toHaveBeenLastCalledWith('skin/other/page.png', new Uint8Array([2]));
  await expect(fallbacks[0]!.loadPage(5)).resolves.toBeUndefined();
  cache.dispose();
});

it('reads the characters of a font once, and loads its pages for each screen', async () => {
  vi.mocked(loadTextureFromBytes).mockImplementation(() => Promise.resolve(new Texture()));
  const fnt = new TextEncoder().encode(FNT);
  const load = () =>
    loadBeatorajaFonts({
      entryPath: 'skin/play.json',
      fonts: [{ id: 0, path: 'font/font.fnt' }],
      files: new Map([
        ['skin/font/font.fnt', fnt],
        ['skin/font/page.png', new Uint8Array([1])],
      ]),
    });
  (await load()).dispose();
  // Nothing could read this again.
  fnt.fill(0);
  const cache = await load();
  expect(cache.kind(0)).toBe('bitmap');
  expect(loadTextureFromBytes).toHaveBeenCalledTimes(2);
  const [[first], [second]] = constructFont.mock.calls as [[{ data: unknown }], [{ data: unknown }]];
  expect(second.data).toEqual(first.data);
  cache.dispose();
});
