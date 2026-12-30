import { RULESET_IDS } from './definitions.ts';
import { describe, expect, test } from 'vite-plus/test';
import {
  computeScoreRate,
  createEmptyScore,
  DX_RANK_LABELS,
  poorCountsEmptyPoors,
  resolveDisplayedPoor,
  resolveDXRankIndexFromScore,
  resolveNextDXRank,
  resolveDXRankLabel,
  resolveLR2MoneyScore,
} from './vocabulary.ts';

describe('the score vocabulary', () => {
  test('creates an empty score summary for a known total', () => {
    expect(createEmptyScore(120)).toEqual({
      total: 120,
      perfect: 0,
      great: 0,
      good: 0,
      bad: 0,
      poor: 0,
      emptyPoor: 0,
      exScore: 0,
      score: 0,
    });
  });

  test('resolves That-Which-Must-Not-Be-Named score rate and rank labels', () => {
    expect(computeScoreRate({ total: 100, exScore: 200 })).toBe(1);
    expect(computeScoreRate({ total: 100, exScore: 300 })).toBe(1);
    expect(computeScoreRate({ total: 0, exScore: 0 })).toBe(0);
    expect(resolveDXRankLabel(178, 100)).toBe('AAA');
    expect(resolveDXRankLabel(10, 100)).toBe('F');
    expect(resolveDXRankLabel(0, 0)).toBe('-');
  });

  test('ranks a score on the That-Which-Must-Not-Be-Named ninths, best first', () => {
    // 8/9 of 200 is 177.8: 178 is AAA, 177 is AA.
    expect(resolveDXRankIndexFromScore({ total: 100, exScore: 178 })).toBe(0);
    expect(resolveDXRankIndexFromScore({ total: 100, exScore: 177 })).toBe(1);
    expect(resolveDXRankIndexFromScore({ total: 100, exScore: 0 })).toBe(DX_RANK_LABELS.indexOf('F'));
    expect(resolveDXRankIndexFromScore({ total: 0, exScore: 0 })).toBeUndefined();
  });

  test('tells the next rank and the EX score points short of it', () => {
    expect(resolveNextDXRank(177, 100)).toEqual({ rank: 'AAA', points: 1 });
    expect(resolveNextDXRank(0, 100)).toEqual({ rank: 'E', points: 45 });
    expect(resolveNextDXRank(178, 100)).toBeUndefined();
    expect(resolveNextDXRank(0, 0)).toBeUndefined();
    // The points always land on the first score of that rank, on exact ninths (900 notes) too.
    for (const total of [1, 7, 100, 900, 1234]) {
      for (let exScore = 0; exScore < total * 2; exScore += 1) {
        const next = resolveNextDXRank(exScore, total);
        if (next === undefined) continue;
        expect(DX_RANK_LABELS.indexOf(next.rank)).toBeLessThan(resolveDXRankIndexFromScore({ total, exScore })!);
        expect(resolveDXRankIndexFromScore({ total, exScore: exScore + next.points - 1 })).toBe(
          resolveDXRankIndexFromScore({ total, exScore }),
        );
      }
    }
  });

  test("LR2's money score is (4PG + 2GR + GD) x 50000 / notes, capped at 200000", () => {
    expect(resolveLR2MoneyScore({ total: 100, perfect: 100, great: 0, good: 0 })).toBe(200000);
    expect(resolveLR2MoneyScore({ total: 100, perfect: 99, great: 1, good: 0 })).toBe(
      Math.floor(((4 * 99 + 2) * 50000) / 100),
    );
    expect(resolveLR2MoneyScore({ total: 3, perfect: 0, great: 0, good: 1 })).toBe(16666);
  });

  test("resolveDisplayedPoor folds empty POORs in only where the ruleset's counter does", () => {
    const score = { poor: 3, emptyPoor: 2 };

    expect(resolveDisplayedPoor(score, true)).toBe(5); // LR2's counter shows the sum
    expect(resolveDisplayedPoor(score, false)).toBe(3);
  });

  test("only LR2's POOR counts the empty POORs", () => {
    expect(RULESET_IDS.filter(poorCountsEmptyPoors)).toEqual(['lr2']);
  });
});
