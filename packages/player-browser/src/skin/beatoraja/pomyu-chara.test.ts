import { describe, expect, it } from 'vite-plus/test';
import {
  applyPomyuCharaColorKey,
  findPomyuCharaFile,
  findPomyuCharaFileByName,
  loadBeatorajaPomyuChara,
  resolvePomyuCharaCandidates,
} from './pomyu-chara.ts';

describe('resolvePomyuCharaCandidates', () => {
  it('looks next to the chart, then at the root', () => {
    expect(resolvePomyuCharaCandidates('pack/song/chart.pms', 'chara\\dancer.chp')).toEqual([
      'pack/song/chara/dancer.chp',
      'chara/dancer.chp',
    ]);
  });

  it('drops a leading slash and has one place for a chart at the root', () => {
    expect(resolvePomyuCharaCandidates('chart.pms', '/dancer.chp')).toEqual(['dancer.chp']);
    expect(resolvePomyuCharaCandidates('chart.pms', '')).toEqual([]);
  });
});

describe('findPomyuCharaFile', () => {
  const paths = [
    'song/Chara/Dancer.CHP',
    'song/chara/body.bmp',
    'song/other/b.chp',
    'song/other/a.chp',
    'song/other/sub/0.chp',
  ];

  it('finds the file itself without regard to case', () => {
    expect(findPomyuCharaFile(paths, 'song/chara/dancer.chp')).toBe('song/Chara/Dancer.CHP');
  });

  it('falls back to the first character file of the folder', () => {
    expect(findPomyuCharaFile(paths, 'song/other/missing.chp')).toBe('song/other/a.chp');
    expect(findPomyuCharaFile(paths, 'song/other')).toBe('song/other/a.chp');
    expect(findPomyuCharaFile(paths, 'song/other/')).toBe('song/other/a.chp');
  });

  it('finds nothing in a folder without one', () => {
    expect(findPomyuCharaFile(paths, 'song/none/x.chp')).toBeUndefined();
    expect(findPomyuCharaFile(paths, 'song')).toBeUndefined();
  });
});

describe('applyPomyuCharaColorKey', () => {
  it('clears every pixel of the colour of the bottom-right pixel', () => {
    const magenta = [255, 0, 255, 255];
    const red = [255, 0, 0, 255];
    const pixels = new Uint8ClampedArray([...magenta, ...red, ...red, ...magenta]);
    applyPomyuCharaColorKey(pixels, 2, 2);
    expect([...pixels]).toEqual([0, 0, 0, 0, ...red, ...red, 0, 0, 0, 0]);
  });

  it('leaves an image it cannot read alone', () => {
    const pixels = new Uint8ClampedArray([1, 2, 3, 4]);
    applyPomyuCharaColorKey(pixels, 2, 2);
    expect([...pixels]).toEqual([1, 2, 3, 4]);
  });
});

describe('findPomyuCharaFileByName', () => {
  const paths = ['songs/a/chart.pms', 'Char/z/Dancer.chp', 'Char/b/dancer.chp', 'Char/b/other.chp'];

  it('finds a character kept apart from the chart by its file name', () => {
    expect(findPomyuCharaFileByName(paths, 'dancer.chp')).toBe('Char/b/dancer.chp');
    expect(findPomyuCharaFileByName(paths, 'sub\\OTHER.CHP')).toBe('Char/b/other.chp');
  });

  it('finds nothing for a missing name or a folder', () => {
    expect(findPomyuCharaFileByName(paths, 'none.chp')).toBeUndefined();
    expect(findPomyuCharaFileByName(paths, 'Char/b')).toBeUndefined();
  });
});

describe('loadBeatorajaPomyuChara', () => {
  const unreadable = Object.assign(new File([], 'unreadable'), {
    arrayBuffer: () => Promise.reject(new Error('HTTP 404')),
  });
  const load = (files: ReadonlyMap<string, Uint8Array | File>) =>
    loadBeatorajaPomyuChara('song/chart.bms', 'chara.chp', { id: 's', kind: 'directory', label: 's', files });

  it('gives no character for a file that cannot be read', async () => {
    expect(await load(new Map([['song/chara.chp', unreadable]]))).toBeUndefined();
  });

  it('leaves out an image that cannot be read', async () => {
    const chp = new TextEncoder().encode('#CharBMP\tchara.bmp\r\n');
    const chara = await load(
      new Map<string, Uint8Array | File>([
        ['song/chara.chp', chp],
        ['song/chara.bmp', unreadable],
      ]),
    );
    expect(chara?.file.images).toEqual({ charBMP: 'chara.bmp' });
    expect(chara?.textures.size).toBe(0);
  });
});
