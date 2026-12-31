import { resolveBMZOps } from '@be-music/skin-beatoraja/scene';
import { readBMZResultFacts } from './bmz-scene-facts.ts';
import {
  BEATORAJA_NUM,
  BEATORAJA_OP,
  TIMER_FADEOUT,
  TIMER_PLAY,
  TIMER_STARTINPUT,
  type BeatorajaSkin,
} from '@be-music/skin-beatoraja';
import { resolveBeatorajaResultNumber } from '@be-music/skin-beatoraja/scene';
import { createEmptyJSON } from '@be-music/chart-source';
import { parseChart } from '@be-music/chart-parser';
import { DEFAULT_PLAY_OPTIONS, resolveResultPresentation, type PlayResult } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';
import type { BeatorajaSkinLuaContext } from './skin-view/lua-context.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../../skin/beatoraja/textures.ts';
import type { ResultFrame, ResultIntent } from '../types.ts';
import {
  BeatorajaResultView,
  createBeatorajaResultLoadState,
  readBeatorajaResult,
  resolveBeatorajaResultPointerIntent,
  resolveBeatorajaResultTiming,
} from './result-view.ts';

const RESULT: PlayResult = {
  score: { total: 10, perfect: 10, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 20, score: 20 },
  maxCombo: 10,
  gauge: 76.4,
  missCount: 0,
  finalGauge: { current: 76.4, max: 100, border: 80 },
  assisted: false,
  savesScore: true,
  battleMode: 'OFF',
  gaugeType: 'NORMAL',
  gaugeBorder: 80,
  cleared: false,
  playSeconds: 30,
  lamp: 'FAILED',
  chart: {
    id: 'chart',
    sourceId: 'source',
    sourceLabel: 'Source',
    sourceKind: 'directory',
    chartPath: 'song/chart.bms',
    directoryLabel: 'song',
    fileLabel: 'chart.bms',
    title: 'Chart',
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  },
  gaugeHistory: [
    { progress: 0, value: 20 },
    { progress: 1, value: 76.4 },
  ],
  scoreHistory: [],
  judgeTimings: [{ atMs: 0, deltaMs: -12, judge: 'PERFECT' }],
};

/** A host whose canvas is a plain event target, so a test can press on it. */
function createHost() {
  const canvas = new EventTarget();
  const host = { app: { canvas, screen: { width: 1280, height: 720 } } } as unknown as PixiSceneHost;
  return { host, canvas };
}

const HOST = createHost().host;

function pointerDown(pointerType: string): Event {
  return Object.assign(new Event('pointerdown'), { pointerType });
}

function createView(property: BeatorajaSkin['property'] = []) {
  const skin: BeatorajaSkin = { type: 7, w: 1280, h: 720, image: [], destination: [], property };
  const empty = new Map<number | string, Texture>();
  const textures: BeatorajaTextureCache = {
    get: (id) => empty.get(id),
    values: () => empty.values(),
    pathOf: () => undefined,
  };
  return new BeatorajaResultView({ family: 'beatoraja', kit: { skin, textures, files: new Map() } });
}

function frame(overrides: Partial<ResultFrame> = {}): ResultFrame {
  return {
    clock: { nowMs: 1250, enteredAtMs: 1000 },
    result: RESULT,
    presentation: resolveResultPresentation('single'),
    inputOpenAtMs: 1500,
    ...overrides,
  };
}

/** The resolvers the view gave its skin view. */
function skinViewOptions(view: BeatorajaResultView): BeatorajaPlaySkinViewOptions {
  const { stage } = view as unknown as { stage: { view: { lua: { options: BeatorajaPlaySkinViewOptions } } } };
  return stage.view.lua.options;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BeatorajaResultView', () => {
  it("draws the run's ops, the gauge with its border and beatoraja's timers on the screen's own clock", async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => {});
    view.draw(frame());
    const context = update.mock.calls[0]![0] as BeatorajaRenderContext;
    expect(context.nowMs).toBe(250);
    expect(context.activeOps.has(BEATORAJA_OP.RESULT_FAIL)).toBe(true);
    expect(context.getTimerStart(TIMER_STARTINPUT)).toBe(500);
    expect(context.getTimerStart(TIMER_PLAY)).toBe(0);
    expect(context.getTimerStart(TIMER_FADEOUT)).toBeUndefined();
    expect(context.resolveGaugeState?.()).toMatchObject({ value: 76.4, max: 100, border: 80 });
    view.draw(frame({ clock: { nowMs: 1700, enteredAtMs: 1000 }, leaving: { to: 'continue', atMs: 1600 } }));
    const leaving = update.mock.calls[1]![0] as BeatorajaRenderContext;
    expect(leaving.activeOps).toBe(context.activeOps);
    expect(leaving.getTimerStart(TIMER_FADEOUT)).toBe(600);
    view.dispose();
  });

  it('tells the skin that START and SELECT are held, by Lua and by the ids of bmz-player', async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => {});
    const drawAt = (nowMs: number, start: boolean, select = false) => {
      view.draw(frame({ clock: { nowMs, enteredAtMs: 1000 }, heldButtons: { start, select } }));
      const { activeOps, getTimerStart } = update.mock.lastCall![0] as BeatorajaRenderContext;
      return {
        ops: [1920, 1921, 1928].filter((op) => activeOps.has(op)),
        timers: [19000, 19001, 19008, 19009].map((id) => getTimerStart(id)),
        lua: skinViewOptions(view).resolveHeldButtons?.(),
      };
    };
    expect(drawAt(1200, false)).toMatchObject({ ops: [], lua: { start: false, select: false } });
    expect(drawAt(1300, true)).toEqual({
      ops: [1920, 1928],
      timers: [300, undefined, 300, undefined],
      lua: { start: true, select: false },
    });
    expect(drawAt(1400, false, true).ops).toEqual([1921, 1928]);
    expect(drawAt(1500, false)).toMatchObject({ ops: [], timers: [undefined, undefined, undefined, 500] });
    view.dispose();
  });

  it("leaves the ops of bmz-player's to the skin whose own options take them", async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const litOf = async (ops: readonly number[]) => {
      const view = createView([{ name: 'x', item: ops.map((op) => ({ name: String(op), op })) }]);
      await view.attach(HOST, () => {});
      view.draw(frame({ heldButtons: { start: true, select: false } }));
      view.dispose();
      return (update.mock.lastCall![0] as BeatorajaRenderContext).activeOps;
    };
    const taken = [...resolveBMZOps(readBMZResultFacts(RESULT, frame())), 1920];
    const lit = await litOf([]);
    const left = await litOf(taken);
    expect(taken.length).toBeGreaterThan(1);
    expect(taken.every((op) => lit.has(op))).toBe(true);
    expect(taken.some((op) => left.has(op))).toBe(false);
  });

  it('compares the run with the record before it, and names the player', async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    const options = skinViewOptions(view);
    await view.attach(HOST, () => {});
    view.draw(frame());
    const number = (id: number) => options.resolveNumberValue?.(id);
    const ref = (id: number) => options.resolveRefValue?.(id);
    // Without a record there is one of nothing, which beatoraja's result compares with too.
    expect([number(170), ref(371)]).toEqual([0, 0]);
    // The gauge the run ended on (NORMAL), and the lamp it got.
    expect([ref(40), ref(370)]).toEqual([2, 1]);
    const chartFacts = { siblings: [], readme: false, replayExists: [] } as unknown as NonNullable<
      ResultFrame['chartFacts']
    >;
    view.draw(frame({ chartFacts: { ...chartFacts, record: { lamp: 'HARD', exScore: 15 } }, playerName: 'DJ TEST' }));
    expect([number(170), number(172), ref(371)]).toEqual([15, 5, 6]);
    expect(options.resolveTextContent?.(2)).toBe('DJ TEST');
    // A record the host names for this result goes before the library's, which may be of another arrangement.
    view.draw(
      frame({
        chartFacts: { ...chartFacts, record: { lamp: 'HARD', exScore: 15 } },
        previousBest: { lamp: 'EASY', exScore: 12 },
      }),
    );
    expect([number(170), ref(371)]).toEqual([12, 4]);
    // A chart never played before has a record of nothing.
    view.draw(frame({ chartFacts }));
    expect(ref(371)).toBe(0);
    const lit = (readme: boolean) => {
      view.draw(frame({ chartFacts: { ...chartFacts, readme } }));
      const { activeOps } = update.mock.calls.at(-1)![0] as { readonly activeOps: ReadonlySet<number> };
      return [174, 175].filter((op) => activeOps.has(op));
    };
    expect([lit(false), lit(true)]).toEqual([[174], [175]]);
    view.dispose();
  });

  it('presses on at a tap on the canvas, while attached; a mouse click asks for nothing', async () => {
    const { host, canvas } = createHost();
    const intents: ResultIntent[] = [];
    const view = createView();
    await view.attach(host, (intent) => intents.push(intent));
    canvas.dispatchEvent(pointerDown('mouse'));
    expect(intents).toEqual([]);
    canvas.dispatchEvent(pointerDown('touch'));
    canvas.dispatchEvent(pointerDown('pen'));
    expect(intents).toEqual([{ type: 'continue' }, { type: 'continue' }]);
    view.detach();
    canvas.dispatchEvent(pointerDown('touch'));
    expect(intents).toHaveLength(2);
    // Attached again, it listens once, not twice.
    await view.attach(host, (intent) => intents.push(intent));
    await view.attach(host, (intent) => intents.push(intent));
    canvas.dispatchEvent(pointerDown('touch'));
    expect(intents).toHaveLength(3);
    view.dispose();
    canvas.dispatchEvent(pointerDown('touch'));
    expect(intents).toHaveLength(3);
  });

  it("compares the run with the frame's previous record: its lamp on 371 and the differences from it", async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => {});
    const drawn = (previousBest?: ResultFrame['previousBest']) => {
      view.draw(frame(previousBest !== undefined ? { previousBest } : {}));
      // What the skin's own Lua reads: the numbers and image indices the view resolves.
      const { lua } = (view as unknown as { stage: { view: { lua: BeatorajaSkinLuaContext } } }).stage.view;
      const state = lua.buildLuaRuntimeContext(update.mock.calls.at(-1)![0] as BeatorajaRenderContext);
      return {
        lamps: [370, 371].map((ref) => state.eventIndex?.(ref)),
        numbers: [150, 152, 173, 175, 176, 178, 371].map((ref) => state.number?.(ref)),
      };
    };
    const nothing = [undefined, undefined, undefined, undefined];
    expect(drawn()).toEqual({ lamps: [1, 0], numbers: [0, 20, ...nothing, 0] });
    expect(drawn({ lamp: 'EASY', exScore: 14, maxCombo: 6, missCount: 2 })).toEqual({
      lamps: [1, 4],
      numbers: [14, 6, 6, 4, 2, -2, 4],
    });
    expect(drawn({ lamp: 'ASSIST_EASY' })).toEqual({ lamps: [1, 2], numbers: [0, 20, ...nothing, 2] });
    view.dispose();
  });

  it("lights the ops of the frame's previous record, again for another one", async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => {});
    const recordOps = (previousBest?: ResultFrame['previousBest']) => {
      view.draw(frame(previousBest !== undefined ? { previousBest } : {}));
      const { activeOps } = update.mock.calls.at(-1)![0] as BeatorajaRenderContext;
      return [...activeOps]
        .filter((op) => (op >= 320 && op <= 335) || (op >= 1330 && op <= 1335))
        .sort((a, b) => a - b);
    };
    const first = recordOps();
    expect(first).toEqual([327, 330, 331, 332, 335]);
    // The same result compared with a record it equals (EX score 20, max combo 10, BP 0), then with a better one.
    const equalled = recordOps({ lamp: 'EASY', exScore: 20, maxCombo: 10, missCount: 0 });
    expect(equalled.filter((op) => op >= 330)).toEqual([1330, 1331, 1332, 1335]);
    expect(recordOps({ lamp: 'HARD', exScore: 40, maxCombo: 20, missCount: 0 }).filter((op) => op >= 330)).toEqual([
      1332,
    ]);
    expect(recordOps()).toEqual(first);
    view.dispose();
  });

  it('lights the replay slot ops of the frame, again when a slot changes', async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => {});
    view.draw(frame({ replaySlots: ['none', 'exists', 'none', 'none'] }));
    view.draw(frame({ replaySlots: ['none', 'exists', 'none', 'none'] }));
    view.draw(frame({ replaySlots: ['saved', 'exists', 'none', 'none'] }));
    const [first, same, saved] = update.mock.calls.map((call) => (call[0] as BeatorajaRenderContext).activeOps);
    expect([...first!].filter((op) => op >= 196 && op <= 198)).toEqual([196]);
    expect(first!.has(1197)).toBe(true);
    expect(same).toBe(first);
    expect(saved!.has(198)).toBe(true);
    expect(saved!.has(196)).toBe(false);
    view.dispose();
  });

  it("saves into a slot from the skin's replay buttons", async () => {
    const intents: ResultIntent[] = [];
    const view = createView();
    await view.attach(createHost().host, (intent) => intents.push(intent));
    // The skin view keeps the callback it was made with.
    const onButtonAction = (view as unknown as { stage: { view: { onButtonAction: (act: number) => void } } }).stage
      .view.onButtonAction;
    onButtonAction(316);
    onButtonAction(15);
    expect(intents).toEqual([{ type: 'saveReplay', slot: 1 }]);
    view.dispose();
  });

  it('takes a beatoraja skin timing: no steps to press through, every key held back until input', () => {
    expect(resolveBeatorajaResultTiming({})).toMatchObject({
      inputDelayMs: 500,
      escapeWaitsForInput: true,
      skipsResultSteps: true,
    });
  });
});

describe('resolveBeatorajaResultPointerIntent', () => {
  it('presses on at a touch or a pen, as Enter does, and not at a mouse', () => {
    expect(resolveBeatorajaResultPointerIntent('touch')).toEqual({ type: 'continue' });
    expect(resolveBeatorajaResultPointerIntent('pen')).toEqual({ type: 'continue' });
    expect(resolveBeatorajaResultPointerIntent('mouse')).toBeUndefined();
    expect(resolveBeatorajaResultPointerIntent('')).toBeUndefined();
  });
});

describe('createBeatorajaResultLoadState', () => {
  it('reads the result as the screen will, and starts nothing', () => {
    const state = createBeatorajaResultLoadState({ result: RESULT, playerName: 'DJ' });
    const reading = readBeatorajaResult(RESULT, undefined, {}, { playerName: 'DJ' });
    for (const id of [BEATORAJA_NUM.PERFECT, BEATORAJA_NUM.POOR, BEATORAJA_NUM.BEST_SCORE])
      expect(state.number?.(id)).toBe(resolveBeatorajaResultNumber(id, reading.input));
    expect(state.text?.(2)).toBe('DJ');
    expect(state.option?.(BEATORAJA_OP.RESULT_FAIL)).toBe(true);
    expect(state.option?.(BEATORAJA_OP.RESULT_CLEAR)).toBe(false);
    expect(state).not.toHaveProperty('setTimer');
    expect(state).not.toHaveProperty('eventExec');
  });
});

describe('readBeatorajaResult', () => {
  const SKIN = { name: 'Skin', author: 'Author' };

  it("reads the result, the chart's #TOTAL, note kinds and notes per second as played", () => {
    const playChart = parseChart(['#TOTAL 300', '#BPM 150', '#00111:0101', '#00156:01', '#00116:01'].join('\n'), 'bms');
    const reading = readBeatorajaResult(RESULT, playChart, SKIN);
    expect(reading.input.result).toBe(RESULT);
    expect(reading.input.chartTotal).toBe(300);
    expect(reading.input.breakdown).toMatchObject({ normal: 2, scratch: 1 });
    expect(reading.input.chart).toMatchObject({ title: 'Chart' });
    expect(reading.input.skin).toEqual(SKIN);
    expect(reading.ops).toContain(BEATORAJA_OP.RESULT_FAIL);
    expect(reading.distribution?.buckets.flat().reduce((sum, count) => sum + count, 0)).toBe(3);
    // A result without the judgments (a course run's) has no graphs of them.
    expect(reading.judgeStates).toBeUndefined();
    expect(reading.timingDistribution).toBeUndefined();
  });

  it('counts the judgments per second and per ms, an autoplayed note as on time', () => {
    const playChart = parseChart(['#BPM 240', '#00111:0101', '#00212:01'].join('\n'), 'bms');
    const judgments: PlayResult['judgments'] = [
      { judge: 'PERFECT', seconds: 0.99, deltaMs: -10, channel: '11' },
      { judge: 'PERFECT', seconds: 1.5, channel: '11' },
      { judge: 'POOR', seconds: 2.25, deltaMs: 250, channel: '12' },
    ];
    const reading = readBeatorajaResult({ ...RESULT, judgments }, playChart, SKIN);
    expect(reading.judgeStates?.graph(1)?.buckets).toEqual([
      [0, 0, 0, 0, 0, 0],
      [0, 2, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 1],
    ]);
    const counts = reading.timingDistribution!.counts;
    expect(counts.flatMap((count, index) => (count > 0 ? [[index - 150, count]] : []))).toEqual([
      [0, 1],
      [10, 1],
    ]);
  });

  it("feeds the skin's SCORE, MAX COMBO and MISS COUNT (71, 75, 76) from the run, a course run's BP from its own", () => {
    const score = { ...RESULT.score, perfect: 4, bad: 1, poor: 2, emptyPoor: 1, exScore: 8, score: 8 };
    const numbersOf = (result: PlayResult) =>
      [71, 75, 76].map((id) => resolveBeatorajaResultNumber(id, readBeatorajaResult(result, undefined, SKIN).input));
    // The 3 notes the failed play never judged count in its BP.
    expect(numbersOf({ ...RESULT, score, maxCombo: 4, missCount: 7 })).toEqual([8, 4, 7]);
    const courseRun = { stagesPlayed: 1, missCount: 27 };
    expect(numbersOf({ ...RESULT, score, maxCombo: 4, missCount: 27, run: 'course', courseRun })).toEqual([8, 4, 27]);
  });

  it('plots the chart as the play ran it: flat after scroll REMOVE, at the drawn SCROLL values after ADD', () => {
    const playChart = parseChart(['#BPM 60', '#00111:01', '#00203:F0', '#00211:01'].join('\n'), 'bms');
    const valuesOf = (result: PlayResult) =>
      readBeatorajaResult(result, playChart, SKIN).bpmGraph?.segments.map((segment) => segment.bpm);
    expect(valuesOf(RESULT)).toEqual([60, 240]);
    expect(valuesOf({ ...RESULT, scrollModifier: 'REMOVE' })).toEqual([60]);
    // A replay played back brings no replay of its own, only what it ran with.
    expect(valuesOf({ ...RESULT, fromReplay: true, scrollModifier: 'REMOVE' })).toEqual([60]);
    const scrollModifierTimeline = [
      { beat: 0, speed: 1 },
      { beat: 4, speed: 1.5 },
    ];
    expect(valuesOf({ ...RESULT, scrollModifier: 'ADD', scrollModifierTimeline })).toEqual([60, 90, 360]);
  });

  it('reads how it was played: a practice could not better the score, and names the options and the ruleset', () => {
    const read = (changes: Partial<PlayResult>) =>
      readBeatorajaResult({ ...RESULT, playOptions: DEFAULT_PLAY_OPTIONS, ...changes }, undefined, SKIN);
    const saveOps = (changes: Partial<PlayResult>) => read(changes).ops.filter((op) => op >= 60 && op <= 62);
    expect(saveOps({})).toEqual([61, 62]);
    expect(saveOps({ practice: true, savesScore: false })).toEqual([60]);
    const { input, ops } = read({ judgeRuleset: 'beatoraja' });
    expect(input).toMatchObject({ options: DEFAULT_PLAY_OPTIONS, judgeRuleset: 'beatoraja' });
    expect(ops).not.toContain(BEATORAJA_OP.PLAYSTYLE_DOUBLE);
    expect(read({ battleMode: 'D-BATTLE' }).ops).toContain(BEATORAJA_OP.PLAYSTYLE_DOUBLE);
    // The option selected now does not matter to a replay played back.
    const selected = { ...DEFAULT_PLAY_OPTIONS, battleMode: 'D-BATTLE' as const };
    expect(read({ fromReplay: true, playOptions: selected }).ops).not.toContain(BEATORAJA_OP.PLAYSTYLE_DOUBLE);
  });

  it('compares a course run without a score for its target with NO DATA, and a play without a target with none', () => {
    const read = (changes: Partial<PlayResult>) =>
      readBeatorajaResult({ ...RESULT, ...changes }, undefined, SKIN).input;
    for (const run of ['course', 'nonstop'] as const) {
      expect(read({ run }).target).toEqual({ name: 'NO DATA', exScore: 0 });
      const target = { name: 'MAX', exScore: 20 };
      expect(read({ run, target }).target).toBe(target);
    }
    expect(read({})).not.toHaveProperty('target');
    expect(read({ run: 'stage' })).not.toHaveProperty('target');
  });

  it('reads nothing of the chart without the chart as played', () => {
    const reading = readBeatorajaResult(RESULT, undefined, SKIN);
    expect(reading.input).not.toHaveProperty('chartTotal');
    expect(reading.input.breakdown).toBeUndefined();
    expect(reading.distribution).toBeUndefined();
    expect(reading.bpmGraph).toBeUndefined();
  });
});
