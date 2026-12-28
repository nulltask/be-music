import { describe, expect, it, vi } from 'vite-plus/test';
import { Texture } from 'pixi.js';
import { DxaArchivedFile, loadLR2SkinFromSourceFiles, type LR2SkinFileEntry } from '@be-music/skin-lr2';
import { listUsedLR2FontSlots, loadSkinBitmapFonts } from './font-loader.ts';

const loadImage = vi.hoisted(() => vi.fn());
vi.mock('../../media/textures.ts', () => ({ loadTextureFromBytes: loadImage, attachBlobURLToTexture: vi.fn() }));

describe('LR2 bitmap font sheets', () => {
  it('loads PNG sheets through the image decoder rather than extensionless blob URLs', async () => {
    loadImage.mockResolvedValue(Texture.WHITE);
    const png = new Uint8Array([137, 80, 78, 71]);
    const font = new TextEncoder().encode('#S,84\n#T,0,font_0.png\n#R,82,0,0,0,42,82');
    const loaded = await loadSkinBitmapFonts(
      ['font/title/font.lr2font'],
      new Map([
        ['font/title/font.lr2font', font],
        ['font/title/font_0.png', png],
      ]),
      new Set([0]),
    );
    expect(loadImage).toHaveBeenCalledWith('font_0.png', png);
    expect(loaded.get(0)?.textures.get(0)).toBe(Texture.WHITE);
  });

  it('skips unused sheets without renumbering the remaining font slots', async () => {
    loadImage.mockClear().mockResolvedValue(Texture.WHITE);
    const font = new TextEncoder().encode('#S,84\n#T,0,font.png\n#R,82,0,0,0,42,82');
    const loaded = await loadSkinBitmapFonts(
      ['unused.lr2font', 'title.lr2font'],
      new Map([
        ['unused.lr2font', font],
        ['title.lr2font', font],
        ['font.png', new Uint8Array([1])],
      ]),
      new Set([1]),
    );
    expect(loadImage).toHaveBeenCalledOnce();
    expect([...loaded.keys()]).toEqual([1]);
  });

  it('reads the closest match of a sheet alone, whatever the case of its path', async () => {
    const font = new TextEncoder().encode('#S,84\n#T,0,font.png\n#R,82,0,0,0,42,82');
    const loadedSheet = async (sheets: readonly (readonly [string, Uint8Array | undefined])[]) => {
      loadImage.mockClear().mockResolvedValue(Texture.WHITE);
      const read: string[] = [];
      const files = new Map<string, LR2SkinFileEntry>([['Theme/title.lr2font', font]]);
      for (const [path, bytes] of sheets) {
        const file = Object.create(DxaArchivedFile.prototype) as DxaArchivedFile;
        vi.spyOn(file, 'read').mockImplementation(
          () => (read.push(path), bytes as Uint8Array<ArrayBuffer> | undefined),
        );
        files.set(path, file);
      }
      await loadSkinBitmapFonts(['Theme/title.lr2font'], files, new Set([0]));
      return { read, bytes: loadImage.mock.calls[0]?.[1] as Uint8Array | undefined };
    };
    const [far, near, exact] = [Uint8Array.of(1), Uint8Array.of(2), Uint8Array.of(3)];

    expect(
      await loadedSheet([
        ['LR2beta3/skins/Theme/font.png', far],
        ['LR2beta3/Theme/font.png', near],
        ['THEME/Font.png', exact],
      ]),
    ).toEqual({ read: ['THEME/Font.png'], bytes: exact });
    expect(
      await loadedSheet([
        ['LR2beta3/skins/Theme/font.png', far],
        ['LR2beta3/Theme/font.png', near],
      ]),
    ).toEqual({ read: ['LR2beta3/Theme/font.png'], bytes: near });
    // A damaged file gives no bytes, so the next match is taken.
    expect(
      await loadedSheet([
        ['LR2beta3/skins/Theme/font.png', far],
        ['LR2beta3/Theme/font.png', undefined],
      ]),
    ).toEqual({ read: ['LR2beta3/Theme/font.png', 'LR2beta3/skins/Theme/font.png'], bytes: far });
  });

  it('warns of the sheets with characters that are missing or cannot be decoded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    loadImage.mockClear().mockImplementation(async (path: string) => (path === 'ok.png' ? Texture.WHITE : undefined));
    const font = new TextEncoder().encode(
      ['#S,84', '#T,0,ok.png', '#T,1,gone.png', '#T,2,broken.png', '#T,3,unused.png']
        .concat([0, 1, 2].map((sheet) => `#R,${82 + sheet},${sheet},0,0,42,82`))
        .join('\n'),
    );
    const loaded = await loadSkinBitmapFonts(
      ['title.lr2font'],
      new Map([
        ['title.lr2font', font],
        ['ok.png', new Uint8Array([1])],
        ['broken.png', new Uint8Array()],
      ]),
      new Set([0]),
    );
    expect([...loaded.get(0)!.textures.keys()]).toEqual([0]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]!.join(' ')).toContain(
      'title.lr2font lacks sheets: broken.png (cannot be decoded), gone.png (not found)',
    );
    warn.mockRestore();
  });

  it('reads the characters of a font once, and its sheets for every screen', async () => {
    loadImage.mockReset().mockImplementation(async () => new Texture());
    const text = new TextEncoder().encode('#S,84\n#T,0,font.png\n#R,82,0,0,0,42,82') as Uint8Array<ArrayBuffer>;
    const file = Object.create(DxaArchivedFile.prototype) as DxaArchivedFile;
    const read = vi.spyOn(file, 'read').mockReturnValue(text);
    const files = new Map<string, LR2SkinFileEntry>([
      ['title.lr2font', file],
      ['font.png', new Uint8Array([1])],
    ]);
    const [first, second] = [
      await loadSkinBitmapFonts(['title.lr2font'], files, new Set([0])),
      await loadSkinBitmapFonts(['title.lr2font'], files, new Set([0])),
    ].map((fonts) => fonts.get(0)!);
    expect(read).toHaveBeenCalledOnce();
    expect(second!.font).toBe(first!.font);
    // Each screen frees its own sheets.
    expect(second!.textures.get(0)).not.toBe(first!.textures.get(0));
  });
});

describe('listUsedLR2FontSlots', () => {
  it('lists the fonts of the texts and of the titles on the bars', () => {
    const skin = loadLR2SkinFromSourceFiles(
      new Map([
        [
          'skin/a.lr2skin',
          new TextEncoder().encode(
            [
              '#INFORMATION,5,s,a',
              '#ENDOFHEADER',
              ...['a', 'b', 'c', 'd'].map((name) => `#LR2FONT,${name}.lr2font`),
              '#SRC_TEXT,0,0,10,0,0,0',
              '#DST_TEXT,0,0,0,0,10,10,0,255,255,255,255,0,0,0,0,0,0,0,0,0',
              '#SRC_BAR_TITLE,1,3,0,0',
              '#DST_BAR_TITLE,1,0,0,0,10,10,0,255,255,255,255,0,0,0,0,0,0,0,0,0',
            ].join('\n'),
          ),
        ],
      ]),
      { kind: 'select' },
    )!;
    expect(skin.lr2FontPaths).toHaveLength(4);
    expect(listUsedLR2FontSlots(skin)).toEqual(new Set([0, 3]));
  });
});
