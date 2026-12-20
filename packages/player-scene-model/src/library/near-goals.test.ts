import { describe, expect, test } from 'vite-plus/test';
import type { BestRecord } from '@be-music/player-engine/records';
import type { LibraryChart } from './entries.ts';
import { nearGoalFolder, nearGoalOf } from './near-goals.ts';

const LABELS = {
  almostThere: 'Almost there',
  nearRank: (rank: string, points: number) => `${points} to ${rank}`,
  nearFullCombo: (bp: number) => `${bp} BP to FULL COMBO`,
  nothingListed: 'Nothing',
};

describe('nearGoalOf', () => {
  // 900 notes: 1800 EX at most, so 1% is 18; A from 1200, AA from 1400, AAA from 1600.
  const goalOf = (record: Partial<BestRecord>) => nearGoalOf({ lamp: 'NORMAL', ...record }, 900);

  test('is the next rank within 1% of the highest EX score', () => {
    expect(goalOf({ exScore: 1599 })).toMatchObject({ kind: 'rank', rank: 'AAA', points: 1 });
    expect(goalOf({ exScore: 1382 })).toMatchObject({ kind: 'rank', rank: 'AA', points: 18 });
    expect(goalOf({ exScore: 1381 })).toBeUndefined();
    expect(goalOf({ exScore: 995 })).toMatchObject({ kind: 'rank', rank: 'B', points: 5 });
    // A failed play has a rank to reach too.
    expect(goalOf({ lamp: 'FAILED', exScore: 1599 })).toMatchObject({ kind: 'rank', rank: 'AAA' });
    expect(goalOf({ exScore: 1600 })).toBeUndefined();
  });

  test('is a FULL COMBO at 3 BP or fewer, on a cleared chart without one', () => {
    expect(goalOf({ missCount: 3 })).toEqual({ kind: 'full-combo', bp: 3, distance: 1 });
    expect(goalOf({ lamp: 'ASSIST_EASY', missCount: 1 })).toMatchObject({ kind: 'full-combo', bp: 1 });
    expect(goalOf({ missCount: 4 })).toBeUndefined();
    for (const lamp of ['FAILED', 'FULL_COMBO', 'PERFECT', 'MAX'] as const) {
      expect(goalOf({ lamp, missCount: 1 })).toBeUndefined();
    }
  });

  test('is the rank when both are near', () => {
    expect(goalOf({ exScore: 1599, missCount: 1 })).toMatchObject({ kind: 'rank' });
  });

  test('is undefined for a record that counts no play or lacks what a goal needs', () => {
    expect(goalOf({ lamp: 'NO_PLAY', exScore: 1599, missCount: 0 })).toBeUndefined();
    expect(goalOf({})).toBeUndefined();
    expect(nearGoalOf({ lamp: 'FAILED', exScore: 10 }, 0)).toBeUndefined();
  });
});

describe('nearGoalFolder', () => {
  const chart = (id: string) => ({ id, totalNotes: 900 }) as LibraryChart;
  const folderOf = (records: Record<string, BestRecord>) =>
    nearGoalFolder([...Object.keys(records), 'unplayed'].map(chart), ({ id }) => records[id], LABELS);

  test('lists each chart once with what it is short of, the nearest first', () => {
    const folder = folderOf({
      far: { lamp: 'NORMAL', exScore: 1300, missCount: 40 },
      // 9 of 18 points: half of what counts as near.
      half: { lamp: 'NORMAL', exScore: 1591, missCount: 1 },
      // 1 of 3 BP: a third.
      combo: { lamp: 'HARD', exScore: 1700, missCount: 1 },
      point: { lamp: 'HARD', exScore: 1399, missCount: 30 },
    });
    expect(folder).toMatchObject({ label: 'Almost there', kind: 'challenge', ordered: true });
    expect(folder?.charts.map(({ id }) => id)).toEqual(['point', 'combo', 'half']);
    expect([...folder!.chartNotes!]).toEqual([
      ['point', '1 to AA'],
      ['combo', '1 BP to FULL COMBO'],
      ['half', '9 to AAA'],
    ]);
  });

  test('says so when no played chart is near a goal, and is left out before a play', () => {
    expect(folderOf({ far: { lamp: 'FAILED', exScore: 1300, missCount: 40 } })).toMatchObject({
      charts: [],
      emptyLabel: 'Nothing',
    });
    expect(folderOf({ course: { lamp: 'NO_PLAY', exScore: 1599 } })).toBeUndefined();
    expect(nearGoalFolder([chart('a')], undefined, LABELS)).toBeUndefined();
  });
});
