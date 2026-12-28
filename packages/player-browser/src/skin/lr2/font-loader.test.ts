import { describe, expect, it, vi } from 'vite-plus/test';
import { Texture } from 'pixi.js';
import { DxaArchivedFile, type LR2SkinFileEntry } from '@be-music/skin-lr2';
import { loadSkinBitmapFonts } from './font-loader.ts';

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
      await loadSkinBitmapFonts(['Theme/title.lr2font'], files);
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
});
