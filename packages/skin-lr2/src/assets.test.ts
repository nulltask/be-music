import { describe, expect, it } from 'vite-plus/test';
import type { LR2SkinFileEntry } from './file-lookup.ts';
import {
  listLR2PatternFiles,
  searchOnce,
  normalizeLR2Path,
  readLR2HelpFile,
  resolveLR2AssetBytes,
  resolveLR2IncludePath,
  wildcardToRegExp,
} from './assets.ts';
import type { LR2Skin } from './skin.ts';

const BYTES_A = new Uint8Array([1, 2, 3]);
const BYTES_B = new Uint8Array([4, 5, 6]);

function skinWithFiles(files: ReadonlyMap<string, LR2SkinFileEntry>): LR2Skin {
  return { files } as LR2Skin;
}

describe('resolveLR2IncludePath', () => {
  it('resolves includes relative to the current skin directory case-insensitively', () => {
    const files = new Map<string, LR2SkinFileEntry>([['LR2files/Theme/LR2/Select/Parts.CSV', BYTES_A]]);

    expect(resolveLR2IncludePath(files, 'LR2files/Theme/LR2/Select', 'parts.csv')).toBe(
      'LR2files/Theme/LR2/Select/Parts.CSV',
    );
  });

  it('falls back through grandparent / parent suffixes before basename-only matching', () => {
    const files = new Map<string, LR2SkinFileEntry>([
      ['Other/Theme/Result/result_normal.csv', BYTES_A],
      ['Fallback/result_normal.csv', BYTES_B],
    ]);

    expect(resolveLR2IncludePath(files, 'missing', 'Theme/Result/result_normal.csv')).toBe(
      'Other/Theme/Result/result_normal.csv',
    );
  });
});

describe('readLR2HelpFile', () => {
  const files = new Map<string, LR2SkinFileEntry>([
    ['theme/select/help/GENERAL.txt', BYTES_A],
    ['theme/readme.txt', BYTES_B],
  ]);
  const helpFiles = ['LR2files\\Theme\\stock\\select\\help\\general.txt', 'LR2files\\Help\\readme.txt'];

  it('finds a text by its folder and name, whatever lies above them', () => {
    expect(readLR2HelpFile({ files, helpFiles }, 0)).toEqual({ name: 'GENERAL.txt', bytes: BYTES_A });
  });

  it('takes no text of the same name from another folder, and none the skin does not name', () => {
    expect(readLR2HelpFile({ files, helpFiles }, 1)).toBeUndefined();
    expect(readLR2HelpFile({ files, helpFiles }, 2)).toBeUndefined();
  });
});

describe('resolveLR2AssetBytes', () => {
  it('returns already-loaded bytes via case-insensitive exact matching', () => {
    const skin = skinWithFiles(new Map([['LR2files/Theme/Parts.TGA', BYTES_A]]));

    expect(resolveLR2AssetBytes(skin, 'lr2files/theme/parts.tga')).toBe(BYTES_A);
  });

  it('matches wildcard asset declarations against the basename', () => {
    const skin = skinWithFiles(new Map([['LR2files/Theme/custom/blue-frame.png', BYTES_B]]));

    expect(resolveLR2AssetBytes(skin, 'custom/blue-*.png')).toBe(BYTES_B);
  });

  it("takes a wildcard's file from the path's folders before any other", () => {
    const skin = skinWithFiles(
      new Map([
        ['Other/blue-1.png', BYTES_A],
        ['Deep/LR2files/Theme/Play/blue-3.png', BYTES_A],
        ['LR2files/THEME/Play/blue-2.png', BYTES_B],
      ]),
    );

    expect(resolveLR2AssetBytes(skin, 'LR2files\\Theme\\Play\\blue-*.png')).toBe(BYTES_B);
    // The folder's name alone is enough; without it, the first file whose name fits.
    expect(resolveLR2AssetBytes(skin, 'Missing/Play/blue-*.png')).toBe(BYTES_B);
    expect(resolveLR2AssetBytes(skin, 'Missing/blue-*.png')).toBe(BYTES_A);
    expect(resolveLR2AssetBytes(skin, 'Missing/red-*.png')).toBeUndefined();
  });

  it('lets the * of a wildcard reach into the folders below, and a folder have one too', () => {
    const skin = skinWithFiles(
      new Map([
        ['Theme/frame.png', BYTES_A],
        ['Theme/Play/custom/frame.png', BYTES_B],
      ]),
    );

    expect(resolveLR2AssetBytes(skin, 'Play/*.png')).toBe(BYTES_B);
    expect(resolveLR2AssetBytes(skin, 'P*/f*.png')).toBe(BYTES_B);
  });

  it('does not return lazy file entries from the synchronous resolver', () => {
    const file = new File([BYTES_A], 'parts.tga');
    const skin = skinWithFiles(new Map([['parts.tga', file]]));

    expect(resolveLR2AssetBytes(skin, 'parts.tga')).toBeUndefined();
  });
});

describe('LR2 asset path helpers', () => {
  it('normalizes LR2 backslash paths and leading dot prefixes', () => {
    expect(normalizeLR2Path(String.raw`.\Result\parts.tga`)).toBe('Result/parts.tga');
    expect(normalizeLR2Path(String.raw`.\Play\beam\*.png""`)).toBe('Play/beam/*.png');
  });

  it('converts wildcard patterns into case-insensitive full-match regexps', () => {
    const regexp = wildcardToRegExp('parts_*.tga');
    expect(regexp.test('PARTS_CLEAR.tga')).toBe(true);
    expect(regexp.test('xparts_clear.tga')).toBe(false);
  });
});

describe('searchOnce', () => {
  it('searches a file map once for each key, one that finds nothing too', () => {
    const files = new Map([['a.png', new Uint8Array(1)]]);
    let searches = 0;
    const find = (map: ReadonlyMap<string, unknown>, key: string) =>
      searchOnce(map, key, () => {
        searches += 1;
        return map.has(key) ? key : undefined;
      });
    expect([find(files, 'a.png'), find(files, 'a.png'), find(files, 'b.png'), find(files, 'b.png')]).toEqual([
      'a.png',
      'a.png',
      undefined,
      undefined,
    ]);
    expect(searches).toBe(2);
    expect(find(new Map([['b.png', 1]]), 'b.png')).toBe('b.png');
  });
});

describe('listLR2PatternFiles', () => {
  const files = new Map(
    [
      'skin/play/note/a.png',
      'skin/play/note/B.png',
      'skin/play/note/dp/a.png',
      'skin/play/note/readme.txt',
      'skin/play/a.png',
    ].map((path) => [path, BYTES_A]),
  );

  it("lists the files of the pattern's own folder in name order, with what the * stands for", () => {
    expect(listLR2PatternFiles(files, 'LR2files\\Theme\\skin\\play\\note\\*.png')).toEqual([
      { path: 'skin/play/note/a.png', value: 'a' },
      { path: 'skin/play/note/B.png', value: 'B' },
    ]);
    expect(listLR2PatternFiles(files, 'note/dp/*.png').map((file) => file.path)).toEqual(['skin/play/note/dp/a.png']);
  });

  it('leaves text files out, and looks in no other folder', () => {
    expect(listLR2PatternFiles(files, 'play/note/*.txt')).toEqual([]);
    expect(listLR2PatternFiles(files, 'play/judge/*.png')).toEqual([]);
  });
});
