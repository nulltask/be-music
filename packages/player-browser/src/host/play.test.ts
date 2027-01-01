import {
  BEATORAJA_OP,
  TIMER_FADEOUT,
  TIMER_PLAY,
  TIMER_READY,
  TIMER_SCENE_START,
  type BeatorajaSkin,
} from '@be-music/skin-beatoraja';
import { resolveChart } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import { loadLR2SkinFromSourceFiles, type LR2Skin } from '@be-music/skin-lr2';
import { LR2_TIMER } from '@be-music/skin-lr2/ids';
import { parseChart } from '@be-music/chart-parser';
import { autoPlay } from '@be-music/player-engine';
import { type BeMusicReplay, createReplayRules } from '@be-music/player-engine/replay';
import {
  createPlayerStateSignals,
  createPlayerUISignalBus,
  type PlayerUIFramePayload,
} from '@be-music/player-engine/signals';
import { DEFAULT_PLAY_OPTIONS, type LibraryChart } from '@be-music/player-scene-model';
import type { LR2PlayState } from '@be-music/skin-lr2/state';
import type { Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { AudioService } from '../runtime/audio-service.ts';
import { BeatorajaPlaySkinView } from '../view/beatoraja/skin-view.ts';
import type { PixiSceneHost } from './scene-host.ts';
import { drainSharedEngineSignals, resolveReplayRecording } from '../session/play/play-engine.ts';
import type { PlaySceneSession } from '../session/play/play-scene-session.ts';
import { startReplayView } from '../session/play/play-view-settings.ts';
import type { SessionKeyTarget } from '../session/session-scene.ts';
import type { BeatorajaRenderContext } from '../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../skin/beatoraja/textures.ts';
import { synesthesiaSkin } from '../skins/synesthesia/index.ts';
import { plainSkin } from '../skins/plain/index.ts';
import { resolveBeatorajaPlayTiming } from '../view/beatoraja/play-view.ts';
import { createDecideScene } from './decide.ts';
import type { BeatorajaKit } from './family-kit.ts';
import { resolveLR2LaneRect } from '../view/lr2/play-elements.ts';
import type { LR2PlayTimers } from '../view/lr2/play-timers.ts';
import { resolveLR2PlayTiming } from '../view/lr2/play-view.ts';
import { createPlayScene, resolveGuideSounds, type PlaySceneOptions } from './play.ts';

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
  chart: createEmptyJSON('bms'),
};

/** A chart whose `#RANDOM 2` puts one note on lane 1 for a draw of 1 and two on lane 2 for a draw of 2. */
const RANDOM_CHART = parseChart(
  ['#BPM 120', '#RANDOM 2', '#IF 1', '#00111:01', '#ENDIF', '#IF 2', '#00112:0101', '#ENDIF', '#ENDRANDOM'].join('\n'),
  'bms',
);

/** A chart with one note on lane 1, then one on lane 2. */
const TWO_LANE_CHART = parseChart(['#BPM 120', '#00111:01', '#00112:0001'].join('\n'), 'bms');

/** A 14-key DP chart: notes on keys 1 and 6 of each side (a 10-key DP chart has no 2P key 6, and K is no lane). */
const DP_CHART = parseChart(['#BPM 120', '#00111:01', '#00118:01', '#00121:01', '#00128:01'].join('\n'), 'bms');

/** A chart at 120 BPM that doubles to 240 BPM (`F0`) at measure 2. */
const TEMPO_CHART = parseChart(['#BPM 120', '#00111:01', '#00203:F0', '#00211:01'].join('\n'), 'bms');

/**
 * A chart whose main BPM is 120, where four of its six notes sit, though 60 BPM is held longest (8 s against 4 s) and
 * carries five mines besides its two notes.
 */
const MAIN_BPM_CHART = parseChart(
  ['#BPM 120', '#00111:01010101', '#00203:3C', '#00211:01', '#002D2:0101010101', '#00411:01'].join('\n'),
  'bms',
);

const NO_KEYS: SessionKeyTarget = { addEventListener: () => undefined, removeEventListener: () => undefined };
const AUDIO = { stopOwned: vi.fn(), playJingle: vi.fn(async () => true) } as unknown as AudioService;

function create(overrides: Partial<PlaySceneOptions> = {}, skin: typeof synesthesiaSkin = synesthesiaSkin) {
  const on = { finish: vi.fn(), exit: vi.fn(), restart: vi.fn(), hiSpeed: vi.fn(), tempo: vi.fn() };
  const scene = createPlayScene(
    { family: 'built-in', skin },
    {
      chart: { ...CHART, chart: RANDOM_CHART } as LibraryChart,
      settings: { initialHiSpeed: 2.5 },
      audio: AUDIO,
      on,
      keyTarget: NO_KEYS,
      ...overrides,
    },
  );
  return { scene, on };
}

/** A host with a ticker the test fires and a canvas the play listens on, and the window and document it listens on. */
function createFakeHost() {
  const ticks = new Set<() => void>();
  const listeners = new Map<string, Set<unknown>>();
  const target = () => ({
    addEventListener: (type: string, listener: unknown) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: unknown) => listeners.get(type)?.delete(listener),
  });
  vi.stubGlobal('window', { ...target(), setTimeout, clearTimeout, setInterval, clearInterval });
  // The Be-Music Skin's surface asks for a canvas; one without a context leaves the skin undrawn.
  const createElement = () => ({ width: 0, height: 0, style: {}, getContext: () => null });
  vi.stubGlobal('document', {
    ...target(),
    hidden: false,
    visibilityState: 'visible',
    hasFocus: () => true,
    createElement,
  });
  const canvas = { ...target(), style: { touchAction: 'auto' }, focus: vi.fn() };
  const stageChildren: unknown[] = [];
  const host = {
    app: {
      ticker: {
        add: (callback: () => void) => ticks.add(callback),
        remove: (callback: () => void) => ticks.delete(callback),
      },
      canvas,
      screen: { width: 1280, height: 720 },
      renderer: { resolution: 1 },
      stage: {
        children: stageChildren,
        addChild: (child: unknown) => {
          stageChildren.push(child);
        },
        removeChild: (child: unknown) => {
          const index = stageChildren.indexOf(child);
          if (index >= 0) stageChildren.splice(index, 1);
        },
      },
    },
    setStageOrientation: vi.fn(),
    syncCanvas: vi.fn(),
    isDisposed: () => false,
    onAfterRender: () => () => undefined,
  } as unknown as PixiSceneHost;
  return {
    host,
    canvas,
    listening: (type: string) => listeners.get(type)?.size ?? 0,
    /** Hands `event` to every listener of `type` on the window, the document or the canvas. */
    fire: (type: string, event: object) => {
      for (const listener of Array.from(listeners.get(type) ?? [])) (listener as (event: object) => void)(event);
    },
    tick: () => {
      for (const callback of Array.from(ticks)) callback();
    },
    ticking: () => ticks.size,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('createPlayScene', () => {
  it('is the built-in play screen, with the settings it was made with', () => {
    const { scene } = create();
    expect(scene.identity).toEqual({ kind: 'play', family: 'built-in' });
    expect(scene.getHiSpeed()).toBe(2.5);
    expect(scene.getTempo()).toBe(1);
    expect(scene.isPaused()).toBe(false);
    expect(scene.progress()).toBeUndefined();
    scene.setHiSpeed(3);
    expect(scene.getHiSpeed()).toBe(3);
    scene.dispose();
  });

  it('swaps the drawing family during a play and keeps the chart', async () => {
    const fake = createFakeHost();
    const { scene } = create({ host: fake.host });
    await scene.prepare();
    await scene.enter(fake.host);
    scene.start();
    const title = scene.progress()?.chart.title;
    const lr2 = lr2PlaySkin();
    await scene.replaceFamily({ family: 'lr2', skin: lr2 });
    expect(scene.identity).toEqual({ kind: 'play', family: 'lr2' });
    expect(scene.progress()?.chart.title).toBe(title);
    await scene.replaceFamily({ family: 'built-in', skin: plainSkin });
    expect(scene.identity).toEqual({ kind: 'play', family: 'built-in' });
    expect(scene.progress()?.chart.title).toBe(title);
    await scene.replaceFamily({ family: 'lr2', skin: lr2 });
    expect(scene.identity.family).toBe('lr2');
    expect(scene.progress()?.chart.title).toBe(title);
    scene.dispose();
  });

  it('shows a family that takes a running play over what the play went through', async () => {
    const fake = createFakeHost();
    const { scene } = create({ host: fake.host });
    await scene.prepare();
    await scene.enter(fake.host);
    scene.start();
    const { playSession, familySlot } = scene as unknown as {
      playSession: PlaySceneSession;
      familySlot: { current: { view: { timers: LR2PlayTimers } } };
    };
    const at = playSession.play.playClock();
    playSession.queueEvent({ kind: 'load-end', at: at + 1 });
    playSession.queueEvent({ kind: 'play-start', at: at + 2 });
    const hold = { kind: 'hold-lane-until-beat', channel: '12', beat: 64 } as const;
    playSession.queueEvent({ kind: 'lane-command', command: hold, at: at + 3 });
    playSession.queueEvent({ kind: 'judge', judge: 'GREAT', side: '1P', channel: '11', combo: 7, at: at + 4 });
    playSession.queueEvent({ kind: 'full-combo', at: at + 5 });
    const { SCENE_START, READY, PLAY, LN_HOLD_1P, JUDGE_1P, FULL_COMBO_1P } = LR2_TIMER;
    const started = () =>
      [SCENE_START, READY, PLAY, LN_HOLD_1P + 2, JUDGE_1P, FULL_COMBO_1P].map((timer) =>
        familySlot.current.view.timers.startedAt(timer),
      );
    fake.tick();
    // There and back: each view hears of the whole play once.
    for (let turn = 0; turn < 2; turn += 1) {
      await scene.replaceFamily({ family: 'lr2', skin: lr2PlaySkin() });
      fake.tick();
      expect(started()).toEqual([expect.any(Number), at + 1, at + 2, at + 3, at + 4, at + 5]);
      await scene.replaceFamily({ family: 'built-in', skin: plainSkin });
      fake.tick();
    }
    scene.dispose();
  });

  it('keeps the invisible notes and the BPM guide set during a play when another family draws it', async () => {
    const fake = createFakeHost();
    const { scene } = create({ host: fake.host }, plainSkin);
    await scene.prepare();
    await scene.enter(fake.host);
    const { playSession } = scene as unknown as { playSession: PlaySceneSession };
    const kinds = { bpm: true, stop: false, scroll: true, speed: false };
    expect(playSession.frame(0).viewPreferences).toEqual({ showInvisibleNotes: false, bpmGuideKinds: undefined });
    scene.setShowInvisibleNotes(true);
    scene.setBPMGuideKinds(kinds);
    const set = { showInvisibleNotes: true, bpmGuideKinds: kinds };
    expect(playSession.frame(1).viewPreferences).toEqual(set);
    for (const kit of [
      { family: 'lr2' as const, skin: lr2PlaySkin() },
      { family: 'built-in' as const, skin: synesthesiaSkin },
    ]) {
      await scene.replaceFamily(kit);
      expect(playSession.frame(2).viewPreferences).toEqual(set);
    }
    scene.dispose();
  });

  it('plays by the play options, a setting of the host first', () => {
    const playOptions = { ...DEFAULT_PLAY_OPTIONS, hsFix: 'CONSTANT', noteDurationMs: 700, mRan1P: true } as const;
    const { scene } = create({ playOptions, settings: { noteDurationMs: 900 } });
    const { options } = (scene as unknown as { playSession: PlaySceneSession }).playSession.play;
    expect(options).toMatchObject({ hsFix: 'CONSTANT', noteDurationMs: 900, mRan1P: true });
    scene.dispose();
  });

  it('takes the cover keys by the family that draws the play now', async () => {
    const fake = createFakeHost();
    const { scene } = create({ host: fake.host }, plainSkin);
    await scene.prepare();
    await scene.enter(fake.host);
    const { options } = (scene as unknown as { playSession: PlaySceneSession }).playSession.play;
    expect(options.coverKeys).toBe(true);
    // The same skin again (its options changed), then another family's and back.
    await scene.replaceFamily({ family: 'built-in', skin: plainSkin });
    expect(options.coverKeys).toBe(true);
    await scene.replaceFamily({ family: 'lr2', skin: lr2PlaySkin() });
    expect(options.coverKeys).toBe(false);
    await scene.replaceFamily({ family: 'built-in', skin: synesthesiaSkin });
    expect(options.coverKeys).toBe(true);
    await scene.replaceFamily({ family: 'built-in', skin: { ...synesthesiaSkin, id: 'added-skin' } });
    expect(options.coverKeys).toBe(false);
    scene.dispose();
  });

  it('loads the chart off stage and reports its progress', async () => {
    const { scene } = create();
    const progress: number[] = [];
    await scene.prepare((value) => progress.push(value));
    expect(progress).toEqual([0, 1]);
    const result = scene.progress();
    expect(result?.chart.title).toBe('Chart');
    expect(result?.gaugeType).toBe('GROOVE');
    // The gauge's clear border (in percent), which a beatoraja result skin shows with the TOTAL the engine reports
    // (none before its first frame).
    expect(result?.gaugeBorder).toBe(80);
    expect(result?.gaugeTotal).toBeUndefined();
    scene.dispose();
  });

  it('plays the #RANDOM branches the decide screen drew (preResolved)', async () => {
    const decide = createDecideScene(
      { family: 'built-in', skin: synesthesiaSkin },
      {
        chart: { ...CHART, chart: RANDOM_CHART },
        sounds: {},
        audio: AUDIO,
        random: () => 0.9,
        on: { continue: () => undefined, cancel: () => undefined },
        keyTarget: NO_KEYS,
      },
    );
    expect(decide.resolved.randomDraws).toEqual([{ command: 'RANDOM', range: 2, value: 2 }]);
    // Left to itself the play would draw 1 here.
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { scene: own } = create();
    await own.prepare();
    expect(own.progress()?.score.total).toBe(1);
    own.dispose();
    const { scene } = create({ preResolved: decide.resolved });
    await scene.prepare();
    expect(scene.progress()?.score.total).toBe(2);
    scene.dispose();
    decide.dispose();
  });

  it('shows a play prepared off stage, draws its frames once started, and stops listening as it leaves', async () => {
    vi.useFakeTimers();
    const fake = createFakeHost();
    const { scene, on } = create({ host: fake.host });
    await scene.prepare();
    await scene.enter(fake.host);
    // The play's own keys and the canvas's touch lanes listen from the entry on.
    expect(fake.listening('keydown')).toBe(1);
    expect(fake.listening('pointerdown')).toBe(2);
    expect(fake.canvas.style.touchAction).toBe('none');
    expect(scene.root.visible).toBe(false);
    scene.start();
    expect(fake.canvas.focus).toHaveBeenCalled();
    fake.tick();
    expect(scene.root.visible).toBe(true);
    // Escape's way out: the Be-Music fade-out, then the host hears of it.
    scene.requestExit();
    fake.tick();
    expect(on.exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(450);
    expect(on.exit).toHaveBeenCalledTimes(1);
    fake.tick();
    scene.exit();
    expect(fake.ticking()).toBe(0);
    expect(fake.listening('keydown')).toBe(0);
    expect(fake.canvas.style.touchAction).toBe('auto');
    scene.dispose();
  });

  it('draws the loading playfield when it loads while shown (no splash)', async () => {
    vi.useFakeTimers();
    const fake = createFakeHost();
    const { scene } = create();
    await scene.enter(fake.host);
    fake.tick();
    expect(scene.root.visible).toBe(false);
    await scene.prepare();
    fake.tick();
    expect(scene.root.visible).toBe(true);
    scene.dispose();
  });

  it('a disposed play ends without leading anywhere', () => {
    const { scene, on } = create();
    scene.dispose({ preserveAudioTail: true });
    expect(on.finish).not.toHaveBeenCalled();
    expect(on.exit).not.toHaveBeenCalled();
    expect(scene.disposed).toBe(true);
  });
});

/** An LR2 play skin drawing nothing, with `timing`; LR2's 640x480 unless `size` says otherwise. */
function lr2PlaySkin(timing: LR2Skin['timing'] = {}, size = { width: 640, height: 480 }): LR2Skin {
  return {
    ...size,
    timing,
    images: [],
    buttons: [],
    judgeLines: [],
    numbers: [],
    grooveGauges: [],
    bargraphs: [],
    sliders: [],
    texts: [],
    judges: {},
    judges2P: {},
    nowCombos: [],
    laneRects: [],
    measureLines: [],
    bgas: [],
    notes: {},
    customOptions: [],
    customFiles: [],
    lr2FontPaths: [],
    systemFonts: [],
    files: new Map(),
  } as unknown as LR2Skin;
}

describe('resolveLR2PlayTiming', () => {
  it('gates the chart on #LOADSTART + #LOADEND, then #PLAYSTART, and ends on #FADEOUT and #CLOSE', () => {
    expect(
      resolveLR2PlayTiming({ timing: { loadStart: 100, loadEnd: 1500, playStart: 1500, fadeOut: 500, close: 1000 } }),
    ).toEqual({ loadEndOffsetMs: 1600, playStartOffsetMs: 3100, fadeOutMs: 500, closeMs: 1000 });
    expect(resolveLR2PlayTiming({ timing: {} })).toEqual({
      loadEndOffsetMs: 0,
      playStartOffsetMs: 0,
      fadeOutMs: 0,
      closeMs: 0,
    });
    expect(resolveLR2PlayTiming({ timing: { loadEnd: -5, fadeOut: -1 } }).fadeOutMs).toBe(0);
  });

  it("ends as beatoraja's play does where a skin of its dialect gives a #FINISHMARGIN", () => {
    const load = (lines: string[]) =>
      loadLR2SkinFromSourceFiles(new Map([['play/skin.lr2skin', new TextEncoder().encode(lines.join('\n'))]]))!;
    expect(resolveLR2PlayTiming(load(['#STRETCH,1', '#FINISHMARGIN,3000']))).toMatchObject({
      musicEndDelayMs: 5000,
      finishMarginMs: 3000,
    });
    expect(resolveLR2PlayTiming(load(['#STRETCH,1']))).not.toHaveProperty('finishMarginMs');
  });
});

describe('resolveLR2LaneRect', () => {
  it("scales the skin's #DST_NOTE rect onto the stage, down to the judgement line's bottom edge", () => {
    const skin = {
      ...lr2PlaySkin({}, { width: 1280, height: 720 }),
      laneRects: [undefined, { x: 100, y: 600, w: 60, h: 8 }],
    } as unknown as LR2Skin;
    expect(resolveLR2LaneRect(skin, 1, { width: 640, height: 480 })).toEqual({ x: 50, w: 30, top: 60, bottom: 364 });
    expect(resolveLR2LaneRect(skin, 2, { width: 640, height: 480 })).toBeUndefined();
  });
});

describe('createPlayScene with an LR2 kit', () => {
  function createLR2(timing: LR2Skin['timing'] = {}, overrides: Partial<PlaySceneOptions> = {}) {
    const on = { finish: vi.fn(), exit: vi.fn(), restart: vi.fn() };
    const scene = createPlayScene(
      { family: 'lr2', skin: lr2PlaySkin(timing) },
      {
        chart: { ...CHART, chart: RANDOM_CHART } as LibraryChart,
        settings: { initialHiSpeed: 2 },
        audio: AUDIO,
        on,
        keyTarget: NO_KEYS,
        ...overrides,
      },
    );
    return { scene, on };
  }

  it('shows the TOTAL the engine settles and the chart of the #CONDITIONAL branches taken', async () => {
    const fake = createFakeHost();
    const branch = ['#CONDITIONAL 1', '#WHEN AUTO==1', '#00203:F0', '#00251:01', '#00351:01', '#DEFAULT'];
    const chart = parseChart(['#BPM 120', '#00111:01', ...branch, '#ENDCONDITIONAL'].join('\n'), 'bms');
    const { scene } = createLR2({}, { chart: { ...CHART, chart } as LibraryChart, host: fake.host });
    await scene.prepare();
    await scene.enter(fake.host);
    scene.start();
    const { playSession, familySlot } = scene as unknown as {
      playSession: PlaySceneSession;
      familySlot: { current: { view: { lr2State: LR2PlayState } } };
    };
    const { play } = playSession;
    const shown = () => {
      fake.tick();
      const { lr2State } = familySlot.current.view;
      // The TOTAL, and the ops of a chart with long notes and of one with BPM changes.
      return [lr2State.number(301), lr2State.ops.has(173), lr2State.ops.has(177)];
    };
    // A chart without `#TOTAL`: nothing to show before the engine's first frame.
    expect(shown()).toEqual([0, false, false]);
    play.gaugeState = { ...play.gaugeState, effectiveTotal: 260 };
    expect(shown()).toEqual([260, false, false]);
    const takeBranch = (taken: boolean): void => {
      const prepared = play.preparedChart!;
      for (const note of prepared.scorableNotes) {
        if (note.endBeat === undefined) continue;
        if (taken) delete note.conditionalHidden;
        else note.conditionalHidden = true;
      }
      const { events } = play.conditionalChart!;
      const inPlay = events.filter(({ prepared: source }) => taken || source?.conditional === undefined);
      prepared.onConditionalTimeline!(resolveChart({ ...play.conditionalChart!, events: inPlay }), [taken ? 0 : 1]);
    };
    takeBranch(true);
    expect(shown()).toEqual([260, true, true]);
    // A seek to before the block takes the branch back.
    takeBranch(false);
    expect(shown()).toEqual([260, false, false]);
    scene.dispose();
  });

  it('is the LR2 play screen', async () => {
    const { scene } = createLR2();
    expect(scene.identity).toEqual({ kind: 'play', family: 'lr2' });
    expect(scene.getHiSpeed()).toBe(2);
    await scene.prepare();
    expect(scene.progress()?.chart.title).toBe('Chart');
    scene.dispose();
  });

  it("draws its frames once started and leaves through the skin's #FADEOUT, not its #CLOSE (a failure's)", async () => {
    vi.useFakeTimers();
    const fake = createFakeHost();
    const { scene, on } = createLR2({ fadeOut: 300, close: 200 }, { host: fake.host });
    await scene.prepare();
    await scene.enter(fake.host);
    expect(scene.root.visible).toBe(false);
    scene.start();
    fake.tick();
    expect(scene.root.visible).toBe(true);
    scene.requestExit();
    fake.tick();
    vi.advanceTimersByTime(299);
    expect(on.exit).not.toHaveBeenCalled();
    // Escape starts timer 2 alone, as in LR2: the scene leaves once `#FADEOUT` is over.
    vi.advanceTimersByTime(1);
    expect(on.exit).toHaveBeenCalledTimes(1);
    scene.exit();
    expect(fake.ticking()).toBe(0);
    scene.dispose();
  });

  it('keeps its family and skin when handed another kit', () => {
    const { scene } = createLR2();
    expect(() => scene.updateKit({ family: 'built-in', skin: synesthesiaSkin })).not.toThrow();
    expect(() => scene.updateKit({ family: 'lr2', skin: lr2PlaySkin() })).not.toThrow();
    scene.dispose();
  });
});

describe('createPlayScene with a beatoraja kit', () => {
  /** The audio service the play's skin sounds go through. */
  const SKIN_AUDIO = {
    stopOwned: vi.fn(),
    playJingle: vi.fn(async () => true),
    skinSounds: { owned: () => ({ play: vi.fn(), loop: vi.fn(), stop: vi.fn() }) },
  } as unknown as AudioService;

  function beatorajaKit(skin: Partial<BeatorajaSkin> = {}): BeatorajaKit {
    const empty = new Map<number | string, Texture>();
    const textures: BeatorajaTextureCache = {
      get: (id) => empty.get(id),
      values: () => empty.values(),
      pathOf: () => undefined,
    };
    return {
      family: 'beatoraja',
      kit: {
        skin: { type: 0, w: 1280, h: 720, image: [], destination: [], fadeout: 300, ...skin },
        textures,
        files: new Map(),
      },
    };
  }

  function createBeatoraja(overrides: Partial<PlaySceneOptions> = {}) {
    const on = { finish: vi.fn(), exit: vi.fn(), restart: vi.fn(), hiSpeed: vi.fn() };
    const scene = createPlayScene(beatorajaKit(), {
      chart: { ...CHART, chart: RANDOM_CHART } as LibraryChart,
      settings: {
        initialHiSpeed: 2,
        random1P: 'MIRROR',
        hsFix: 'MAXBPM',
        hiddenSudden1P: 'SUDDEN',
        laneCover: true,
        shutter: 0.3,
      },
      audio: SKIN_AUDIO,
      on,
      keyTarget: NO_KEYS,
      ...overrides,
    });
    const play = (scene as unknown as { playSession: PlaySceneSession }).playSession.play;
    return { scene, on, play };
  }

  const keydown = (key: string) => ({
    key,
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
    shiftKey: false,
    repeat: false,
    preventDefault: vi.fn(),
  });

  it('is the beatoraja play screen, timed by the skin', () => {
    const { scene } = createBeatoraja();
    expect(scene.identity).toEqual({ kind: 'play', family: 'beatoraja' });
    expect(scene.getHiSpeed()).toBe(2);
    expect(resolveBeatorajaPlayTiming({ fadeout: 300 })).toEqual({
      inputStartOffsetMs: 0,
      loadEndOffsetMs: 0,
      playStartOffsetMs: 0,
      playStartAfterLoadEndMs: 0,
      musicEndDelayMs: 5000,
      finishMarginMs: 0,
      fadeOutMs: 300,
      closeMs: 0,
    });
    expect(resolveBeatorajaPlayTiming({}).fadeOutMs).toBe(500);
    expect(resolveBeatorajaPlayTiming({ input: 250, loadstart: 100, loadend: 3500, playstart: 1000 })).toMatchObject({
      inputStartOffsetMs: 250,
      loadEndOffsetMs: 3600,
      playStartOffsetMs: 4600,
      playStartAfterLoadEndMs: 1000,
    });
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        resolveBeatorajaPlayTiming({ input: value, loadstart: value, loadend: value, playstart: value }),
      ).toMatchObject({
        inputStartOffsetMs: 0,
        loadEndOffsetMs: 0,
        playStartOffsetMs: 0,
        playStartAfterLoadEndMs: 0,
      });
    }
    // A failed play waits for the skin's `close` (1500 ms on beatoraja's default skins).
    expect(resolveBeatorajaPlayTiming({ close: 1500 }).closeMs).toBe(1500);
    expect(resolveBeatorajaPlayTiming({ close: -1 }).closeMs).toBe(0);
    scene.dispose();
  });

  it('starts its covers from the play options, as every family does, taking the cover keys', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { scene, play } = createBeatoraja();
    await scene.prepare();
    expect(play.options).toMatchObject({ coverKeys: true });
    // SUDDEN at the shutter's 0.3, the lane cover shown; HIDDEN+ keeps the height, off; the LIFT at its 0.1, off.
    expect(play.playState.view.covers).toEqual([
      { side: '1P', sudden: 0.3, suddenOn: true, hidden: 0.3, hiddenOn: false, lift: 0.1, liftOn: false },
    ]);
    scene.dispose();
  });

  it('scrolls under HS-FIX as every family does, and records it in the replay', async () => {
    const { scene, play } = createBeatoraja({
      chart: { ...CHART, chart: TEMPO_CHART } as LibraryChart,
      settings: { initialHiSpeed: 2, hsFix: 'MAXBPM' },
    });
    await scene.prepare();
    // MAXBPM keeps the player's 2 at the chart's 120 BPM and draws it at its 240: half as fast.
    expect(play.playState.view.hsFix).toBe('MAXBPM');
    expect(play.playState.view.hiSpeed).toMatchObject({ player: 2, drawn: 1 });
    expect(play.scrollHiSpeed.target).toBe(1);
    expect(startReplayView(play)).toMatchObject({ hiSpeed: 1, hiSpeedScale: 'beatoraja', hsFix: 'MAXBPM' });
    scene.dispose();
  });

  it("samples a beatoraja play's graphs as every family's: the start, each empty POOR, and the end", async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { scene, play } = createBeatoraja();
    await scene.prepare();
    // The #RANDOM draw of 1 leaves one note, at 2 s: the graphs run over the chart's 2 s from LR2's starting 20 %.
    expect(play.resolveChartDurationSeconds()).toBe(2);
    const frame = (seconds: number, gauge: number): PlayerUIFramePayload => ({
      currentBeat: seconds * 2,
      currentSeconds: seconds,
      totalSeconds: 2,
      notes: [],
      summary: { ...play.score, fast: 0, slow: 0, emptyPoor: 1, gauge: { ...play.gaugeState, current: gauge } },
    });
    const uiSignals = createPlayerUISignalBus(frame(0.5, 18));
    const stateSignals = createPlayerStateSignals(1);
    play.sharedEngineSignals = { uiSignals, stateSignals };
    // An empty POOR at 0.5 s takes the gauge to 18 %. Its judgment makes the sample; the POOR image it shows makes none.
    stateSignals.publishJudgeCombo('POOR', 0, '11', undefined, undefined, 'empty');
    uiSignals.pushCommand({ kind: 'trigger-poor-bga', seconds: 0.5 });
    const clock = vi.spyOn(play, 'currentSeconds').mockReturnValue(0.5);
    drainSharedEngineSignals(play);
    clock.mockRestore();
    const result = scene.progress()!;
    expect(result.gaugeHistory[0]).toEqual({ progress: 0, value: 20 });
    expect(result.gaugeHistory).toContainEqual({ progress: 0.25, value: 18 });
    // The result's graphs end at the playhead with the gauge it reached.
    expect(result.gaugeHistory).toHaveLength(3);
    expect(result.gaugeHistory.at(-1)).toMatchObject({ value: 18 });
    expect(result.scoreHistory[0]).toEqual({ progress: 0, exScore: 0 });
    scene.dispose();
  });

  it("takes the chart's main BPM by one rule on every family's play screen, for HS-FIX and the replay", async () => {
    const options = {
      chart: { ...CHART, chart: MAIN_BPM_CHART } as LibraryChart,
      settings: { initialHiSpeed: 2, hsFix: 'AVERAGE' as const },
    };
    const builtIn = createPlayScene(
      { family: 'built-in', skin: synesthesiaSkin },
      { ...options, audio: AUDIO, on: { finish: vi.fn(), exit: vi.fn(), restart: vi.fn() }, keyTarget: NO_KEYS },
    );
    const lr2 = createPlayScene(
      { family: 'lr2', skin: lr2PlaySkin() },
      { ...options, audio: AUDIO, on: { finish: vi.fn(), exit: vi.fn(), restart: vi.fn() }, keyTarget: NO_KEYS },
    );
    const beatoraja = createBeatoraja(options);
    for (const scene of [builtIn, lr2, beatoraja.scene]) {
      await scene.prepare();
      const play = (scene as unknown as { playSession: PlaySceneSession }).playSession.play;
      expect(play.chartBPMRange).toEqual({ minBPM: 60, maxBPM: 120, mainBPM: 120 });
      // AVERAGE keeps the player's 2 at the main BPM, which is the reference BPM here.
      expect(play.playState.view.hiSpeed).toMatchObject({ player: 2, drawn: 2 });
    }
    // The beatoraja lane of four beats at hi-speed 2 and 120 BPM shows a note for 1000 ms.
    expect(startReplayView(beatoraja.play)).toMatchObject({ hiSpeedScale: 'beatoraja', visibleMs: 1000 });
    for (const scene of [builtIn, lr2, beatoraja.scene]) scene.dispose();
  });

  it("plays the host's lane options, as every family does, and records them in the replay", async () => {
    const { scene, play } = createBeatoraja({
      chart: { ...CHART, chart: TWO_LANE_CHART } as LibraryChart,
      settings: { initialHiSpeed: 2, random1P: 'MIRROR', random2P: 'OFF' },
    });
    await scene.prepare();
    expect(play.options).toMatchObject({ random1P: 'MIRROR', random2P: 'OFF' });
    // MIRROR uses the complete five-key domain even though this chart only uses lanes 1 and 2.
    expect(play.notes.map((note) => note.channel)).toEqual(['15', '14']);
    expect(resolveReplayRecording(play.options, play.chart, {}).randomLane).toEqual({ p1: 'MIRROR', p2: 'OFF' });
    scene.dispose();
  });

  it("starts READY and PLAY with zero authored timings, and leaves over the skin's fadeout", async () => {
    vi.useFakeTimers();
    const update = vi.spyOn(BeatorajaPlaySkinView.prototype, 'update');
    const fake = createFakeHost();
    const { scene, on } = createBeatoraja({ host: fake.host });
    await scene.prepare();
    await scene.enter(fake.host);
    scene.start();
    fake.tick();
    expect(scene.root.visible).toBe(true);
    const first = update.mock.calls.at(-1)![0] as BeatorajaRenderContext;
    expect(first.getTimerStart(TIMER_SCENE_START)).toBeDefined();
    expect(first.getTimerStart(TIMER_READY)).toBeUndefined();
    expect(first.activeOps.has(BEATORAJA_OP.NOW_LOADING)).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    fake.tick();
    const loaded = update.mock.calls.at(-1)![0] as BeatorajaRenderContext;
    expect(loaded.getTimerStart(TIMER_READY)).toBeDefined();
    expect(loaded.getTimerStart(TIMER_PLAY)).toBe(loaded.getTimerStart(TIMER_READY));
    expect(loaded.activeOps.has(BEATORAJA_OP.LOADED)).toBe(true);
    scene.requestExit();
    fake.tick();
    expect((update.mock.calls.at(-1)![0] as BeatorajaRenderContext).getTimerStart(TIMER_FADEOUT)).toBeDefined();
    vi.advanceTimersByTime(299);
    expect(on.exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(on.exit).toHaveBeenCalledTimes(1);
    scene.exit();
    scene.dispose();
  });

  it('moves the covers with the cover keys and the wheel, unless a course locks them', async () => {
    const fake = createFakeHost();
    const { scene, play } = createBeatoraja({ host: fake.host });
    await scene.prepare();
    await scene.enter(fake.host);
    fake.fire('keydown', keydown('PageDown'));
    fake.fire('keydown', keydown('End'));
    fake.fire('keydown', keydown('h'));
    fake.fire('wheel', { deltaY: 1, shiftKey: true, preventDefault: vi.fn() });
    // From the play options' SUDDEN 0.3: PageDown and the Shift wheel lower SUDDEN+ by 0.01 and 0.025, End raises the
    // LIFT that was off from the judgement line (not its kept 0.1) and switches it on, and H switches HIDDEN+ on at its
    // kept height.
    expect(play.playState.view.covers[0]).toEqual({
      side: '1P',
      sudden: 0.335,
      suddenOn: true,
      hidden: 0.3,
      hiddenOn: true,
      lift: 0.01,
      liftOn: true,
    });
    scene.dispose();

    const locked = createBeatoraja({
      host: fake.host,
      settings: { hiSpeedLocked: true, hiddenSudden1P: 'SUDDEN', laneCover: true, shutter: 0.3 },
    });
    await locked.scene.prepare();
    await locked.scene.enter(fake.host);
    // A locked course starts without covers, and the cover keys and the wheel leave them so.
    const before = locked.play.playState.view.covers;
    expect(before[0]).toMatchObject({ sudden: 0, suddenOn: false });
    fake.fire('keydown', keydown('PageDown'));
    fake.fire('wheel', { deltaY: 1, shiftKey: false, preventDefault: vi.fn() });
    expect(locked.play.playState.view.covers).toBe(before);
    locked.scene.dispose();
  });

  it("leaves H / J / K to a DP chart's 2P lanes, the other cover keys still moving the covers", async () => {
    const fake = createFakeHost();
    const { scene, play } = createBeatoraja({
      host: fake.host,
      chart: { ...CHART, chart: DP_CHART } as LibraryChart,
      settings: { initialHiSpeed: 2 },
    });
    await scene.prepare();
    await scene.enter(fake.host);
    const before = play.playState.view.covers;
    for (const [key, code] of [
      ['h', 'KeyH'],
      ['j', 'KeyJ'],
      ['k', 'KeyK'],
    ]) {
      fake.fire('keydown', { ...keydown(key!), code });
    }
    expect(play.playState.view.covers).toBe(before);
    fake.fire('keydown', keydown('PageDown'));
    expect(play.playState.view.covers[0]).toMatchObject({ suddenOn: true });
    scene.dispose();
  });

  it('leaves the cover keys to a play that takes them (not a built-in skin that draws no covers)', async () => {
    const fake = createFakeHost();
    // Every built-in skin takes them now; a skin added from a module URL does not.
    const { scene } = create({ host: fake.host }, { ...synesthesiaSkin, id: 'added-skin' });
    await scene.prepare();
    await scene.enter(fake.host);
    const play = (scene as unknown as { playSession: PlaySceneSession }).playSession.play;
    const before = play.playState.view.covers;
    fake.fire('keydown', keydown('PageDown'));
    expect(play.playState.view.covers).toBe(before);
    scene.dispose();
  });

  it("stops the skin's sounds (its loops) as the scene leaves, leaving the play's own audio to ring out", async () => {
    const skinSounds = { play: vi.fn(() => true), loop: vi.fn(() => true), stop: vi.fn(() => true) };
    const audio = {
      stopOwned: vi.fn(),
      playJingle: vi.fn(async () => true),
      skinSounds: { owned: vi.fn(() => skinSounds) },
    } as unknown as AudioService & { skinSounds: { owned: ReturnType<typeof vi.fn> } };
    const fake = createFakeHost();
    const { scene, play } = createBeatoraja({ host: fake.host, audio });
    const owner = (scene as unknown as { playSession: PlaySceneSession }).playSession;
    expect(audio.skinSounds.owned).toHaveBeenCalledWith(owner);
    expect(audio.skinSounds.owned).not.toHaveBeenCalledWith(play);
    await scene.prepare();
    await scene.enter(fake.host);
    expect(audio.stopOwned).not.toHaveBeenCalled();
    scene.exit();
    expect(audio.stopOwned).toHaveBeenCalledWith(owner);
    expect(audio.stopOwned).not.toHaveBeenCalledWith(play);
    scene.dispose();
  });

  it('replays a replay with its own skin: the recorded arrangement and gauge', async () => {
    // A log of the two-lane chart as played on MIRROR: lane 1's note on lane 2 and lane 2's on lane 1.
    let recorded: BeMusicReplay | undefined;
    await autoPlay(TWO_LANE_CHART, {
      writeOutput: () => undefined,
      speed: 64,
      leadInMs: 0,
      audio: false,
      tui: false,
      gauge: 'HARD',
      recordReplay: { gauge: 'HARD', randomLane: { p1: 'MIRROR' } },
      onReplayRecorded: (replay) => {
        recorded = replay;
      },
    });
    const replay: BeMusicReplay = {
      ...recorded!,
      chart: {
        ...recorded!.chart,
        notes: recorded!.chart.notes.map((note) => ({
          ...note,
          channel: note.channel === '11' ? '12' : '11',
          sourceChannel: note.channel,
        })),
      },
    };
    const { scene, play } = createBeatoraja({
      chart: { ...CHART, chart: TWO_LANE_CHART } as LibraryChart,
      settings: { initialHiSpeed: 2 },
      replay: replay,
    });
    await scene.prepare();
    expect(scene.identity).toEqual({ kind: 'play', family: 'beatoraja' });
    expect(play.notes.map((note) => note.channel)).toEqual(['12', '11']);
    expect(play.resolveSelectedGauge()).toBe('HARD');
    scene.dispose();
  });

  it.each([
    ['its own', { gauge: { p1: 'GROOVE', p2: 'HARD' } }, 'HARD'],
    ["the 1P player's, when it recorded no other", { gauge: { p1: 'GROOVE' } }, 'GROOVE'],
  ] as const)('shows the 2P gauge a replay recorded, not the viewer’s choice: %s', (_name, recorded, shown) => {
    const { scene, play } = createBeatoraja({
      playOptions: { ...DEFAULT_PLAY_OPTIONS, gauge2P: 'EASY' },
      replay: {
        chart: { notes: [] },
        play: {
          autoScratch: { p1: false, p2: false },
          mode: 'manual',
          rules: createReplayRules('lr2'),
          end: { reason: 'complete' },
          ...recorded,
        },
        inputs: [],
      } as unknown as BeMusicReplay,
    });
    expect(play.options.gauge2P).toBe(shown);
    scene.dispose();
    const live = createBeatoraja({ playOptions: { ...DEFAULT_PLAY_OPTIONS, gauge2P: 'EASY' } });
    expect(live.play.options.gauge2P).toBe('EASY');
    live.scene.dispose();
  });

  it.each([
    [
      'the play option, which the beatoraja view draws by',
      { playOptions: { ...DEFAULT_PLAY_OPTIONS, bpmGuide: true } },
    ],
    ['the setting', { settings: { initialHiSpeed: 2, bpmGuide: true } }],
  ])('records BPM GUIDE as on when %s turns it on', (_name, options) => {
    const { scene, play } = createBeatoraja(options);
    expect(startReplayView(play).bpmGuide).toBe(true);
    scene.dispose();
    const without = createBeatoraja();
    expect(startReplayView(without.play).bpmGuide).toBe(false);
    without.scene.dispose();
  });

  it('takes a kit of its own family (the skin options changed mid-play), and ignores another family', async () => {
    const { scene } = createBeatoraja();
    await scene.prepare();
    expect(scene.resolved?.chart).toBeDefined();
    expect(() => scene.updateKit(beatorajaKit({ fadeout: 100 }))).not.toThrow();
    expect(() => scene.updateKit({ family: 'built-in', skin: synesthesiaSkin })).not.toThrow();
    scene.dispose();
    expect(scene.resolved).toBeUndefined();
  });
});

describe('resolveGuideSounds', () => {
  it('names a sound set’s guide sounds by beatoraja’s judges, leaving out the ones it lacks', () => {
    expect(
      resolveGuideSounds({
        guidePG: { path: 'sound/guide-pg.wav' },
        guideMS: { path: 'sound/guide-ms.wav' },
        playStop: { path: 'sound/playstop.wav' },
      }),
    ).toEqual({ PG: { path: 'sound/guide-pg.wav' }, MS: { path: 'sound/guide-ms.wav' } });
    expect(resolveGuideSounds({})).toEqual({});
    expect(resolveGuideSounds(undefined)).toEqual({});
  });
});
