import { describe, expect, test } from 'vite-plus/test';
import type { BestRecord } from '@be-music/player-engine/records';
import type { LibraryChart } from './entries.ts';
import { nearFullComboGap, nearGoalFolders, nearRankGap } from './near-goals.ts';

const LABELS = { nearRank: 'Next rank', nearFullCombo: 'Full combo' };

describe('nearRankGap', () => {
  // 900 notes: 1800 EX at most, A from 1200, AA from 1400, AAA from 1600.
  const gapOf = (exScore?: number) =>
    nearRankGap({ lamp: 'NORMAL', ...(exScore === undefined ? {} : { exScore }) }, 900);

  test('measures the gap to the next rank as a share of the highest EX score', () => {
    expect(gapOf(1599)).toBeCloseTo(1 / 1800);
    expect(gapOf(1390)).toBeCloseTo(10 / 1800);
    expect(gapOf(1164)).toBeCloseTo(0.02);
  });

  test('is undefined for a best that is not near, or is AAA already', () => {
    expect(gapOf(1163)).toBeUndefined();
    expect(gapOf(1200)).toBeUndefined();
    expect(gapOf(1600)).toBeUndefined();
    // Ranks below A are no goal.
    expect(gapOf(999)).toBeUndefined();
  });

  test('is undefined without an EX score or a note count', () => {
    expect(gapOf()).toBeUndefined();
    expect(nearRankGap({ lamp: 'NORMAL', exScore: 100 }, 0)).toBeUndefined();
  });

  test('counts whole EX points where a rank starts between two', () => {
    // 10 notes: AAA starts at 17.8 of 20 EX, so at 18, which is further than 2%.
    expect(nearRankGap({ lamp: 'NORMAL', exScore: 17 }, 10)).toBeUndefined();
    // 100 notes: AAA starts at 177.8 of 200, so 177 is 1 EX short.
    expect(nearRankGap({ lamp: 'NORMAL', exScore: 177 }, 100)).toBeCloseTo(1 / 200);
  });
});

describe('nearFullComboGap', () => {
  test('is the BP of a best just short of a FULL COMBO', () => {
    expect(nearFullComboGap({ lamp: 'HARD', missCount: 5 })).toBe(5);
    expect(nearFullComboGap({ lamp: 'LIGHT_ASSIST_EASY', missCount: 1 })).toBe(1);
  });

  test('is undefined with more BP, with none known, or with the lamp reached', () => {
    expect(nearFullComboGap({ lamp: 'HARD', missCount: 6 })).toBeUndefined();
    expect(nearFullComboGap({ lamp: 'HARD' })).toBeUndefined();
    for (const lamp of ['FULL_COMBO', 'PERFECT', 'MAX'] as const) {
      expect(nearFullComboGap({ lamp, missCount: 0 })).toBeUndefined();
    }
  });
});

describe('nearGoalFolders', () => {
  const chart = (id: string) => ({ id, totalNotes: 900 }) as LibraryChart;
  const listOf = (records: Record<string, BestRecord>) =>
    nearGoalFolders([...Object.keys(records), 'unplayed'].map(chart), ({ id }) => records[id], LABELS).map((folder) => [
      folder.label,
      folder.ordered,
      folder.charts.map(({ id }) => id),
    ]);

  test('lists the charts near each goal, the nearest first, in an order the sort leaves alone', () => {
    expect(
      listOf({
        far: { lamp: 'NORMAL', exScore: 1300, missCount: 40 },
        near: { lamp: 'NORMAL', exScore: 1580, missCount: 4 },
        nearest: { lamp: 'HARD', exScore: 1599, missCount: 30 },
        combo: { lamp: 'HARD', exScore: 1700, missCount: 1 },
      }),
    ).toEqual([
      ['Next rank', true, ['nearest', 'near']],
      ['Full combo', true, ['combo', 'near']],
    ]);
  });

  test('lists nothing for a record that counts no play, or without records', () => {
    expect(listOf({ none: { lamp: 'NO_PLAY', exScore: 1599, missCount: 0 } })).toEqual([
      ['Next rank', true, []],
      ['Full combo', true, []],
    ]);
    expect(nearGoalFolders([chart('a')], undefined, LABELS).flatMap(({ charts }) => charts)).toEqual([]);
  });
});
