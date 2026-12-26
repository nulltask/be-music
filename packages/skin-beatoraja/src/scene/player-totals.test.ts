import { EMPTY_PLAYER_TOTALS, type PlayerTotals } from '@be-music/player-engine/records';
import { describe, expect, it } from 'vite-plus/test';
import { beatorajaPlayerTotalsNumber } from './player-totals.ts';
import { beatorajaScreenNumber } from './screen-numbers.ts';

const TOTALS: PlayerTotals = {
  ...EMPTY_PLAYER_TOTALS,
  plays: 12,
  clears: 7,
  fails: 4,
  judgments: { perfect: 1000, great: 500, good: 60, bad: 20, poor: 30, emptyPoor: 9 },
  playSeconds: 2 * 3600 + 5 * 60 + 7.9,
};

describe('beatorajaPlayerTotalsNumber', () => {
  it.each([
    [17, 2],
    [18, 5],
    [19, 7],
    [30, 12],
    [31, 7],
    // Every play that did not clear, not the fails counted.
    [32, 5],
    [33, 1000],
    [34, 500],
    [35, 60],
    [36, 20],
    [37, 30],
    [333, 1580],
  ])('reads number %i', (id, value) => {
    expect(beatorajaPlayerTotalsNumber(id, TOTALS)).toBe(value);
    // Every screen has them.
    expect(beatorajaScreenNumber(id, { playerTotals: TOTALS })).toBe(value);
    expect(beatorajaPlayerTotalsNumber(id, EMPTY_PLAYER_TOTALS)).toBe(0);
    expect(beatorajaPlayerTotalsNumber(id, undefined)).toBeUndefined();
  });

  it('leaves the other numbers to their own', () => {
    expect([16, 20, 29, 38, 332, 334].map((id) => beatorajaPlayerTotalsNumber(id, TOTALS))).toEqual(
      Array(6).fill(undefined),
    );
  });
});
