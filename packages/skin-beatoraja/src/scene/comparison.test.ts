import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_NUM, BEATORAJA_OP } from '../runtime-ids.ts';
import {
  resolveBeatorajaComparisonNumber,
  resolveBeatorajaComparisonOps,
  resolveBeatorajaScoreRateValue,
  type BeatorajaComparedScore,
} from './comparison.ts';

/** A chart of 100 notes, 40 judged: 70 of the 80 points so far. */
const SCORE = { exScore: 70, total: 100 };
const JUDGED = 40;

describe('resolveBeatorajaComparisonNumber', () => {
  const read = (ids: readonly number[], comparison: Parameters<typeof resolveBeatorajaComparisonNumber>[3]) =>
    ids.map((id) => resolveBeatorajaComparisonNumber(id, SCORE, JUDGED, comparison));

  it("compares the score with the best record's share by now", () => {
    // 151 of 200 points come to 60.4 by note 40, cut to 60.
    expect(read([150, 170, 152, 172, 183, 184], { bestEXScore: 151 })).toEqual([151, 151, 10, 10, 75, 50]);
    // A ghost's own pace stands before the share.
    expect(read([150, 152, 172, 183], { bestEXScore: 151, bestPaceEXScore: 72 })).toEqual([151, -2, -2, 75]);
    // A chart without a record is compared with 0.
    expect(read([150, 170, 152, 172, 183, 184], {})).toEqual([0, 0, 70, 70, 0, 0]);
  });

  it("compares the score with the target's pace, and hides without a target", () => {
    const ids = [121, 151, 271, 122, 123, 135, 136, 157, 158, 108, 128, 153];
    expect(read(ids, { targetEXScore: 175 })).toEqual([175, 175, 175, 87, 50, 87, 50, 87, 50, 0, 0, 0]);
    // A ghost's own pace stands before its share of the whole.
    expect(read([108, 128, 153], { targetEXScore: 175, targetPaceEXScore: 75 })).toEqual([-5, -5, -5]);
    expect(read(ids, {})).toEqual(ids.map(() => undefined));
  });

  it('counts the points to the next rank in the notes judged so far', () => {
    // 70 of 200 points is 35 %, between 9/27 (33.3 %) and 12/27 (44.4 %): ceil((12/27 - 0.35) × 80) = 8.
    expect(read([BEATORAJA_NUM.DIFF_NEXTRANK], {})).toEqual([8]);
    // Past AAA, the points missed.
    expect(resolveBeatorajaComparisonNumber(154, { exScore: 190, total: 100 }, 100, {})).toBe(10);
    expect(resolveBeatorajaComparisonNumber(154, undefined, 0, {})).toBe(0);
  });

  it('leaves other ids to their own resolver', () => {
    expect(read([71, 102, 999], { bestEXScore: 1, targetEXScore: 1 })).toEqual([undefined, undefined, undefined]);
  });
});

describe('resolveBeatorajaScoreRateValue', () => {
  it('fills each score bar over the whole chart, 111 over the notes judged', () => {
    const comparison = { bestEXScore: 150, targetEXScore: 180 };
    const rate = (type: number): number | undefined => resolveBeatorajaScoreRateValue(type, SCORE, JUDGED, comparison);
    expect([110, 111, 112, 113, 114, 115, 147].map(rate)).toEqual([0.35, 0.875, 0.3, 0.75, 0.36, 0.9, 0.35]);
    expect(rate(116)).toBeUndefined();
    const ghosts = { ...comparison, bestPaceEXScore: 50, targetPaceEXScore: 80 };
    expect([112, 113, 114].map((type) => resolveBeatorajaScoreRateValue(type, SCORE, JUDGED, ghosts))).toEqual([
      0.25, 0.75, 0.4,
    ]);
  });

  it('rates a chart without notes or a score as beatoraja does: 100 % so far, nothing to compare', () => {
    expect(
      [110, 111, 112, 113, 114, 115, 147].map((type) => resolveBeatorajaScoreRateValue(type, undefined, 0, {})),
    ).toEqual([1, 1, 0, 0, 0, 0, 0]);
  });
});

describe('resolveBeatorajaComparisonOps', () => {
  it("lights the record's rank and whether the rate so far is above it", () => {
    // 156 of 200 is 78 %, AA (21/27 = 77.8 %); 70 of 80 so far is above it.
    expect(resolveBeatorajaComparisonOps(SCORE, JUDGED, { bestEXScore: 156 })).toEqual([
      BEATORAJA_OP.BEST_AAA_1P + 1,
      BEATORAJA_OP.UPDATE_SCORERANK,
    ]);
    // The same rate exactly: 70 / 80 and 175 / 200.
    expect(resolveBeatorajaComparisonOps(SCORE, JUDGED, { bestEXScore: 175 })).toEqual([
      BEATORAJA_OP.BEST_AAA_1P + 1,
      BEATORAJA_OP.DRAW_SCORERANK,
    ]);
    expect(resolveBeatorajaComparisonOps(SCORE, JUDGED, { bestEXScore: 200 })).toEqual([BEATORAJA_OP.BEST_AAA_1P]);
    expect(resolveBeatorajaComparisonOps(SCORE, JUDGED, {})).toEqual([
      BEATORAJA_OP.BEST_F_1P,
      BEATORAJA_OP.UPDATE_SCORERANK,
    ]);
  });

  it('rates a play 0 % before its first judgment, and 100 % with nothing but empty POORs', () => {
    const start = { exScore: 0, total: 100 };
    const rated = (score: BeatorajaComparedScore, bestEXScore?: number): number[] =>
      resolveBeatorajaComparisonOps(score, 0, bestEXScore !== undefined ? { bestEXScore } : {}).slice(1);
    expect(rated(start)).toEqual([BEATORAJA_OP.DRAW_SCORERANK]);
    expect(rated(start, 150)).toEqual([]);
    expect(rated({ ...start, emptyPoor: 1 }, 150)).toEqual([BEATORAJA_OP.UPDATE_SCORERANK]);
    expect(rated({ exScore: 0, total: 0 })).toEqual([BEATORAJA_OP.UPDATE_SCORERANK]);
  });

  it('lights a win, a loss or a draw against a target only', () => {
    const verdict = (targetEXScore: number): number | undefined =>
      resolveBeatorajaComparisonOps(SCORE, 100, { targetEXScore }).at(-1);
    expect([69, 71, 70].map(verdict)).toEqual([
      BEATORAJA_OP.RESULT_1P_WIN,
      BEATORAJA_OP.RESULT_2P_WIN,
      BEATORAJA_OP.RESULT_DRAW,
    ]);
  });
});
