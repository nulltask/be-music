import { parseBMS } from '@be-music/chart-parser/core';
import { describe, expect, test } from 'vite-plus/test';
import type { BrowserAssetEntry } from '../collection/types.ts';
import { resolvePlayBGAOverflow, resolveSongFolderOldestFileTime } from './bga-overflow.ts';

const dated = (time: number) => new File([new Uint8Array(1)], 'x', { lastModified: time });

describe('resolveSongFolderOldestFileTime', () => {
  test('takes the oldest dated file directly in the chart folder', () => {
    const files = new Map<string, BrowserAssetEntry>([
      ['Song/a.bms', dated(Date.UTC(2009, 0, 1))],
      ['song/B.WAV', dated(Date.UTC(2005, 0, 1))],
      ['Song/sub/c.bmp', dated(Date.UTC(2001, 0, 1))],
      ['Other/d.bms', dated(Date.UTC(2000, 0, 1))],
      ['Song/e.bmp', new Uint8Array(1)],
    ]);
    expect(resolveSongFolderOldestFileTime(files, 'Song\\a.bms')).toBe(Date.UTC(2005, 0, 1));
  });

  test('is undefined when no file in the folder has a date', () => {
    const files = new Map<string, BrowserAssetEntry>([['Song/a.bms', new Uint8Array(1)]]);
    expect(resolveSongFolderOldestFileTime(files, 'Song/a.bms')).toBeUndefined();
  });
});

describe('resolvePlayBGAOverflow', () => {
  const chart = parseBMS(['#BMP01 a.bmp', '#BMP02 b.bmp'].join('\n'));
  const base = { source: { width: 256, height: 256 } };
  const large = { source: { width: 512, height: 512 } };
  const files = new Map<string, BrowserAssetEntry>([['Song/a.bms', dated(Date.UTC(2008, 0, 1))]]);

  test('guesses from the loaded image sizes and the folder date', () => {
    expect(resolvePlayBGAOverflow({ chart, chartPath: 'Song/a.bms', files, textures: [base, large] })).toEqual({
      up: false,
      baseWidth: 256,
      baseHeight: 256,
    });
    expect(resolvePlayBGAOverflow({ chart, chartPath: 'Song/a.bms', files, textures: [base, base] })).toBeUndefined();
    expect(
      resolvePlayBGAOverflow({ chart, chartPath: 'Song/a.bms', files: new Map(), textures: [base, large] }),
    ).toBeUndefined();
  });

  test('follows the declaration', () => {
    const declared = parseBMS(['#BGAOVERFLOW 0', '#BMP01 a.bmp'].join('\n'));
    expect(
      resolvePlayBGAOverflow({ chart: declared, chartPath: 'Song/a.bms', files, textures: [base, large] }),
    ).toBeUndefined();
  });
});
