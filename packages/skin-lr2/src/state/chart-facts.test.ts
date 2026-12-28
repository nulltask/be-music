import type { ClearLamp } from '@be-music/player-engine/ruleset';
import type { ChartRankingState } from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { LR2_BARGRAPH, LR2_NUM, LR2_OP } from '../ids/index.ts';
import {
  addLR2ChartFactOps,
  isLR2CatalogGap,
  isLR2RankingPlaceImproved,
  lr2UnansweredNumber,
  resolveLR2ChartFactBargraph,
  resolveLR2ChartFactNumber,
  type LR2ChartFacts,
} from './chart-facts.ts';
import { makeChart, makeChartWith } from './test-support.ts';

const KEYS_7 = ['11', '18'];
const chart = makeChartWith({ channels: KEYS_7, difficulty: 3 }, { totalNotes: 200, playLevel: 11 });

function ops(facts: LR2ChartFacts, of = chart): Set<number> {
  const lit = new Set<number>();
  addLR2ChartFactOps(lit, of, facts);
  return lit;
}

function within(lit: ReadonlySet<number>, from: number, to: number): number[] {
  return [...lit].filter((op) => op >= from && op <= to).sort((a, b) => a - b);
}

describe('addLR2ChartFactOps', () => {
  it.each<[ClearLamp | undefined, number]>([
    [undefined, LR2_OP.LAMP_NO_PLAY],
    ['NO_PLAY', LR2_OP.LAMP_NO_PLAY],
    ['FAILED', LR2_OP.LAMP_FAILED],
    ['EASY', LR2_OP.LAMP_EASY],
    ['NORMAL', LR2_OP.LAMP_NORMAL],
    ['HARD', LR2_OP.LAMP_HARD],
    ['FULL_COMBO', LR2_OP.LAMP_FULL_COMBO],
  ])('lights the lamp %s as op %i alone', (lamp, op) => {
    expect(within(ops(lamp === undefined ? {} : { record: { lamp } }), 100, 105)).toEqual([op]);
  });

  it.each([
    [400, 110],
    [356, 110],
    [355, 111],
    [200, 114],
    [40, 117],
    [0, 117],
  ])('lights the best rank of %i of 400 points as op %i', (exScore, op) => {
    expect(within(ops({ record: { lamp: 'FAILED', exScore } }), 110, 117)).toEqual([op]);
  });

  it('lights no best rank without a play, an EX score or notes', () => {
    expect(within(ops({}), 110, 117)).toEqual([]);
    expect(within(ops({ record: { lamp: 'NO_PLAY', exScore: 300 } }), 110, 117)).toEqual([]);
    expect(within(ops({ record: { lamp: 'EASY' } }), 110, 117)).toEqual([]);
    expect(within(ops({ record: { lamp: 'EASY', exScore: 1 } }, makeChartWith({})), 110, 117)).toEqual([]);
  });

  it.each([
    // [channels, level, op]: the most each key mode shows is 12, 9 and 42.
    [KEYS_7, 12, LR2_OP.LEVEL_WITHIN],
    [KEYS_7, 13, LR2_OP.LEVEL_OVER],
    [['11'], 9, LR2_OP.LEVEL_WITHIN],
    [['11'], 10, LR2_OP.LEVEL_OVER],
  ])('lights the level of %s at %i as op %i', (channels, playLevel, op) => {
    expect(within(ops({}, makeChartWith({ channels }, { playLevel })), 185, 186)).toEqual([op]);
  });

  it('lights the difficulties of the folder, by its charts of the same key mode', () => {
    const siblings = [
      { chart: makeChartWith({ channels: KEYS_7, difficulty: 2 }, { playLevel: 7 }), lamp: 'FULL_COMBO' as const },
      { chart },
      { chart: makeChartWith({ channels: KEYS_7, difficulty: 4 }, { playLevel: 13 }), lamp: 'FAILED' as const },
      { chart: makeChartWith({ channels: KEYS_7, difficulty: 4 }, { playLevel: 14 }), lamp: 'EASY' as const },
      // A 5 KEYS chart of the folder does not count.
      { chart: makeChartWith({ channels: ['11'], difficulty: 5 }, { playLevel: 9 }) },
    ];
    const facts = { siblings, record: { lamp: 'HARD' as const } };
    const lit = ops(facts);
    // BEGINNER and INSANE are missing; the last listed ANOTHER counts, over the level limit.
    expect(within(lit, 70, 79)).toEqual([70, 71, 72, 74, 78]);
    expect(within(lit, 500, 504)).toEqual([500, 504]);
    expect(within(lit, 505, 509)).toEqual([506, 507, 508]);
    expect(within(lit, 510, 514)).toEqual([511, 512]);
    expect(within(lit, 515, 519)).toEqual([518]);
    expect(within(lit, 520, 575)).toEqual([535, 544, 552]);
    expect([45, 46, 47, 48, 49].map((num) => resolveLR2ChartFactNumber(num, chart, facts))).toEqual([
      -1, 7, 11, 14, -1,
    ]);
    expect([5, 6, 7, 8, 9].map((type) => resolveLR2ChartFactBargraph(type, chart, facts))).toEqual([
      0,
      7 / 12,
      11 / 12,
      1,
      0,
    ]);
  });

  it('lights the internet ranking by whether it is loaded and how many players it has', () => {
    expect(within(ops({}), 50, 51)).toEqual([LR2_OP.OFFLINE]);
    expect(within(ops({}), 600, 616)).toEqual([LR2_OP.IR_NONE, LR2_OP.RANKING_EMPTY]);
    const empty = ops({ ranking: { players: 0, clearedPlayers: 0 } });
    expect(within(empty, 600, 616)).toEqual([LR2_OP.IR_NO_PLAYERS, LR2_OP.RANKING_EMPTY]);
    // How the reading of it stands: ONLINE all along, and OFFLINE without one to read.
    const reading = (state: ChartRankingState) => within(ops({ ranking: { state } }), 600, 616);
    expect(reading('waiting')).toEqual([LR2_OP.IR_WAITING, LR2_OP.RANKING_EMPTY]);
    expect(reading('loading')).toEqual([LR2_OP.IR_ACCESSING, LR2_OP.RANKING_EMPTY]);
    expect(reading('failed')).toEqual([LR2_OP.IR_FAILED, LR2_OP.RANKING_EMPTY]);
    expect(reading('none')).toEqual([LR2_OP.IR_NONE, LR2_OP.RANKING_EMPTY]);
    expect(reading('offline')).toEqual([LR2_OP.IR_NONE, LR2_OP.RANKING_EMPTY]);
    expect(ops({ ranking: { state: 'loading' } }).has(LR2_OP.ONLINE)).toBe(true);
    expect(ops({ ranking: { state: 'offline' } }).has(LR2_OP.OFFLINE)).toBe(true);
    const three = ops({ ranking: { players: 3, clearedPlayers: 1 } });
    expect(within(three, 50, 51)).toEqual([LR2_OP.ONLINE]);
    expect(within(three, 600, 616)).toEqual([LR2_OP.IR_LOADED, 611, 612, 613]);
    expect(within(ops({ ranking: { players: 90, clearedPlayers: 1 } }), 611, 616)).toHaveLength(6);
  });

  it('lights the options the chart was cleared with, and the separate lamps cleared above EASY', () => {
    expect(within(ops({}), 118, 145)).toEqual([]);
    const record = { lamp: 'HARD' as const, lr2ClearOptions: (1 << 1) | (1 << 10) | (1 << 16) };
    expect(within(ops({ record }), 118, 145)).toEqual([
      LR2_OP.CLEARED_HARD,
      LR2_OP.CLEARED_RANDOM,
      LR2_OP.CLEARED_NO_EFFECT,
    ]);
    const separateLamps = {
      'd-battle': { lamp: 'HARD' as const },
      'sp-to-dp': { lamp: 'EASY' as const },
      extra: { lamp: 'NORMAL' as const },
    };
    const lamps = ops({ separateLamps });
    expect(within(lamps, 118, 145)).toEqual([LR2_OP.CLEARED_EXTRA_MODE, LR2_OP.CLEARED_DOUBLE_BATTLE]);
    // The chart's own lamp stays NO PLAY.
    expect(within(lamps, 100, 105)).toEqual([LR2_OP.LAMP_NO_PLAY]);
  });

  it('lights the rival’s score, lamp and rank', () => {
    expect(within(ops({}), 620, 657)).toEqual([
      LR2_OP.RANKING_HIDDEN,
      LR2_OP.GHOST_BATTLE_OFF,
      LR2_OP.RIVAL_SCORE_NONE,
      LR2_OP.RIVAL_LAMP_NO_PLAY,
    ]);
    const rival = ops({ rival: { exScore: 360, lamp: 'HARD' } });
    expect(within(rival, 624, 657)).toEqual([
      LR2_OP.RIVAL_SCORE_SHOWN,
      LR2_OP.RIVAL_LAMP_NO_PLAY + 4,
      LR2_OP.RIVAL_RANK_AAA,
    ]);
  });

  it('lights nothing of a chart on another bar', () => {
    const lit = new Set<number>();
    addLR2ChartFactOps(lit, undefined, {});
    expect(within(lit, 70, 186)).toEqual([LR2_OP.DIFFICULTY_UNDEFINED, LR2_OP.NO_TEXT]);
    expect(within(lit, 196, 197)).toEqual([LR2_OP.NO_REPLAY]);
    expect(within(lit, 500, 575)).toEqual([]);
  });
});

describe('resolveLR2ChartFactNumber', () => {
  const facts: LR2ChartFacts = {
    record: {
      lamp: 'HARD',
      exScore: 333,
      maxCombo: 180,
      missCount: 4,
      playCount: 21,
      clearCount: 15,
      failCount: 6,
      score: 170_010,
      judgments: { perfect: 150, great: 33, good: 10, bad: 3, poor: 3, emptyPoor: 1 },
    },
    rival: { name: 'R', exScore: 350, lamp: 'EASY' },
    ranking: { players: 40, clearedPlayers: 30, fullComboPlayers: 4, myRank: 7, previousRank: 9 },
    playerTotals: {
      plays: 50,
      clears: 40,
      fails: 10,
      judgments: { perfect: 5000, great: 3000, good: 700, bad: 90, poor: 80, emptyPoor: 20 },
      combo: 12,
      maxCombo: 1234,
      playSeconds: 6000,
    },
    bpmRange: { min: 90, max: 180.4 },
  };
  it.each([
    // [number, value, without any fact]
    [LR2_NUM.TOTAL_PLAY_COUNT, 50, 0],
    [LR2_NUM.TOTAL_CLEAR_COUNT, 40, 0],
    [LR2_NUM.TOTAL_FAIL_COUNT, 10, 0],
    [LR2_NUM.TOTAL_PERFECT, 5000, 0],
    [LR2_NUM.TOTAL_GREAT, 3000, 0],
    [LR2_NUM.TOTAL_GOOD, 700, 0],
    [LR2_NUM.TOTAL_BAD, 90, 0],
    [LR2_NUM.TOTAL_POOR, 100, 0],
    [LR2_NUM.RUNNING_COMBO, 12, 0],
    [LR2_NUM.RUNNING_COMBO_MAX, 1234, 0],
    [LR2_NUM.PLAY_LEVEL, 11, 11],
    [LR2_NUM.PLAY_LEVEL_ALT, 11, 11],
    [LR2_NUM.BEST_SCORE, 170_010, 0],
    [LR2_NUM.BEST_EXSCORE, 333, 0],
    [LR2_NUM.EXSCORE_MAX, 400, 400],
    [LR2_NUM.BEST_RATE, 83, 0],
    [LR2_NUM.TOTAL_NOTES, 200, 200],
    [LR2_NUM.BEST_MAX_COMBO, 180, 0],
    [LR2_NUM.BEST_MIN_BP, 4, 0],
    [LR2_NUM.PLAY_COUNT, 21, 0],
    [LR2_NUM.CLEAR_COUNT, 15, 0],
    [LR2_NUM.FAIL_COUNT, 6, 0],
    [LR2_NUM.BEST_PERFECT, 150, 0],
    [LR2_NUM.BEST_GREAT, 33, 0],
    [LR2_NUM.BEST_GOOD, 10, 0],
    [LR2_NUM.BEST_BAD, 3, 0],
    [LR2_NUM.BEST_POOR, 4, 0],
    [LR2_NUM.BEST_PERFECT_RATE, 75, 0],
    [LR2_NUM.BEST_GREAT_RATE, 16, 0],
    [LR2_NUM.BEST_GOOD_RATE, 5, 0],
    [LR2_NUM.BEST_BAD_RATE, 1, 0],
    [LR2_NUM.BEST_POOR_RATE, 2, 0],
    [LR2_NUM.MAX_BPM, 180, -1],
    [LR2_NUM.MIN_BPM, 90, -1],
    [LR2_NUM.MAX_BPM_ALT, 180, -1],
    [LR2_NUM.MIN_BPM_ALT, 90, -1],
    [LR2_NUM.IR_RANK, 7, 0],
    [LR2_NUM.IR_PLAYERS, 40, 0],
    [LR2_NUM.IR_CLEAR_RATE, 75, 0],
    [LR2_NUM.RIVAL_EXSCORE_DIFF, -17, 0],
    [LR2_NUM.RESULT_IR_RANK, 7, 0],
    [LR2_NUM.RESULT_IR_PLAYERS, 40, 0],
    [LR2_NUM.RESULT_IR_CLEAR_RATE, 75, 0],
    [LR2_NUM.RESULT_IR_RANK_BEFORE, 9, 0],
    [LR2_NUM.IR_PLAYERS_ALT, 40, 0],
    [LR2_NUM.IR_FULL_COMBO_COUNT, 4, 0],
    [LR2_NUM.IR_FULL_COMBO_RATE, 10, 0],
    [LR2_NUM.IR_REFRESH_WAIT, -1, -1],
    // The rival's numbers repeat the record's 200 higher: its EX score, the highest one, the rate and the notes.
    [LR2_NUM.RIVAL_SCORE + 1, 350, 0],
    [LR2_NUM.RIVAL_SCORE + 2, 400, 0],
    [LR2_NUM.RIVAL_SCORE + 3, 87, 0],
    [LR2_NUM.RIVAL_SCORE + 4, 200, 0],
  ])('reads number %i as %i, and as %i without a record, a rival or a ranking', (num, value, none) => {
    expect(resolveLR2ChartFactNumber(num, chart, facts)).toBe(value);
    expect(resolveLR2ChartFactNumber(num, chart, {})).toBe(none);
  });

  it('counts the plays of the separate lamps with the chart’s', () => {
    const separateLamps = {
      'd-battle': { lamp: 'HARD' as const, playCount: 3, clearCount: 2, failCount: 1 },
      extra: { lamp: 'FAILED' as const, playCount: 1, failCount: 1 },
    };
    const read = (of: LR2ChartFacts) =>
      [LR2_NUM.PLAY_COUNT, LR2_NUM.CLEAR_COUNT, LR2_NUM.FAIL_COUNT, LR2_NUM.BEST_EXSCORE].map((num) =>
        resolveLR2ChartFactNumber(num, chart, of),
      );
    expect(read({ ...facts, separateLamps })).toEqual([25, 17, 8, 333]);
    expect(read({ separateLamps })).toEqual([4, 2, 2, 0]);
  });

  it('reads 0 of a ranking that is not there yet, and 0 seconds to wait while it waits its turn', () => {
    const read = (num: number, ranking: LR2ChartFacts['ranking']) => resolveLR2ChartFactNumber(num, chart, { ranking });
    expect(read(LR2_NUM.IR_PLAYERS, { state: 'loading' })).toBe(0);
    expect(read(LR2_NUM.IR_CLEAR_RATE, { state: 'failed' })).toBe(0);
    expect(read(LR2_NUM.IR_REFRESH_WAIT, { state: 'waiting' })).toBe(0);
    expect(read(LR2_NUM.IR_REFRESH_WAIT, { state: 'loading' })).toBe(-1);
    expect(read(LR2_NUM.IR_PLAYERS, { state: 'offline', players: 3 })).toBe(0);
  });

  it('answers no other number', () => {
    expect(resolveLR2ChartFactNumber(LR2_NUM.EXSCORE, chart, facts)).toBeUndefined();
    expect(resolveLR2ChartFactNumber(9999, chart, facts)).toBeUndefined();
  });
});

describe('resolveLR2ChartFactBargraph', () => {
  const record = {
    exScore: 300,
    maxCombo: 100,
    score: 150_000,
    judgments: { perfect: 120, great: 60, good: 10, bad: 6, poor: 3, emptyPoor: 1 },
  };
  it.each([
    [LR2_BARGRAPH.PLAY_LEVEL, 11 / 12],
    [40, 0.6],
    [41, 0.3],
    [42, 0.05],
    [43, 0.03],
    [44, 0.02],
    [45, 0.5],
    [46, 0.75],
    [47, 0.75],
  ])('fills graph %i to %d', (type, value) => {
    expect(resolveLR2ChartFactBargraph(type, chart, { record })).toBeCloseTo(value);
    expect(resolveLR2ChartFactBargraph(type, undefined, {})).toBe(0);
  });

  it('fills the level over 9 on 5 KEYS and leaves other graphs alone', () => {
    const keys5 = makeChartWith({ channels: ['11'] }, { playLevel: 6 });
    expect(resolveLR2ChartFactBargraph(LR2_BARGRAPH.PLAY_LEVEL, keys5, {})).toBeCloseTo(6 / 9);
    expect(resolveLR2ChartFactBargraph(LR2_BARGRAPH.EXSCORE, keys5, {})).toBeUndefined();
  });
});

it.each([
  // [the place after the play, the place before it, whether op 334 lights]
  [3, 5, true],
  [5, 5, false],
  [6, 5, false],
  // A first place on the ranking is no move up it, and a place lost lights as in LR2.
  [3, undefined, false],
  [undefined, 5, true],
])('tells place %s after %s as a move up the ranking: %s', (myRank, previousRank, improved) => {
  const ranking = {
    ...(myRank !== undefined ? { myRank } : {}),
    ...(previousRank !== undefined ? { previousRank } : {}),
  };
  expect(isLR2RankingPlaceImproved(ranking)).toBe(improved);
  expect(isLR2RankingPlaceImproved({ ...ranking, state: 'offline' })).toBe(false);
});

describe('numbers without a value', () => {
  it.each([
    [LR2_NUM.TOTAL_PLAY_COUNT, 0],
    [LR2_NUM.CLEAR_COUNT, 0],
    [LR2_NUM.COURSE_STAGE1_LEVEL, -1],
    [LR2_NUM.COURSE_STAGE10_LEVEL, -1],
    [LR2_NUM.FPS, undefined],
    [LR2_NUM.SECOND, undefined],
    [9999, undefined],
  ])('reads number %i as %s', (num, value) => {
    expect(lr2UnansweredNumber(num)).toBe(value);
  });

  it('knows what a catalog leaves out', () => {
    const listed = makeChart({ catalogStats: { noteCount: 300 } });
    expect(isLR2CatalogGap(LR2_NUM.TOTAL_NOTES, listed)).toBe(false);
    expect(isLR2CatalogGap(LR2_NUM.MAX_BPM, listed)).toBe(true);
    expect(isLR2CatalogGap(LR2_NUM.TOTAL_NOTES, makeChart({ catalogStats: {} }))).toBe(true);
    expect(isLR2CatalogGap(LR2_NUM.TOTAL_NOTES, makeChart())).toBe(false);
    expect(isLR2CatalogGap(LR2_NUM.PLAY_LEVEL, makeChart({ catalogStats: {} }))).toBe(false);
  });
});
