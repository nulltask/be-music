import type { BeatorajaSkin } from '@be-music/skin-beatoraja';
import { createEmptyJSON } from '@be-music/chart-source';
import type { LR2Skin } from '@be-music/skin-lr2';
import type { PlayResult, PlayRunKind, SystemSoundSet } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { AudioService } from '../runtime/audio-service.ts';
import type { PixiSceneHost } from './scene-host.ts';
import type { SessionKeyTarget } from '../session/session-scene.ts';
import type { BeatorajaTextureCache } from '../skin/beatoraja/textures.ts';
import { synesthesiaSkin } from '../skins/synesthesia/index.ts';
import { resolveBeatorajaResultTiming } from '../view/beatoraja/result-view.ts';
import { BUILT_IN_RESULT_TIMING, BuiltInResultView, resolveBuiltInRankLabel } from '../view/built-in/result-view.ts';
import { resolveLR2ResultTiming } from '../view/lr2/result-view.ts';
import type { BeatorajaKit, LR2Kit } from './family-kit.ts';
import { createResultScene } from './result.ts';

const RESULT: PlayResult = {
  score: { total: 10, perfect: 10, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 20, score: 20 },
  maxCombo: 10,
  gauge: 100,
  missCount: 0,
  finalGauge: { current: 100, max: 100, border: 80 },
  lamp: 'MAX',
  assisted: false,
  savesScore: true,
  battleMode: 'OFF',
  cleared: true,
  playSeconds: 30,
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
  gaugeHistory: [],
  scoreHistory: [],
};

/** A host with a canvas whose pointer listeners the test keeps. */
function createFakeHost() {
  const pointer = new Set<() => void>();
  const host = {
    app: {
      ticker: { add: () => undefined, remove: () => undefined },
      canvas: {
        addEventListener: (_type: string, listener: () => void) => pointer.add(listener),
        removeEventListener: (_type: string, listener: () => void) => pointer.delete(listener),
      },
    },
  } as unknown as PixiSceneHost;
  return {
    host,
    pointer,
    click: () => {
      for (const listener of Array.from(pointer)) listener();
    },
  };
}

describe('createResultScene', () => {
  it('is the built-in result screen', () => {
    const scene = createResultScene(
      { family: 'built-in', skin: synesthesiaSkin },
      {
        result: RESULT,
        sounds: {},
        audio: {} as AudioService,
        on: { continue: () => undefined },
        keyTarget: { addEventListener: () => undefined, removeEventListener: () => undefined },
      },
    );
    expect(scene.identity).toEqual({ kind: 'result', family: 'built-in' });
    scene.dispose();
  });
});

describe('BuiltInResultView', () => {
  it("waits LR2's default 1500 ms for input and has no auto advance or fade-out", () => {
    expect(BUILT_IN_RESULT_TIMING).toEqual({ inputDelayMs: 1500, fadeOutMs: 0 });
    expect(new BuiltInResultView({ family: 'built-in', skin: synesthesiaSkin }).timing).toBe(BUILT_IN_RESULT_TIMING);
  });

  it('presses on with a click on the canvas, and stops listening as it leaves', () => {
    const view = new BuiltInResultView({ family: 'built-in', skin: synesthesiaSkin });
    const fake = createFakeHost();
    const emit = vi.fn();
    view.attach(fake.host, emit);
    fake.click();
    expect(emit).toHaveBeenCalledWith({ type: 'continue' });
    view.detach();
    expect(fake.pointer.size).toBe(0);
    fake.click();
    expect(emit).toHaveBeenCalledTimes(1);
    view.dispose();
  });
});

describe('resolveBuiltInRankLabel', () => {
  it('ranks the EX score as That-Which-Must-Not-Be-Named does, and a chart without notes as AAA', () => {
    expect(resolveBuiltInRankLabel(20, 10)).toBe('AAA');
    expect(resolveBuiltInRankLabel(0, 10)).toBe('F');
    expect(resolveBuiltInRankLabel(0, 0)).toBe('AAA');
  });
});

const NO_KEYS: SessionKeyTarget = { addEventListener: () => undefined, removeEventListener: () => undefined };

/** A host with a ticker the test fires, a canvas whose pointer listeners it keeps, a screen and a renderer. */
function createDrawingHost() {
  const ticks = new Set<() => void>();
  const pointer = new Set<() => void>();
  const host = {
    app: {
      ticker: {
        add: (callback: () => void) => ticks.add(callback),
        remove: (callback: () => void) => ticks.delete(callback),
      },
      canvas: {
        addEventListener: (_type: string, listener: () => void) => pointer.add(listener),
        removeEventListener: (_type: string, listener: () => void) => pointer.delete(listener),
      },
      screen: { width: 1280, height: 720 },
      renderer: { resolution: 1 },
    },
    setStageOrientation: vi.fn(),
  } as unknown as PixiSceneHost;
  return {
    host,
    pointer,
    tick: () => {
      for (const callback of Array.from(ticks)) callback();
    },
    click: () => {
      for (const listener of Array.from(pointer)) listener();
    },
  };
}

/** An LR2 result skin with nothing to draw, its scene timing, and its gauge graphs. */
function lr2ResultSkin(timing: LR2Skin['timing'] = {}, gaugeCharts: LR2Skin['gaugeCharts'] = []): LR2Skin {
  return {
    width: 640,
    height: 480,
    timing,
    images: [],
    buttons: [],
    numbers: [],
    texts: [],
    bargraphs: [],
    sliders: [],
    onMouseElements: [],
    mouseCursors: [],
    gaugeCharts,
    scoreCharts: [],
    lr2FontPaths: [],
    systemFonts: [],
    files: new Map(),
  } as unknown as LR2Skin;
}

/** A 1P gauge graph drawing from `start` to `end` ms, on a destination an op nothing lights hides. */
function hiddenGaugeChart(start: number, end: number): LR2Skin['gaugeCharts'][number] {
  const destination = { timer: 0, time: 0, ops: [999] };
  return {
    side: '1P',
    declarationOrder: 0,
    source: { index: 0, start, end },
    destination,
    keyframes: [destination],
  } as unknown as LR2Skin['gaugeCharts'][number];
}

describe('resolveLR2ResultTiming', () => {
  it("reads the skin's #STARTINPUT, #FADEOUT and first 1P gauge graph, 0 for what it leaves out", () => {
    const timingOf = (timing: LR2Skin['timing'], gaugeCharts: LR2Skin['gaugeCharts'] = []) =>
      resolveLR2ResultTiming({ timing, gaugeCharts });
    expect(timingOf({ startInput: 300, startInputRank: 1600, startInputUpdate: 500, fadeOut: 400 })).toEqual({
      inputDelayMs: 300,
      updateDelayMs: 1600,
      leaveDelayMs: 500,
      fadeOutMs: 400,
      graphs: { startMs: 0, endMs: 0 },
    });
    // What a skin leaves out is 0, as in LR2.
    expect(timingOf({})).toEqual({
      inputDelayMs: 0,
      updateDelayMs: 0,
      leaveDelayMs: 0,
      fadeOutMs: 0,
      graphs: { startMs: 0, endMs: 0 },
    });
    expect(timingOf({ startInput: -1 }).inputDelayMs).toBe(0);
    // The 1P gauge graph of index 0 says when the graphs draw.
    const chart = (side: '1P' | '2P', index: number, start: number, end: number) =>
      ({ side, source: { index, start, end } }) as LR2Skin['gaugeCharts'][number];
    expect(timingOf({}, [chart('2P', 0, 1, 2), chart('1P', 1, 3, 4), chart('1P', 0, 500, 2000)]).graphs).toEqual({
      startMs: 500,
      endMs: 2000,
    });
  });

  it("shows the record update at once on a skin of beatoraja's dialect that has no step for it", () => {
    const timingOf = (startInputRank: number, informationType: number) =>
      resolveLR2ResultTiming({
        timing: { startInput: 500, startInputRank, startInputUpdate: 500, fadeOut: 400 },
        gaugeCharts: [],
        dialect: 'beatoraja',
        informationType,
      });
    const timing = { inputDelayMs: 500, fadeOutMs: 400, graphs: { startMs: 0, endMs: 0 } };
    // beatoraja reads the second column as a yes or no, and leaves the third.
    expect(timingOf(500, 7)).toEqual({ ...timing, showsUpdateWithGraphs: false });
    expect(timingOf(0, 7)).toEqual({ ...timing, showsUpdateWithGraphs: true });
    expect(timingOf(500, 15)).toEqual({ ...timing, showsUpdateWithGraphs: true });
  });
});

describe('createResultScene with an LR2 kit', () => {
  function create(timing: LR2Skin['timing'] = { startInput: 300 }, gaugeCharts = [hiddenGaugeChart(100, 2000)]) {
    const audio = { playJingle: vi.fn(async () => true), stopOwned: vi.fn() };
    const on = { continue: vi.fn(), retry: vi.fn() };
    const clock = { now: 1000 };
    const kit: LR2Kit = { family: 'lr2', skin: lr2ResultSkin(timing, gaugeCharts) };
    const scene = createResultScene(kit, {
      result: RESULT,
      sounds: {},
      audio: audio as unknown as AudioService,
      on,
      keyTarget: NO_KEYS,
      now: () => clock.now,
    });
    return { scene, audio, on, clock, kit };
  }

  it('is the LR2 result screen', () => {
    const { scene } = create();
    expect(scene.identity).toEqual({ kind: 'result', family: 'lr2' });
    scene.dispose();
  });

  it("takes clicks once the skin's #STARTINPUT has passed: the graphs, the record update, then on", async () => {
    const { scene, on, clock } = create();
    const fake = createDrawingHost();
    await scene.enter(fake.host);
    clock.now = 1299;
    fake.tick();
    fake.click();
    clock.now = 1300;
    fake.tick();
    fake.click();
    fake.click();
    expect(on.continue).not.toHaveBeenCalled();
    fake.click();
    expect(on.continue).toHaveBeenCalledTimes(1);
    scene.dispose();
    expect(fake.pointer.size).toBe(0);
  });

  it('has no graphs to skip on a skin without a gauge graph', async () => {
    const { scene, on, clock } = create({ startInput: 300 }, []);
    const fake = createDrawingHost();
    await scene.enter(fake.host);
    clock.now = 1300;
    fake.tick();
    fake.click();
    expect(on.continue).not.toHaveBeenCalled();
    fake.click();
    expect(on.continue).toHaveBeenCalledTimes(1);
    scene.dispose();
  });

  it("plays the verdict's jingle, else the generic one, and never the other verdict's", async () => {
    const clear = { bytes: new Uint8Array([1]) };
    const fail = { bytes: new Uint8Array([2]) };
    const generic = { bytes: new Uint8Array([3]) };
    const played = async (cleared: boolean, sounds: SystemSoundSet) => {
      const audio = { playJingle: vi.fn(async () => true), stopOwned: vi.fn() };
      const scene = createResultScene(
        { family: 'lr2', skin: lr2ResultSkin() },
        {
          result: { ...RESULT, cleared },
          sounds,
          audio: audio as unknown as AudioService,
          on: { continue: () => undefined },
          keyTarget: NO_KEYS,
          now: () => 0,
        },
      );
      await scene.enter(createDrawingHost().host);
      scene.dispose();
      return audio.playJingle.mock.calls.map((call) => (call as unknown[])[0]);
    };
    expect(await played(true, { clear, fail, result: generic })).toEqual([clear]);
    expect(await played(false, { clear, fail, result: generic })).toEqual([fail]);
    expect(await played(true, { fail, result: generic })).toEqual([generic]);
    expect(await played(true, { fail })).toEqual([]);
    expect(await played(false, { clear })).toEqual([]);
  });

  it('keeps its family and its skin', () => {
    const { scene, kit } = create();
    expect(() => scene.updateKit({ family: 'built-in', skin: synesthesiaSkin })).not.toThrow();
    expect(() => scene.updateKit({ family: 'lr2', skin: lr2ResultSkin() })).not.toThrow();
    expect(() => scene.updateKit(kit)).not.toThrow();
    scene.dispose();
  });
});

/** A beatoraja result skin with nothing to draw, with the skin's timing fields. */
function beatorajaResultKit(timing: Pick<BeatorajaSkin, 'input' | 'fadeout'> = {}): BeatorajaKit {
  const skin: BeatorajaSkin = { type: 7, w: 1280, h: 720, image: [], destination: [], ...timing };
  const empty = new Map<number | string, Texture>();
  const textures: BeatorajaTextureCache = {
    get: (id) => empty.get(id),
    values: () => empty.values(),
    pathOf: () => undefined,
  };
  return { family: 'beatoraja', kit: { skin, textures, files: new Map() } };
}

describe('resolveBeatorajaResultTiming', () => {
  it("takes input after the skin's input and fades out over its fadeout, leaving on the first press", () => {
    expect(resolveBeatorajaResultTiming({ input: 300, fadeout: 200 })).toEqual({
      inputDelayMs: 300,
      fadeOutMs: 200,
      escapeWaitsForInput: true,
      skipsResultSteps: true,
    });
  });

  it("falls back to resultmain.lua's 500 ms input and 500 ms fadeout", () => {
    expect(resolveBeatorajaResultTiming({})).toMatchObject({ inputDelayMs: 500, fadeOutMs: 500 });
    expect(resolveBeatorajaResultTiming({ input: Number.NaN, fadeout: -1 })).toMatchObject({
      inputDelayMs: 500,
      fadeOutMs: 500,
    });
  });
});

describe('createResultScene with a beatoraja kit', () => {
  function create(
    options: { run?: PlayRunKind; sounds?: SystemSoundSet; result?: PlayResult; retry?: boolean } = {},
    timing: Pick<BeatorajaSkin, 'input' | 'fadeout'> = { input: 300, fadeout: 200 },
  ) {
    const listeners = new Set<(event: KeyboardEvent) => void>();
    const keyTarget: SessionKeyTarget = {
      addEventListener: (type, listener) => {
        if (type === 'keydown') listeners.add(listener);
      },
      removeEventListener: (_type, listener) => listeners.delete(listener),
    };
    const press = (key: string, timeStamp: number) => {
      const event = {
        key,
        code: key === 'r' ? 'KeyR' : key,
        repeat: false,
        timeStamp,
        target: null,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        preventDefault: vi.fn(),
      };
      for (const listener of Array.from(listeners)) listener(event as unknown as KeyboardEvent);
    };
    const skinSounds = { play: vi.fn(() => true), loop: vi.fn(() => true), stop: vi.fn(() => true) };
    const audio = {
      playJingle: vi.fn(async () => true),
      stopOwned: vi.fn(),
      skinSounds: { ...skinSounds, owned: vi.fn(() => skinSounds) },
    };
    const on = { continue: vi.fn(), retry: vi.fn() };
    const clock = { now: 1000 };
    const scene = createResultScene(beatorajaResultKit(timing), {
      result: options.result ?? RESULT,
      ...(options.run !== undefined ? { run: options.run } : {}),
      sounds: options.sounds ?? {},
      audio: audio as unknown as AudioService,
      on: options.retry === false ? { continue: on.continue } : on,
      keyTarget,
      now: () => clock.now,
    });
    return { scene, audio, on, clock, press };
  }

  it('is the beatoraja result screen', () => {
    const { scene } = create();
    expect(scene.identity).toEqual({ kind: 'result', family: 'beatoraja' });
    scene.dispose();
  });

  it("leaves on the first Enter once the skin's input has passed, after its fade-out", async () => {
    const { scene, on, clock, press } = create();
    const fake = createDrawingHost();
    await scene.enter(fake.host);
    press('Enter', 1299);
    press('Escape', 1299);
    clock.now = 1299;
    fake.tick();
    clock.now = 1300;
    fake.tick();
    press('Enter', 1300);
    clock.now = 1499;
    fake.tick();
    expect(on.continue).not.toHaveBeenCalled();
    clock.now = 1500;
    fake.tick();
    expect(on.continue).toHaveBeenCalledTimes(1);
    scene.dispose();
  });

  it("leaves on a tap once the skin's input has passed, as on Enter, and takes no mouse click", async () => {
    const { scene, on, clock } = create();
    const fake = createDrawingHost();
    const press = (pointerType: string) => {
      for (const listener of Array.from(fake.pointer))
        (listener as (event: { pointerType: string }) => void)({ pointerType });
    };
    await scene.enter(fake.host);
    clock.now = 1299;
    fake.tick();
    press('touch');
    clock.now = 1300;
    fake.tick();
    press('mouse');
    clock.now = 1600;
    fake.tick();
    expect(on.continue).not.toHaveBeenCalled();
    press('touch');
    clock.now = 1799;
    fake.tick();
    expect(on.continue).not.toHaveBeenCalled();
    clock.now = 1800;
    fake.tick();
    expect(on.continue).toHaveBeenCalledTimes(1);
    scene.dispose();
    expect(fake.pointer.size).toBe(0);
  });

  it('retries on R once input is open, on a single play only', async () => {
    const single = create();
    const fake = createDrawingHost();
    await single.scene.enter(fake.host);
    single.press('r', 1300);
    single.clock.now = 1500;
    fake.tick();
    expect(single.on.retry).toHaveBeenCalledTimes(1);
    single.scene.dispose();
    const stage = create({ run: 'stage' });
    await stage.scene.enter(createDrawingHost().host);
    stage.press('r', 1300);
    expect(stage.on.retry).not.toHaveBeenCalled();
    stage.scene.dispose();
  });

  it("plays the course run's jingles, falling back to the clear / fail ones, as beatoraja does", async () => {
    const clear = { bytes: new Uint8Array([1]) };
    const courseFail = { bytes: new Uint8Array([2]) };
    const played = async (run: PlayRunKind, cleared: boolean) => {
      const { scene, audio } = create({ run, result: { ...RESULT, cleared }, sounds: { clear, courseFail } });
      await scene.enter(createDrawingHost().host);
      scene.dispose();
      return audio.playJingle.mock.calls.map((call) => (call as unknown[])[0]);
    };
    expect(await played('course', true)).toEqual([clear]);
    expect(await played('course', false)).toEqual([courseFail]);
    expect(await played('single', false)).toEqual([]);
  });

  it("plays the skin's Lua sounds as the screen's own, and stops them as it leaves", async () => {
    const { scene, audio } = create({ sounds: { clear: { bytes: new Uint8Array([1]) } } });
    await scene.enter(createDrawingHost().host);
    const owner = (audio.playJingle.mock.calls[0] as unknown[])[1] as { owner: object };
    expect(audio.skinSounds.owned).toHaveBeenCalledWith(owner.owner);
    scene.exit();
    expect(audio.stopOwned).toHaveBeenCalledWith(owner.owner);
    scene.dispose();
  });

  it('keeps its family and its skin', () => {
    const { scene } = create();
    expect(() => scene.updateKit({ family: 'built-in', skin: synesthesiaSkin })).not.toThrow();
    expect(() => scene.updateKit(beatorajaResultKit())).not.toThrow();
    scene.dispose();
  });
});
