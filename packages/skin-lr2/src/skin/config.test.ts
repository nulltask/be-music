import { describe, expect, it } from 'vite-plus/test';
import { loadLR2SkinFromSourceFiles, readLR2SkinForState, readLR2SkinWithConfig, type LR2Skin } from '../skin.ts';

const DST_TAIL = '255,255,255,255,0,0,0,0,0,0,0,0';

function image(gr: number): string[] {
  return [`#SRC_IMAGE,0,${gr},0,0,10,10,1,1,0,0`, `#DST_IMAGE,0,0,0,0,10,10,0,${DST_TAIL}`];
}

function load(files: Record<string, readonly string[]>): LR2Skin {
  const encoder = new TextEncoder();
  const skin = loadLR2SkinFromSourceFiles(
    new Map(Object.entries(files).map(([path, rows]) => [path, encoder.encode(rows.join('\n'))])),
  );
  if (skin === undefined) throw new Error('no skin');
  return skin;
}

const imagePathsOf = (skin: LR2Skin) => skin.images.map((element) => element.source.imagePath);

const NOTE_FILES = {
  'theme/note/blue.png': [],
  'theme/note/green.png': [],
  'theme/note/red.png': [],
  'theme/note/readme.txt': [],
};

function noteSkin(fallback: string): LR2Skin {
  return load({
    'theme/main.lr2skin': [
      `#CUSTOMFILE,NOTE,LR2files\\Theme\\theme\\note\\*.png,${fallback}`,
      '#ENDOFHEADER',
      '#IMAGE,LR2files\\Theme\\theme\\note\\*.png',
      ...image(0),
      '#IF,90',
      ...image(0),
      '#ENDIF',
    ],
    ...NOTE_FILES,
  });
}

describe('a skin read with the player’s config', () => {
  const sides = () =>
    load({
      'theme/main.lr2skin': [
        '#CUSTOMOPTION,SIDE,900,LEFT,RIGHT',
        '#ENDOFHEADER',
        '#IMAGE,left.png',
        '#IMAGE,right.png',
        '#IF,900',
        ...image(0),
        '#ENDIF',
        '#IF,901',
        ...image(1),
        '#ENDIF',
      ],
    });

  it('holds the op of the picked choice in place of the first', () => {
    const skin = readLR2SkinWithConfig(sides(), { options: { SIDE: 901 } });
    expect(imagePathsOf(skin)).toEqual(['right.png']);
    expect(skin.customOps).toEqual([901]);
    expect(skin.customOptions[0]?.op).toBe(901);
    expect(skin.config).toEqual({ options: { SIDE: 901 } });
  });

  it('keeps the first choice for an op the option does not have', () => {
    expect(readLR2SkinWithConfig(sides(), { options: { SIDE: 902 } }).customOps).toEqual([900]);
    expect(readLR2SkinWithConfig(sides(), { options: { SIDE: 899 } }).customOps).toEqual([900]);
    expect(readLR2SkinWithConfig(sides(), { options: { OTHER: 901 } }).customOps).toEqual([900]);
  });

  it('keeps the pick when a screen reads the skin again for its state', () => {
    const skin = readLR2SkinWithConfig(noteSkin('blue'), { files: { NOTE: 'red' } });
    const read = readLR2SkinForState(skin, new Set());
    expect(read).not.toBe(skin);
    expect(imagePathsOf(read)).toEqual(['theme/note/red.png']);
    expect(read.config).toEqual(skin.config);
  });

  it('goes back to the skin’s own choice without a config', () => {
    const picked = readLR2SkinWithConfig(noteSkin('blue'), { files: { NOTE: 'red' } });
    expect(readLR2SkinWithConfig(picked, {}).customFiles[0]?.value).toBe('blue');
  });

  it('continues the images of the previous scene as that scene was read again', () => {
    const skin = load({ 'theme/main.lr2skin': ['#IMAGE,CONTINUE', ...image(0)] });
    const read = readLR2SkinWithConfig(skin, {}, { resources: { images: ['blue.png'], fonts: [] } });
    expect(imagePathsOf(read)).toEqual(['blue.png']);
    expect(imagePathsOf(readLR2SkinForState(read, new Set()))).toEqual(['blue.png']);
  });

  it('returns a skin made by hand as it is', () => {
    const { origin: _origin, ...handmade } = sides();
    expect(readLR2SkinWithConfig(handmade, { options: { SIDE: 901 } })).toBe(handmade);
  });
});

describe('the file of a #CUSTOMFILE', () => {
  it('lists the files of the pattern without the text files', () => {
    expect(noteSkin('green').customFiles[0]).toEqual({
      name: 'NOTE',
      path: 'theme/note/green.png',
      choices: ['blue', 'green', 'red'],
      value: 'green',
      random: false,
    });
  });

  it('falls back to the default when the picked file is gone', () => {
    expect(readLR2SkinWithConfig(noteSkin('green'), { files: { NOTE: 'gone' } }).customFiles[0]?.value).toBe('green');
  });

  it('draws one on RANDOM, and a screen that reads the skin again keeps it', () => {
    const skin = readLR2SkinWithConfig(noteSkin('green'), { files: { NOTE: 'RANDOM' } }, { random: () => 0.99 });
    expect(skin.customFiles[0]).toMatchObject({ value: 'red', random: true });
    expect(imagePathsOf(readLR2SkinForState(skin, new Set()))).toEqual(['theme/note/red.png']);
  });

  it('draws one when RANDOM is the skin’s default', () => {
    const skin = noteSkin('RANDOM');
    expect(skin.customFiles[0]).toMatchObject({ value: 'blue', random: true });
    expect(readLR2SkinWithConfig(skin, {}, { random: () => 0.5 }).customFiles[0]).toMatchObject({
      value: 'green',
      random: true,
    });
    expect(readLR2SkinWithConfig(skin, { files: { NOTE: 'red' } }, { random: () => 0.5 }).customFiles[0]?.random).toBe(
      false,
    );
  });

  it('offers the files and the folders of a pattern that ends with its `*`', () => {
    const skin = load({
      'theme/main.lr2skin': [
        '#CUSTOMFILE,MOVIE,LR2files\\Theme\\theme\\movie\\*,Default',
        '#CUSTOMFILE,JUDGE,LR2files\\Theme\\theme\\judge\\*,gold',
        '#CUSTOMFOLDER,FRAME,LR2files\\Theme\\theme\\judge\\*,iron',
        '#ENDOFHEADER',
        '#IMAGE,LR2files\\Theme\\theme\\movie\\*',
        '#IMAGE,LR2files\\Theme\\theme\\judge\\*\\plate.png',
        ...image(0),
        ...image(1),
      ],
      'theme/movie/Default.mp4': [],
      'theme/movie/sky.mpg': [],
      'theme/judge/gold/plate.png': [],
      'theme/judge/iron/plate.png': [],
    });
    expect(skin.customFiles.map((file) => file.choices)).toEqual([['Default.mp4', 'sky.mpg'], ['gold', 'iron'], []]);
    expect(imagePathsOf(skin)).toEqual(['theme/movie/Default.mp4', 'theme/judge/gold/plate.png']);
    const picked = readLR2SkinWithConfig(skin, { files: { MOVIE: 'sky.mpg', JUDGE: 'iron', FRAME: 'gold' } });
    expect(imagePathsOf(picked)).toEqual(['theme/movie/sky.mpg', 'theme/judge/iron/plate.png']);
    expect(picked.customFiles[2]?.value).toBe('iron');
  });
});
