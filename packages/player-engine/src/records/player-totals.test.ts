import { describe, expect, it } from 'vite-plus/test';
import { addPlayToTotals, EMPTY_PLAYER_TOTALS, resolvePlayComboRuns } from './player-totals.ts';

const judgments = { perfect: 5, great: 4, good: 3, bad: 2, poor: 1, emptyPoor: 6 };

describe('resolvePlayComboRuns', () => {
  it('reads the combo before the first break, the longest and the one the play ended on', () => {
    expect(resolvePlayComboRuns(['PERFECT', 'GOOD', 'BAD', 'GREAT', 'GREAT', 'GREAT', 'POOR', 'PERFECT'])).toEqual({
      first: 2,
      longest: 3,
      last: 1,
      broken: true,
    });
  });

  it('is one run on a full combo and none without a judgment', () => {
    expect(resolvePlayComboRuns(['PERFECT', 'GOOD'])).toEqual({ first: 2, longest: 2, last: 2, broken: false });
    expect(resolvePlayComboRuns([])).toEqual({ first: 0, longest: 0, last: 0, broken: false });
  });
});

describe('addPlayToTotals', () => {
  it('counts a play as a clear or a fail with its judgments and whole seconds', () => {
    const cleared = addPlayToTotals(EMPTY_PLAYER_TOTALS, { cleared: true, judgments, playSeconds: 90.9 });
    expect(cleared).toMatchObject({ plays: 1, clears: 1, fails: 0, judgments, playSeconds: 90 });
    expect(addPlayToTotals(cleared, { cleared: false, judgments, playSeconds: 10 })).toMatchObject({
      plays: 2,
      clears: 1,
      fails: 1,
      judgments: { perfect: 10, great: 8, good: 6, bad: 4, poor: 2, emptyPoor: 12 },
      playSeconds: 100,
    });
  });

  it('carries the combo over plays', () => {
    const first = addPlayToTotals(EMPTY_PLAYER_TOTALS, {
      cleared: true,
      combos: resolvePlayComboRuns(['PERFECT', 'PERFECT', 'PERFECT']),
    });
    expect(first).toMatchObject({ combo: 3, maxCombo: 3 });
    const second = addPlayToTotals(first, {
      cleared: true,
      combos: resolvePlayComboRuns(['GREAT', 'GREAT', 'POOR', 'GREAT']),
    });
    expect(second).toMatchObject({ combo: 1, maxCombo: 5 });
  });

  it('counts a course as one play over its stages', () => {
    const stage = addPlayToTotals(EMPTY_PLAYER_TOTALS, { judgments, playSeconds: 60 });
    expect(stage).toMatchObject({ plays: 0, clears: 0, fails: 0, judgments, playSeconds: 60 });
    expect(addPlayToTotals(stage, { cleared: true })).toEqual({ ...stage, plays: 1, clears: 1 });
  });

  it('adds no time from a play without a finite one', () => {
    expect(addPlayToTotals(EMPTY_PLAYER_TOTALS, { cleared: true, playSeconds: Number.NaN }).playSeconds).toBe(0);
  });
});
