import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_GAUGE_MODE } from '../elements/gauge.ts';
import { BEATORAJA_NUM, BEATORAJA_OP, BEATORAJA_TEXT } from '../runtime-ids.ts';
import {
  beatorajaEarlyLateFromTimings,
  beatorajaTimingStats,
  resolveBeatorajaResultGaugePercent,
  resolveBeatorajaResultGaugeState,
  resolveBeatorajaResultGraphValue,
  resolveBeatorajaResultJudgeGraph,
  resolveBeatorajaResultNumber,
  resolveBeatorajaResultOps,
  resolveBeatorajaResultText,
  type BeatorajaResultFacts,
  type BeatorajaResultInput,
} from './result.ts';

const TIMINGS = [
  { deltaMs: -10, judge: 'PERFECT' },
  { deltaMs: 6, judge: 'PERFECT' },
  { deltaMs: 0, judge: 'GREAT' },
  { deltaMs: -30, judge: 'GOOD' },
  { deltaMs: 20, judge: 'POOR' },
  { deltaMs: 14, judge: 'BAD' },
];

function facts(overrides: Partial<BeatorajaResultFacts> = {}): BeatorajaResultFacts {
  return {
    score: { total: 10, perfect: 6, great: 2, good: 1, bad: 0, poor: 1, exScore: 14, score: 140_000 },
    fast: 3,
    slow: 2,
    maxCombo: 8,
    cleared: true,
    lamp: 'HARD',
    gaugeHistory: [
      { progress: 0, value: 100 },
      { progress: 1, value: 64 },
    ],
    judgeTimings: TIMINGS,
    ...overrides,
  };
}

function input(overrides: Partial<BeatorajaResultInput> = {}): BeatorajaResultInput {
  return {
    result: facts(),
    gauge: { current: 64, max: 100, clearThreshold: 0, effectiveTotal: 300, type: 'HARD' },
    ...overrides,
  };
}

describe('resolveBeatorajaResultNumber', () => {
  it("reads the run's score numbers, its max combo as the combo too", () => {
    const result = input();
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.POINT, result)).toBe(140_000);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.SCORE2, result)).toBe(14);
    // A result rates the run over every note on both 102 and 115, as beatoraja's result does.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.SCORE_RATE, result)).toBe(70);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTAL_RATE, result)).toBe(70);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.COMBO, result)).toBe(8);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.MAXCOMBO_LIVE, result)).toBe(8);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE, result)).toBe(64);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.BMS_TOTAL, result)).toBe(300);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALEARLY, result)).toBe(3);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALLATE, result)).toBe(2);
  });

  it('counts the early / late rows from the timings, the MISS rows reading POOR', () => {
    const result = input();
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_PERFECT, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_PERFECT, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_GREAT, result)).toBe(0);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_GOOD, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_BAD, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_POOR, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_MISS, result)).toBe(1);
    // A play's own early / late counts win over counting the timings.
    const counted = input({ result: facts({ earlyLate: { PERFECT: { early: 4, late: 5 } } }) });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_PERFECT, counted)).toBe(4);
  });

  it('reads the mean (unsigned) and standard deviation of the timings', () => {
    const result = input({
      result: facts({
        judgeTimings: [
          { deltaMs: -10.5, judge: 'GREAT' },
          { deltaMs: -20.25, judge: 'GOOD' },
        ],
      }),
    });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_TIMING, result)).toBe(15);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_TIMING_AFTERDOT, result)).toBe(37);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.STDDEV_TIMING, result)).toBe(4);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.STDDEV_TIMING_AFTERDOT, result)).toBe(87);
  });

  it("reads the run's EX score, max combo and BP on 71, 75 and 76 and on their copies 171, 174 and 177", () => {
    // Not the displayed score (140 000), and not a best record as on LR2.
    const score = {
      total: 10,
      perfect: 5,
      great: 1,
      good: 1,
      bad: 1,
      poor: 2,
      emptyPoor: 4,
      exScore: 11,
      score: 140_000,
    };
    const result = input({ result: facts({ score, maxCombo: 5 }) });
    expect([71, 75, 76].map((id) => resolveBeatorajaResultNumber(id, result))).toEqual([11, 5, 7]);
    expect([171, 174, 177].map((id) => resolveBeatorajaResultNumber(id, result))).toEqual([11, 5, 7]);
  });

  it('counts the notes a run that ended early never judged in its BP (76)', () => {
    const score = { total: 10, perfect: 3, great: 0, good: 0, bad: 1, poor: 2, emptyPoor: 1, exScore: 6, score: 6 };
    const missCount = (overrides: Partial<BeatorajaResultFacts['score']>) =>
      resolveBeatorajaResultNumber(76, input({ result: facts({ score: { ...score, ...overrides } }) }));
    expect(missCount({})).toBe(4 + 4);
    // A mine hit in LR2's POOR judges no note.
    expect(missCount({ minePoor: 1 })).toBe(4 + 5);
    // The branches a chart with `#CONDITIONAL` blocks took hold 7 notes.
    expect(missCount({ playedNoteCount: 7 })).toBe(4 + 1);
  });

  it("counts each empty POOR once in the BP (76) where LR2's POOR folds them in", () => {
    const score = { total: 10, perfect: 7, great: 0, good: 0, bad: 1, poor: 5, emptyPoor: 3, exScore: 14, score: 14 };
    expect(resolveBeatorajaResultNumber(76, input({ result: facts({ score, judgedPoor: 2 }) }))).toBe(6);
  });

  it("reads a course run's EX score, course max combo and BP on 71, 75 and 76", () => {
    const score = { total: 30, perfect: 10, great: 5, good: 1, bad: 2, poor: 2, emptyPoor: 1, exScore: 25, score: 25 };
    const course = { kind: 'grade' as const, title: 'Dan', stages: [{ title: 'a' }, { title: 'b' }] };
    const run = facts({ score, maxCombo: 12, course, courseRun: { missCount: 16 } });
    expect([71, 75, 76].map((id) => resolveBeatorajaResultNumber(id, input({ result: run })))).toEqual([25, 12, 16]);
    // Without the run's own BP it is counted from the summed judgments: 5 and the 10 notes never judged.
    expect(resolveBeatorajaResultNumber(76, input({ result: { ...run, courseRun: {} } }))).toBe(15);
  });

  it('compares the run with no record, as beatoraja does without a stored one', () => {
    const result = input();
    const read = (ids: readonly number[]) => ids.map((id) => resolveBeatorajaResultNumber(id, result));
    // The record's EX score is 0 and the difference from it the whole EX score.
    expect(read([150, 170])).toEqual([0, 0]);
    expect(read([152, 172])).toEqual([14, 14]);
    // The record's max combo and BP, and the differences from them, draw nothing.
    expect(read([173, 175, 176, 178])).toEqual([undefined, undefined, undefined, undefined]);
    // The run is a HARD clear, and the record NO PLAY.
    expect(read([370, 371])).toEqual([6, 0]);
  });

  it('compares the run with the record from before it', () => {
    const previousBest = { lamp: 'EASY' as const, exScore: 10, maxCombo: 9, missCount: 4 };
    const read = (ids: readonly number[], overrides: Partial<BeatorajaResultInput> = {}) =>
      ids.map((id) => resolveBeatorajaResultNumber(id, input({ previousBest, ...overrides })));
    expect(read([150, 170, 173, 176])).toEqual([10, 10, 9, 4]);
    // The run (EX score 14, max combo 8, BP 1) less the record: a worse run reads below 0.
    expect(read([152, 172, 175, 178])).toEqual([4, 4, -1, -3]);
    expect(read([370, 371])).toEqual([6, 4]);
    // The run's own numbers stay the run's.
    expect(read([71, 75, 76, 171, 174, 177])).toEqual([14, 8, 1, 14, 8, 1]);
    // A course run is compared with the course's record by its own BP.
    const course = facts({ courseRun: { missCount: 9 } });
    expect(read([152, 175, 178], { result: course })).toEqual([4, -1, 5]);
  });

  it('draws no max combo or BP of a record that keeps none', () => {
    const read = (previousBest: BeatorajaResultInput['previousBest']) =>
      [150, 152, 173, 175, 176, 178].map((id) => resolveBeatorajaResultNumber(id, input({ previousBest })));
    // An assisted play may leave a lamp alone.
    const nothing = [undefined, undefined, undefined, undefined];
    expect(read({ lamp: 'ASSIST_EASY' })).toEqual([0, 14, ...nothing]);
    // beatoraja reads a max combo of 0 as none, and a BP of 0 as a BP.
    expect(read({ lamp: 'FAILED', exScore: 0, maxCombo: 0, missCount: 0 })).toEqual([
      0,
      14,
      undefined,
      undefined,
      0,
      1,
    ]);
  });

  it("reads the record's score rate over the chart's notes on 183 and 184", () => {
    const read = (previousBest: BeatorajaResultInput['previousBest'], total: number) =>
      [183, 184].map((id) =>
        resolveBeatorajaResultNumber(
          id,
          input({
            result: facts({ score: { ...facts().score, total } }),
            ...(previousBest !== undefined ? { previousBest } : {}),
          }),
        ),
      );
    // 5 of 6 is 83.33 %, 11 of 20 is 55 %.
    expect(read({ lamp: 'EASY', exScore: 5 }, 3)).toEqual([83, 33]);
    expect(read({ lamp: 'EASY', exScore: 11 }, 10)).toEqual([55, 0]);
    // No record, a record with a lamp alone and a chart without notes read 0.
    expect(read(undefined, 10)).toEqual([0, 0]);
    expect(read({ lamp: 'ASSIST_EASY' }, 10)).toEqual([0, 0]);
    expect(read({ lamp: 'EASY', exScore: 5 }, 0)).toEqual([0, 0]);
  });

  it('reads the highest EX score, the distance to the next rank and the rate again on 72 and 154-156', () => {
    // 14 of 20 is 70 %: AA (21/27, 77.7 %) takes 16.
    expect([72, 154, 155, 156].map((id) => resolveBeatorajaResultNumber(id, input()))).toEqual([20, 2, 70, 0]);
    const score = { total: 3, perfect: 2, great: 1, good: 0, bad: 0, poor: 0, exScore: 5, score: 5 };
    const third = input({ result: facts({ score }) });
    // The same rate as 115 / 116: 5 of 6 is 83.33 %.
    expect([115, 116, 155, 156].map((id) => resolveBeatorajaResultNumber(id, third))).toEqual([83, 33, 83, 33]);
  });

  it('reads 0 for the numbers nothing feeds yet', () => {
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TARGET_SCORE, input())).toBe(0);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.HISPEED, input())).toBe(0);
  });

  it("falls back on the result's gauge percentage without the engine's gauge", () => {
    const result = input({ gauge: undefined, result: facts({ gauge: 42.5, gaugeType: 'CLASS' }) });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE, result)).toBe(42);
    expect(resolveBeatorajaResultGaugeState(result)).toEqual({
      value: 42.5,
      max: 100,
      border: 0,
      mode: BEATORAJA_GAUGE_MODE.CLASS,
    });
  });

  it("reads the result's gauge border and TOTAL with its percentage", () => {
    const result = input({
      gauge: undefined,
      result: facts({ gauge: 76.4, gaugeType: 'NORMAL', gaugeBorder: 80, gaugeTotal: 260 }),
    });
    expect(resolveBeatorajaResultGaugeState(result)).toMatchObject({ value: 76.4, max: 100, border: 80 });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.BMS_TOTAL, { ...result, chartTotal: 300 })).toBe(260);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE_AFTERDOT, result)).toBe(40);
  });
});

describe('resolveBeatorajaResultOps', () => {
  it('lights the ranks, the verdict, the lamp and the judgment-exists ops', () => {
    expect(resolveBeatorajaResultOps(input())).toEqual([
      BEATORAJA_OP.GAUGE_HARD,
      BEATORAJA_OP.P1_RANK_A,
      // Every generic rank the EX score reaches, A down to F.
      BEATORAJA_OP.RANK_A,
      BEATORAJA_OP.RANK_B,
      BEATORAJA_OP.RANK_C,
      BEATORAJA_OP.RANK_D,
      BEATORAJA_OP.RANK_E,
      BEATORAJA_OP.RANK_F,
      BEATORAJA_OP.RESULT_RANK_A_1P,
      BEATORAJA_OP.RESULT_CLEAR,
      BEATORAJA_OP.CLEAR_LAMP_HARD,
      BEATORAJA_OP.PERFECT_EXIST,
      BEATORAJA_OP.GREAT_EXIST,
      BEATORAJA_OP.GOOD_EXIST,
      BEATORAJA_OP.POOR_EXIST,
      BEATORAJA_OP.MISS_EXIST,
      BEATORAJA_OP.AUTOPLAY_OFF,
      // A first play updates an empty record, whose rank is F.
      BEATORAJA_OP.UPDATE_SCORE,
      BEATORAJA_OP.UPDATE_MAXCOMBO,
      BEATORAJA_OP.UPDATE_MISSCOUNT,
      BEATORAJA_OP.UPDATE_SCORERANK,
      BEATORAJA_OP.BEST_F_1P,
    ]);
  });

  it('lights AUTOPLAY_ON in place of AUTOPLAY_OFF for a full AUTO play', () => {
    const ops = resolveBeatorajaResultOps(input({ result: facts({ autoPlay: true }) }));
    expect(ops).toContain(BEATORAJA_OP.AUTOPLAY_ON);
    expect(ops).not.toContain(BEATORAJA_OP.AUTOPLAY_OFF);
  });

  it('lights RESULT_FAIL, the zero rank, NO PLAY without a lamp, and the course stage ops', () => {
    const ops = resolveBeatorajaResultOps(
      input({
        result: facts({
          score: { total: 10, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0, score: 0 },
          cleared: false,
          lamp: undefined,
          course: { kind: 'grade', title: 'Dan', stages: [{ title: 'a' }, { title: 'b' }], stageIndex: 1 },
        }),
      }),
    );
    expect(ops).toContain(BEATORAJA_OP.RESULT_RANK_ZERO_1P);
    expect(ops).toContain(BEATORAJA_OP.RESULT_FAIL);
    expect(ops).toContain(BEATORAJA_OP.CLEAR_LAMP_NOPLAY);
    expect(ops).toContain(BEATORAJA_OP.MODE_COURSE);
    expect(ops).toContain(BEATORAJA_OP.COURSE_STAGE_FINAL);
  });
});

describe('the ops that compare a run with the record from before it', () => {
  const RECORD_OPS = [320, 321, 322, 323, 324, 325, 326, 327, 330, 331, 332, 335, 1330, 1331, 1332, 1335];
  /** The record ops lit for the run of {@link facts}: EX score 14 of 20, max combo 8, BP 1. */
  const lit = (previousBest: BeatorajaResultInput['previousBest'], overrides: Partial<BeatorajaResultFacts> = {}) =>
    resolveBeatorajaResultOps(
      input({ result: facts(overrides), ...(previousBest !== undefined ? { previousBest } : {}) }),
    )
      .filter((op) => RECORD_OPS.includes(op))
      .sort((a, b) => a - b);
  const record = { lamp: 'EASY' as const, exScore: 14, maxCombo: 8, missCount: 1 };

  it('lights the updated op of each part of the record the run beat, and no op of the ones it did not reach', () => {
    // 10 of 20 is rank C.
    expect(lit({ ...record, exScore: 10, maxCombo: 7, missCount: 2 })).toEqual([324, 330, 331, 332, 335]);
    // 18 of 20 is AAA.
    expect(lit({ ...record, exScore: 18, maxCombo: 9, missCount: 0 })).toEqual([320]);
    // Each part is compared on its own.
    expect(lit({ ...record, exScore: 18, maxCombo: 7 })).toEqual([320, 331, 1332]);
  });

  it('lights the equalled ops of a run that matches the record', () => {
    expect(lit(record)).toEqual([322, 1330, 1331, 1332, 1335]);
  });

  it('compares the score rank by the rate: a better score within a rank updates it', () => {
    // 14 and 15 of 20 are both rank A.
    const score = { ...facts().score, exScore: 15 };
    expect(lit(record, { score })).toEqual([322, 330, 335, 1331, 1332]);
  });

  it('compares a first play with an empty record: EX score and max combo 0, no BP, rank F', () => {
    expect(lit(undefined)).toEqual([327, 330, 331, 332, 335]);
    // A run that scored nothing equals the empty record, but any BP is below none.
    const nothing = { total: 10, perfect: 0, great: 0, good: 0, bad: 0, poor: 10, exScore: 0, score: 0 };
    expect(lit(undefined, { score: nothing, maxCombo: 0 })).toEqual([327, 332, 1330, 1331, 1335]);
  });

  it('compares a run with a record that keeps a lamp alone as with none', () => {
    expect(lit({ lamp: 'ASSIST_EASY' })).toEqual(lit(undefined));
    // A record of 0 is not one that is missing: a BP of 0 can only be equalled.
    const zero = { lamp: 'FAILED' as const, exScore: 0, maxCombo: 0, missCount: 0 };
    expect(lit(zero)).toEqual([327, 330, 331, 335]);
    const perfect = { total: 10, perfect: 10, great: 0, good: 0, bad: 0, poor: 0, exScore: 20, score: 200_000 };
    expect(lit(zero, { score: perfect, maxCombo: 10 })).toEqual([327, 330, 331, 335, 1332]);
  });

  it("compares a course run with the course's record by the run's own BP", () => {
    const score = { total: 30, perfect: 10, great: 5, good: 1, bad: 2, poor: 2, emptyPoor: 1, exScore: 25, score: 25 };
    const run = { score, maxCombo: 12, courseRun: { missCount: 16 } };
    // 24 of 60 is rank D.
    const course = { lamp: 'NORMAL' as const, exScore: 24, maxCombo: 12, missCount: 16 };
    expect(lit(course, run)).toEqual([325, 330, 335, 1331, 1332]);
    expect(lit({ ...course, missCount: 15 }, run)).toEqual([325, 330, 335, 1331]);
  });

  it('puts the record on the rank its EX score reaches, on 27ths', () => {
    const score = { ...facts().score, total: 27 };
    const rankOf = (exScore: number) => lit({ ...record, exScore }, { score }).find((op) => op < 330);
    // Of 54: 48 (24 / 27) is AAA, 42 AA, 36 A, 30 B, 24 C, 18 D, 12 E.
    expect([54, 48, 47, 42, 41, 36, 30, 24, 18, 12, 11, 0].map(rankOf)).toEqual([
      320, 320, 321, 321, 322, 322, 323, 324, 325, 326, 327, 327,
    ]);
  });

  it('lights no rank and no score rank op on a chart without notes', () => {
    const score = { total: 0, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0, score: 0 };
    expect(lit(undefined, { score, maxCombo: 0 })).toEqual([332, 1330, 1331]);
  });
});

describe('resolveBeatorajaResultText', () => {
  const chartEntry = { title: 'Song', subtitle: 'sub', artist: 'Artist' };

  it('reads the song and skin texts, and a course run its title on the title texts', () => {
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.FULLTITLE, input({ chart: chartEntry }))).toBe('Song sub');
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.SKIN_AUTHOR, input({ skin: { author: 'Maker' } }))).toBe('Maker');
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.TABLE_NAME, input({ chart: chartEntry }))).toBeUndefined();
    const course = { kind: 'grade' as const, title: 'Dan', stages: [{ title: 'a' }, { title: 'b' }] };
    const run = input({ chart: chartEntry, result: facts({ course }) });
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.TITLE, run)).toBe('Dan');
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.FULLTITLE, run)).toBe('Dan');
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.ARTIST, run)).toBe('Artist');
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.COURSE1_TITLE + 1, run)).toBe('b');
    // A stage's result keeps the stage's chart on the title.
    const stage = input({ chart: chartEntry, result: facts({ course: { ...course, stageIndex: 0 } }) });
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.TITLE, stage)).toBe('Song');
  });
});

describe('result graphs', () => {
  it('fills the gauge and EX-rate bars', () => {
    const result = input();
    expect(resolveBeatorajaResultGraphValue(1, result)).toBe(0.64);
    expect(resolveBeatorajaResultGraphValue(6, result)).toBe(0.64);
    expect(resolveBeatorajaResultGraphValue(7, result)).toBe(0.7);
    expect(resolveBeatorajaResultGraphValue(2, result)).toBeUndefined();
    expect(resolveBeatorajaResultGaugePercent(result)).toBe(64);
    expect(resolveBeatorajaResultGraphValue(110, result)).toBe(0.7);
    expect(resolveBeatorajaResultGaugeState(result)).toMatchObject({ value: 64, mode: BEATORAJA_GAUGE_MODE.HARD });
  });

  it("fills the bars of the record's score rate (112, 113)", () => {
    const read = (overrides: Partial<BeatorajaResultInput>) =>
      [112, 113].map((type) => resolveBeatorajaResultGraphValue(type, input(overrides)));
    expect(read({ previousBest: { lamp: 'EASY', exScore: 11 } })).toEqual([0.55, 0.55]);
    expect(read({})).toEqual([0, 0]);
    expect(read({ previousBest: { lamp: 'ASSIST_EASY' } })).toEqual([0, 0]);
    const score = { ...facts().score, total: 0 };
    expect(read({ previousBest: { lamp: 'EASY', exScore: 11 }, result: facts({ score }) })).toEqual([0, 0]);
  });

  it('fills the score rate bar of a chart without notes, as number 115 reads 100 there', () => {
    const score = { total: 0, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0, score: 0 };
    const empty = input({ result: facts({ score }) });
    expect(resolveBeatorajaResultGraphValue(110, empty)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTAL_RATE, empty)).toBe(100);
  });

  it('keeps the HYPER level bar of the select screen empty', () => {
    expect(resolveBeatorajaResultGraphValue(107, input())).toBe(0);
  });

  it('draws the note kinds, the counts and the FAST / SLOW counts as judge graphs', () => {
    const breakdown = { normal: 7, ln: 1, scratch: 2, bss: 0 };
    const result = input({ breakdown });
    expect(resolveBeatorajaResultJudgeGraph(0, result)).toEqual([7, 1, 2, 0]);
    expect(resolveBeatorajaResultJudgeGraph(1, result)).toEqual([6, 2, 1, 0, 1]);
    expect(resolveBeatorajaResultJudgeGraph(2, result)).toEqual([3, 2]);
    expect(resolveBeatorajaResultJudgeGraph(0, input())).toBeUndefined();
    expect(resolveBeatorajaResultJudgeGraph(3, result)).toBeUndefined();
  });
});

describe('timing statistics', () => {
  it('counts early and late per judgment and keeps the counts per timing list', () => {
    const counts = beatorajaEarlyLateFromTimings(TIMINGS);
    expect(counts).toEqual({
      PERFECT: { early: 1, late: 1 },
      GREAT: { early: 0, late: 0 },
      GOOD: { early: 1, late: 0 },
      BAD: { early: 0, late: 1 },
      POOR: { early: 0, late: 1 },
    });
    expect(beatorajaEarlyLateFromTimings(TIMINGS)).toBe(counts);
  });

  it('reads 0 and 0 without timings', () => {
    expect(beatorajaTimingStats([])).toEqual({ mean: 0, stddev: 0 });
    expect(beatorajaTimingStats([{ deltaMs: 2 }, { deltaMs: 6 }])).toEqual({ mean: 4, stddev: 2 });
  });
});

it.each([
  ['NORMAL', [42]],
  ['EASY', [42, 1046]],
  ['HARD', [43]],
  ['EX-HARD', [43, 1046]],
  ['CLASS', [43]],
  ['EXCLASS', [43, 1046]],
  ['EXHARDCLASS', [43, 1046]],
] as const)('uses the final %s gauge class for result ops', (type, expected) => {
  const result = input({ gauge: undefined, result: facts({ gauge: 50, gaugeType: type }) });
  expect(resolveBeatorajaResultOps(result).filter((op) => [42, 43, 1046].includes(op))).toEqual(expected);
});

it('reads empty POOR separately on results, including an LR2 folded POOR display', () => {
  const score = { ...facts().score, bad: 2, poor: 3, emptyPoor: 7 };
  const result = input({ result: facts({ score }) });
  expect([BEATORAJA_NUM.POOR, 420, 426, 427].map((id) => resolveBeatorajaResultNumber(id, result))).toEqual([
    3, 7, 10, 12,
  ]);
  const lr2 = input({ result: facts({ score: { ...score, poor: 10 }, judgedPoor: 3 }) });
  expect([BEATORAJA_NUM.POOR, 420, 426, 427].map((id) => resolveBeatorajaResultNumber(id, lr2))).toEqual([
    3, 7, 10, 12,
  ]);
  expect(lr2.result.score.poor).toBe(10);
});
