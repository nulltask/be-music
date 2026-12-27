import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_NUM, BEATORAJA_OP } from '../runtime-ids.ts';
import type { BeatorajaScoreInput } from './inputs.ts';
import {
  beatorajaChartTotalReadout,
  beatorajaGenericRankOps,
  beatorajaNotesJudged,
  beatorajaScoreRate,
  resolveBeatorajaPlayScoreOps,
  beatorajaNextRankDistance,
  resolveBeatorajaScoreNumber,
  type BeatorajaScoreNumberInput,
} from './score.ts';

const SCORE: BeatorajaScoreInput = {
  total: 100,
  perfect: 60,
  great: 20,
  good: 10,
  bad: 4,
  poor: 6,
  exScore: 140,
  score: 81_234,
  fast: 12,
  slow: 18,
};

function input(overrides: Partial<BeatorajaScoreNumberInput> = {}): BeatorajaScoreNumberInput {
  return {
    score: SCORE,
    gauge: { current: 76.5, max: 100, effectiveTotal: 260.4 },
    combo: 33,
    maxCombo: 57,
    earlyLate: {
      PERFECT: { early: 38, late: 20 },
      GREAT: { early: 7, late: 12 },
      GOOD: { early: 4, late: 6 },
      BAD: { early: 3, late: 1 },
      POOR: { early: 1, late: 5 },
    },
    chartTotal: 300,
    ...overrides,
  };
}

describe('resolveBeatorajaScoreNumber', () => {
  it('reads the score, its rates and the combo', () => {
    const numbers = input();
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.POINT, numbers)).toBe(81_234);
    // 101 is the EX score (beatoraja `createScoreProperty`, LR2 number 101), not a second POINT.
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.SCORE2, numbers)).toBe(140);
    // Both rates are the EX score over every note here (a finished run's, as beatoraja's result reads them): 140 / 200.
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.SCORE_RATE, numbers)).toBe(70);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.SCORE_RATE_AFTERDOT, numbers)).toBe(0);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTAL_RATE, numbers)).toBe(70);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTAL_RATE_AFTERDOT, numbers)).toBe(0);
    const odd = input({ score: { ...SCORE, total: 3, exScore: 5 } });
    // 5 / 6 = 83.333… %, truncated to 83.33 (not the displayed score's rate).
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTAL_RATE, odd)).toBe(83);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTAL_RATE_AFTERDOT, odd)).toBe(33);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.COMBO, numbers)).toBe(33);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.MAXCOMBO_LIVE, numbers)).toBe(57);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALNOTES, numbers)).toBe(100);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALNOTES_LIVE, numbers)).toBe(100);
  });

  it("reads the run's EX score, max combo and rate again under their other ids, and what is left to the next rank", () => {
    const read = (ids: readonly number[], numbers = input()) =>
      ids.map((id) => resolveBeatorajaScoreNumber(id, numbers));
    expect(read([71, 101, 171])).toEqual([140, 140, 140]);
    expect(read([75, 105, 174])).toEqual([57, 57, 57]);
    expect(read([72])).toEqual([200]);
    expect(read([155, 156], input({ score: { ...SCORE, total: 3, exScore: 5 } }))).toEqual([83, 33]);
    // 70 %: AA is 21/27 of 200, 155.5….
    expect(read([154])).toEqual([16]);
    // Nothing before the engine reports a score.
    expect(read([71, 72, 154, 155, 156, 171], input({ score: undefined }))).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('reads the gauge and the TOTAL it runs on', () => {
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.GROOVEGAUGE, input())).toBe(76);
    // `GROOVEGAUGE_AFTERDOT` is one digit there: 76.5 reads 76 and 5.
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.GROOVEGAUGE_AFTERDOT, input())).toBe(5);
    // The gauge's own value, not a percentage of a maximum of 120.
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.GROOVEGAUGE, input({ gauge: { current: 114, max: 120 } }))).toBe(
      114,
    );
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.BMS_TOTAL, input())).toBe(260);
    // Before a gauge reports one, the chart header as written; 0 without either.
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.BMS_TOTAL, input({ gauge: undefined }))).toBe(300);
    expect(
      resolveBeatorajaScoreNumber(BEATORAJA_NUM.BMS_TOTAL, input({ gauge: undefined, chartTotal: undefined })),
    ).toBe(0);
  });

  it('reads the judgment counts, the combo breaks and the FAST / SLOW totals', () => {
    const numbers = input();
    expect(
      [
        BEATORAJA_NUM.PERFECT,
        BEATORAJA_NUM.GREAT,
        BEATORAJA_NUM.GOOD,
        BEATORAJA_NUM.BAD,
        BEATORAJA_NUM.POOR,
        BEATORAJA_NUM.MISS,
      ].map((id) => resolveBeatorajaScoreNumber(id, numbers)),
    ).toEqual([60, 20, 10, 4, 6, 0]);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.COMBOBREAK, numbers)).toBe(10);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.BAD_PLUS_POOR_PLUS_MISS, numbers)).toBe(10);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.POOR_PLUS_MISS, numbers)).toBe(6);
    // Every judgment but PERFECT: 8 (one on time) + 4 + 3 + 1 early, 12 + 6 + 1 + 5 late.
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALEARLY, numbers)).toBe(16);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALLATE, numbers)).toBe(24);
    // LR2's FAST / SLOW counts stand in without the early / late ones.
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALEARLY, input({ earlyLate: undefined }))).toBe(12);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALLATE, input({ earlyLate: undefined }))).toBe(18);
  });

  it("reads the run's own score, maximum, combo and judgments on the best record's ids", () => {
    const read = (id: number): number | undefined => resolveBeatorajaScoreNumber(id, input());
    expect([71, 72, 75, 105, 174].map(read)).toEqual([140, 200, 57, 57, 57]);
    expect([80, 81, 82, 83, 84].map(read)).toEqual([60, 20, 10, 4, 6]);
    expect([85, 86, 87, 88, 89].map(read)).toEqual([60, 20, 10, 4, 6]);
    expect([155, 156].map(read)).toEqual([70, 0]);
    expect(resolveBeatorajaScoreNumber(85, input({ score: undefined }))).toBeUndefined();
  });

  it("reads each judgment's early / late count, MISS the empty POORs as early unless it has its own", () => {
    // Of the PERFECTs two were on time, of the GREATs one: beatoraja counts those early.
    const numbers = input({ score: { ...SCORE, emptyPoor: 7 } });
    expect(
      [
        BEATORAJA_NUM.EARLY_PERFECT,
        BEATORAJA_NUM.LATE_PERFECT,
        BEATORAJA_NUM.EARLY_GREAT,
        BEATORAJA_NUM.LATE_GREAT,
        BEATORAJA_NUM.EARLY_GOOD,
        BEATORAJA_NUM.LATE_GOOD,
        BEATORAJA_NUM.EARLY_BAD,
        BEATORAJA_NUM.LATE_BAD,
        BEATORAJA_NUM.EARLY_POOR,
        BEATORAJA_NUM.LATE_POOR,
        BEATORAJA_NUM.EARLY_MISS,
        BEATORAJA_NUM.LATE_MISS,
      ].map((id) => resolveBeatorajaScoreNumber(id, numbers)),
    ).toEqual([40, 20, 8, 12, 4, 6, 3, 1, 1, 5, 7, 0]);
    const withMiss = input({ earlyLate: { POOR: { early: 1, late: 5 }, MISS: { early: 0, late: 0 } } });
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.EARLY_MISS, withMiss)).toBe(0);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.LATE_MISS, withMiss)).toBe(0);
  });

  it('counts a POOR without a side, the tail of a charge note never pressed, as late', () => {
    const numbers = input({ score: { ...SCORE, poor: 8 } });
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.EARLY_POOR, numbers)).toBe(1);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.LATE_POOR, numbers)).toBe(7);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALEARLY, numbers)).toBe(16);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.TOTALLATE, numbers)).toBe(26);
  });

  it('leaves the mine POORs, which judge no note, out of the early and the late ones', () => {
    const numbers = input({ score: { ...SCORE, poor: 9, minePoor: 3 } });
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.EARLY_POOR, numbers)).toBe(1);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.LATE_POOR, numbers)).toBe(5);
    // A judgment the play has counted before its score came in is not lost.
    const behind = input({ score: { ...SCORE, great: 18 } });
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.EARLY_GREAT, behind)).toBe(7);
  });

  it('reads 0 before the engine reports a score, and undefined for an id it does not cover', () => {
    const empty = input({ score: undefined, gauge: undefined, earlyLate: undefined, combo: 0, maxCombo: 0 });
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.POINT, empty)).toBe(0);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.SCORE_RATE, empty)).toBe(0);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.GROOVEGAUGE, empty)).toBe(0);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.EARLY_GOOD, empty)).toBe(0);
    expect(resolveBeatorajaScoreNumber(BEATORAJA_NUM.HISPEED, empty)).toBeUndefined();
  });
});

describe('beatorajaScoreRate / beatorajaNotesJudged / beatorajaChartTotalReadout', () => {
  it('rates the EX score against twice the notes, truncated to hundredths, 100 % for no notes', () => {
    expect(beatorajaScoreRate(75, 50)).toEqual({ whole: 75, afterDot: 0 });
    // 57 / 100 is exactly 57 %, not the 56.99 % floating point gives.
    expect(beatorajaScoreRate(57, 50)).toEqual({ whole: 57, afterDot: 0 });
    expect(beatorajaScoreRate(2, 3)).toEqual({ whole: 33, afterDot: 33 });
    expect(beatorajaScoreRate(0, 0)).toEqual({ whole: 100, afterDot: 0 });
  });

  it('counts the EX score left to the next rank, and to the highest EX score from AAA on', () => {
    // 27 notes: the steps are every 6 EX score, from 6 (below E) to 48 (AAA) of 54.
    expect([0, 5, 6, 41, 42, 47].map((exScore) => beatorajaNextRankDistance(exScore, 27))).toEqual([6, 1, 6, 1, 6, 1]);
    expect([48, 53, 54].map((exScore) => beatorajaNextRankDistance(exScore, 27))).toEqual([6, 1, 0]);
    // The distance is rounded up: AAA of 20 is 17.7….
    expect(beatorajaNextRankDistance(16, 10)).toBe(2);
    // beatoraja reckons in `float`, which leaves 1.0000001 here.
    expect(beatorajaNextRankDistance(29, 27)).toBe(2);
    expect(beatorajaNextRankDistance(0, 0)).toBe(0);
  });

  it("measures a running play's distance over the notes judged so far, from the rank its rate over every note is at", () => {
    // 20 of 200 is 10 %, below 3/27: 3/27 of the 40 points judged so far less 10 % of them is 0.4….
    expect(beatorajaNextRankDistance(20, 100, 20)).toBe(1);
    expect(beatorajaNextRankDistance(0, 100, 0)).toBe(0);
  });

  it('counts the notes judged so far', () => {
    expect(beatorajaNotesJudged(SCORE)).toBe(100);
    expect(beatorajaNotesJudged({ perfect: 1, great: 0, good: 2, bad: 0, poor: 3 })).toBe(6);
  });

  it('counts a mine hit in the POORs and the BP, and not in the notes judged or the combo breaks', () => {
    const score = { ...SCORE, bad: 1, poor: 6, minePoor: 4, emptyPoor: 3 };
    const read = (id: number) => resolveBeatorajaScoreNumber(id, { score, combo: 0, maxCombo: 0 });
    const { perfect, great, good } = SCORE;
    expect(beatorajaNotesJudged(score)).toBe(perfect + great + good + 1 + 2);
    expect([BEATORAJA_NUM.POOR, BEATORAJA_NUM.COMBOBREAK, BEATORAJA_NUM.BAD_PLUS_POOR_PLUS_MISS].map(read)).toEqual([
      6, 3, 10,
    ]);
  });

  it('prefers the TOTAL the gauge runs on, floored', () => {
    // A bmson `total: 100` is a percentage; the readout shows the resolved TOTAL, as beatoraja does after
    // `BMSPlayerRule.validate`.
    expect(beatorajaChartTotalReadout({ effectiveTotal: 176.8 }, 100)).toBe(176);
    expect(beatorajaChartTotalReadout({ effectiveTotal: 160.9 }, 200)).toBe(160);
  });

  it('falls back to the chart header without a resolved gauge, and is undefined with neither', () => {
    expect(beatorajaChartTotalReadout(undefined, 320)).toBe(320);
    expect(beatorajaChartTotalReadout({ effectiveTotal: 0 }, 200.7)).toBe(200);
    expect(beatorajaChartTotalReadout(undefined, undefined)).toBeUndefined();
  });
});

describe('beatorajaGenericRankOps', () => {
  const GENERIC = [
    BEATORAJA_OP.RANK_AAA,
    BEATORAJA_OP.RANK_AA,
    BEATORAJA_OP.RANK_A,
    BEATORAJA_OP.RANK_B,
    BEATORAJA_OP.RANK_C,
    BEATORAJA_OP.RANK_D,
    BEATORAJA_OP.RANK_E,
    BEATORAJA_OP.RANK_F,
  ];
  /** The generic rank ops of an EX score over 9 notes (18 points: one point is 1.5 / 27). */
  const ofNine = (exScore: number): number[] => beatorajaGenericRankOps({ exScore, total: 9 });

  it("lights every rank the EX score reaches, as beatoraja's qualifyRank does: AAA lights all eight", () => {
    expect(ofNine(18)).toEqual(GENERIC);
    // 16 of 18 is exactly 24/27: AAA, and every rank below it.
    expect(ofNine(16)).toEqual(GENERIC);
    // 15 is AA: every rank but AAA.
    expect(ofNine(15)).toEqual(GENERIC.slice(1));
    // 12 is exactly 18/27: A down to F.
    expect(ofNine(12)).toEqual(GENERIC.slice(2));
    // 4 is exactly 6/27: E and F; 3 is F alone.
    expect(ofNine(4)).toEqual([BEATORAJA_OP.RANK_E, BEATORAJA_OP.RANK_F]);
    expect(ofNine(3)).toEqual([BEATORAJA_OP.RANK_F]);
  });

  it('lights F for any score on a chart with notes, and nothing on a chart without', () => {
    expect(ofNine(0)).toEqual([BEATORAJA_OP.RANK_F]);
    expect(beatorajaGenericRankOps({ exScore: 0, total: 0 })).toEqual([]);
  });
});

describe('resolveBeatorajaPlayScoreOps', () => {
  const RANGE_OPS: readonly number[] = [
    BEATORAJA_OP.P1_BAND_0_9,
    BEATORAJA_OP.P1_BAND_10_19,
    BEATORAJA_OP.P1_BAND_20_29,
    BEATORAJA_OP.P1_BAND_30_39,
    BEATORAJA_OP.P1_BAND_40_49,
    BEATORAJA_OP.P1_BAND_50_59,
    BEATORAJA_OP.P1_BAND_60_69,
    BEATORAJA_OP.P1_BAND_70_79,
    BEATORAJA_OP.P1_BAND_80_89,
    BEATORAJA_OP.P1_BAND_90_99,
    BEATORAJA_OP.P1_BAND_100,
  ];
  const rangesLit = (ops: readonly number[]): number[] => ops.filter((op) => RANGE_OPS.includes(op));

  it('lights the rank and now-rank ops of the EX score with the judgment-exists ops', () => {
    const ops = resolveBeatorajaPlayScoreOps(SCORE, { current: 50, max: 100, clearThreshold: 80 });
    // 70 % is rank A (6/9 ≈ 66.7 %): the 1P, now-rank and result ops name it, the generic ones light it and every rank
    // below.
    expect(ops).toContain(BEATORAJA_OP.P1_RANK_A);
    expect(ops).toContain(BEATORAJA_OP.NOW_A_1P);
    expect(ops).toContain(BEATORAJA_OP.RESULT_RANK_A_1P);
    expect(ops.filter((op) => op >= BEATORAJA_OP.RANK_AAA && op <= BEATORAJA_OP.RANK_F)).toEqual([
      BEATORAJA_OP.RANK_A,
      BEATORAJA_OP.RANK_B,
      BEATORAJA_OP.RANK_C,
      BEATORAJA_OP.RANK_D,
      BEATORAJA_OP.RANK_E,
      BEATORAJA_OP.RANK_F,
    ]);
    expect(ops).toEqual(
      expect.arrayContaining([
        BEATORAJA_OP.PERFECT_EXIST,
        BEATORAJA_OP.GREAT_EXIST,
        BEATORAJA_OP.GOOD_EXIST,
        BEATORAJA_OP.BAD_EXIST,
        BEATORAJA_OP.POOR_EXIST,
      ]),
    );
    // MISS is the empty POORs, not the missed notes.
    expect(ops).not.toContain(BEATORAJA_OP.MISS_EXIST);
    expect(resolveBeatorajaPlayScoreOps({ ...SCORE, emptyPoor: 1 }, undefined)).toContain(BEATORAJA_OP.MISS_EXIST);
    expect(ops).not.toContain(BEATORAJA_OP.GAUGE_NOW_AT_MAX_1P);
  });

  it("lights the gauge's range (230-240), not the EX score's, as beatoraja and LR2 do", () => {
    // EX score 70 %, gauge 50 %: the 50-59 % op, not 70-79 %.
    expect(rangesLit(resolveBeatorajaPlayScoreOps(SCORE, { current: 50, max: 100 }))).toEqual([
      BEATORAJA_OP.P1_BAND_50_59,
    ]);
    const at = (current: number, max = 100): number[] =>
      rangesLit(resolveBeatorajaPlayScoreOps(SCORE, { current, max }));
    expect(at(0)).toEqual([BEATORAJA_OP.P1_BAND_0_9]);
    expect(at(9.9)).toEqual([BEATORAJA_OP.P1_BAND_0_9]);
    expect(at(10)).toEqual([BEATORAJA_OP.P1_BAND_10_19]);
    expect(at(30)).toEqual([BEATORAJA_OP.P1_BAND_30_39]);
    expect(at(99.9)).toEqual([BEATORAJA_OP.P1_BAND_90_99]);
    expect(at(100)).toEqual([BEATORAJA_OP.P1_BAND_100]);
    // A gauge of another maximum ranges over its own maximum.
    expect(at(48, 120)).toEqual([BEATORAJA_OP.P1_BAND_40_49]);
  });

  it('lights the border op while the gauge would clear, whatever the EX score', () => {
    const border = (current: number, clearThreshold: number): boolean =>
      resolveBeatorajaPlayScoreOps(SCORE, { current, max: 100, clearThreshold }).includes(
        BEATORAJA_OP.P1_BAND_BORDER_OR_MORE,
      );
    expect(border(80, 80)).toBe(true);
    expect(border(79.9, 80)).toBe(false);
    // A survival gauge (border 0) qualifies while above 0.
    expect(border(2, 0)).toBe(true);
    expect(border(0, 0)).toBe(false);
    // An EX score of 85 % on a gauge below its border does not.
    expect(
      resolveBeatorajaPlayScoreOps({ ...SCORE, exScore: 170 }, { current: 60, max: 100, clearThreshold: 80 }),
    ).not.toContain(BEATORAJA_OP.P1_BAND_BORDER_OR_MORE);
  });

  it('lights the full-gauge op at the maximum', () => {
    expect(resolveBeatorajaPlayScoreOps(SCORE, { current: 100, max: 100 })).toContain(BEATORAJA_OP.GAUGE_NOW_AT_MAX_1P);
  });

  it('ranks the 1P and now-rank ops over the notes judged so far, none before the first judgment', () => {
    const rankOps = (score: Partial<BeatorajaScoreInput>): number[] =>
      resolveBeatorajaPlayScoreOps({ ...SCORE, ...score }, undefined).filter(
        (op) =>
          (op >= BEATORAJA_OP.P1_RANK_AAA && op <= BEATORAJA_OP.P1_RANK_F) ||
          (op >= BEATORAJA_OP.NOW_AAA_1P && op <= BEATORAJA_OP.NOW_F_1P),
      );
    const nothingJudged = { perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0 };
    // beatoraja rates a play on a judgment alone; its rate is 100 % while only empty POORs have been judged.
    expect(rankOps(nothingJudged)).toEqual([]);
    expect(resolveBeatorajaPlayScoreOps({ ...SCORE, ...nothingJudged }, undefined)).not.toContain(BEATORAJA_OP.RANK_F);
    expect(rankOps({ ...nothingJudged, emptyPoor: 1 })).toEqual([BEATORAJA_OP.P1_RANK_AAA, BEATORAJA_OP.NOW_AAA_1P]);
    // 10 PGREATs of the chart's 100 notes: AAA over the notes judged, not the F of the EX score over every note.
    expect(rankOps({ ...nothingJudged, perfect: 10, exScore: 20 })).toEqual([
      BEATORAJA_OP.P1_RANK_AAA,
      BEATORAJA_OP.NOW_AAA_1P,
    ]);
    // 9 notes judged, 18 points: 16 is exactly 24/27, AAA; 15 is AA. 4 is exactly 6/27, E; 3 is F.
    const judged = (exScore: number): number[] => rankOps({ ...nothingJudged, perfect: 7, great: 2, exScore });
    expect(judged(16)).toContain(BEATORAJA_OP.P1_RANK_AAA);
    expect(judged(15)).toContain(BEATORAJA_OP.P1_RANK_AA);
    expect(judged(4)).toContain(BEATORAJA_OP.P1_RANK_E);
    expect(judged(3)).toEqual([BEATORAJA_OP.P1_RANK_F, BEATORAJA_OP.NOW_F_1P]);
  });

  it('lights no gauge op without a gauge, and no rank without notes', () => {
    expect(
      resolveBeatorajaPlayScoreOps(
        { total: 0, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0, score: 0 },
        undefined,
      ),
    ).toEqual([]);
    expect(rangesLit(resolveBeatorajaPlayScoreOps(SCORE, { current: 0, max: 0 }))).toEqual([]);
  });
});

it.each([
  ['ASSIST-EASY', [42, 1046]],
  ['EASY', [42, 1046]],
  ['NORMAL', [42]],
  ['HARD', [43]],
  ['EX-HARD', [43, 1046]],
  ['HAZARD', [43, 1046]],
  ['CLASS', [43]],
  ['EXCLASS', [43, 1046]],
  ['EXHARDCLASS', [43, 1046]],
] as const)('uses the actual %s gauge class for play frame ops', (type, expected) => {
  for (const max of [100, 200]) {
    const ops = resolveBeatorajaPlayScoreOps(SCORE, { current: 50, max, type });
    expect(ops.filter((op) => [42, 43, 1046].includes(op))).toEqual(expected);
  }
});

it('keeps note POOR, empty POOR and the combined miss readouts distinct', () => {
  const numbers = input({ score: { ...SCORE, bad: 2, poor: 3, emptyPoor: 7 } });
  expect([BEATORAJA_NUM.POOR, 420, 425, 426, 427].map((id) => resolveBeatorajaScoreNumber(id, numbers))).toEqual([
    3, 7, 5, 10, 12,
  ]);
  expect(resolveBeatorajaScoreNumber(420, input({ score: undefined }))).toBe(0);
});
