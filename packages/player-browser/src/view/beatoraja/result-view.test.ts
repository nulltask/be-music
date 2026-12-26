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
import { resolveResultPresentation, type PlayResult } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';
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

  it('compares the run with the record before it, once the host tells it, and names the player', async () => {
    vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    const options = skinViewOptions(view);
    await view.attach(HOST, () => {});
    view.draw(frame());
    const number = (id: number) => options.resolveNumberValue?.(id);
    const ref = (id: number) => options.resolveRefValue?.(id);
    // The host has not said whether there is a record.
    expect([number(170), ref(371)]).toEqual([undefined, -1]);
    // The gauge the run ended on (NORMAL), and the lamp it got.
    expect([ref(40), ref(370)]).toEqual([2, 1]);
    const chartFacts = { siblings: [], readme: false, replayExists: [] } as unknown as NonNullable<
      ResultFrame['chartFacts']
    >;
    view.draw(frame({ chartFacts: { ...chartFacts, record: { lamp: 'HARD', exScore: 15 } }, playerName: 'DJ TEST' }));
    expect([number(170), number(172), ref(371)]).toEqual([15, 5, 6]);
    expect(options.resolveTextContent?.(2)).toBe('DJ TEST');
    // A chart never played before has a record of nothing.
    view.draw(frame({ chartFacts }));
    expect(ref(371)).toBe(0);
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

  it('plots the BPM the play ran at: flat after scroll REMOVE, else the changes the chart writes', () => {
    const playChart = parseChart(['#BPM 60', '#00111:01', '#00203:F0', '#00211:01'].join('\n'), 'bms');
    const tempoOf = (result: PlayResult) =>
      readBeatorajaResult(result, playChart, SKIN).distribution?.bpmSegments.map(({ bpm }) => bpm);
    expect(tempoOf(RESULT)).toEqual([60, 240]);
    expect(tempoOf({ ...RESULT, scrollModifier: 'REMOVE' })).toEqual([60]);
    // ADD changes the SCROLL values and keeps the BPM changes.
    expect(tempoOf({ ...RESULT, scrollModifier: 'ADD' })).toEqual([60, 240]);
    // A replay played back brings no replay of its own, only what it ran with.
    expect(tempoOf({ ...RESULT, fromReplay: true, scrollModifier: 'REMOVE' })).toEqual([60]);
  });

  it('reads nothing of the chart without the chart as played', () => {
    const reading = readBeatorajaResult(RESULT, undefined, SKIN);
    expect(reading.input).not.toHaveProperty('chartTotal');
    expect(reading.input.breakdown).toBeUndefined();
    expect(reading.distribution).toBeUndefined();
  });
});
