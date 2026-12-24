import { describe, expect, it } from 'vite-plus/test';
import type { BeMusicFolderLamps, LibraryChart, LibraryEntry, LibraryFolder } from '@be-music/player-skin-sdk';
import { focusedFolder } from './select-folder.ts';

const chart = (id: string, availability?: LibraryChart['availability']) =>
  ({ id, ...(availability === undefined ? {} : { availability }) }) as LibraryChart;
const folder = (over: Partial<LibraryFolder> = {}): LibraryEntry => ({
  kind: 'folder',
  folder: { label: 'Insane', charts: [chart('a'), chart('b', 'unresolved')], ...over },
});
const LAMPS = { total: 2, playable: 1, lamps: { HARD: 1 } } as BeMusicFolderLamps;
const frame = (entry: LibraryEntry) => ({
  entries: [entry],
  selectedIndex: 0,
  folderLamps: () => LAMPS,
});

describe('focusedFolder', () => {
  it('names the folder under the cursor, with its size and lamps', () => {
    expect(focusedFolder(frame(folder()))).toEqual({
      title: 'Insane',
      detail: '2 charts',
      lamps: LAMPS,
    });
  });

  it('is nothing on a chart, on the loading bar, or on an empty list', () => {
    expect(focusedFolder(frame({ kind: 'chart', chart: chart('a') }))).toBeUndefined();
    expect(focusedFolder(frame(folder({ kind: 'loading' })))).toBeUndefined();
    expect(focusedFolder({ entries: [], selectedIndex: 0 })).toBeUndefined();
  });
});
