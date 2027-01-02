import { parseChart } from '@be-music/chart-parser/core';
import { createEmptyJSON } from '@be-music/chart-source';
import type { ResolvedPlayChart } from '@be-music/player-engine';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { AudioService } from '@be-music/player-browser/audio';
import type { BrowserChartCollection, ChartFileHashes } from '@be-music/player-browser/collection';
import {
  createDecideScene,
  type DecideScene,
  type DecideSceneKit,
  type DecideSceneOptions,
  type PlayScene,
  type PlaySceneKit,
  type SelectScene,
} from '@be-music/player-browser/host';
import { systemSoundSetFromBeatoraja, type BrowseSnapshot, type LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import type { FamilyDispatchState } from '../../family-dispatch.ts';
import { startAutomaticRecording, type RecordingDeps } from '../../recording-controller.ts';
import { PlayOptionsService } from '../../services/play-options.ts';
import type { PlayerNavigation, PlayerScene, PlayAppElements } from '../../types.ts';
import { SceneRouter } from '../scene-router.ts';
import { DecideRoute, playingFamily, type DecideContinuation, type DecideRouteDeps } from './decide.ts';

vi.mock('@be-music/player-browser/host', () => ({
  createBeatorajaDecideLoadState: vi.fn((load: unknown) => ({ load })),
  createDecideScene: vi.fn(),
}));
vi.mock('../../recording-controller.ts', () => ({ startAutomaticRecording: vi.fn() }));

type Family = DecideSceneKit['family'];

function chartEntry(id: string): LibraryChart {
  return {
    id,
    sourceId: 'drop1',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: `${id}.bms`,
    directoryLabel: 'pack',
    fileLabel: `${id}.bms`,
    title: id,
    artist: 'artist',
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

/** The chart as the decide screen drew it (its `#RANDOM` branches). */
const RESOLVED = { chart: createEmptyJSON('bms'), draws: [2] } as unknown as ResolvedPlayChart;
const HASHES = { sha256: 'f'.repeat(64), md5: 'e'.repeat(32) } as ChartFileHashes;
/** Where the select screen was when the chart was started. */
const AT_BAR = { folderPath: ['pack'] } as unknown as BrowseSnapshot;

const kitOf = <K>(family: Family): K => ({ family }) as unknown as K;

/** A promise settled from outside: a play's load, a download. */
function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeDecide {
  readonly identity: { readonly kind: 'decide'; readonly family: Family };
  readonly kit: DecideSceneKit;
  readonly options: DecideSceneOptions;
  readonly resolved: ResolvedPlayChart;
  readonly dispose: ReturnType<typeof vi.fn<() => void>>;
}

interface FakePlay {
  readonly identity: { readonly kind: 'play'; readonly family: Family };
  readonly load: ReturnType<typeof deferred<void>>;
  readonly prepare: ReturnType<typeof vi.fn<() => Promise<void>>>;
  readonly start: ReturnType<typeof vi.fn<() => void>>;
  readonly getTempo: () => number;
  readonly dispose: ReturnType<typeof vi.fn<() => void>>;
}

function fakePlay(family: Family): FakePlay {
  const load = deferred();
  return {
    identity: { kind: 'play', family },
    load,
    prepare: vi.fn(() => load.promise),
    start: vi.fn(),
    getTempo: () => 1,
    dispose: vi.fn(),
  };
}

/** The shell's class list, as a set. */
function fakeShell(): { readonly classes: Set<string>; readonly shell: HTMLDivElement } {
  const classes = new Set<string>();
  return {
    classes,
    shell: { classList: { add: (name: string) => void classes.add(name) } } as unknown as HTMLDivElement,
  };
}

/**
 * The decide route on a real scene router over a fake stage, with the select screen up and fake services. The decide
 * screen is drawn by `decideFamily` (`undefined`: no decide screen), the play by `playFamily`.
 */
async function harness(options: { decideFamily?: Family | null; playFamily?: Family; themeDecides?: boolean } = {}) {
  const stage: (PlayerScene | undefined)[] = [];
  const onInterrupt = vi.fn();
  const router = new SceneRouter<PlayerScene, PlayScene, SelectScene>({
    host: {
      setScene: async (scene) => {
        stage.push(scene);
      },
    },
    recorder: { finalize: async () => {} },
    onInterrupt,
  });
  const select = {
    identity: { kind: 'select', family: 'built-in' },
    snapshot: vi.fn(() => AT_BAR),
    dispose: vi.fn(),
  };
  await router.begin().show(select as unknown as SelectScene, { role: 'select' });
  onInterrupt.mockClear();

  const decides: FakeDecide[] = [];
  vi.mocked(createDecideScene).mockImplementation((kit, sceneOptions) => {
    const decide: FakeDecide = {
      identity: { kind: 'decide', family: kit.family },
      kit,
      options: sceneOptions,
      resolved: RESOLVED,
      dispose: vi.fn(),
    };
    decides.push(decide);
    return decide as unknown as DecideScene;
  });
  const plays: FakePlay[] = [];
  const decideFamily = options.decideFamily === null ? undefined : (options.decideFamily ?? 'built-in');
  const playFamily = options.playFamily ?? 'built-in';
  const { classes, shell } = fakeShell();
  const recording = {} as RecordingDeps;
  const selectRoute = { lastSelectNavigation: undefined as BrowseSnapshot | undefined };
  const state: FamilyDispatchState = {
    beatorajaTheme:
      options.themeDecides === true
        ? ({ theme: { decideSkin: {} } } as unknown as FamilyDispatchState['beatorajaTheme'])
        : undefined,
    selectSkin: undefined,
    decideSkin: undefined,
    resultSkin: undefined,
    playSkins: {},
    skinFamilyOverride: 'auto',
  };

  const deps = {
    router,
    controls: () => ({}),
    sceneSettings: {
      volumes: { read: () => ({ master: 1, key: 1, bgm: 1 }), set: vi.fn() },
      savesScore: vi.fn<DecideRouteDeps['sceneSettings']['savesScore']>(() => true),
    },
    selectRoute,
    elements: { shell } as Pick<PlayAppElements, 'shell'>,
    library: {
      needsRegistryChart: vi.fn<DecideRouteDeps['library']['needsRegistryChart']>(() => false),
      loadRegistryChart: vi.fn<DecideRouteDeps['library']['loadRegistryChart']>(async () => undefined),
      collection: { sources: [], charts: [chartEntry('a')], errors: [] } as BrowserChartCollection,
    },
    records: { resolveChartHashes: vi.fn<DecideRouteDeps['records']['resolveChartHashes']>(async () => HASHES) },
    familyKits: {
      familyDispatchState: () => state,
      playsOnBeatoraja: vi.fn<DecideRouteDeps['familyKits']['playsOnBeatoraja']>(() => playFamily === 'beatoraja'),
      decideKitFor: vi.fn<DecideRouteDeps['familyKits']['decideKitFor']>(async () =>
        decideFamily !== undefined ? kitOf<DecideSceneKit>(decideFamily) : undefined,
      ),
      resolvePlayKit: vi.fn<DecideRouteDeps['familyKits']['resolvePlayKit']>(async () => ({
        kit: kitOf<PlaySceneKit>(playFamily),
      })),
    },
    beatoraja: {
      beatorajaThemeBGM: { decide: new Uint8Array([1, 2, 3]) } as DecideRouteDeps['beatoraja']['beatorajaThemeBGM'],
    },
    playOptions: new PlayOptionsService({ hiSpeed: 3 }),
    guiState: {
      autoPlay: false,
      judgeRuleset: 'lr2' as const,
      tempoEnabled: true,
      tempoPercent: 0,
      tempoPitchMode: 'pitch' as const,
      practiceTempoEnabled: false,
      practiceTempoPercent: 0,
      practiceTempoPitchMode: 'pitch' as const,
    },
    audio: {} as AudioService,
    practiceSkipped: vi.fn(() => false),
    beatorajaSkinOptions: { refreshBeatorajaPlaySkinOptions: vi.fn() },
    lastPlay: vi.fn<DecideRouteDeps['lastPlay']>(() => undefined),
    recordingDeps: () => recording,
    setRecordingFilenameBase: vi.fn<DecideRouteDeps['setRecordingFilenameBase']>(),
    showChartDiagnostics: vi.fn(),
    setStatus: vi.fn<DecideRouteDeps['setStatus']>(),
    setPlayStatus: vi.fn<DecideRouteDeps['setPlayStatus']>(),
    lockReplayOptionsForPlay: vi.fn<DecideRouteDeps['lockReplayOptionsForPlay']>(),
    showSelect: vi.fn<DecideRouteDeps['showSelect']>(async () => {}),
    showChartLoadFailure: vi.fn<DecideRouteDeps['showChartLoadFailure']>(),
    playChart: vi.fn<DecideRouteDeps['playChart']>(async () => {}),
    chartFacts: () => ({ siblings: [], readme: false, replayExists: false }),
    scoreboard: { playerName: undefined },
    buildPlayScene: vi.fn<DecideRouteDeps['buildPlayScene']>((_song, { kit }) => {
      const play = fakePlay(kit.family);
      plays.push(play);
      return play as unknown as PlayScene;
    }),
    latchPlay: vi.fn<DecideRouteDeps['latchPlay']>(),
  };
  const route = new DecideRoute(deps);
  /** A chart started on the select screen, as the select route starts it. */
  const start = (chart: LibraryChart, overrides: { autoPlay?: boolean; practice?: boolean } = {}): Promise<void> =>
    route.showDecide(route.beginStart(chart, overrides), chart, overrides);
  /** A course's decide screen, which leads to `then`. */
  const startCourse = (chart: LibraryChart, then: DecideContinuation): Promise<void> =>
    route.showDecide(router.begin(), chart, {}, then);
  return { route, router, deps, select, decides, plays, stage, classes, onInterrupt, recording, start, startCourse };
}

/** The navigation a call was handed: whether it is the newest one. */
const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

type Harness = Awaited<ReturnType<typeof harness>>;

/** The decide screen shown last, and the play loading behind it once it is made. */
async function decided(h: Harness): Promise<{ decide: FakeDecide; play: FakePlay }> {
  await vi.waitFor(() => expect(h.plays).toHaveLength(1));
  return { decide: h.decides.at(-1)!, play: h.plays.at(-1)! };
}

describe('DecideRoute: a chart’s built-in decide screen', () => {
  test('the select screen goes off the stage, kept, and the screen shows the chart with the play options in force', async () => {
    const h = await harness();
    await h.start(chartEntry('a'), { autoPlay: true });

    const decide = h.decides[0]!;
    expect(h.deps.familyKits.decideKitFor).toHaveBeenCalledWith('default', chartEntry('a'), false, undefined);
    expect(decide.kit).toEqual({ family: 'built-in' });
    expect(decide.options).toMatchObject({
      chart: chartEntry('a'),
      playOptions: { ...h.deps.playOptions.current, autoPlay: true },
      // The select screen's decide jingle rings on through it: the built-in screen plays none of its own.
      sounds: {},
      audio: h.deps.audio,
    });
    expect(h.router.current).toBe(decide);
    expect(h.stage).toEqual([h.select, undefined, decide]);
    expect(h.router.select).toBe(h.select);
    expect(h.select.dispose).not.toHaveBeenCalled();
    expect(h.deps.selectRoute.lastSelectNavigation).toBe(AT_BAR);
    // A chart's decide screen starts a run of its own.
    expect(h.onInterrupt).toHaveBeenCalledOnce();
    expect(h.deps.setStatus).not.toHaveBeenCalled();
  });

  test('the screen takes the player’s volumes and says whether the play may better the record', async () => {
    const h = await harness();
    vi.mocked(h.deps.sceneSettings.savesScore).mockReturnValue(false);
    await h.start(chartEntry('a'), { practice: true });
    expect(h.decides[0]!.options).toMatchObject({
      volumes: h.deps.sceneSettings.volumes,
      savesScore: false,
      judgeRuleset: 'lr2',
    });
    expect(h.deps.sceneSettings.savesScore).toHaveBeenCalledWith({ practice: true });
  });

  test('a chart picked to play without practice shows as a regular play', async () => {
    const h = await harness();
    h.deps.practiceSkipped.mockReturnValue(true);
    await h.start(chartEntry('a'), { practice: true });
    expect(h.decides[0]!.options.playOptions?.practice).toBe(false);
    expect(h.deps.sceneSettings.savesScore).toHaveBeenCalledWith({ practice: false });
  });

  test('the screen of a recorded run says whether its score is saved by the options it was recorded with', async () => {
    const h = await harness();
    vi.mocked(h.deps.sceneSettings.savesScore).mockImplementation((play) => play?.replay === undefined);
    const playedReplay = { play: { mode: 'manual' } } as unknown as BeMusicReplay;
    await h.startCourse(chartEntry('a'), { start: async () => {}, replay: true, playedReplay });
    expect(h.decides[0]!.options.savesScore).toBe(false);
    expect(h.deps.sceneSettings.savesScore).toHaveBeenLastCalledWith(expect.objectContaining({ replay: playedReplay }));
  });

  test('the Options dialog’s auto play goes on the screen when the start set none', async () => {
    const h = await harness();
    h.deps.guiState.autoPlay = true;
    await h.start(chartEntry('a'));
    expect(h.decides[0]!.options.playOptions?.autoPlay).toBe(true);
  });

  test('the play loads off stage behind the screen, with the screen’s draws and the start’s AUTO', async () => {
    const h = await harness();
    await h.start(chartEntry('a'), { autoPlay: true });
    const { play } = await decided(h);

    expect(h.deps.familyKits.resolvePlayKit).toHaveBeenCalledWith(chartEntry('a'), { preResolved: RESOLVED });
    expect(h.deps.buildPlayScene).toHaveBeenCalledWith(
      chartEntry('a'),
      { kit: { family: 'built-in' } },
      {
        autoPlay: true,
        preResolved: RESOLVED,
        chartHashes: HASHES,
      },
    );
    expect(h.deps.setRecordingFilenameBase).toHaveBeenCalledWith('a');
    await vi.waitFor(() => expect(play.prepare).toHaveBeenCalledOnce());
    expect(h.router.play).toBe(play);
    expect(h.stage).not.toContain(play);
  });

  test('once the screen is done, the play it prepared takes the stage and starts', async () => {
    const h = await harness();
    await h.start(chartEntry('a'));
    const { decide, play } = await decided(h);
    h.deps.selectRoute.lastSelectNavigation = undefined;

    // Done before the play has loaded: the screen stays up until it has.
    decide.options.on.continue();
    await Promise.resolve();
    expect(h.router.current).toBe(decide);
    play.load.resolve();

    await vi.waitFor(() => expect(play.start).toHaveBeenCalledOnce());
    expect(h.router.current).toBe(play);
    expect(h.router.play).toBe(play);
    expect(decide.dispose).toHaveBeenCalledOnce();
    expect(h.select.dispose).not.toHaveBeenCalled();
    expect(h.router.select).toBe(h.select);
    expect(h.classes.has('playing')).toBe(true);
    expect(h.deps.selectRoute.lastSelectNavigation).toBe(AT_BAR);
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Playing: a');
    // The play puts what it was made with in force as it takes the stage, before its status line reads it.
    expect(h.deps.latchPlay).toHaveBeenCalledExactlyOnceWith(play);
    expect(h.deps.latchPlay.mock.invocationCallOrder[0]).toBeLessThan(
      h.deps.setPlayStatus.mock.invocationCallOrder[0]!,
    );
    // Pitch follows tempo at the slider's tempo: the tempo slider stays live during the play.
    expect(h.deps.lockReplayOptionsForPlay).toHaveBeenCalledWith('play');
    // Automatic recording starts with the play.
    expect(startAutomaticRecording).toHaveBeenLastCalledWith(h.recording);
    expect(play.start.mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(startAutomaticRecording).mock.invocationCallOrder.at(-1)!,
    );
    expect(h.deps.beatorajaSkinOptions.refreshBeatorajaPlaySkinOptions).toHaveBeenCalledOnce();
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });

  test('the play shown is the one prepared behind the screen, never whichever play the router holds by then', async () => {
    const h = await harness();
    await h.start(chartEntry('a'));
    const { decide, play } = await decided(h);
    play.load.resolve();
    await vi.waitFor(() => expect(h.router.play).toBe(play));
    // Another play loading off stage takes the router's hold (and disposes the screen's).
    const other = fakePlay('built-in');
    other.load.resolve();
    await h.router.begin().prepare(other as unknown as PlayScene);
    decide.options.on.continue();
    // Every step of the hand-off settles before the next task.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(other.start).not.toHaveBeenCalled();
    expect(h.stage).not.toContain(other);
    expect(play.start).not.toHaveBeenCalled();
  });

  test('the screen leads on once: a second continue, or a cancel after it, does nothing', async () => {
    const h = await harness();
    await h.start(chartEntry('a'));
    const { decide, play } = await decided(h);
    play.load.resolve();
    decide.options.on.continue();
    decide.options.on.continue();
    decide.options.on.cancel();
    await vi.waitFor(() => expect(play.start).toHaveBeenCalledOnce());
    expect(h.deps.showSelect).not.toHaveBeenCalled();
  });

  test('a Registry chart that does not load goes back to the select screen and says why, and Try again starts it', async () => {
    const h = await harness();
    const chart = chartEntry('a');
    h.deps.library.needsRegistryChart.mockReturnValue(true);
    h.deps.library.loadRegistryChart.mockResolvedValueOnce({ kind: 'network', detail: 'offline' });
    await h.start(chart, { autoPlay: true });
    expect(h.decides).toHaveLength(0);
    // The select screen ends the run (a folder F10 plays through, say), so nothing starts behind the dialog.
    expect(h.deps.showSelect).toHaveBeenCalledExactlyOnceWith(CURRENT);
    expect(h.deps.showChartLoadFailure).toHaveBeenCalledAfter(h.deps.showSelect);
    const [failure, retry] = h.deps.showChartLoadFailure.mock.calls[0]!;
    expect(failure).toEqual({ kind: 'network', detail: 'offline' });

    retry!();
    await decided(h);
    expect(h.decides.at(-1)!.options).toMatchObject({ chart });
    expect(h.deps.showChartLoadFailure).toHaveBeenCalledOnce();
  });

  test('a Registry chart whose load is cancelled goes back to the select screen and says nothing', async () => {
    const h = await harness();
    h.deps.library.needsRegistryChart.mockReturnValue(true);
    h.deps.library.loadRegistryChart.mockResolvedValueOnce('cancelled');
    await h.start(chartEntry('a'), { autoPlay: true });
    expect(h.deps.showSelect).toHaveBeenCalledExactlyOnceWith(CURRENT);
    expect(h.deps.showChartLoadFailure).not.toHaveBeenCalled();
  });

  test('a course whose decide chart does not load undoes its start, with no Try again', async () => {
    const h = await harness();
    h.deps.library.needsRegistryChart.mockReturnValue(true);
    h.deps.library.loadRegistryChart.mockResolvedValueOnce({ kind: 'network' });
    const cancel = vi.fn();
    await h.startCourse(chartEntry('a'), { start: async () => {}, cancel });
    expect(cancel).toHaveBeenCalledOnce();
    expect(h.deps.showChartLoadFailure).toHaveBeenCalledWith({ kind: 'network' }, undefined);
  });

  test('backing out of the screen goes back to the select screen', async () => {
    const h = await harness();
    await h.start(chartEntry('a'));
    const { decide, play } = await decided(h);
    decide.options.on.cancel();
    decide.options.on.continue();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    play.load.resolve();
    await Promise.resolve();
    expect(play.start).not.toHaveBeenCalled();
    // The play loaded behind it never took the stage, so it put nothing in force.
    expect(h.deps.latchPlay).not.toHaveBeenCalled();
  });

  test('a newer navigation drops the play prepared behind the screen, and the screen leads nowhere', async () => {
    const h = await harness();
    await h.start(chartEntry('a'));
    const { decide, play } = await decided(h);
    // A drop, say: the router begins a navigation of its own.
    h.router.begin();
    play.load.resolve();
    decide.options.on.continue();
    await vi.waitFor(() => expect(play.dispose).toHaveBeenCalledOnce());
    expect(play.start).not.toHaveBeenCalled();
    expect(h.stage).not.toContain(play);
    expect(h.deps.playChart).not.toHaveBeenCalled();
    expect(h.deps.latchPlay).not.toHaveBeenCalled();
  });

  test('a play that failed to load is made again without the screen, with the screen’s draws', async () => {
    const h = await harness();
    await h.start(chartEntry('a'), { autoPlay: true });
    const { decide, play } = await decided(h);
    play.load.reject(new Error('decode failed'));
    await vi.waitFor(() => expect(play.dispose).toHaveBeenCalledOnce());
    expect(h.deps.playChart).not.toHaveBeenCalled();
    decide.options.on.continue();
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledOnce());
    expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, chartEntry('a'), { autoPlay: true, preResolved: RESOLVED });
    expect(play.start).not.toHaveBeenCalled();
  });

  test('a chart with no play skin is played again the same way', async () => {
    const h = await harness();
    h.deps.familyKits.resolvePlayKit.mockResolvedValue(undefined);
    await h.start(chartEntry('a'));
    h.decides[0]!.options.on.continue();
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledOnce());
    expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, chartEntry('a'), { preResolved: RESOLVED });
    expect(h.deps.buildPlayScene).not.toHaveBeenCalled();
  });
});

describe('DecideRoute: a course’s decide screen, and none at all', () => {
  test('a course’s screen carries its run on, loads no play and leads to its first stage', async () => {
    const h = await harness();
    const start = vi.fn(async () => {});
    const cancel = vi.fn();
    await h.startCourse(chartEntry('a'), { start, cancel });
    // The start of the course is the only navigation: the screen begins none of its own.
    expect(h.onInterrupt).toHaveBeenCalledOnce();
    expect(h.router.current).toBe(h.decides[0]);

    h.decides[0]!.options.on.continue();
    expect(start).toHaveBeenCalledOnce();
    expect(h.deps.buildPlayScene).not.toHaveBeenCalled();
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });

  test('backing out of a course’s screen undoes its start and goes back to the select screen', async () => {
    const h = await harness();
    const start = vi.fn(async () => {});
    const cancel = vi.fn();
    await h.startCourse(chartEntry('a'), { start, cancel });
    h.decides[0]!.options.on.cancel();
    expect(cancel).toHaveBeenCalledOnce();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });

  test('with no decide screen the chart plays at once, and a course its first stage', async () => {
    const h = await harness({ decideFamily: null });
    await h.start(chartEntry('a'), { autoPlay: true });
    expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, chartEntry('a'), { autoPlay: true });
    expect(createDecideScene).not.toHaveBeenCalled();
    // In the start's navigation: the play takes the select screen off the stage.
    expect(h.router.current).toBe(h.select);
    expect(h.onInterrupt).toHaveBeenCalledOnce();

    const start = vi.fn(async () => {});
    await h.startCourse(chartEntry('a'), { start });
    expect(start).toHaveBeenCalledOnce();
    expect(h.deps.playChart).toHaveBeenCalledOnce();
  });
});

describe('DecideRoute: the other families', () => {
  test('the screen of a course replay says that a replay is played back', async () => {
    const h = await harness({ decideFamily: 'lr2' });
    const start = async () => {};
    await h.startCourse(chartEntry('a'), { start });
    await h.startCourse(chartEntry('a'), { start, replay: true });
    expect(h.decides.map((decide) => decide.options.replay)).toEqual([undefined, true]);
  });

  test('the screen of a course gets the course and its first stage, a chart’s none', async () => {
    const h = await harness({ decideFamily: 'beatoraja' });
    const course = { kind: 'grade', title: 'Dan', stages: [{ title: 'a' }, { title: 'b' }], stageIndex: 0 } as const;
    const start = async () => {};
    await h.startCourse(chartEntry('a'), { start, course });
    await h.startCourse(chartEntry('a'), { start });
    expect(h.decides.map((decide) => decide.options.course)).toEqual([course, undefined]);
  });

  test('the LR2 screen plays no jingle of its own either', async () => {
    const h = await harness({ decideFamily: 'lr2' });
    const chart = chartEntry('a');
    await h.start(chart);
    expect(h.deps.showChartDiagnostics).toHaveBeenCalledWith(RESOLVED.chart, chart.chartPath);
    expect(h.decides[0]!.options.sounds).toEqual({});
    expect(h.deps.setStatus).not.toHaveBeenCalled();
  });

  test('a beatoraja screen plays its theme’s decide sound and names itself in the status line', async () => {
    const h = await harness({ decideFamily: 'beatoraja' });
    await h.start(chartEntry('a'));
    expect(h.decides[0]!.options.sounds).toEqual(
      systemSoundSetFromBeatoraja({ bgm: h.deps.beatoraja.beatorajaThemeBGM }),
    );
    expect(h.deps.setStatus).toHaveBeenCalledWith('Decide (beatoraja): a');
  });

  test('a play on the beatoraja play screen asks for its decide kit as one, and names itself once it starts', async () => {
    const h = await harness({ decideFamily: 'beatoraja', playFamily: 'beatoraja' });
    await h.start(chartEntry('a'));
    expect(h.deps.familyKits.decideKitFor).toHaveBeenCalledWith('default', chartEntry('a'), true, undefined);
    const { decide, play } = await decided(h);
    play.load.resolve();
    decide.options.on.continue();
    await vi.waitFor(() => expect(play.start).toHaveBeenCalledOnce());
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Playing (beatoraja): a');
  });

  test('a play’s status line names the beatoraja family only', () => {
    expect(playingFamily({ identity: { kind: 'play', family: 'beatoraja' } } as PlayScene)).toEqual({
      family: 'beatoraja',
    });
    expect(playingFamily({ identity: { kind: 'play', family: 'lr2' } } as PlayScene)).toEqual({});
    expect(playingFamily({ identity: { kind: 'play', family: 'built-in' } } as PlayScene)).toEqual({});
  });
});

describe('DecideRoute continuation visibility', () => {
  test('notifies only after the decide scene is shown', async () => {
    const h = await harness();
    const shown = vi.fn();
    await h.startCourse(chartEntry('a'), { start: vi.fn(async () => {}), shown });
    expect(shown).toHaveBeenCalledOnce();
  });
  test('does not notify when the navigation was superseded', async () => {
    const h = await harness();
    const navigation = h.router.begin();
    vi.spyOn(navigation, 'show').mockResolvedValueOnce(false);
    const shown = vi.fn();
    await h.route.showDecide(navigation, chartEntry('a'), {}, { start: vi.fn(async () => {}), shown });
    expect(shown).not.toHaveBeenCalled();
  });
  test('without a decide screen waits for direct play, and does not notify on load failure', async () => {
    const h = await harness({ decideFamily: null });
    const shown = vi.fn();
    const start = vi.fn(async () => {
      expect(shown).not.toHaveBeenCalled();
    });
    await h.startCourse(chartEntry('a'), { start, shown });
    expect(shown).toHaveBeenCalledOnce();
    shown.mockClear();
    await expect(
      h.startCourse(chartEntry('a'), {
        start: async () => {
          throw new Error('load failed');
        },
        shown,
      }),
    ).rejects.toThrow('load failed');
    expect(shown).not.toHaveBeenCalled();
  });
});

describe('DecideRoute: loading the play from the moment the chart is picked', () => {
  test('the play loads during the select screen’s launch outro, and the decide screen takes it over', async () => {
    const h = await harness();
    h.route.preloadOnLaunch(chartEntry('a'), { autoPlay: true });
    await vi.waitFor(() => expect(h.plays).toHaveLength(1));
    const play = h.plays[0]!;
    await vi.waitFor(() => expect(play.prepare).toHaveBeenCalledOnce());
    // The select screen is still up, playing its outro, while the play loads off stage.
    expect(h.router.current).toBe(h.select);
    expect(h.router.play).toBe(play);
    const drawn = vi.mocked(h.deps.buildPlayScene).mock.calls[0]![2].preResolved!;

    await h.start(chartEntry('a'), { autoPlay: true });
    const decide = h.decides[0]!;
    // The screen shows the branches the load was made with, and no second play is made.
    expect(decide.options.resolved).toBe(drawn);
    expect(h.plays).toHaveLength(1);
    expect(h.router.current).toBe(decide);
    // One navigation for the launch, the screen and the play.
    expect(h.onInterrupt).toHaveBeenCalledOnce();

    play.load.resolve();
    decide.options.on.continue();
    await vi.waitFor(() => expect(play.start).toHaveBeenCalledOnce());
    expect(h.router.current).toBe(play);
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });

  test('the play and the decide screen get every #CONDITIONAL branch of the chart', async () => {
    const h = await harness();
    const chart = parseChart(
      ['#CONDITIONAL 1', '#WHEN COMBO>=1', '#00111:01', '#DEFAULT', '#00112:01', '#ENDCONDITIONAL'].join('\n'),
      'bms',
    );
    h.route.preloadOnLaunch({ ...chartEntry('a'), chart });
    await vi.waitFor(() => expect(h.plays).toHaveLength(1));
    const drawn = vi.mocked(h.deps.buildPlayScene).mock.calls[0]![2].preResolved!;
    expect(drawn.chart.events.map((event) => event.channel)).toEqual(['12']);
    expect(drawn.conditionalChart?.events.map((event) => event.channel)).toEqual(['11', '12']);
    await h.start({ ...chartEntry('a'), chart });
    expect(h.decides[0]!.options.resolved).toBe(drawn);
  });

  test('a decide screen for another chart, or without the launch’s AUTO, loads its own play', async () => {
    const h = await harness();
    h.route.preloadOnLaunch(chartEntry('a'));
    await vi.waitFor(() => expect(h.plays).toHaveLength(1));
    const launched = h.plays[0]!;

    await h.start(chartEntry('b'));
    await vi.waitFor(() => expect(h.plays).toHaveLength(2));
    expect(h.decides[0]!.options.resolved).toBeUndefined();
    // The launch's play goes; the screen's own loads.
    await vi.waitFor(() => expect(launched.dispose).toHaveBeenCalled());
    expect(h.plays[1]!.dispose).not.toHaveBeenCalled();
  });

  test('a chart with no decide screen loads nothing ahead: its play is made as it starts', async () => {
    const h = await harness({ decideFamily: null });
    h.route.preloadOnLaunch(chartEntry('a'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.deps.buildPlayScene).not.toHaveBeenCalled();
    // The start that follows is the pick's.
    await h.start(chartEntry('a'));
    expect(h.deps.playChart).toHaveBeenCalledExactlyOnceWith(CURRENT, chartEntry('a'), {});
    expect(h.onInterrupt).toHaveBeenCalledOnce();
  });

  test('a decide screen reached another way after a launch (a course’s) does not take the launch’s play', async () => {
    const h = await harness();
    h.route.preloadOnLaunch(chartEntry('a'));
    await vi.waitFor(() => expect(h.plays).toHaveLength(1));
    await h.startCourse(chartEntry('a'), { start: async () => {} });
    expect(h.decides[0]!.options.resolved).toBeUndefined();
  });
});

describe('DecideRoute: what the player starts while a start still loads', () => {
  /** A Registry chart picked first, whose download is still running once the chart picked after it plays. */
  async function slowThenPicked() {
    const h = await harness();
    const download = deferred<Awaited<ReturnType<DecideRouteDeps['library']['loadRegistryChart']>>>();
    h.deps.library.needsRegistryChart.mockImplementation((chart) => chart.id === 'slow');
    h.deps.library.loadRegistryChart.mockReturnValue(download.promise);
    const slow = h.start(chartEntry('slow'));
    // The select screen stays up through the download, and takes another pick.
    expect(h.router.current).toBe(h.select);
    await h.start(chartEntry('picked later'));
    const { decide, play } = await decided(h);
    play.load.resolve();
    decide.options.on.continue();
    await vi.waitFor(() => expect(h.router.current).toBe(play));
    return { h, download, play, slow };
  }

  test('a download that ends once a chart picked later is playing leaves that play on the stage', async () => {
    const { h, download, play, slow } = await slowThenPicked();
    download.resolve(undefined);
    await slow;
    expect(h.router.current).toBe(play);
    expect(play.dispose).not.toHaveBeenCalled();
    expect(h.decides.map((decide) => decide.options.chart.id)).toEqual(['picked later']);
  });

  test('a download that fails once a chart picked later is playing says nothing over that play', async () => {
    const { h, download, play, slow } = await slowThenPicked();
    download.resolve({ kind: 'network', detail: 'offline' });
    await slow;
    expect(h.router.current).toBe(play);
    expect(h.deps.showSelect).not.toHaveBeenCalled();
    expect(h.deps.showChartLoadFailure).not.toHaveBeenCalled();
  });

  test('a decide kit that loads after another chart was picked shows no screen', async () => {
    const h = await harness();
    const kit = deferred<DecideSceneKit | undefined>();
    h.deps.familyKits.decideKitFor.mockReturnValueOnce(kit.promise);
    const slow = h.start(chartEntry('slow'));
    await h.start(chartEntry('picked later'));
    kit.resolve(kitOf<DecideSceneKit>('built-in'));
    await slow;
    expect(h.decides.map((decide) => decide.options.chart.id)).toEqual(['picked later']);
    expect(h.router.current).toBe(h.decides[0]);
  });
});

describe('DecideRoute: a beatoraja theme’s decide skin', () => {
  test('loads with the play the screen shows and the play plays', async () => {
    const h = await harness({ decideFamily: 'beatoraja', playFamily: 'beatoraja', themeDecides: true });
    await h.start(chartEntry('a'), { autoPlay: true });
    const [family, , , state] = h.deps.familyKits.decideKitFor.mock.calls[0]!;
    expect(family).toBe('beatoraja');
    const { load } = state as unknown as { load: { playChart: unknown } };
    const { decide } = await decided(h);
    const { resolved } = decide.options;
    expect(load).toMatchObject({ chart: chartEntry('a'), playOptions: decide.options.playOptions, savesScore: true });
    expect(load.playChart).toBe(resolved?.chart);
    expect(resolved).toBeDefined();
  });

  test('each chart’s skin loads with that chart', async () => {
    const h = await harness({ decideFamily: 'beatoraja', playFamily: 'beatoraja', themeDecides: true });
    await h.start(chartEntry('a'));
    await h.start(chartEntry('b'));
    const loads = h.deps.familyKits.decideKitFor.mock.calls.map(
      ([, , , state]) => (state as unknown as { load: { chart: LibraryChart } }).load.chart.id,
    );
    expect(loads).toEqual(['a', 'b']);
  });
});
