import { describe, expect, test } from 'vite-plus/test';
import type { LibraryChart } from './entries.ts';
import { countFolderLamps, isPlayableListing } from './folder-lamps.ts';

const chart = (id: string, availability?: LibraryChart['availability']) =>
  ({ id, ...(availability === undefined ? {} : { availability }) }) as LibraryChart;

describe('countFolderLamps', () => {
  test('counts each chart of the folders inside once, by lamp', () => {
    const folder = {
      charts: [chart('a')],
      folders: [
        { label: '1', charts: [chart('a'), chart('b')] },
        { label: '2', charts: [chart('c')] },
      ],
    };
    const counts = countFolderLamps(folder, ({ id }) => ({ a: 'HARD', b: 'FAILED' })[id] as 'HARD' | undefined);
    expect(counts).toMatchObject({ total: 3, playable: 3, lamps: { HARD: 1, FAILED: 1, NO_PLAY: 1, MAX: 0 } });
  });

  test('keeps the charts that cannot be played out of the lamps', () => {
    const charts = [
      chart('own'),
      chart('trial', 'trial'),
      chart('pick', 'candidates'),
      chart('gone', 'unavailable'),
      chart('none', 'unresolved'),
    ];
    const counts = countFolderLamps({ charts }, () => 'EASY');
    expect(counts).toMatchObject({ total: 5, playable: 3, lamps: { EASY: 3, NO_PLAY: 0 } });
    expect(charts.map(isPlayableListing)).toEqual([true, true, true, false, false]);
  });

  test('has nothing to count in a folder without charts', () => {
    expect(countFolderLamps({ charts: [], folders: [{ label: 'x', charts: [] }] }, () => undefined)).toBeUndefined();
  });
});
