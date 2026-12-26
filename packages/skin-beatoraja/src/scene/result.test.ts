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
    scoreHistory: [
      { progress: 0, exScore: 0 },
      { progress: 1, exScore: 14 },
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
    // The early / late judgments but PERFECT: a GOOD early, a BAD and a POOR late.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALEARLY, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.TOTALLATE, result)).toBe(2);
  });

  it('counts the early / late rows from the timings, the MISS rows the empty POORs', () => {
    const { score } = facts();
    const result = input({ result: facts({ score: { ...score, emptyPoor: 5 } }) });
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_PERFECT, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_PERFECT, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_GREAT, result)).toBe(0);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_GOOD, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_BAD, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_POOR, result)).toBe(1);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.EARLY_MISS, result)).toBe(5);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.LATE_MISS, result)).toBe(0);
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

  it('reads the average duration, a note missed or never judged counting 1000 ms', () => {
    // 10 notes: 10 + 6 + 0 + 30 + 14 = 60 ms over five judged, five at 1000 ms.
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_DURATION, input())).toBe(506);
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.AVERAGE_DURATION_AFTERDOT, input())).toBe(0);
    expect(beatorajaAverageDurationMs([{ deltaMs: -12.5, judge: 'GREAT' }], 1)).toBe(12.5);
    expect(beatorajaAverageDurationMs([], 0)).toBeUndefined();
  });

  it("reads the run's max combo on 75, and hides what the host does not know", () => {
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.BEST_MAXCOMBO, input())).toBe(8);
    for (const id of [
      BEATORAJA_NUM.TARGET_SCORE,
      BEATORAJA_NUM.HISPEED,
      BEATORAJA_NUM.HIGHSCORE,
      BEATORAJA_NUM.DIFF_HIGHSCORE,
      BEATORAJA_NUM.DIFF_MAXCOMBO,
      BEATORAJA_NUM.TARGET_CLEAR,
      BEATORAJA_NUM.PLAYCOUNT,
    ]) {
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
    expect(resolveBeatorajaResultNumber(BEATORAJA_NUM.GROOVEGAUGE_AFTERDOT, result)).toBe(4);
  });
});

describe('resolveBeatorajaResultOps', () => {
  it('lights the ranks, the verdict, the lamp and the judgment-exists ops', () => {
    expect(resolveBeatorajaResultOps(input())).toEqual([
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
    ]);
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
    // A first play beats a record of nothing.
    expect(lit({ previousBest: { lamp: 'NO_PLAY' } })).toEqual([
      BEATORAJA_OP.UPDATE_SCORE,
      BEATORAJA_OP.UPDATE_MAXCOMBO,
      BEATORAJA_OP.UPDATE_MISSCOUNT,
      BEATORAJA_OP.BEST_F_1P,
      BEATORAJA_OP.UPDATE_SCORERANK,
    ]);
    expect(lit({ target: { exScore: 14 } })).toEqual([BEATORAJA_OP.DRAW_TARGET, BEATORAJA_OP.RESULT_DRAW]);
    expect(lit({ target: { exScore: 15 } })).toEqual([BEATORAJA_OP.RESULT_2P_WIN]);
    expect(lit({ target: { exScore: 13 } })).toEqual([BEATORAJA_OP.UPDATE_TARGET, BEATORAJA_OP.RESULT_1P_WIN]);
    // A host that does not say what the record was lights nothing about it.
    expect(lit({})).toEqual([]);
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

  it('lights RESULT_FAIL, rank F, NO PLAY without a lamp, and the course stage ops', () => {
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
    // beatoraja defines 308 for a score of 0 and never lights it: such a score is an F.
    expect(ops).toContain(BEATORAJA_OP.RESULT_RANK_F_1P);
    expect(ops).not.toContain(BEATORAJA_OP.RESULT_RANK_ZERO_1P);
    expect(ops).toContain(BEATORAJA_OP.RESULT_FAIL);
    expect(ops).toContain(BEATORAJA_OP.CLEAR_LAMP_NOPLAY);
    expect(ops).toContain(BEATORAJA_OP.MODE_COURSE);
    expect(ops).toContain(BEATORAJA_OP.COURSE_STAGE_FINAL);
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

  it("draws the gauge's graph over its border, as the gauge of the graph shown", () => {
    const result = input();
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
    expect(graphOf({ gaugeType: 'EASY', gaugeBorder: 75 })).toMatchObject({
      mode: BEATORAJA_GAUGE_MODE.EASY,
      border: 0.75,
    });
    // The graph of another gauge has that gauge's border, not the play's.
    expect(graphOf({ gaugeType: 'EASY', gaugeBorder: 75, gaugeGraphType: 'HARD' })).toMatchObject({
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
