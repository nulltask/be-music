import { recordPlayFromResult } from '@be-music/player-engine/records';
import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_GAUGE_MODE } from '../elements/gauge.ts';
import { BEATORAJA_NUM, BEATORAJA_OP, BEATORAJA_TEXT } from '../runtime-ids.ts';
import {
  beatorajaAverageDurationMs,
  beatorajaEarlyLateFromTimings,
  beatorajaTimingStats,
  resolveBeatorajaResultGaugeGraph,
  resolveBeatorajaResultGaugePercent,
  resolveBeatorajaResultGaugeState,
  resolveBeatorajaResultGraphValue,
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

/** A run's result, with the BP the result builder reads off its score (`recordPlayFromResult`). */
function facts(overrides: Partial<BeatorajaResultFacts> = {}): BeatorajaResultFacts {
  const run = {
    score: { total: 10, perfect: 6, great: 2, good: 1, bad: 0, poor: 1, exScore: 14, score: 140_000 },
    fast: 3,
    slow: 2,
    maxCombo: 8,
    cleared: true,
    lamp: 'HARD' as const,
    finalGauge: { current: 64, max: 100, border: 0, total: 300 },
    gaugeType: 'HARD',
    gaugeHistory: [
      { progress: 0, value: 100 },
      { progress: 1, value: 64 },
    ],
    scoreHistory: [
      { progress: 0, exScore: 0 },
      { progress: 1, exScore: 14 },
    ],
    judgeTimings: TIMINGS,
    ...overrides,
  };
  const { score, maxCombo, cleared, judgedPoor } = run;
  const { missCount } = recordPlayFromResult({
    score: { ...score, emptyPoor: score.emptyPoor ?? 0 },
    maxCombo,
    cleared,
    ...(judgedPoor !== undefined ? { judgedPoor } : {}),
  });
  return { missCount, ...run };
}

function input(overrides: Partial<BeatorajaResultInput> = {}): BeatorajaResultInput {
  return { result: facts(), ...overrides };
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
    // The early / late judgments but PERFECT: two GREATs that were not late and a GOOD early, a BAD and a POOR late.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALEARLY, result)).toBe(3);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALLATE, result)).toBe(2);
  });

  it('counts the early / late rows from the timings, the MISS rows the empty POORs', () => {
    const { score } = facts();
    const result = input({ result: facts({ score: { ...score, emptyPoor: 5 } }) });
    // Of the 6 PERFECTs one was late; the notes without a timing were autoplayed, which counts as early.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_PERFECT, result)).toBe(5);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_PERFECT, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_GREAT, result)).toBe(2);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_GOOD, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_BAD, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_POOR, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_MISS, result)).toBe(5);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_MISS, result)).toBe(0);
    // A run that kept neither counts nor timings has no early or late judgment to show, only its FAST / SLOW counts.
    const { judgeTimings: _timings, ...untimed } = facts();
    const none = input({ result: untimed });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_PERFECT, none)).toBe(0);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_PERFECT, none)).toBe(0);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALEARLY, none)).toBe(3);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALLATE, none)).toBe(2);
    // A play's own early / late counts win over counting the timings.
    const counted = input({ result: facts({ earlyLate: { PERFECT: { early: 4, late: 5 } } }) });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_PERFECT, counted)).toBe(4);
  });

  it('reads the mean, positive when early, and standard deviation of the timings in whole milliseconds', () => {
    const result = input({
      result: facts({
        judgeTimings: [
          { deltaMs: -10.5, judge: 'GREAT' },
          { deltaMs: -21.25, judge: 'GOOD' },
          // Past the 150 ms the distribution reaches.
          { deltaMs: 300, judge: 'POOR' },
        ],
      }),
    });
    // 10 and 21 ms: a mean of 15.5 and a deviation of 5.5.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_TIMING, result)).toBe(15);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_TIMING_AFTERDOT, result)).toBe(50);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.STDDEV_TIMING, result)).toBe(5);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.STDDEV_TIMING_AFTERDOT, result)).toBe(50);
    const late = input({ result: facts({ judgeTimings: [{ deltaMs: 15, judge: 'GREAT' }] }) });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_TIMING, late)).toBe(-15);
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
    // The summed judgments alone would tell 15: 5 and the 10 notes never judged.
    const run = facts({ score, maxCombo: 12, course, courseRun: {}, missCount: 16 });
    expect([71, 75, 76].map((id) => resolveBeatorajaResultNumber(id, input({ result: run })))).toEqual([25, 12, 16]);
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
    const course = facts({ courseRun: {}, missCount: 9 });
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

  it('reads the average duration, a note missed or never judged counting 1000 ms', () => {
    // 10 notes: 10 + 6 + 0 + 30 + 14 = 60 ms over five judged, five at 1000 ms.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_DURATION, input())).toBe(506);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_DURATION_AFTERDOT, input())).toBe(0);
    expect(beatorajaAverageDurationMs([{ deltaMs: -12.5, judge: 'GREAT' }], 1)).toBe(12.5);
    expect(beatorajaAverageDurationMs([], 0)).toBeUndefined();
  });

  it("averages a course run's durations over every note of the course, and a stage's over its own", () => {
    const course = { kind: 'grade' as const, title: 'Dan', stages: [{ title: 'a' }, { title: 'b' }] };
    const read = (result: Partial<BeatorajaResultInput['result']>) =>
      [372, 373].map((id) => resolveBeatorajaResultNumber(id, input({ result: facts(result) })));
    // 5060 ms over the 10 notes, as on a stage; without a kept judgment beatoraja's course score has no duration.
    expect(read({ course, courseRun: { playedNotes: 10 } })).toEqual([506, 0]);
    expect(read({ course, courseRun: {}, judgeTimings: undefined })).toEqual([0, 0]);
    // The second stage's 15 notes were never reached: they add no duration, but the notes count.
    const { score } = facts();
    const failed = { course, courseRun: { playedNotes: 10 }, score: { ...score, total: 25 } };
    expect(read(failed)).toEqual([202, 40]);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_TIMING, input({ result: facts(failed) }))).toBe(
      resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_TIMING, input()),
    );
    // A stage that kept no early and late counts leaves the run without them, whatever the others' timings say.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_GREAT, input({ result: facts(failed) }))).toBe(0);
    expect(read({ course: { ...course, stageIndex: 1 } })).toEqual([506, 0]);
  });

  it("reads the run's max combo on 75, and hides what the host does not know", () => {
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.BEST_MAXCOMBO, input())).toBe(8);
    for (const id of [BEATORAJA_NUM.TARGET_SCORE, BEATORAJA_NUM.HISPEED, BEATORAJA_NUM.PLAYCOUNT]) {
      expect(resolveBeatorajaResultNumber(id, input())).toBeUndefined();
    }
  });

  it('compares the run with the best record before it and with the target', () => {
    const result = input({
      previousBest: { lamp: 'EASY', exScore: 16, maxCombo: 6, missCount: 4 },
      target: { exScore: 12, name: 'RANK A' },
    });
    const read = (id: number): number | undefined => resolveBeatorajaResultNumber(id, result);
    // The best EX score, the run less it, the best rate of 20 points.
    expect([150, 170, 152, 172, 183, 184].map(read)).toEqual([16, 16, -2, -2, 80, 0]);
    // The best combo and the run less it; the run's BP (its POOR), the best one and the run less it.
    expect([173, 175, 76, 177, 176, 178].map(read)).toEqual([6, 2, 1, 1, 4, -3]);
    expect(read(371)).toBe(4);
    expect([121, 151, 271, 108, 128, 153, 122, 123].map(read)).toEqual([12, 12, 12, 2, 2, 2, 60, 0]);
    // A first play has no record: its score is compared with 0, and the combo and BP differences hide.
    const first = input({ previousBest: { lamp: 'NO_PLAY' } });
    expect([150, 152, 173, 175, 176, 178, 371].map((id) => resolveBeatorajaResultNumber(id, first))).toEqual([
      0,
      14,
      undefined,
      undefined,
      undefined,
      undefined,
      0,
    ]);
  });

  it("reads the chart's numbers, the player's settings, the clock and the volumes", () => {
    const result = input({
      facts: { bpmRange: { min: 75, max: 300 }, mainBPM: 150, lengthSeconds: 65 },
      playLevel: '11+',
      playConfig: { hiSpeed: 3.42, judgeTimingMs: 4 },
      wallClock: { year: 2026, month: 1, day: 2, hour: 3, minute: 4, second: 5 },
      volumes: { system: 1, key: 0.5, background: 0.25 },
    });
    expect([90, 91, 92, 96, 1163, 1164].map((id) => resolveBeatorajaResultNumber(id, result))).toEqual([
      300, 75, 150, 11, 1, 5,
    ]);
    expect([10, 12, 21, 58].map((id) => resolveBeatorajaResultNumber(id, result))).toEqual([342, 4, 2026, 50]);
  });

  it('reads a gauge without a clear border', () => {
    const result = input({ result: facts({ finalGauge: { current: 42.5, max: 100 }, gaugeType: 'CLASS' }) });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE, result)).toBe(42);
    expect(resolveBeatorajaResultGaugeState(result)).toEqual({
      value: 42.5,
      max: 100,
      border: 0,
      mode: BEATORAJA_GAUGE_MODE.CLASS,
    });
  });

  it("reads the value of a gauge that runs to 120 (107, 407), not a percentage of it, as the play's readouts do", () => {
    const result = input({
      result: facts({ finalGauge: { current: 114.5, max: 120, border: 85 }, gaugeType: 'NORMAL' }),
    });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE, result)).toBe(114);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE_AFTERDOT, result)).toBe(5);
    expect(resolveBeatorajaResultGaugeState(result)).toMatchObject({ value: 114.5, max: 120, border: 85 });
    expect(resolveBeatorajaResultGaugePercent(result)).toBeCloseTo(95.417, 3);
  });

  it("reads the result's gauge border and TOTAL with its value", () => {
    const finalGauge = { current: 76.4, max: 100, border: 80, total: 260 };
    const result = input({ result: facts({ finalGauge, gaugeType: 'NORMAL' }) });
    expect(resolveBeatorajaResultGaugeState(result)).toMatchObject({ value: 76.4, max: 100, border: 80 });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.BMS_TOTAL, { ...result, chartTotal: 300 })).toBe(260);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE_AFTERDOT, result)).toBe(4);
  });
});

describe('resolveBeatorajaResultOps', () => {
  it('lights the ranks, the verdict, the lamp and the judgment-exists ops', () => {
    expect(resolveBeatorajaResultOps(input())).toEqual([
      // Every screen's: no online ranking, a play that saved its score, no result flip.
      BEATORAJA_OP.OFFLINE,
      BEATORAJA_OP.ENABLE_SAVE_SCORE,
      BEATORAJA_OP.NO_SAVE_CLEAR,
      BEATORAJA_OP.DISABLE_RESULT_FLIP,
      BEATORAJA_OP.GAUGE_HARD,
      // The 1P, "now" and result ranks are one property in beatoraja.
      BEATORAJA_OP.P1_RANK_A,
      BEATORAJA_OP.NOW_A_1P,
      BEATORAJA_OP.RESULT_RANK_A_1P,
      // Every generic rank the EX score reaches, A down to F.
      BEATORAJA_OP.RANK_A,
      BEATORAJA_OP.RANK_B,
      BEATORAJA_OP.RANK_C,
      BEATORAJA_OP.RANK_D,
      BEATORAJA_OP.RANK_E,
      BEATORAJA_OP.RANK_F,
      BEATORAJA_OP.RESULT_CLEAR,
      BEATORAJA_OP.CLEAR_LAMP_HARD,
      BEATORAJA_OP.PERFECT_EXIST,
      BEATORAJA_OP.GREAT_EXIST,
      BEATORAJA_OP.GOOD_EXIST,
      BEATORAJA_OP.POOR_EXIST,
      // A first play updates an empty record, whose rank is F.
      BEATORAJA_OP.UPDATE_SCORE,
      BEATORAJA_OP.UPDATE_MAXCOMBO,
      BEATORAJA_OP.UPDATE_MISSCOUNT,
      BEATORAJA_OP.BEST_F_1P,
      BEATORAJA_OP.UPDATE_SCORERANK,
    ]);
  });

  it('lights DISABLE_SAVE_SCORE alone for a play that kept its record as it was', () => {
    const ops = resolveBeatorajaResultOps(input({ savesScore: false, playStyle: 'DOUBLE' }));
    expect(ops.filter((op) => op >= 60 && op <= 62)).toEqual([BEATORAJA_OP.DISABLE_SAVE_SCORE]);
    expect(ops).toContain(BEATORAJA_OP.PLAYSTYLE_DOUBLE);
  });

  it("lights the player's CONSTANT setting", () => {
    const ops = (visualConstant: boolean) => resolveBeatorajaResultOps(input({ playConfig: { visualConstant } }));
    expect(ops(true)).toContain(BEATORAJA_OP.CONSTANT);
    expect(ops(false)).not.toContain(BEATORAJA_OP.CONSTANT);
  });

  it('leaves the AUTOPLAY ops to the play screen', () => {
    // `BooleanPropertyFactory` 32 / 33 ask for a `BMSPlayer`.
    const ops = resolveBeatorajaResultOps(input());
    expect(ops).not.toContain(BEATORAJA_OP.AUTOPLAY_ON);
    expect(ops).not.toContain(BEATORAJA_OP.AUTOPLAY_OFF);
  });

  it('lights what the run did against the record before it and the target', () => {
    const lit = (overrides: Partial<BeatorajaResultInput>): number[] =>
      resolveBeatorajaResultOps(input(overrides)).filter(
        (op) => (op >= 320 && op <= 336) || (op >= 1330 && op <= 1336) || (op >= 352 && op <= 354),
      );
    expect(lit({ previousBest: { exScore: 12, maxCombo: 8, missCount: 0 } })).toEqual([
      BEATORAJA_OP.UPDATE_SCORE,
      BEATORAJA_OP.DRAW_MAXCOMBO,
      // 12 of 20 points is 60 %: rank B.
      BEATORAJA_OP.BEST_AAA_1P + 3,
      BEATORAJA_OP.UPDATE_SCORERANK,
    ]);
    // A first play beats a record of nothing, and has nothing to say about a target it did not have.
    const first: number[] = [
      BEATORAJA_OP.UPDATE_SCORE,
      BEATORAJA_OP.UPDATE_MAXCOMBO,
      BEATORAJA_OP.UPDATE_MISSCOUNT,
      BEATORAJA_OP.BEST_F_1P,
      BEATORAJA_OP.UPDATE_SCORERANK,
    ];
    expect(lit({})).toEqual(first);
    expect(lit({ previousBest: { lamp: 'NO_PLAY' } })).toEqual(first);
    const against = (exScore: number): number[] => lit({ target: { exScore } }).filter((op) => !first.includes(op));
    expect(against(14)).toEqual([BEATORAJA_OP.DRAW_TARGET, BEATORAJA_OP.RESULT_DRAW]);
    expect(against(15)).toEqual([BEATORAJA_OP.RESULT_2P_WIN]);
    expect(against(13)).toEqual([BEATORAJA_OP.UPDATE_TARGET, BEATORAJA_OP.RESULT_1P_WIN]);
  });

  it("lights the target's own rank with a target, and none without one", () => {
    const ranks = (overrides: Partial<BeatorajaResultInput>): number[] =>
      resolveBeatorajaResultOps(input(overrides)).filter((op) => op >= 310 && op <= 317);
    expect(ranks({})).toEqual([]);
    // 18, 12 and 0 of 20 points are ranks AAA, B and F.
    expect([18, 12, 0].map((exScore) => ranks({ target: { exScore } }))).toEqual([[310], [313], [317]]);
  });

  it("lights the chart's ops with its facts, and the BGA setting", () => {
    const ops = resolveBeatorajaResultOps(
      input({ facts: { playVariant: '14', traits: { longNote: false }, difficulty: 4, judgeRank: 2 }, bga: false }),
    );
    expect(ops).toEqual(
      expect.arrayContaining([
        BEATORAJA_OP.KEYSONG_14K,
        BEATORAJA_OP.NO_LN,
        BEATORAJA_OP.DIFFICULTY_ANOTHER,
        BEATORAJA_OP.JUDGE_NORMAL,
        BEATORAJA_OP.BGA_OFF,
      ]),
    );
  });

  it('lights RESULT_FAIL, rank F, a NO PLAY lamp, and the course stage ops', () => {
    const ops = resolveBeatorajaResultOps(
      input({
        result: facts({
          score: { total: 10, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0, score: 0 },
          cleared: false,
          lamp: 'NO_PLAY',
          course: { kind: 'grade', title: 'Dan', stages: [{ title: 'a' }, { title: 'b' }], stageIndex: 1 },
        }),
      }),
    );
    // beatoraja defines 308 for a score of 0 and never lights it: such a score is an F.
    expect(ops).toContain(BEATORAJA_OP.RESULT_RANK_F_1P);
    expect(ops).not.toContain(BEATORAJA_OP.RESULT_RANK_ZERO_1P);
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
    const run = { score, maxCombo: 12, courseRun: {}, missCount: 16 };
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

  it('rates the run 100 % and the record 0 % on a chart without notes', () => {
    // `ScoreDataProperty`: `progressMaximum == 0 ? 1.0f` for the run, `maximumScore == 0 ? 0` for the record.
    const score = { total: 0, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0, score: 0 };
    expect(lit(undefined, { score, maxCombo: 0 })).toEqual([327, 332, 335, 1330, 1331]);
  });
});

describe('the internet ranking of a result', () => {
  const ranking = {
    state: 'loaded',
    sentAtMs: 10,
    sinceMs: 20,
    players: 50,
    clearedPlayers: 40,
    myRank: 25,
    previousRank: 30,
  } as const;

  it('reads the places and the list of a play that was sent', () => {
    const sent = input({ ranking });
    expect([179, 180, 200, 182, 226, 227].map((id) => resolveBeatorajaResultNumber(id, sent))).toEqual([
      25, 50, 50, 30, 40, 80,
    ]);
    expect(resolveBeatorajaResultGraphValue(8, sent)).toBe(0.4);
  });

  it('hides them for a play not sent, online or not', () => {
    expect([179, 180, 182].map((id) => resolveBeatorajaResultNumber(id, input({ online: true })))).toEqual(
      Array(3).fill(undefined),
    );
    expect(resolveBeatorajaResultGraphValue(8, input())).toBe(0);
    expect(resolveBeatorajaResultOps(input({ online: true }))).toContain(BEATORAJA_OP.ONLINE);
    expect(resolveBeatorajaResultOps(input({ online: false }))).toContain(BEATORAJA_OP.OFFLINE);
  });
});

describe('resolveBeatorajaResultText', () => {
  const chartEntry = { title: 'Song', subtitle: 'sub', artist: 'Artist' };

  it('reads the song and skin texts, and a course run its title on the title texts', () => {
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.FULLTITLE, input({ chart: chartEntry }))).toBe('Song sub');
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.SKIN_AUTHOR, input({ skin: { author: 'Maker' } }))).toBe('Maker');
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.TABLE_NAME, input({ chart: chartEntry }))).toBe('');
    // The player's name, and the target's on both the rival's and the target's text.
    const named = input({ playerName: 'DJ', target: { exScore: 1, name: 'RANK AAA' } });
    expect([1, 2, 3].map((id) => resolveBeatorajaResultText(id, named))).toEqual(['RANK AAA', 'DJ', 'RANK AAA']);
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.RIVAL, input())).toBe('');
    // What the run was scored under (1014): its rule and its EX score out of the most.
    const scored = input({ judgeRuleset: 'lr2', result: facts({ gaugeType: undefined }) });
    expect(resolveBeatorajaResultText(BEATORAJA_TEXT.SCORING_RULE, scored)).toBe(
      'Primary: Lunatic Rave 2 / SCORE 14 / 20',
    );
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
  it('fills the score, record, target and judgment bars and draws the score and gauge graphs', () => {
    const result = input({ previousBest: { exScore: 16 }, target: { exScore: 18 } });
    expect([110, 111, 112, 113, 114, 115, 147].map((type) => resolveBeatorajaResultGraphValue(type, result))).toEqual([
      0.7, 0.7, 0.8, 0.8, 0.9, 0.9, 0.7,
    ]);
    expect([140, 141, 142, 143, 144, 145].map((type) => resolveBeatorajaResultGraphValue(type, result))).toEqual([
      0.6, 0.2, 0.1, 0, 0.1, 0.8,
    ]);
    // beatoraja has no gauge bar: 1, 6 and 7 are the select, play and skin-list positions.
    expect([1, 2, 6, 7].map((type) => resolveBeatorajaResultGraphValue(type, result))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(resolveBeatorajaResultGaugePercent(result)).toBe(64);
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

  it("draws the gauge's graph over its border, as the gauge of the graph shown", () => {
    const unreported = { gaugeType: undefined, finalGauge: { current: 64, max: 100 } };
    const result = input({ result: facts(unreported) });
    const graph = resolveBeatorajaResultGaugeGraph(result);
    expect(graph).toEqual({
      mode: BEATORAJA_GAUGE_MODE.NORMAL,
      border: 0.8,
      points: [
        { progress: 0, value: 1 },
        { progress: 1, value: 0.64 },
      ],
      sections: [],
    });
    expect(resolveBeatorajaResultGaugeGraph(result)).toBe(graph);
    const graphOf = (overrides: Partial<BeatorajaResultFacts>) =>
      resolveBeatorajaResultGaugeGraph(input({ result: facts(overrides) }));
    const finalGauge = { current: 64, max: 100, border: 75 };
    expect(graphOf({ gaugeType: 'EASY', finalGauge })).toMatchObject({
      mode: BEATORAJA_GAUGE_MODE.EASY,
      border: 0.75,
    });
    // The graph is of percentages, so a border of 90 on a gauge that runs to 120 is at 75 % too.
    expect(graphOf({ gaugeType: 'EASY', finalGauge: { current: 64, max: 120, border: 90 } })?.border).toBe(0.75);
    // The graph of another gauge has that gauge's border, not the play's.
    expect(graphOf({ gaugeType: 'EASY', finalGauge, gaugeGraphType: 'HARD' })).toMatchObject({
      mode: BEATORAJA_GAUGE_MODE.HARD,
      border: 0,
    });
    expect(graphOf({ gaugeGraphType: 'ASSIST-EASY' })?.border).toBe(0.6);
    expect(graphOf({ gaugeHistory: [] })).toBeUndefined();
    expect(graphOf({ gaugeHistory: undefined })).toBeUndefined();
  });

  it("parts a course's gauge graph where its stages meet", () => {
    const stage = { gaugeHistory: [0, 0.5, 1].map((progress) => ({ progress, value: 50 })) };
    const joined = [0, 0.1, 0.2, 0.2, 0.35, 0.5, 0.5, 1].map((progress) => ({ progress, value: 50 }));
    const course = { kind: 'grade', title: 'Dan', stages: [{ title: '1' }, { title: '2' }, { title: '3' }] } as const;
    // The third stage was never reached: the joined history holds an empty gauge's two samples for it.
    const result = facts({ gaugeHistory: joined, course, courseRun: { stageHistories: [stage, stage] } });
    expect(resolveBeatorajaResultGaugeGraph(input({ result }))?.sections).toEqual([0.2, 0.5]);
    const own = facts({ course, courseRun: { stageHistories: [stage, stage] } });
    expect(resolveBeatorajaResultGaugeGraph(input({ result: own }))?.sections).toEqual([]);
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
    // Late presses are negative, as beatoraja's note time minus press time is.
    expect(beatorajaTimingStats([{ deltaMs: 2 }, { deltaMs: 6 }])).toEqual({ mean: -4, stddev: 2 });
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
  const result = input({ result: facts({ finalGauge: { current: 50, max: 100 }, gaugeType: type }) });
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
