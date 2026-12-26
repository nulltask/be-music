import { loadLR2SkinFromSourceFiles, readLR2SkinWithConfig, type LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, it } from 'vite-plus/test';
import {
  describeLR2SkinOptions,
  hasLR2SkinOptions,
  listLR2SkinScreens,
  lr2PlaySkinTitle,
  readLR2SkinOptions,
} from './lr2-skin-options.ts';

function load(path: string, rows: string[], kind: 'play' | 'select' = 'play'): LR2Skin {
  const files = { [path]: rows.join('\n'), 'theme/bomb/gold.png': '', 'theme/bomb/red.png': '' };
  return loadLR2SkinFromSourceFiles(
    new Map(Object.entries(files).map(([file, text]) => [file, new TextEncoder().encode(text)])),
    { kind },
  )!;
}

const ROWS = [
  '#INFORMATION,0,title,maker',
  '#CUSTOMOPTION,SIDE,900,LEFT,RIGHT',
  '#CUSTOMOPTION,SIDE,910,A,B',
  '#CUSTOMFILE,BOMB,LR2files\\Theme\\theme\\bomb\\*.png,gold',
  '#CUSTOMFILE,MISSING,LR2files\\Theme\\theme\\none\\*.png,gold',
];
const skin = (): LR2Skin => ({
  ...load('theme/play.lr2skin', ROWS),
  customOffsets: [{ id: 40, name: 'BGA', axes: ['x', 'a'] }],
});

describe('describeLR2SkinOptions', () => {
  it('lists the options, the files with RANDOM last, and the offsets the skin names', () => {
    const { header, config, fileCandidates } = describeLR2SkinOptions(skin());
    expect(header.property).toEqual([
      {
        name: 'SIDE',
        item: [
          { name: 'LEFT', op: 900 },
          { name: 'RIGHT', op: 901 },
        ],
      },
    ]);
    expect(header.filepath).toEqual([{ name: 'BOMB', path: '' }]);
    expect(fileCandidates.get('BOMB')).toEqual(['gold', 'red', 'RANDOM']);
    expect(header.offset).toEqual([{ id: 40, name: 'BGA', x: true, y: false, w: false, h: false, r: false, a: true }]);
    expect(config.file).toEqual({ BOMB: '' });
    expect(config.customOffset).toEqual({ BGA: { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 } });
  });

  it('shows the player’s picks', () => {
    const picked = readLR2SkinWithConfig(load('theme/play.lr2skin', ROWS), {
      options: { SIDE: 901 },
      files: { BOMB: 'RANDOM' },
    });
    const { config } = describeLR2SkinOptions(picked);
    expect(config.option?.['SIDE']).toBe(901);
    expect(config.file).toEqual({ BOMB: 'RANDOM' });
  });
});

describe('readLR2SkinOptions', () => {
  it('keeps what differs from the skin’s own files and from no offset', () => {
    expect(
      readLR2SkinOptions(skin(), {
        offset: 0,
        option: { SIDE: 901 },
        file: { BOMB: '' },
        customOffset: { BGA: { x: 12, y: 5, w: 0, h: 0, r: 0, a: 0 } },
      }),
    ).toEqual({ options: { SIDE: 901 }, files: {}, offsets: { '40': { x: 12 } } });
  });
});

describe('listLR2SkinScreens', () => {
  it('names each skin file with something to pick once, by its screen', () => {
    const play = skin();
    const select = load('theme/select.lr2skin', ['#CUSTOMOPTION,BAR,900,A,B'], 'select');
    const plain = load('theme/result.lr2skin', ['#IMAGE,a.png']);
    const screens = listLR2SkinScreens({
      playSkins: { '7': play, '5': play, '14': { ...play, origin: undefined } },
      selectSkin: select,
      resultSkin: plain,
    });
    expect(screens.map(({ title, entryPath }) => [title, entryPath])).toEqual([
      ['Select', 'theme/select.lr2skin'],
      // A 5-key slot that borrows the 7-key skin is the 7-key skin's.
      ['Play 7K', 'theme/play.lr2skin'],
    ]);
    expect(hasLR2SkinOptions(plain)).toBe(false);
  });
});

describe('lr2PlaySkinTitle', () => {
  it('goes by the lanes the skin declares, then by its slot', () => {
    expect(lr2PlaySkinTitle('5', { informationType: 2 } as LR2Skin)).toBe('Play 14K');
    expect(lr2PlaySkinTitle('9', {} as LR2Skin)).toBe('Play 9K');
    expect(lr2PlaySkinTitle('7-battle', undefined)).toBe('Play 7K BATTLE');
    expect(lr2PlaySkinTitle('fp', undefined)).toBe('Play FOOTPEDAL');
  });
});
