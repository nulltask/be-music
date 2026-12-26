import { CLEAR_LAMPS, type ClearLamp } from '@be-music/player-engine/ruleset';
import type { LibraryEntry } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { countBeatorajaFolderRanks, resolveBeatorajaFolderDistribution } from './folder-distribution.ts';

const folder = { kind: 'folder', folder: { label: 'Pack', charts: [] } } as unknown as LibraryEntry;
const chart = { kind: 'chart', chart: { id: 'a' } } as unknown as LibraryEntry;

describe('countBeatorajaFolderRanks', () => {
  it('counts the charts by the whole 27ths of their best score', () => {
    const ranks = countBeatorajaFolderRanks([
      { notes: 27, exScore: 54 },
      { notes: 27, exScore: 53 },
      { notes: 27, exScore: 2 },
      // Never played, and without notes.
      { notes: 27 },
      { notes: 0, exScore: 10 },
    ]);
    expect(ranks).toHaveLength(28);
    expect(ranks[27]).toBe(1);
    expect(ranks[26]).toBe(1);
    expect(ranks[1]).toBe(1);
    expect(ranks[0]).toBe(2);
  });
});

describe('resolveBeatorajaFolderDistribution', () => {
  const lamps = Object.fromEntries(CLEAR_LAMPS.map((lamp) => [lamp, 0])) as Record<ClearLamp, number>;
  const folderLamps = { total: 6, playable: 6, lamps: { ...lamps, NO_PLAY: 1, FAILED: 2, MAX: 3 } };

  it('gives the lamps from NO PLAY to MAX, and the ranks', () => {
    const input = { focused: folder, folderLamps, folderRanks: [4, 5] };
    const counts = resolveBeatorajaFolderDistribution('lamp', input)!;
    expect(counts).toHaveLength(11);
    expect([counts[0], counts[1], counts[10]]).toEqual([1, 2, 3]);
    expect(resolveBeatorajaFolderDistribution('rank', input)).toEqual([4, 5]);
  });

  it('gives nothing off a folder bar', () => {
    expect(resolveBeatorajaFolderDistribution('lamp', { focused: chart, folderLamps })).toBeUndefined();
    expect(resolveBeatorajaFolderDistribution('rank', { folderRanks: [1] })).toBeUndefined();
  });
});
