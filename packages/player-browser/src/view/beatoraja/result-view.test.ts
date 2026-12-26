import {
  BEATORAJA_OP,
  TIMER_FADEOUT,
  TIMER_PLAY,
  TIMER_STARTINPUT,
  type BeatorajaSkin,
} from '@be-music/skin-beatoraja';
import { resolveBeatorajaResultNumber } from '@be-music/skin-beatoraja/scene';
import { createEmptyJSON } from '@be-music/chart-source';
import { parseChart } from '@be-music/chart-parser';
import { resolveResultPresentation, type PlayResult } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import type { BeatorajaSkinLuaContext } from './skin-view/lua-context.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../../skin/beatoraja/textures.ts';
import type { ResultFrame, ResultIntent } from '../types.ts';
import {
  BeatorajaResultView,
  readBeatorajaResult,
  resolveBeatorajaResultPointerIntent,
  resolveBeatorajaResultTiming,
} from './result-view.ts';

const RESULT: PlayResult = {
  score: { total: 10, perfect: 10, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 20, score: 20 },
  maxCombo: 10,
  gauge: 76.4,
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

function createView() {
  const skin: BeatorajaSkin = { type: 7, w: 1280, h: 720, image: [], destination: [] };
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

describe('readBeatorajaResult', () => {
  const SKIN = { name: 'Skin', author: 'Author' };

  it("reads the result, the chart's #TOTAL and note kinds as played, and the timings for the distribution graph", () => {
    const playChart = parseChart(['#TOTAL 300', '#BPM 150', '#00111:0101', '#00156:01', '#00116:01'].join('\n'), 'bms');
    const reading = readBeatorajaResult(RESULT, playChart, SKIN);
    expect(reading.input.result).toBe(RESULT);
    expect(reading.input.chartTotal).toBe(300);
    expect(reading.input.breakdown).toMatchObject({ normal: 2, scratch: 1 });
    expect(reading.input.chart).toMatchObject({ title: 'Chart', directory: 'song' });
    expect(reading.input.skin).toEqual(SKIN);
    expect(reading.ops).toContain(BEATORAJA_OP.RESULT_FAIL);
    expect(reading.bpmGraph).toMatchObject({ mainBPM: 150, minBPM: 150, maxBPM: 150 });
    expect(reading.timings).toEqual([{ deltaMs: -12, kind: 'PERFECT' }]);
  });

  it("feeds the skin's SCORE, MAX COMBO and MISS COUNT (71, 75, 76) from the run, a course run's BP from its own", () => {
    const score = { ...RESULT.score, perfect: 4, bad: 1, poor: 2, emptyPoor: 1, exScore: 8, score: 8 };
    const numbersOf = (result: PlayResult) =>
      [71, 75, 76].map((id) => resolveBeatorajaResultNumber(id, readBeatorajaResult(result, undefined, SKIN).input));
    // The 3 notes the failed play never judged count in its BP.
    expect(numbersOf({ ...RESULT, score, maxCombo: 4 })).toEqual([8, 4, 7]);
    const courseRun = { stagesPlayed: 1, missCount: 27 };
    expect(numbersOf({ ...RESULT, score, maxCombo: 4, run: 'course', courseRun })).toEqual([8, 4, 27]);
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

  it('reads nothing of the chart without the chart as played', () => {
    const reading = readBeatorajaResult(RESULT, undefined, SKIN);
    expect(reading.input).not.toHaveProperty('chartTotal');
    expect(reading.input.breakdown).toBeUndefined();
    expect(reading.bpmGraph).toBeUndefined();
  });
});
