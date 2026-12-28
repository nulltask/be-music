import { resolveBMZOps } from '@be-music/skin-beatoraja/scene';
import { readBMZDecideFacts } from './bmz-scene-facts.ts';
import { BEATORAJA_OP, TIMER_FADEOUT, TIMER_STARTINPUT, type BeatorajaSkin } from '@be-music/skin-beatoraja';
import { parseChart } from '@be-music/chart-parser';
import { createEmptyJSON } from '@be-music/chart-source';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { BeatorajaPlaySkinView } from './skin-view.ts';
import type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../../skin/beatoraja/textures.ts';
import type { DecideFrame } from '../types.ts';
import { BeatorajaDecideView, createBeatorajaDecideLoadState } from './decide-view.ts';

const chart = createEmptyJSON('bms');
chart.metadata.difficulty = 3;

const CHART: LibraryChart = {
  id: 'chart',
  sourceId: 'source',
  sourceLabel: 'Source',
  sourceKind: 'directory',
  chartPath: 'song/chart.bms',
  directoryLabel: 'song',
  fileLabel: 'chart.bms',
  title: 'Chart',
  totalNotes: 0,
  chart,
};

const HOST = {
  app: { screen: { width: 1280, height: 720 } },
} as unknown as PixiSceneHost;

function createView(
  skinSounds?: { play: () => boolean; loop: () => boolean; stop: () => boolean },
  property: BeatorajaSkin['property'] = [],
) {
  const skin: BeatorajaSkin = { type: 6, w: 1280, h: 720, image: [], destination: [], property };
  const empty = new Map<number | string, Texture>();
  const textures: BeatorajaTextureCache = {
    get: (id) => empty.get(id),
    values: () => empty.values(),
    pathOf: () => undefined,
  };
  return new BeatorajaDecideView(
    { family: 'beatoraja', kit: { skin, textures, files: new Map(), skinConfig: { option: { 900: 901 } } } },
    { chart: CHART, ...(skinSounds !== undefined ? { skinSounds } : {}) },
  );
}

function frame(overrides: Partial<DecideFrame> = {}): DecideFrame {
  return {
    clock: { nowMs: 1250, enteredAtMs: 1000 },
    chart: CHART,
    playChart: chart,
    playOptions: DEFAULT_PLAY_OPTIONS,
    inputOpenAtMs: 1500,
    ...overrides,
  };
}

/** The resolvers the view gave its skin view. */
function skinViewOptions(view: BeatorajaDecideView): BeatorajaPlaySkinViewOptions {
  const { stage } = view as unknown as { stage: { view: { lua: { options: BeatorajaPlaySkinViewOptions } } } };
  return stage.view.lua.options;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BeatorajaDecideView', () => {
  it("draws the chart's difficulty, the loading state and the skin's options on the screen's own clock", async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => undefined);
    view.draw(frame({ progress: 0.5 }));
    const context = update.mock.calls[0]![0] as BeatorajaRenderContext;
    expect(context.nowMs).toBe(250);
    expect([...context.activeOps]).toEqual(
      expect.arrayContaining([901, BEATORAJA_OP.LEVEL_HYPER, BEATORAJA_OP.DIFFICULTY_HYPER, BEATORAJA_OP.NOW_LOADING]),
    );
    expect(context.getTimerStart(TIMER_STARTINPUT)).toBe(500);
    expect(context.getTimerStart(TIMER_FADEOUT)).toBeUndefined();
    view.draw(frame({ clock: { nowMs: 1600, enteredAtMs: 1000 }, leaving: { to: 'play', atMs: 1550 } }));
    const leaving = update.mock.calls[1]![0] as BeatorajaRenderContext;
    // Without the host's progress or an auto advance the play is ready.
    expect(leaving.activeOps.has(BEATORAJA_OP.LOADED)).toBe(true);
    expect(leaving.activeOps.has(BEATORAJA_OP.NOW_LOADING)).toBe(false);
    expect(leaving.getTimerStart(TIMER_FADEOUT)).toBe(550);
    view.draw(
      frame({ course: { kind: 'grade', title: 'Dan', stages: [{ title: 'a' }, { title: 'b' }], stageIndex: 0 } }),
    );
    const stage = update.mock.calls[2]![0] as BeatorajaRenderContext;
    expect([BEATORAJA_OP.MODE_COURSE, BEATORAJA_OP.COURSE_STAGE1].every((op) => stage.activeOps.has(op))).toBe(true);
    view.dispose();
  });

  it("leaves an op of bmz-player's to the skin whose own option takes it", async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const litOf = async (op?: number) => {
      const view = createView(undefined, op === undefined ? [] : [{ name: 'x', item: [{ name: 'on', op }] }]);
      await view.attach(HOST, () => undefined);
      view.draw(frame());
      view.dispose();
      return (update.mock.lastCall![0] as BeatorajaRenderContext).activeOps;
    };
    const taken = resolveBMZOps(readBMZDecideFacts(frame()))[0]!;
    expect((await litOf()).has(taken)).toBe(true);
    expect((await litOf(taken)).has(taken)).toBe(false);
  });

  it('tells a chart with a text file from one without', async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => undefined);
    const lit = [true, false].map((readme) => {
      view.draw(frame({ chartFacts: { siblings: [], readme, replayExists: false } }));
      const { activeOps } = update.mock.calls.at(-1)![0] as BeatorajaRenderContext;
      return [BEATORAJA_OP.NO_TEXT, BEATORAJA_OP.HAS_TEXT].filter((op) => activeOps.has(op));
    });
    expect(lit).toEqual([[BEATORAJA_OP.HAS_TEXT], [BEATORAJA_OP.NO_TEXT]]);
    view.dispose();
  });

  it("reads the chart's facts, the play options and the player's name for the skin", async () => {
    vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    const options = skinViewOptions(view);
    expect(options.resolveNumberValue?.(96)).toBeUndefined();
    await view.attach(HOST, () => undefined);
    const playOptions = { ...DEFAULT_PLAY_OPTIONS, hiSpeed: 2.5, judgeTimingMs: -3, longNoteMode: 'HCN' as const };
    view.draw(
      frame({ chart: { ...CHART, playLevel: 12, bpm: 150 }, playOptions, playerName: 'DJ TEST', progress: 0.25 }),
    );
    const number = (id: number) => options.resolveNumberValue?.(id);
    expect([number(96), number(12), number(310), number(311), number(165)]).toEqual([12, -3, 2, 50, 25]);
    expect(options.resolveFloatValue?.(165)).toBe(0.25);
    expect(options.resolveTextContent?.(2)).toBe('DJ TEST');
    // The chart has no #LNMODE of its own: the player's.
    expect(options.resolveRefValue?.(308)).toBe(2);
    // There is no score before the play.
    expect(number(71)).toBeUndefined();
    view.dispose();
  });

  it("shows a course's name with its stage's subtitle, genre and artist", async () => {
    vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    await view.attach(HOST, () => undefined);
    const stages = [{ title: 'a', subtitle: '[SPA]', genre: 'TRANCE', artist: 'DJ A' }, { title: 'b' }];
    view.draw(
      frame({ chart: { ...CHART, title: 'Dan' }, course: { kind: 'grade', title: 'Dan', stages, stageIndex: 0 } }),
    );
    const text = (id: number) => skinViewOptions(view).resolveTextContent?.(id);
    expect([10, 11, 12, 13, 14].map(text)).toEqual(['Dan', '[SPA]', 'Dan', 'TRANCE', 'DJ A']);
    view.dispose();
  });

  it('shows the volumes and asks for the one a slider or the Lua sets', async () => {
    vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    const emit = vi.fn();
    await view.attach(HOST, emit);
    view.draw(frame({ volumes: { master: 0.8, key: 0.5, bgm: 0.25 } }));
    const options = skinViewOptions(view);
    expect([57, 58, 59].map((id) => options.resolveNumberValue?.(id))).toEqual([80, 50, 25]);
    options.onSetRate?.(18, 0.4);
    options.onSetRate?.(1, 0.4);
    expect(emit.mock.calls).toEqual([[{ type: 'set-volume', channel: 'key', value: 0.4 }]]);
    view.dispose();
  });

  it("hands the skin's Lua sounds to the sound sink it was given", async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const skinSounds = { play: vi.fn(() => true), loop: vi.fn(() => true), stop: vi.fn(() => true) };
    const view = createView(skinSounds);
    await view.attach(HOST, () => undefined);
    view.draw(frame());
    const context = update.mock.calls[0]![0] as BeatorajaRenderContext;
    context.audioPlay?.('se/open.wav', 0.5);
    context.audioLoop?.('se/loop.wav', 1);
    context.audioStop?.('se/loop.wav');
    expect(skinSounds.play).toHaveBeenCalledWith('se/open.wav', 0.5);
    expect(skinSounds.loop).toHaveBeenCalledWith('se/loop.wav', 1);
    expect(skinSounds.stop).toHaveBeenCalledWith('se/loop.wav');
    view.dispose();
  });

  it("hands a skin's bpmgraph the BPM changes the chart writes, whatever scroll modifier the play will use", async () => {
    vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const playChart = parseChart(['#BPM 60', '#00111:01', '#00203:F0', '#00211:01'].join('\n'), 'bms');
    const view = createView();
    await view.attach(HOST, () => undefined);
    view.draw(frame({ playChart, playOptions: { ...DEFAULT_PLAY_OPTIONS, scrollModifier: 'REMOVE' } }));
    const graph = skinViewOptions(view).resolveBPMGraphData?.();
    expect(graph?.segments.map((segment) => segment.bpm)).toEqual([60, 240]);
    view.dispose();
  });

  it('shows the main BPM of the chart the play will play (92), and the judge graphs with no note judged', async () => {
    vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const playChart = parseChart(['#BPM 60', '#00111:01', '#00203:F0', '#00211:01010101'].join('\n'), 'bms');
    const view = createView();
    await view.attach(HOST, () => undefined);
    view.draw(frame({ playChart }));
    const options = skinViewOptions(view);
    expect(options.resolveNumberValue?.(92)).toBe(240);
    expect(
      options
        .resolveNoteDistribution?.()
        ?.buckets.flat()
        .reduce((sum, count) => sum + count, 0),
    ).toBe(5);
    // The judge graphs' first category counts the notes nothing has judged yet.
    expect(options.resolveJudgeStateBuckets?.(1)?.buckets.map((bucket) => bucket[0])).toEqual([
      0, 0, 0, 0, 1, 0, 0, 0, 4,
    ]);
    view.dispose();
  });

  it('draws nothing while detached or once disposed', async () => {
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update').mockImplementation(() => undefined);
    const view = createView();
    view.draw(frame());
    await view.attach(HOST, () => undefined);
    view.detach();
    view.draw(frame());
    view.dispose();
    await view.attach(HOST, () => undefined);
    view.draw(frame());
    expect(update).not.toHaveBeenCalled();
  });
});

describe('createBeatorajaDecideLoadState', () => {
  const load = (overrides: Partial<LibraryChart> = {}) =>
    createBeatorajaDecideLoadState({
      chart: { ...CHART, ...overrides },
      playChart: chart,
      playOptions: DEFAULT_PLAY_OPTIONS,
      playerName: 'DJ',
    });

  it('reads the play about to start as the screen will, and starts nothing', () => {
    const state = load({ playLevel: 5, totalNotes: 17 });
    expect(state.number?.(96)).toBe(5);
    expect(state.number?.(74)).toBe(17);
    expect(state.text?.(2)).toBe('DJ');
    expect(state.text?.(10)).toBe('Chart');
    expect(state.option?.(BEATORAJA_OP.DIFFICULTY_HYPER)).toBe(true);
    expect(state.option?.(BEATORAJA_OP.DIFFICULTY_ANOTHER)).toBe(false);
    // The play has not loaded yet.
    expect(state.option?.(BEATORAJA_OP.NOW_LOADING)).toBe(true);
    expect(state).not.toHaveProperty('setTimer');
    expect(state).not.toHaveProperty('eventExec');
  });

  it('reads each chart its own level', () => {
    expect([5, 12].map((playLevel) => load({ playLevel }).number?.(96))).toEqual([5, 12]);
  });
});
