import { createEmptyScore } from '@be-music/player-engine/ruleset';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BARGRAPH, LR2_NUM, LR2_OP } from '../ids/index.ts';
import {
  lr2EmptyStats,
  lr2FastSlowOf,
  lr2MissCount,
  lr2PlayerStats,
  lr2RankIndex,
  lr2TargetStats,
  resolveLR2FastSlowBargraph,
  resolveLR2FastSlowNumber,
  resolveLR2PaceBargraph,
  resolveLR2PaceNumber,
  resolveLR2PlayerBargraph,
  resolveLR2PlayerNumber,
  resolveLR2ResultRankOp,
  resolveLR2ScoreOps,
  resolveLR2SecuredRankOps,
  type LR2PlayerStats,
} from './score.ts';

const PLAY = { combo: 7, maxCombo: 25, gauge: 81.9 };
const SCORE = { ...createEmptyScore(100), perfect: 50, great: 10, poor: 3, exScore: 110 };

function rate(num: number, score: typeof SCORE): number | undefined {
  return resolveLR2PlayerNumber(num, lr2PlayerStats(score, PLAY), lr2EmptyStats(score.total), LR2_OP.KEYS_7);
}

describe('resolveLR2PlayerNumber', () => {
  it('draws the rate over the notes judged so far on 102 / 103, truncated', () => {
    // 110 of 126 = 87.30… %.
    expect(rate(LR2_NUM.SCORE_RATE, SCORE)).toBe(87);
    expect(rate(LR2_NUM.SCORE_RATE_AFTERDOT, SCORE)).toBe(30);
  });

  it('draws the rate over every note on 115 / 116, truncated', () => {
    expect(rate(LR2_NUM.TOTAL_RATE, SCORE)).toBe(55);
    expect(rate(LR2_NUM.TOTAL_RATE_AFTERDOT, SCORE)).toBe(0);
    const almost = { ...SCORE, exScore: 199 };
    expect(rate(LR2_NUM.TOTAL_RATE, almost)).toBe(99);
    expect(rate(LR2_NUM.TOTAL_RATE_AFTERDOT, almost)).toBe(50);
  });

  it('reads 0 before the first note, and nothing for other numbers', () => {
    expect(rate(LR2_NUM.SCORE_RATE, createEmptyScore(100))).toBe(0);
    expect(rate(LR2_NUM.SCORE_RATE_AFTERDOT, createEmptyScore(0))).toBe(0);
    expect(rate(LR2_NUM.FPS, SCORE)).toBeUndefined();
  });

  const first = lr2PlayerStats(
    {
      ...createEmptyScore(200),
      perfect: 60,
      great: 30,
      good: 5,
      bad: 2,
      poor: 4,
      emptyPoor: 1,
      exScore: 150,
      score: 98_765,
    },
    { ...PLAY, judgedPoor: 3 },
  );
  const second = lr2PlayerStats(
    { ...createEmptyScore(200), perfect: 40, great: 10, good: 1, bad: 6, poor: 8, exScore: 90, score: 40_010 },
    { combo: 2, maxCombo: 11, gauge: 37 },
  );
  it.each([
    // [number, 1P's, the number of the 2P player, 2P's]
    [LR2_NUM.SCORE, 98_765, LR2_NUM.SCORE_2P, 40_010],
    [LR2_NUM.EXSCORE, 150, LR2_NUM.EXSCORE_2P, 90],
    [LR2_NUM.COMBO, 7, LR2_NUM.COMBO_2P, 2],
    [LR2_NUM.MAX_COMBO, 25, LR2_NUM.MAX_COMBO_2P, 11],
    [LR2_NUM.NOTES, 200, LR2_NUM.NOTES_2P, 200],
    // LR2 draws the gauge in steps of 2.
    [LR2_NUM.GAUGE, 80, LR2_NUM.GAUGE_2P, 36],
    [LR2_NUM.EXSCORE_DIFF, 60, LR2_NUM.EXSCORE_DIFF_2P, -60],
    [LR2_NUM.PERFECT, 60, LR2_NUM.PERFECT_2P, 40],
    [LR2_NUM.GREAT, 30, LR2_NUM.GREAT_2P, 10],
    [LR2_NUM.GOOD, 5, LR2_NUM.GOOD_2P, 1],
    [LR2_NUM.BAD, 2, LR2_NUM.BAD_2P, 6],
    // The empty POOR counts here (LR2's `judgecount[1]`), not in the notes judged.
    [LR2_NUM.POOR, 4, LR2_NUM.POOR_2P, 8],
    [LR2_NUM.SCORE_RATE, 75, LR2_NUM.SCORE_RATE_2P, 69],
    [LR2_NUM.TOTAL_RATE, 37, LR2_NUM.TOTAL_RATE_2P, 22],
    [LR2_NUM.TOTAL_RATE_AFTERDOT, 50, LR2_NUM.TOTAL_RATE_AFTERDOT_2P, 50],
  ])('reads 1P on %i as %i and 2P on %i as %i', (num, value, num2P, value2P) => {
    expect(resolveLR2PlayerNumber(num, first, second, LR2_OP.KEYS_7)).toBe(value);
    expect(resolveLR2PlayerNumber(num2P, first, second, LR2_OP.KEYS_7)).toBe(value2P);
  });

  it.each([
    [LR2_OP.KEYS_7, 98_765],
    [LR2_OP.KEYS_14, 98_765],
    [LR2_OP.KEYS_5, 49_380],
    [LR2_OP.KEYS_10, 49_380],
    [LR2_OP.KEYS_9, 49_380],
  ])('halves the money score outside 7 and 14 KEYS (op %i), in tens', (keyModeOp, value) => {
    expect(resolveLR2PlayerNumber(LR2_NUM.SCORE, first, second, keyModeOp)).toBe(value);
  });
});

describe('lr2TargetStats', () => {
  it('fills the second player from an EX score alone: the PERFECTs it needs over the notes judged, the rest GREAT', () => {
    const target = lr2TargetStats(150, 100, 200);
    expect(target).toMatchObject({ perfect: 50, great: 50, good: 0, bad: 0, poor: 0, exScore: 150, total: 200 });
    expect(lr2EmptyStats(200)).toMatchObject({ perfect: 0, great: 0, exScore: 0, total: 200 });
  });
});

describe('lr2RankIndex', () => {
  it.each([
    [200, 0],
    [178, 0],
    [177, 1],
    [155, 2],
    [133, 3],
    [111, 4],
    [88, 5],
    [66, 6],
    [44, 7],
    [1, 7],
    [0, 7],
  ])('ranks %i of 200 points %i', (exScore, rank) => {
    expect(lr2RankIndex(exScore, 100)).toBe(rank);
  });

  it('has no rank without notes', () => {
    expect(lr2RankIndex(0, 0)).toBeUndefined();
  });
});

describe('rank ops', () => {
  it.each([
    [178, LR2_OP.RESULT_RANK_AAA],
    [160, LR2_OP.RESULT_RANK_AAA + 1],
    [10, LR2_OP.RESULT_RANK_F],
    [0, LR2_OP.RESULT_RANK_AAA + 8],
  ])('lights the result rank of %i of 200 points: op %i', (exScore, op) => {
    expect(resolveLR2ResultRankOp(LR2_OP.RESULT_RANK_AAA, exScore, 100)).toBe(op);
    expect(resolveLR2ResultRankOp(LR2_OP.RESULT_RANK_2P_AAA, exScore, 100)).toBe(op + 10);
  });

  it('reads 308 on a chart without notes', () => {
    expect(resolveLR2ResultRankOp(LR2_OP.RESULT_RANK_AAA, 0, 0)).toBe(308);
  });

  it('lights every rank the EX score has secured over the whole chart', () => {
    expect(resolveLR2SecuredRankOps(0, 100)).toEqual([LR2_OP.RANK_SECURED_AAA + 7]);
    // LR2 lights F (227) alone, while nothing above it is secured.
    expect(resolveLR2SecuredRankOps(120, 100)).toEqual([223, 224, 225, 226]);
    expect(resolveLR2SecuredRankOps(200, 100)).toEqual([220, 221, 222, 223, 224, 225, 226]);
    expect(resolveLR2SecuredRankOps(0, 0)).toEqual([]);
  });

  it.each([
    [150, 90, LR2_OP.RESULT_WIN],
    [90, 150, LR2_OP.RESULT_LOSE],
    [90, 90, LR2_OP.RESULT_DRAW],
  ])('names the player ahead at %i to %i: op %i', (exScore, other, op) => {
    const ops = resolveLR2ScoreOps(lr2TargetStats(exScore, 100, 100), lr2TargetStats(other, 100, 100));
    expect(ops.filter((lit) => lit >= 352 && lit <= 354)).toEqual([op]);
  });

  it('keeps the updated rank (340-347) on the player’s own play', () => {
    const own = lr2TargetStats(200, 100, 100);
    const ops = resolveLR2ScoreOps(lr2TargetStats(100, 100, 100), own, own);
    expect(ops).toContain(LR2_OP.UPDATED_RANK_AAA);
    expect(ops).toContain(LR2_OP.RESULT_RANK_2P_AAA);
  });
});

describe('paces', () => {
  const player: LR2PlayerStats = lr2PlayerStats(
    { ...createEmptyScore(100), perfect: 40, great: 10, exScore: 90 },
    { combo: 50, maxCombo: 50, gauge: 100 },
  );
  const best = { exScore: 80, finalEXScore: 160 };
  const target = { exScore: 95, finalEXScore: 189 };

  it.each([
    [LR2_NUM.HIGH_SCORE, 80, 0],
    [LR2_NUM.TARGET_SCORE, 95, 0],
    [LR2_NUM.HIGH_SCORE_DIFF, 10, 90],
    [LR2_NUM.TARGET_SCORE_DIFF, -5, 90],
    [LR2_NUM.HIGH_SCORE_RATE, 40, 0],
    [LR2_NUM.HIGH_SCORE_RATE_AFTERDOT, 0, 0],
    [LR2_NUM.TARGET_SCORE_RATE, 47, 0],
    [LR2_NUM.TARGET_SCORE_RATE_AFTERDOT, 50, 0],
  ])('reads number %i as %i, and as %i without a record or a target', (num, value, none) => {
    expect(resolveLR2PaceNumber(num, player, { best, target })).toBe(value);
    expect(resolveLR2PaceNumber(num, player, {})).toBe(none);
  });

  it.each([
    [LR2_BARGRAPH.EXSCORE, 0.45, 0.45],
    // 90 points over the 50 notes judged is on course for 180 of 200.
    [LR2_BARGRAPH.EXSCORE_PREDICTED, 0.9, 0.9],
    [LR2_BARGRAPH.HIGH_SCORE, 0.4, 0],
    [LR2_BARGRAPH.HIGH_SCORE_FINAL, 0.8, 0],
    [LR2_BARGRAPH.TARGET_SCORE, 0.475, 0],
    [LR2_BARGRAPH.TARGET_SCORE_FINAL, 0.945, 0],
  ])('fills graph %i to %d, and to %d without a record or a target', (type, value, none) => {
    expect(resolveLR2PaceBargraph(type, player, { best, target }, undefined)).toBeCloseTo(value);
    expect(resolveLR2PaceBargraph(type, player, {}, undefined)).toBeCloseTo(none);
  });

  it('gives graph 14 to the 2P player of a BATTLE and leaves other ids alone', () => {
    const rival = lr2TargetStats(150, 100, 100);
    expect(resolveLR2PaceBargraph(LR2_BARGRAPH.TARGET_SCORE, player, { target }, rival)).toBe(0.75);
    expect(resolveLR2PaceBargraph(LR2_BARGRAPH.PLAY_PROGRESS, player, {}, undefined)).toBeUndefined();
    expect(resolveLR2PaceNumber(LR2_NUM.EXSCORE, player, {})).toBeUndefined();
  });
});

describe('resolveLR2PlayerBargraph', () => {
  const first = lr2PlayerStats(
    { ...createEmptyScore(200), perfect: 100, great: 50, good: 20, bad: 10, poor: 4, exScore: 250, score: 150_000 },
    { combo: 0, maxCombo: 80, gauge: 0 },
  );
  it.each([
    [20, 0.5],
    [21, 0.25],
    [22, 0.1],
    [23, 0.05],
    [24, 0.02],
    [25, 0.4],
    // The money score over 200000 (LR2's bargraph.txt).
    [26, 0.75],
    [27, 0.625],
  ])('fills 1P graph %i to %d and leaves the empty second player’s at 0', (type, value) => {
    expect(resolveLR2PlayerBargraph(type, first, lr2EmptyStats(200))).toBeCloseTo(value);
    expect(resolveLR2PlayerBargraph(type + 10, first, lr2EmptyStats(200))).toBe(0);
    expect(resolveLR2PlayerBargraph(type + 10, lr2EmptyStats(200), first)).toBeCloseTo(value);
  });
});

describe('FAST and SLOW', () => {
  const counts = lr2FastSlowOf({
    GREAT: { early: 5, late: 3 },
    GOOD: { early: 2, late: 1 },
    BAD: { early: 1, late: 0 },
  });

  it('counts the GREATs, GOODs and BADs by side of the beat', () => {
    expect(counts).toEqual({ fast: 8, slow: 4 });
    expect(lr2FastSlowOf({})).toEqual({ fast: 0, slow: 0 });
  });

  it.each([
    [212, 8],
    [214, 4],
    [216, 6],
    [218, 90],
    [213, undefined],
  ])('reads number %i as %s', (num, value) => {
    expect(resolveLR2FastSlowNumber(num, counts, 6, 90)).toBe(value);
  });

  it('shares graphs 48 / 49 and 58 / 59 between SLOW and FAST', () => {
    expect(resolveLR2FastSlowBargraph(LR2_BARGRAPH.SLOW_1P, counts, undefined)).toBeCloseTo(4 / 12);
    expect(resolveLR2FastSlowBargraph(LR2_BARGRAPH.FAST_1P, counts, undefined)).toBeCloseTo(8 / 12);
    expect(resolveLR2FastSlowBargraph(LR2_BARGRAPH.FAST_2P, counts, undefined)).toBe(0);
    expect(resolveLR2FastSlowBargraph(LR2_BARGRAPH.FAST_2P, undefined, counts)).toBeCloseTo(8 / 12);
    expect(resolveLR2FastSlowBargraph(LR2_BARGRAPH.EXSCORE, counts, counts)).toBeUndefined();
  });
});

it('counts the notes never reached and the empty POORs among the misses', () => {
  const failed = lr2PlayerStats(
    { ...createEmptyScore(100), perfect: 30, bad: 4, poor: 10, emptyPoor: 3, exScore: 60 },
    { combo: 0, maxCombo: 0, gauge: 0, judgedPoor: 7 },
  );
  // 41 notes judged, 59 never reached, 4 BAD and 10 POOR.
  expect(lr2MissCount(failed)).toBe(73);
});
