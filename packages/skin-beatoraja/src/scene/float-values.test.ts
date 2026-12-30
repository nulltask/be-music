import { createEmptyJSON } from '@be-music/chart-source';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import {
  resolveBeatorajaDecideFloat,
  resolveBeatorajaPlayFloat,
  resolveBeatorajaResultFloat,
  resolveBeatorajaSelectFloat,
} from './float-values.ts';
import type { BeatorajaChartFacts, BeatorajaScoreInput } from './inputs.ts';
import type { BeatorajaPlayNumberInput } from './play-numbers.ts';
import type { BeatorajaSelectInput } from './select.ts';

const DENSITY = {
  peak: { whole: 21, afterDot: 4 },
  end: { whole: 9, afterDot: 50 },
  average: { whole: 6, afterDot: 5 },
};
const FACTS: BeatorajaChartFacts = {
  playVariant: '7',
  traits: {},
  total: 312.5,
  subartist: '',
  noteBreakdown: { normal: 0, ln: 0, scratch: 0, bss: 0 },
  density: DENSITY,
  lengthSeconds: 0,
};
/** 60 of 100 notes judged: 80 of 120 points so far, of 200 in all. */
const SCORE: BeatorajaScoreInput = {
  total: 100,
  perfect: 30,
  great: 20,
  good: 5,
  bad: 3,
  poor: 2,
  exScore: 80,
  score: 0,
};
const PLAY: BeatorajaPlayNumberInput = {
  combo: 0,
  maxCombo: 0,
  hiSpeed: 3.75,
  score: SCORE,
  gauge: { current: 81.4, max: 100, clearThreshold: 80, effectiveTotal: 300, type: 'NORMAL' },
  chart: { bpm: 130, minBPM: 130, maxBPM: 130, density: DENSITY },
  chartTotal: 300,
  bestEXScore: 150,
};

describe('resolveBeatorajaSelectFloat', () => {
  it("shares out the judgments of the record's best play, and hides them for a record without any", () => {
    const bar = {
      focused: { kind: 'chart', chart: { totalNotes: 100 } },
      folderLabel: '',
      searchText: '',
      list: { keysFilter: 'ALL', sort: 'OFF' },
      judgeTiming: 0,
    } as unknown as BeatorajaSelectInput;
    const judgments = { perfect: 60, great: 30, good: 4, bad: 1, poor: 5, emptyPoor: 3 };
    const read = (record: BeatorajaSelectInput['record']) =>
      [85, 86, 87, 88, 89].map((id) => resolveBeatorajaSelectFloat(id, { ...bar, record }));
    expect(read({ exScore: 150, judgments })).toEqual([0.6, 0.3, 0.04, 0.01, 0.05]);
    expect(read({ exScore: 150 })).toEqual(Array(5).fill(undefined));
  });
});

describe('resolveBeatorajaPlayFloat', () => {
  const read = (id: number, input = PLAY) => resolveBeatorajaPlayFloat(id, input);

  it('rates the score so far, over the chart, and the judgments over the notes', () => {
    expect(read(1102)).toBeCloseTo(80 / 120);
    expect(read(1115)).toBeCloseTo(0.4);
    expect(read(155)).toBeCloseTo(0.4);
    expect([85, 86, 87, 88, 89].map((id) => read(id))).toEqual([0.3, 0.2, 0.05, 0.03, 0.02]);
    expect(read(183)).toBeCloseTo(0.75);
  });

  it("reads 0 for the target's rate without a target", () => {
    expect([122, 135, 157].map((id) => read(id))).toEqual([0, 0, 0]);
    expect(read(122, { ...PLAY, targetEXScore: 100 })).toBeCloseTo(0.5);
  });

  it('reads the hi-speed, the gauge, the densities, the TOTAL and the loading in their own units', () => {
    expect([310, 1107, 360, 362, 367, 368, 165].map((id) => read(id))).toEqual([3.75, 81.4, 21.04, 9.5, 6.05, 300, 1]);
  });

  it('hides the rates before there is a score, and answers no id of a number or a graph', () => {
    const { score: _score, ...before } = PLAY;
    expect([1102, 1115, 85].map((id) => read(id, before))).toEqual([undefined, undefined, undefined]);
    const start = { ...PLAY, score: { ..._score!, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, exScore: 0 } };
    expect([1102, 1115, 85].map((id) => read(id, start))).toEqual([undefined, undefined, undefined]);
    expect([71, 110, 9999].map((id) => read(id))).toEqual([undefined, undefined, undefined]);
  });
});

it("reads the loading progress and the chart's own floats before a play", () => {
  const input = {
    chart: { chart: createEmptyJSON('bms') },
    facts: FACTS,
    progress: 0.25,
    playConfig: { hiSpeed: 2.5 },
  };
  expect([165, 310, 360, 368].map((id) => resolveBeatorajaDecideFloat(id, input))).toEqual([0.25, 2.5, 21.04, 312.5]);
  expect([1102, 1107].map((id) => resolveBeatorajaDecideFloat(id, input))).toEqual([undefined, undefined]);
  expect(resolveBeatorajaDecideFloat(183, input)).toBe(0);
});

it("reads the focused chart's record on the select screen", () => {
  const input = {
    focused: { kind: 'chart' as const, chart: { id: 'a', totalNotes: 100 } as unknown as LibraryChart },
    chart: FACTS,
    folderLabel: '',
    searchText: '',
    list: { keysFilter: 'ALL' as const, sort: 'OFF' as const },
    judgeTiming: 0,
  };
  const record = { exScore: 150 };
  expect(resolveBeatorajaSelectFloat(1115, { ...input, record })).toBeCloseTo(0.75);
  expect(resolveBeatorajaSelectFloat(183, { ...input, record })).toBeCloseTo(0.75);
  expect(resolveBeatorajaSelectFloat(1115, input)).toBeUndefined();
  expect(resolveBeatorajaSelectFloat(368, input)).toBe(312.5);
  // No record keeps the judgment counts.
  expect(resolveBeatorajaSelectFloat(85, { ...input, record })).toBeUndefined();
});

it("reads a result's timings in ms", () => {
  const input = {
    result: {
      score: { ...SCORE, total: 2 },
      maxCombo: 2,
      missCount: 0,
      finalGauge: { current: 81.4, max: 100 },
      cleared: true,
      lamp: 'NORMAL' as const,
      judgeTimings: [
        { deltaMs: -10, judge: 'PERFECT' },
        { deltaMs: 20, judge: 'GREAT' },
      ],
    },
  };
  expect(resolveBeatorajaResultFloat(372, input)).toBeCloseTo(15);
  // A course run's is over every note of the course: here two of its six were played.
  const course = { ...input.result, score: { ...SCORE, total: 6 }, courseRun: { playedNotes: 2 } };
  expect(resolveBeatorajaResultFloat(372, { result: course })).toBeCloseTo(5);
  expect(Math.abs(resolveBeatorajaResultFloat(374, input)!)).toBeCloseTo(5);
  expect(resolveBeatorajaResultFloat(376, input)).toBeCloseTo(15);
  expect(resolveBeatorajaResultFloat(1102, input)).toBeDefined();
});
