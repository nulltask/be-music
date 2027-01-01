import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { EMPTY_PLAYER_TOTALS } from '@be-music/player-engine/records';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type PlayResult } from '@be-music/player-scene-model';
import { LR2_NUM, LR2_OP } from '@be-music/skin-lr2/ids';
import { describe, expect, test } from 'vite-plus/test';
import type { DecideFrame, ResultFrame, SelectFrame } from '../types.ts';
import { FrameRate } from '../beatoraja/screen-clock.ts';
import {
  beatorajaButtonIntents,
  PlayIds,
  readDecideIds,
  ResultIds,
  SelectIds,
  withBeatorajaIds,
  type BeatorajaIdReader,
} from './dialect-state.ts';

const json = parseChart('#TITLE a\n#BPM 150\n#LNMODE 2\n#00111:01010101', 'bms');
const chart = { id: 'a', title: 'a', chartPath: 'a.bms', chart: json, bpm: 150, totalNotes: 4 } as LibraryChart;
const clock = { nowMs: 1000, enteredAtMs: 0 } as DecideFrame['clock'];
const options = { ...DEFAULT_PLAY_OPTIONS, longNoteMode: 'HCN', hiSpeed: 2.5, judgeTimingMs: 12 } as const;

/** A beatoraja reader that knows the given numbers. */
function reader(numbers: Record<number, number>, ops: number[] = []): BeatorajaIdReader {
  return { ops, number: (id) => numbers[id], text: () => undefined, button: () => undefined };
}

describe('withBeatorajaIds', () => {
  const state = {
    ops: new Set<number>([LR2_OP.AUTOPLAY_ON]),
    number: (num: number) => (num === LR2_NUM.BPM ? 150 : num === LR2_NUM.BEST_EXSCORE ? 5 : undefined),
    text: () => undefined,
    slider: () => undefined,
    button: () => undefined,
  };

  test('beatoraja answers a number first and LR2 one beatoraja leaves open', () => {
    const merged = withBeatorajaIds(state, reader({ [LR2_NUM.BEST_EXSCORE]: 9, 410: 7 }));
    expect(merged.number(LR2_NUM.BPM)).toBe(150);
    expect(merged.number(LR2_NUM.BEST_EXSCORE)).toBe(9);
    expect(merged.number(410)).toBe(7);
    expect(merged.number(411)).toBeUndefined();
  });

  test('beatoraja answers a slider first where it has one', () => {
    const lr2 = { ...state, slider: (type: number) => type / 100 };
    const merged = withBeatorajaIds(lr2, { ...reader({}), slider: (type) => (type === 4 ? 0.5 : undefined) });
    expect([4, 6].map((type) => merged.slider(type))).toEqual([0.5, 0.06]);
    expect(withBeatorajaIds(lr2, reader({})).slider(4)).toBe(0.04);
  });

  test('beatoraja’s own ops hold, and an op LR2 has keeps LR2’s answer', () => {
    const merged = withBeatorajaIds(state, reader({}, [LR2_OP.AUTOPLAY_OFF, 1242]));
    expect([...merged.ops]).toEqual([LR2_OP.AUTOPLAY_ON, 1242]);
  });

  test('beatoraja answers the shared ops it lights by a rule of its own', () => {
    const lr2 = {
      ...state,
      ops: new Set<number>([
        LR2_OP.RESULT_CLEAR,
        LR2_OP.RANK_1P_AA,
        LR2_OP.GAUGE_1P_100,
        LR2_OP.LANE_COVER_CHANGING_2P,
        LR2_OP.RESULT_WIN,
        LR2_OP.KEY_CONFIG_7_14,
      ]),
    };
    // A first play: an AAA reaches every rank, beats the record's BP (332) and rate (335), and the record is an F (327).
    const ops = [200, 220, 227, 300, 327, 330, 332, 335, 340];
    expect([...withBeatorajaIds(lr2, reader({}, ops)).ops]).toEqual([LR2_OP.RESULT_CLEAR, ...ops]);
    // SUDDEN+ is on (271), and the player's CONSTANT is too (400).
    expect([...withBeatorajaIds(state, reader({}, [271, 400])).ops]).toEqual([LR2_OP.AUTOPLAY_ON, 271, 400]);
  });
});

describe('beatoraja’s ids by screen', () => {
  /** A play that cleared, as far as beatoraja’s result ids read it. */
  const played = {
    chart,
    cleared: true,
    lamp: 'NORMAL',
    maxCombo: 4,
    missCount: 0,
    finalGauge: { current: 80, max: 100 },
    playSeconds: 1,
  };

  test('decide shows the chart’s long-note mode, or the player’s', () => {
    const frame = { clock, chart, playChart: json, playOptions: options } as unknown as DecideFrame;
    expect(readDecideIds(frame, new FrameRate()).button(308)).toBe(1);
    const plain = { ...frame, playChart: parseChart('#00111:01', 'bms') };
    expect(readDecideIds(plain, new FrameRate()).button(308)).toBe(2);
  });

  test('decide, play and result answer bmz-player’s ids too', () => {
    const decide = { clock, chart, playChart: json, playOptions: options, judgeRuleset: 'lr2' };
    const ids = readDecideIds(decide as unknown as DecideFrame, new FrameRate());
    expect([ids.number(1903), ids.text(1987), ids.button(1987), ids.button(1918)]).toEqual([5, 'LR2', 3, 1]);
    expect([...ids.ops]).toEqual(expect.arrayContaining([1906, 1991, 19196]));

    const score = { total: 4, perfect: 3, great: 1, good: 0, bad: 0, poor: 0, exScore: 7, score: 7 };
    const result = { ...played, score, judgeRuleset: 'beatoraja' };
    const shown = new ResultIds({ name: 'skin' }).read({ clock, result, chartFacts: {} } as unknown as ResultFrame);
    expect([shown.text(1974), shown.number(1980), shown.button(1987)]).toEqual(['AA', 0, 0]);
    expect([...shown.ops]).toContain(1986);
  });

  test('select graphs show the chart under the cursor and nothing on another bar', () => {
    const entries = [{ kind: 'chart', chart }, { kind: 'folder' }] as unknown as SelectFrame['entries'];
    const frame = {
      clock,
      entries,
      cursor: 0,
      playOptions: options,
      browse: { searchText: '', path: [], list: { keysFilter: 'all', sort: 'off' } },
      records: { chart: () => undefined, course: () => undefined },
    } as unknown as SelectFrame;
    const ids = new SelectIds({ name: 'skin' });
    ids.read(frame);
    const shown = ids.charts.resolveNoteDistribution?.();
    expect(shown?.buckets.length).toBeGreaterThan(0);
    const tempo = ids.charts.resolveBPMGraphData?.();
    expect(tempo?.segments).toEqual([{ timeMs: 0, bpm: 150 }]);
    // The same readings until the cursor moves, so the graphs are painted once.
    expect(ids.charts.resolveNoteDistribution?.()).toBe(shown);
    expect(ids.charts.resolveBPMGraphData?.()).toBe(tempo);
    ids.read({ ...frame, cursor: 1 });
    expect(ids.charts.resolveNoteDistribution?.()).toBeUndefined();
    expect(ids.charts.resolveBPMGraphData?.()).toBeUndefined();
  });

  test('the BPM graph of a play and of its result is the chart as the scroll modifier left it', () => {
    const lines = ['#BPM 60', '#00111:01', '#00203:F0', '#00211:01'];
    const soflan = parseChart(lines.join('\n'), 'bms');
    const valuesOf = (ids: { charts: PlayIds['charts'] }) =>
      ids.charts.resolveBPMGraphData?.()?.segments.map((segment) => segment.bpm);
    const playOf = (resolvedPlayChart: ReturnType<typeof resolveChart>) =>
      new PlayIds(
        { name: 'skin' },
        { resolvedChart: soflan, chartPlayVariant: '7', resolvedPlayChart } as unknown as ConstructorParameters<
          typeof PlayIds
        >[1],
        { autoPlay: false, judgePlates: 1 },
      );
    expect(valuesOf(playOf(resolveChart(soflan)))).toEqual([60, 240]);
    const scrolled = parseChart([...lines, '#SCROLL01 0.5', '#000SC:01'].join('\n'), 'bms');
    expect(valuesOf(playOf(resolveChart(scrolled)))).toEqual([60, 30, 120]);

    const result = { ...played, score: { total: 2 }, maxCombo: 2, scrollModifier: 'REMOVE' };
    const ids = new ResultIds({ name: 'skin' });
    ids.read({ clock, result, playChart: soflan } as unknown as ResultFrame);
    expect(valuesOf(ids)).toEqual([60]);
  });

  test('result counts early and late judgments and names the lamps', () => {
    const score = { total: 4, perfect: 3, great: 1, good: 0, bad: 0, poor: 0, exScore: 7, score: 7 };
    const result = {
      ...played,
      lamp: 'HARD',
      score,
      earlyLate: { PERFECT: { early: 2, late: 1 }, GREAT: { early: 0, late: 1 } },
    } as unknown as PlayResult;
    const frame = {
      clock,
      result,
      chartFacts: { record: { lamp: 'EASY', exScore: 5 } },
      replaySlots: ['exists', 'none', 'none', 'none'],
    } as unknown as ResultFrame;
    const ids = new ResultIds({ name: 'skin' }).read(frame);
    expect([410, 411, 412, 413].map((id) => ids.number(id))).toEqual([2, 1, 0, 1]);
    // The lamp of the play (370) and of the record before it (371).
    expect([ids.button(370), ids.button(371)]).toEqual([6, 4]);
    expect([...ids.ops]).toEqual(expect.arrayContaining([197, 1196, 1199, 1202]));
  });

  test('select reads the focused chart’s record and the player’s LN MODE', () => {
    const record = { lamp: 'HARD', exScore: 5, maxCombo: 4, missCount: 0, playCount: 3 };
    const frame = {
      clock,
      entries: [{ kind: 'chart', chart }],
      cursor: 0,
      revision: 0,
      playOptions: options,
      browse: { path: [{ label: 'Folder' }], searchText: '', list: { keysFilter: 'ALL', sort: 'TITLE' } },
      records: { chart: () => record, course: () => undefined },
    } as unknown as SelectFrame;
    const ids = new SelectIds({ name: 'skin' }).read(frame);
    expect(ids.button(308)).toBe(2);
    expect(ids.text(1000)).toBe('Folder');
    expect(ids.number(350)).toBe(4);
  });
});

describe('the internet ranking on a CSV skin of beatoraja’s dialect', () => {
  test('beatoraja rules the ops of the ranking and of the rival, which LR2 lights otherwise', () => {
    const lr2 = {
      ops: new Set<number>([601, 602, 603, 605, 607, 608, 610, LR2_OP.AUTOPLAY_ON]),
      number: () => undefined,
      text: () => undefined,
      slider: () => undefined,
      button: () => undefined,
    };
    expect([...withBeatorajaIds(lr2, reader({}, [606, 624])).ops].sort((a, b) => a - b)).toEqual([
      LR2_OP.AUTOPLAY_ON,
      606,
      610,
      624,
    ]);
  });

  test('select, decide and the result read it from their frames', () => {
    const ranking = {
      state: 'loaded',
      players: 20,
      clearedPlayers: 5,
      myRank: 3,
      rival: { name: 'RIVAL', exScore: 3, lamp: 'HARD' },
    } as const;
    const hostFacts = { ranking, playerTotals: { ...EMPTY_PLAYER_TOTALS, plays: 12 } };
    const select = new SelectIds({ name: 'skin' }).read({
      clock,
      entries: [{ kind: 'chart', chart }],
      cursor: 0,
      revision: 0,
      playOptions: options,
      browse: { path: [], searchText: '', list: { keysFilter: 'ALL', sort: 'TITLE' } },
      records: { chart: () => undefined, course: () => undefined, hostFacts: () => hostFacts },
    } as unknown as SelectFrame);
    expect([179, 200, 30].map((id) => select.number(id))).toEqual([3, 20, 12]);
    expect([...select.ops]).toEqual(expect.arrayContaining([51, 625]));

    const decide = readDecideIds(
      { clock, chart, playChart: json, playOptions: options, chartFacts: hostFacts } as unknown as DecideFrame,
      new FrameRate(),
    );
    expect(decide.number(30)).toBe(12);

    const result = {
      chart,
      cleared: true,
      lamp: 'HARD',
      score: { total: 4, perfect: 3, great: 1, good: 0, bad: 0, poor: 0, exScore: 7, score: 7 },
      maxCombo: 4,
      missCount: 0,
      finalGauge: { current: 80, max: 100 },
      playSeconds: 1,
    } as unknown as PlayResult;
    const frame = { clock, result, chartFacts: hostFacts } as unknown as ResultFrame;
    // The place is the sent play's: none to show before it is sent.
    expect(new ResultIds({ name: 'skin' }).read(frame).number(179)).toBeUndefined();
    const sent = { ...ranking, myRank: 2, previousRank: 3, sentAtMs: 0 };
    const shown = new ResultIds({ name: 'skin' }).read({ ...frame, ranking: sent });
    expect([179, 182, 200].map((id) => shown.number(id))).toEqual([2, 3, 20]);
  });
});

describe('beatorajaButtonIntents', () => {
  const frame = {
    entries: [{ kind: 'chart', chart }],
    cursor: 0,
    playOptions: options,
    browse: { list: { keysFilter: 'ALL', sort: 'TITLE' } },
  } as unknown as SelectFrame;

  test('an option steps through beatoraja’s choices either way', () => {
    // 42 is RANDOM: NORMAL, MIRROR, RANDOM, … in beatoraja's order.
    expect(beatorajaButtonIntents(42, 1, frame)).toEqual([
      { type: 'set-play-option', key: 'random1P', value: 'MIRROR' },
    ]);
    // 308 is LN MODE: LN, CN, HCN.
    expect(beatorajaButtonIntents(308, -1, frame)).toEqual([
      { type: 'set-play-option', key: 'longNoteMode', value: 'CN' },
    ]);
  });

  test('a replay button asks for its slot, and a panel button is LR2’s', () => {
    expect(beatorajaButtonIntents(316, 1, frame)).toEqual([{ type: 'replay', slot: 1 }]);
    expect(beatorajaButtonIntents(1, 1, frame)).toBeUndefined();
  });
});

describe('beatoraja’s ids the player answers on every screen', () => {
  const volumes = { master: 0.8, key: 0.5, bgm: 0.25 };

  test('decide reads the volumes, the options’ names and whether the play may better the record', () => {
    const frame = { clock, chart, playChart: json, playOptions: options, volumes, savesScore: false };
    const ids = readDecideIds(frame as unknown as DecideFrame, new FrameRate());
    expect([57, 58, 59].map((id) => ids.number(id))).toEqual([80, 50, 25]);
    expect(ids.text(61)).toBeTruthy();
    const { ops } = withBeatorajaIds(
      {
        ops: new Set<number>([61, 62]),
        number: () => undefined,
        text: () => undefined,
        slider: () => undefined,
        button: () => undefined,
      },
      ids,
    );
    expect([60, 61, 62].map((op) => ops.has(op))).toEqual([true, false, false]);
  });

  test('select reads the volumes, the rival and the rules of the replay slots', () => {
    const frame = {
      clock,
      entries: [{ kind: 'chart', chart }],
      cursor: 0,
      revision: 0,
      playOptions: options,
      browse: { path: [], searchText: '', list: { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'ALL' } },
      records: {
        chart: () => undefined,
        course: () => undefined,
        hostFacts: () => ({ ranking: { state: 'loaded', rival: { name: 'RIVAL', exScore: 1, lamp: 'EASY' } } }),
      },
      replayAutoSave: ['never', 'score-update', 'never', 'never'],
      volumes,
    } as unknown as SelectFrame;
    const ids = new SelectIds({ name: 'skin' }).read(frame);
    expect([57, 58, 59].map((id) => ids.number(id))).toEqual([80, 50, 25]);
    expect([ids.text(1), ids.button(371)]).toEqual(['RIVAL', 4]);
    expect(ids.button(321)).toBe(0);
    expect(ids.button(322)).toBeGreaterThan(0);
  });
});

describe('beatorajaButtonIntents', () => {
  const frame = {
    entries: [{ kind: 'chart', chart }],
    cursor: 0,
    playOptions: options,
    browse: { list: { keysFilter: 'ALL', sort: 'OFF', difficultyFilter: 'ALL' } },
    replayAutoSave: ['never', 'never', 'always', 'never'],
  } as unknown as SelectFrame;

  test('the key settings and the rules of the replay slots have buttons of their own', () => {
    expect(beatorajaButtonIntents(13, 1, frame)).toEqual([{ type: 'key-config' }]);
    expect(beatorajaButtonIntents(323, -1, frame)).toEqual([{ type: 'replay-auto-save', slot: 2, rule: 'any-update' }]);
    expect(beatorajaButtonIntents(11, 1, frame)).toEqual([
      { type: 'browse', command: { type: 'list', options: { keysFilter: 'KEYS_7' } } },
    ]);
  });

  test('an option steps through beatoraja’s choices either way', () => {
    // 42 is RANDOM: NORMAL, MIRROR, RANDOM, … in beatoraja's order.
    expect(beatorajaButtonIntents(42, 1, frame)).toEqual([
      { type: 'set-play-option', key: 'random1P', value: 'MIRROR' },
    ]);
    // 308 is LN MODE: LN, CN, HCN.
    expect(beatorajaButtonIntents(308, -1, frame)).toEqual([
      { type: 'set-play-option', key: 'longNoteMode', value: 'CN' },
    ]);
  });

  test('a replay button asks for its slot, and a panel button is LR2’s', () => {
    expect(beatorajaButtonIntents(316, 1, frame)).toEqual([{ type: 'replay', slot: 1 }]);
    expect(beatorajaButtonIntents(1, 1, frame)).toBeUndefined();
  });
});
