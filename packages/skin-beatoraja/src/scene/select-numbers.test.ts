import type { LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { BEATORAJA_OP } from '../runtime-ids.ts';
import type { BeatorajaChartFacts } from './inputs.ts';
import {
  resolveBeatorajaSelectGraphValue,
  resolveBeatorajaSelectNumber,
  resolveBeatorajaSelectSliderValue,
} from './select-numbers.ts';
import {
  beatorajaSelectNotes,
  beatorajaSelectScore,
  resolveBeatorajaSelectRecordOps,
  type BeatorajaSelectRecord,
} from './select-record.ts';
import type { BeatorajaSelectInput } from './select.ts';

const chart = (overrides: Partial<LibraryChart> = {}): LibraryChart =>
  ({ id: 'a', title: 'Song', playLevel: '6', totalNotes: 100, ...overrides }) as unknown as LibraryChart;

const course = (stages: readonly (LibraryChart | undefined)[]): LibraryCourse =>
  ({
    id: 'c',
    definition: { name: 'Dan' },
    stages: stages.map((stage) => ({ title: 's', chart: stage })),
  }) as unknown as LibraryCourse;

const FACTS: BeatorajaChartFacts = {
  playVariant: '7',
  traits: {},
  difficulty: 4,
  subartist: '',
  noteBreakdown: { normal: 0, ln: 0, scratch: 0, bss: 0 },
  density: { peak: { whole: 0, afterDot: 0 }, end: { whole: 0, afterDot: 0 }, average: { whole: 0, afterDot: 0 } },
  lengthSeconds: 0,
};
/** 150 of 200 points, 75 %. */
const RECORD: BeatorajaSelectRecord = { exScore: 150, maxCombo: 80, missCount: 5, playCount: 12 };

const input = (overrides: Partial<BeatorajaSelectInput> = {}): BeatorajaSelectInput => ({
  focused: { kind: 'chart', chart: chart() },
  chart: FACTS,
  folderLabel: '',
  searchText: '',
  list: { keysFilter: 'ALL', sort: 'OFF' },
  judgeTiming: 0,
  ...overrides,
});

describe("the select screen's record numbers", () => {
  it('reads the best record of a chart bar on the score numbers', () => {
    const bar = input({ record: RECORD });
    const read = (id: number): number | undefined => resolveBeatorajaSelectNumber(id, bar);
    expect([71, 101, 171, 72, 150, 170].map(read)).toEqual([150, 150, 150, 200, 150, 150]);
    expect([102, 103, 115, 116, 155, 156, 183, 184].map(read)).toEqual([75, 0, 75, 0, 75, 0, 75, 0]);
    expect([75, 105, 174, 76, 177, 77].map(read)).toEqual([80, 80, 80, 5, 5, 12]);
    // No record keeps the judgment counts, the displayed score or the clear count.
    expect([100, 110, 114, 410, 425, 78, 79].map(read)).toEqual(Array(7).fill(undefined));
  });

  it('counts 0 for a bar never played, and hides the rest', () => {
    const read = (id: number): number | undefined => resolveBeatorajaSelectNumber(id, input());
    expect([100, 110, 114, 425, 150, 152, 183].map(read)).toEqual(Array(7).fill(0));
    expect([71, 75, 76, 77, 102, 121].map(read)).toEqual(Array(6).fill(undefined));
  });

  it("reads a course's record over its stages' notes", () => {
    const stages = [chart({ totalNotes: 100 }), chart({ totalNotes: 50 })];
    const bar = input({ focused: { kind: 'course', course: course(stages) }, chart: undefined, record: RECORD });
    expect(beatorajaSelectNotes(bar)).toBe(150);
    expect(beatorajaSelectScore(bar)).toEqual({ exScore: 150, total: 150 });
    expect([74, 102].map((id) => resolveBeatorajaSelectNumber(id, bar))).toEqual([150, 50]);
    // A course with a stage the library lacks has no note count, so no rate either.
    const missing = input({ focused: { kind: 'course', course: course([stages[0], undefined]) }, record: RECORD });
    expect([74, 71, 102].map((id) => resolveBeatorajaSelectNumber(id, missing))).toEqual([undefined, 150, undefined]);
  });

  it('counts the lamps of a folder bar', () => {
    const folder = { label: 'F', charts: [chart(), chart(), chart()] };
    const lamps = {
      NO_PLAY: 1,
      FAILED: 0,
      ASSIST_EASY: 0,
      LIGHT_ASSIST_EASY: 0,
      EASY: 0,
      NORMAL: 0,
      HARD: 2,
      EX_HARD: 0,
      FULL_COMBO: 0,
      PERFECT: 0,
      MAX: 0,
    };
    const bar = input({
      focused: { kind: 'folder', folder } as unknown as BeatorajaSelectInput['focused'],
      chart: undefined,
      folderLamps: { lamps, playable: 3 } as unknown as BeatorajaSelectInput['folderLamps'],
    });
    expect([300, 320, 321, 326, 330].map((id) => resolveBeatorajaSelectNumber(id, bar))).toEqual([3, 1, 0, 2, 0]);
    expect(resolveBeatorajaSelectNumber(326, input())).toBeUndefined();
  });

  it("reads the player's own settings on any bar", () => {
    const bar = input({ focused: undefined, chart: undefined, playConfig: { hiSpeed: 2.5, noteDurationMs: 500 } });
    expect([310, 311, 10, 312, 313].map((id) => resolveBeatorajaSelectNumber(id, bar))).toEqual([2, 50, 250, 500, 300]);
  });

  it("reads a chart bar's judge rank and level on 400 and 45-49, hidden on another bar", () => {
    const bar = input({ chart: { ...FACTS, judgeRank: 1 } });
    expect([400, 45, 49].map((id) => resolveBeatorajaSelectNumber(id, bar))).toEqual([1, 6, 6]);
    const none = input({ focused: undefined, chart: undefined });
    expect([400, 45, 49].map((id) => resolveBeatorajaSelectNumber(id, none))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('resolveBeatorajaSelectRecordOps', () => {
  it("lights the record's rank on every rank op", () => {
    // 75 % is A (18/27 = 66.7 %, 21/27 = 77.8 %).
    expect(resolveBeatorajaSelectRecordOps(input({ record: RECORD }))).toEqual([
      BEATORAJA_OP.P1_RANK_A,
      BEATORAJA_OP.NOW_A_1P,
      BEATORAJA_OP.RESULT_RANK_A_1P,
      BEATORAJA_OP.RANK_A,
      BEATORAJA_OP.RANK_B,
      BEATORAJA_OP.RANK_C,
      BEATORAJA_OP.RANK_D,
      BEATORAJA_OP.RANK_E,
      BEATORAJA_OP.RANK_F,
      BEATORAJA_OP.BEST_AAA_1P + 2,
      BEATORAJA_OP.DRAW_SCORERANK,
    ]);
  });

  it('lights no rank without a record, and nothing for a record without a score', () => {
    expect(resolveBeatorajaSelectRecordOps(input())).toEqual([BEATORAJA_OP.BEST_F_1P, BEATORAJA_OP.UPDATE_SCORERANK]);
    expect(resolveBeatorajaSelectRecordOps(input({ record: { playCount: 3 } }))).toEqual([]);
  });
});

describe("the select screen's bars and sliders", () => {
  it('fills the level bars, each difficulty its own', () => {
    const rate = (type: number, bar = input()): number | undefined => resolveBeatorajaSelectGraphValue(type, bar);
    // Level 6 of the 7-key maximum of 12, on an ANOTHER chart.
    expect([103, 105, 106, 107, 108, 109].map((type) => rate(type))).toEqual([0.5, 0, 0, 0, 0.5, 0]);
    expect(rate(103, input({ chart: { ...FACTS, playVariant: '9' } }))).toBe(6 / 50);
    expect(rate(103, input({ focused: undefined }))).toBe(0);
  });

  it("fills the score and combo bars from the record, and beatoraja's own rates without one", () => {
    const rates = (bar: BeatorajaSelectInput) =>
      [110, 111, 112, 113, 114, 115, 147, 140, 145].map((type) => resolveBeatorajaSelectGraphValue(type, bar));
    expect(rates(input({ record: RECORD }))).toEqual([0.75, 0.75, 0.75, 0.75, 0, 0, 0.75, 0, 0.8]);
    expect(rates(input())).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('moves the list and volume sliders with the same values as the bars', () => {
    const bar = input({ position: { index: 1, count: 4 }, volumes: { system: 1, key: 0.5, background: 0.25 } });
    expect([1, 17, 18, 19].map((type) => resolveBeatorajaSelectSliderValue(type, bar))).toEqual([0.25, 1, 0.5, 0.25]);
  });

  it('rests the sliders of the other screens at 0 and hides an unknown one', () => {
    expect([4, 5, 6, 7, 8, 101, 102].map((type) => resolveBeatorajaSelectSliderValue(type, input()))).toEqual(
      Array.from({ length: 7 }, () => 0),
    );
    expect(resolveBeatorajaSelectSliderValue(9, input())).toBeUndefined();
  });
});
