import { parseChart } from '@be-music/chart-parser/core';
import { createEmptyJSON } from '@be-music/chart-source';
import type { ResolvedPlayChart } from '@be-music/player-engine';
import type { AudioService } from '@be-music/player-browser/audio';
import type { BrowserChartCollection, ChartFileHashes } from '@be-music/player-browser/collection';
import {
  createPlayScene,
  PlayOptionMismatchError,
  type PixiSceneHost,
  type PlayScene,
  type PlaySceneKit,
  type PlaySceneOptions,
  type SelectScene,
} from '@be-music/player-browser/host';
import type { CourseDefinition } from '@be-music/player-engine/course';
import {
  type StagedCourseReplay,
  type BeMusicReplay,
  type NonstopCourseReplay,
  createReplayRules,
} from '@be-music/player-engine/replay';
import type { BrowseSnapshot, LibraryChart, LibraryCourse, PlayResult } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { nextCourseStagePlay, type CourseStagePlay } from '../../course-flow.ts';
import type { DeviceProfile } from '../../device-profile.ts';
import type { PreparedNonstopPlay } from '../../nonstop-course.ts';
import { describePlayingStatus } from '../../play-tempo-settings.ts';
import { startAutomaticRecording, type RecordingDeps } from '../../recording-controller.ts';
import { CourseRunService } from '../../services/courses.ts';
import { PlayOptionsService } from '../../services/play-options.ts';
import type { BeatorajaPlayEntry } from '../../services/themes/beatoraja.ts';
import { courseStageRecordKey, playRecordKey } from '../../chart-best-records.ts';
import type { PlayerGUIState, PlayerNavigation, PlayerScene, PlayAppElements } from '../../types.ts';
import type { OptionsDialog } from '../../ui/options/index.ts';
import type { ResolvedPlayKit } from '../family-kits.ts';
import type { PlayKind, PlayStart } from '../play-kind.ts';
import { SceneRouter } from '../scene-router.ts';
import { settlementHarness } from '../test-support.ts';
import type { LiveNonstopPlay, ReplayedNonstopPlay } from './nonstop.ts';
import { PlayRoute, type LastPlay, type PlayRouteDeps } from './play.ts';

vi.mock('@be-music/player-browser/host', () => ({
  createPlayScene: vi.fn(),
  PlayOptionMismatchError: class extends RangeError {
    readonly options: readonly string[];
    constructor(options: readonly string[]) {
      super(options.join(', '));
      this.options = options;
    }
  },
}));
vi.mock('../../recording-controller.ts', () => ({ startAutomaticRecording: vi.fn() }));

type Family = PlaySceneKit['family'];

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

/** A GRADE course of charts `a` and `b` (or a NONSTOP one). */
function course(kind: CourseDefinition['kind'] = 'grade'): LibraryCourse {
  const definition: CourseDefinition = {
    name: 'Dan',
    kind,
    stages: [{ md5: '1'.repeat(32) }, { md5: '2'.repeat(32) }],
    constraints: ['grade'],
    trophies: [],
    release: true,
    source: { format: 'beatoraja-json' },
  };
  return {
    id: 'dan#0',
    definition,
    stages: [
      { title: 'a', chart: chartEntry('a') },
      { title: 'b', chart: chartEntry('b') },
    ],
    playable: true,
  };
}

const HASHES = { sha256: 'f'.repeat(64), md5: 'e'.repeat(32) } as ChartFileHashes;
/** Where the select screen was when the chart was started. */
const AT_BAR = { folderPath: ['pack'] } as unknown as BrowseSnapshot;
const ENTRY_7: BeatorajaPlayEntry = { entryPath: 'skin/play7.luaskin', header: { type: 0 } as never, variant: '7' };
const ENTRY_14: BeatorajaPlayEntry = { entryPath: 'skin/play14.luaskin', header: { type: 1 } as never, variant: '14' };

const kitOf = (family: Family): PlaySceneKit => ({ family }) as unknown as PlaySceneKit;

/** A replay of an AUTO play. */
const REPLAY = {
  play: {
    mode: 'auto',
    rules: createReplayRules('lr2'),
    end: { reason: 'complete' },
    autoScratch: { p1: false, p2: false },
    gauge: { p1: 'GROOVE' },
    tempo: 1.2,
  },
} as unknown as BeMusicReplay;
/** A replay of an AUTO play, which plays back as AUTO. */
const AUTO_REPLAY = { ...REPLAY, play: { ...REPLAY.play, mode: 'auto' } } as BeMusicReplay;

/** What the harness's Scoreboard sends a play by. */
const TERMS = { submit: true, rule: 'improved' };

/** A promise settled from outside: a play's load. */
function deferred(): { promise: Promise<void>; resolve: () => void; reject: (error: unknown) => void } {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A play as `createPlayScene` makes it: the kit and options it was made with, and what it was told. */
interface FakePlay {
  readonly identity: { readonly kind: 'play'; readonly family: Family };
  readonly kit: PlaySceneKit;
  readonly options: PlaySceneOptions;
  readonly load: ReturnType<typeof deferred>;
  readonly prepare: ReturnType<typeof vi.fn<() => Promise<void>>>;
  readonly start: ReturnType<typeof vi.fn<() => void>>;
  readonly getTempo: () => number;
  readonly setHiSpeed: ReturnType<typeof vi.fn<(hiSpeed: number) => void>>;
  readonly progress: ReturnType<typeof vi.fn<() => PlayResult | undefined>>;
  readonly waitForReplay: ReturnType<typeof vi.fn<() => Promise<BeMusicReplay | undefined>>>;
  readonly resolved: ResolvedPlayChart;
  readonly dispose: ReturnType<typeof vi.fn<(options?: { preserveAudioTail?: boolean }) => void>>;
}

/** The play route on a real scene router over a fake stage, with the select screen up and fake services. */
async function harness(options: { family?: Family; beatorajaPlay?: BeatorajaPlayEntry } = {}) {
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

  const plays: FakePlay[] = [];
  vi.mocked(createPlayScene).mockImplementation((kit, sceneOptions) => {
    const load = deferred();
    const play: FakePlay = {
      identity: { kind: 'play', family: kit.family },
      kit,
      options: sceneOptions,
      load,
      prepare: vi.fn(() => load.promise),
      start: vi.fn(),
      getTempo: () => sceneOptions.settings.tempo ?? 1,
      setHiSpeed: vi.fn(),
      progress: vi.fn(() => undefined),
      waitForReplay: vi.fn(async () => undefined),
      resolved: { chart: createEmptyJSON('bms'), draws: [] } as unknown as ResolvedPlayChart,
      dispose: vi.fn(),
    };
    plays.push(play);
    return play as unknown as PlayScene;
  });
  const classes = new Set<string>();
  const shell = { classList: { add: (name: string) => void classes.add(name) } } as unknown as HTMLDivElement;
  const family = options.family ?? 'built-in';
  const recording = {} as RecordingDeps;
  const settling = settlementHarness();
  const deps = {
    router,
    selectRoute: {
      lastSelectNavigation: undefined as BrowseSnapshot | undefined,
      goOn: vi.fn<PlayRouteDeps['selectRoute']['goOn']>(async () => {}),
    },
    elements: { shell } as Pick<PlayAppElements, 'shell'>,
    library: {
      needsRegistryChart: vi.fn<PlayRouteDeps['library']['needsRegistryChart']>(() => false),
      loadRegistryChart: vi.fn<PlayRouteDeps['library']['loadRegistryChart']>(async () => undefined),
      collection: { sources: [], charts: [chartEntry('a')], errors: [] } as BrowserChartCollection,
    },
    // The records and the Scoreboard the settlement keeps the play in are the ones the route puts it in force with.
    records: Object.assign(settling.records, {
      lookupChartBestRecord: vi.fn<PlayRouteDeps['records']['lookupChartBestRecord']>(() => undefined),
      resolveChartHashes: vi.fn<PlayRouteDeps['records']['resolveChartHashes']>(async () => HASHES),
      activeStageRecordKey: undefined as string | undefined,
    }),
    // A stage passed over is settled as one shown is.
    settlement: settling.settlement,
    chartFacts: () => ({ siblings: [], readme: false, replayExists: false }),
    scoreboard: Object.assign(settling.scoreboard, { playerName: undefined }),
    sceneSettings: {
      volumes: { read: () => ({ master: 1, key: 1, bgm: 1 }), set: vi.fn() },
      savesScore: vi.fn<PlayRouteDeps['sceneSettings']['savesScore']>(() => true),
    },
    familyKits: {
      selectSoundSet: vi.fn(() => ({})),
      resolvePlayKit: vi.fn<PlayRouteDeps['familyKits']['resolvePlayKit']>(async (): Promise<ResolvedPlayKit> => ({
        kit: kitOf(family),
        ...(options.beatorajaPlay !== undefined ? { beatorajaPlay: options.beatorajaPlay } : {}),
      })),
    },
    beatoraja: { activeBeatorajaPlay: undefined as BeatorajaPlayEntry | undefined },
    courses: new CourseRunService(),
    courseRoute: {
      continueCourse: vi.fn<PlayRouteDeps['courseRoute']['continueCourse']>(() => true),
      showCourseResult: vi.fn<PlayRouteDeps['courseRoute']['showCourseResult']>(async () => {}),
    },
    nonstopRoute: {
      showNonstopCourseResult: vi.fn<PlayRouteDeps['nonstopRoute']['showNonstopCourseResult']>(async () => {}),
      startNonstopCourse: vi.fn<PlayRouteDeps['nonstopRoute']['startNonstopCourse']>(async () => {}),
    },
    results: {
      showPlayResult: vi.fn<PlayRouteDeps['results']['showPlayResult']>(async () => {}),
    },
    playOptions: new PlayOptionsService({ hiSpeed: 3 }),
    guiState: {
      autoPlay: false,
      random1P: 'OFF',
      random2P: 'OFF',
      dpFlip: false,
      gauge: 'GROOVE',
      autoScratch1P: false,
      autoScratch2P: false,
      replayView: { tempo: true, hiSpeed: true, covers: true, lift: true },
      tempoEnabled: true,
      tempoPercent: 0,
      tempoPitchMode: 'pitch',
      tempoStretchAlgorithm: 'wsola',
      practiceTempoEnabled: true,
      practiceTempoPercent: -20,
      practiceTempoPitchMode: 'pitch',
      judgeRuleset: 'lr2',
      autoPauseOnBlur: false,
      hiSpeed: 3,
      keyVolume: 100,
      bgmVolume: 100,
      loudnessNormalization: false,
      loudnessOffsetDb: 0,
      compressor: true,
      compressorKey: true,
      compressorBGM: true,
      compressorMaster: true,
      bgaResizeMaxEdgePx: 0,
      bgaUseWebCodecs: false,
      showInvisibleNotes: false,
      courseAutoAdvance: false,
      playLayout: 'auto',
    } as PlayRouteDeps['guiState'],
    optionsDialog: {
      resolveCompressorParamOverrides: vi.fn(() => ({})),
      refreshHiSpeed: vi.fn(),
      scheduleSettingsSave: vi.fn(),
    },
    compressorMode: 'split' as const,
    deviceProfile: { touchFirst: false, phone: false } as DeviceProfile,
    audio: {} as AudioService,
    sceneHost: {} as PixiSceneHost,
    replayRecorder: { name: 'be-music-web', version: '0.0.0', platform: 'web' as const },
    testHook: settling.testHook,
    recordingDeps: () => recording,
    setRecordingFilenameBase: vi.fn<PlayRouteDeps['setRecordingFilenameBase']>(),
    setStatus: vi.fn<PlayRouteDeps['setStatus']>(),
    setPlayStatus: vi.fn<PlayRouteDeps['setPlayStatus']>(),
    lockReplayOptionsForPlay: vi.fn<PlayRouteDeps['lockReplayOptionsForPlay']>(),
    unlockReplayOptions: vi.fn<PlayRouteDeps['unlockReplayOptions']>(),
    showSelect: vi.fn<PlayRouteDeps['showSelect']>(async () => {}),
    showChartLoadFailure: vi.fn<PlayRouteDeps['showChartLoadFailure']>(),
    showPlayOptionMismatch: vi.fn<PlayRouteDeps['showPlayOptionMismatch']>(),
    setPlayOptions: vi.fn<PlayRouteDeps['setPlayOptions']>(),
  };
  const route = new PlayRoute({ ...deps, optionsDialog: deps.optionsDialog as unknown as OptionsDialog });
  return { route, router, deps, settling, select, plays, stage, classes, onInterrupt, recording };
}

type Harness = Awaited<ReturnType<typeof harness>>;

/** The navigation a call was handed: the newest one. */
const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

/** Plays `chart` with no decide screen, up to the play loading on the stage. */
async function playing(h: Harness, chart: LibraryChart, start: PlayStart = {}): Promise<FakePlay> {
  const runs = start.courseStage !== undefined || start.nonstop !== undefined;
  void h.route.playChart(h.router.begin({ continuesRun: runs }), chart, start);
  await vi.waitFor(() => expect(h.plays.at(-1)?.prepare).toHaveBeenCalled());
  return h.plays.at(-1)!;
}

/** What the last play to take the stage put in force: its start, its record keys and its beatoraja entry. */
function inForce(h: Harness): {
  lastPlay: LastPlay | undefined;
  playRecordKey: string | undefined;
  stageRecordKey: string | undefined;
  beatorajaPlay: BeatorajaPlayEntry | undefined;
} {
  return {
    lastPlay: h.route.lastPlay,
    playRecordKey: h.deps.records.activePlayRecordKey,
    stageRecordKey: h.deps.records.activeStageRecordKey,
    beatorajaPlay: h.deps.beatoraja.activeBeatorajaPlay,
  };
}

/** A play `a` that has taken the stage and started, on the beatoraja 7-keys entry. */
async function afterAPlay(): Promise<Harness> {
  const h = await harness({ family: 'beatoraja', beatorajaPlay: ENTRY_7 });
  const play = await playing(h, chartEntry('a'));
  play.load.resolve();
  await vi.waitFor(() => expect(play.start).toHaveBeenCalledOnce());
  return h;
}

describe('PlayRoute: what a play puts in force, and when', () => {
  test('passes the selected chart best EX score to the play frame facts', async () => {
    const h = await harness();
    vi.mocked(h.deps.records.lookupChartBestRecord).mockReturnValue({ lamp: 'NORMAL', exScore: 42 });
    const play = await playing(h, chartEntry('a'));
    expect(play.options.scoreTargets).toEqual({ bestEXScore: 42 });
  });

  test('paces a NONSTOP run by the record of its course under the ruleset and placement it is played with', async () => {
    const h = await harness();
    const nonstop = nonstopPlay();
    vi.mocked(h.deps.records.lookupChartBestRecord).mockReturnValue({ lamp: 'NORMAL', exScore: 42 });
    vi.mocked(h.deps.records.peekCourseRecord).mockReturnValue({ lamp: 'HARD', exScore: 77 });
    const play = await playing(h, nonstop.prepared.chart, { nonstop });
    expect(play.options.scoreTargets).toEqual({ bestEXScore: 77 });
    expect(h.deps.records.peekCourseRecord).toHaveBeenCalledWith(nonstop.course, h.deps.guiState.judgeRuleset, 'lr2');
  });

  test('hands the play the player’s volumes, and whether it may better the record', async () => {
    const h = await harness();
    vi.mocked(h.deps.sceneSettings.savesScore).mockReturnValue(false);
    const play = await playing(h, chartEntry('a'));
    expect(play.options).toMatchObject({ volumes: h.deps.sceneSettings.volumes, savesScore: false });
    expect(h.deps.sceneSettings.savesScore).toHaveBeenLastCalledWith({ practice: false });
  });

  test.each(['lr2', 'beatoraja', 'dx'] as const)(
    'plays the arrangement pinned in the Options dialog again under the %s rules, on its own chart only',
    async (judgeRuleset) => {
      const recorded = {
        chart: { notes: [] },
        play: { ...REPLAY.play, mode: 'manual', rules: createReplayRules(judgeRuleset) },
      } as unknown as BeMusicReplay;
      const pinned = { chart: recorded.chart, play: recorded.play };
      const settingsOf = async (id: string, ruleset: typeof judgeRuleset) => {
        const h = await harness();
        h.deps.playOptions.rememberArrangement('a', recorded);
        expect(h.deps.playOptions.reusePreviousArrangement(judgeRuleset)).toBeDefined();
        h.deps.guiState.judgeRuleset = ruleset;
        return (await playing(h, chartEntry(id))).options.settings;
      };
      expect((await settingsOf('a', judgeRuleset)).fixedArrangement).toEqual(pinned);
      expect(await settingsOf('b', judgeRuleset)).not.toHaveProperty('fixedArrangement');
      // Under other rules the play still gets it, and refuses it by name rather than drawing a new one unsaid.
      expect((await settingsOf('a', judgeRuleset === 'lr2' ? 'dx' : 'lr2')).fixedArrangement).toEqual(pinned);
    },
  );

  test('a play loading behind a decide screen, or one backed out of, puts nothing in force', async () => {
    const h = await afterAPlay();
    const before = inForce(h);
    expect(before).toEqual({
      lastPlay: { chart: chartEntry('a'), play: { kind: 'single' } },
      playRecordKey: playRecordKey(chartEntry('a'), HASHES.sha256, {
        record: 'play',
        tempo: 1,
        judgeRuleset: 'lr2',
      }),
      stageRecordKey: undefined,
      beatorajaPlay: ENTRY_7,
    });

    // The decide route makes the next play (here an AUTO one on the 14-keys entry) and loads it off the stage.
    const view = h.route.buildPlayScene(
      chartEntry('b'),
      { kit: kitOf('beatoraja'), beatorajaPlay: ENTRY_14 },
      { autoPlay: true, chartHashes: HASHES },
    );
    expect(inForce(h)).toEqual(before);
    // The decide screen is backed out of: the play goes and never takes the stage.
    view.dispose();
    expect(inForce(h)).toEqual(before);
  });

  test('the play puts its start, record keys and beatoraja entry in force as it takes the stage', async () => {
    const h = await afterAPlay();
    const view = h.route.buildPlayScene(
      chartEntry('b'),
      { kit: kitOf('beatoraja'), beatorajaPlay: ENTRY_14 },
      { chartHashes: HASHES },
    );
    h.route.latchPlay(view);
    expect(inForce(h)).toEqual({
      lastPlay: { chart: chartEntry('b'), play: { kind: 'single' } },
      playRecordKey: playRecordKey(chartEntry('b'), HASHES.sha256, {
        record: 'play',
        tempo: 1,
        judgeRuleset: 'lr2',
      }),
      stageRecordKey: undefined,
      beatorajaPlay: ENTRY_14,
    });
  });

  test('a replay keeps no record, and a play on another family leaves no beatoraja entry in force', async () => {
    const h = await afterAPlay();
    const view = h.route.buildPlayScene(chartEntry('b'), { kit: kitOf('lr2') }, { replay: REPLAY });
    h.route.latchPlay(view);
    expect(inForce(h)).toEqual({
      lastPlay: { chart: chartEntry('b'), play: { kind: 'replay', replay: REPLAY } },
      playRecordKey: undefined,
      stageRecordKey: undefined,
      beatorajaPlay: undefined,
    });
  });

  test('a course stage also keeps its chart’s record under the stage key', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const courseStage: CourseStagePlay = nextCourseStagePlay(active)!;
    const view = h.route.buildPlayScene(
      chartEntry('a'),
      { kit: kitOf('built-in') },
      { courseStage, chartHashes: HASHES },
    );
    h.route.latchPlay(view);
    // The course keeps the record of the run, so the chart's own is not a play's.
    expect(h.deps.records.activePlayRecordKey).toBeUndefined();
    expect(h.deps.records.activeStageRecordKey).toBe(
      courseStageRecordKey(chartEntry('a'), HASHES.sha256, {
        record: 'course-stage',
        tempo: 1,
        judgeRuleset: 'lr2',
        chartCopyLeftOut: false,
      }),
    );
    expect(h.deps.records.activeStageRecordKey).toBeDefined();
  });

  test('once per play: a later latch does not bring back record keys a tempo change dropped', async () => {
    const h = await harness();
    const view = h.route.buildPlayScene(chartEntry('a'), { kit: kitOf('built-in') }, { chartHashes: HASHES });
    h.route.latchPlay(view);
    expect(h.deps.records.activePlayRecordKey).toBeDefined();
    // A tempo change during the play makes it practice.
    h.plays[0]!.options.on.tempo?.(1.1);
    expect(h.deps.records.activePlayRecordKey).toBeUndefined();
    h.route.latchPlay(view);
    expect(h.deps.records.activePlayRecordKey).toBeUndefined();
    // A play this route did not make puts nothing in force.
    h.route.latchPlay({} as PlayScene);
    expect(h.route.lastPlay?.chart).toEqual(chartEntry('a'));
  });

  test('a play with no decide screen puts them in force as it shows, before it has loaded', async () => {
    const h = await harness({ family: 'beatoraja', beatorajaPlay: ENTRY_7 });
    const play = await playing(h, chartEntry('a'), { autoPlay: true });
    expect(h.router.current).toBe(play);
    expect(play.start).not.toHaveBeenCalled();
    expect(inForce(h)).toMatchObject({
      lastPlay: { chart: chartEntry('a'), play: { kind: 'auto' } },
      beatorajaPlay: ENTRY_7,
    });
  });

  test('a play whose navigation a newer one replaced before it showed puts nothing in force', async () => {
    const h = await harness({ family: 'beatoraja', beatorajaPlay: ENTRY_7 });
    let resolveKit!: (kit: ResolvedPlayKit) => void;
    h.deps.familyKits.resolvePlayKit.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveKit = resolve;
        }),
    );
    const started = h.route.playChart(h.router.begin(), chartEntry('a'));
    await vi.waitFor(() => expect(h.deps.familyKits.resolvePlayKit).toHaveBeenCalled());
    // A drop, say: the router begins a navigation of its own while the kit loads.
    h.router.begin();
    resolveKit({ kit: kitOf('beatoraja'), beatorajaPlay: ENTRY_7 });
    await started;
    // It is not even made: the newer navigation has the stage.
    expect(h.plays).toHaveLength(0);
    expect(inForce(h)).toEqual({
      lastPlay: undefined,
      playRecordKey: undefined,
      stageRecordKey: undefined,
      beatorajaPlay: undefined,
    });
  });
});

/** A play's result as the engine hands it over. */
function resultOf(chart: LibraryChart): PlayResult {
  return {
    chart: chart,
    score: { total: 10, perfect: 8, great: 2, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 18 },
    maxCombo: 10,
    gauge: 90,
    cleared: true,
    playSeconds: 30,
    gaugeHistory: [],
    scoreHistory: [],
    replay: {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay,
  } as unknown as PlayResult;
}

/** A NONSTOP course stitched into one chart. */
function nonstopPlay(): LiveNonstopPlay {
  const prepared = {
    chart: chartEntry('nonstop'),
    stitched: { map: { stages: [] }, placement: 'lr2' },
  } as unknown as PreparedNonstopPlay;
  return { course: course('nonstop'), prepared };
}

/** Plays `chart` with no decide screen and lets it load and start. */
async function started(h: Harness, chart: LibraryChart, start: PlayStart = {}): Promise<FakePlay> {
  const play = await playing(h, chart, start);
  play.load.resolve();
  await vi.waitFor(() => expect(play.start).toHaveBeenCalledOnce());
  return play;
}

/** Every step queued on the router and the promises it awaits settle. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('PlayRoute.playChart: a chart played at once', () => {
  test('the select screen goes off the stage, kept, and the play takes it, loads there and then starts', async () => {
    const h = await harness();
    const play = await playing(h, chartEntry('a'));
    expect(h.classes.has('playing')).toBe(true);
    expect(h.deps.selectRoute.lastSelectNavigation).toBe(AT_BAR);
    expect(h.stage).toEqual([h.select, undefined, play]);
    expect(h.router.select).toBe(h.select);
    expect(h.select.dispose).not.toHaveBeenCalled();
    // A play of its own starts a run of its own.
    expect(h.onInterrupt).toHaveBeenCalledOnce();
    expect(h.deps.setRecordingFilenameBase).toHaveBeenCalledWith('a');
    expect(h.deps.familyKits.resolvePlayKit).toHaveBeenCalledWith(chartEntry('a'), {});
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Playing: a');
    // Pitch follows tempo at the slider's tempo: the tempo slider stays live during the play.
    expect(h.deps.lockReplayOptionsForPlay).toHaveBeenCalledWith('play');
    expect(play.kit).toEqual({ family: 'built-in' });
    expect(play.options).toMatchObject({
      chart: chartEntry('a'),
      audio: h.deps.audio,
      host: h.deps.sceneHost,
      playOptions: h.deps.playOptions.current,
      settings: { chartSHA256: HASHES.sha256, chartMD5: HASHES.md5, layoutMode: 'standard' },
    });
    expect(play.options).not.toHaveProperty('course');
    expect(play.options).not.toHaveProperty('replay');

    expect(play.start).not.toHaveBeenCalled();
    play.load.resolve();
    await vi.waitFor(() => expect(play.start).toHaveBeenCalledOnce());
    // Automatic recording starts once the play has its audio.
    expect(startAutomaticRecording).toHaveBeenLastCalledWith(h.recording);
    expect(play.start.mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(startAutomaticRecording).mock.invocationCallOrder.at(-1)!,
    );
  });

  test('a practice plays at its own tempo, says so and keeps its own slider live', async () => {
    const h = await harness();
    const play = await playing(h, chartEntry('a'), { practice: true });
    expect(play.options.settings.tempo).toBe(0.8);
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith(describePlayingStatus('a', { tempoPercent: -20 }));
    expect(h.deps.lockReplayOptionsForPlay).toHaveBeenCalledWith('practice');
  });

  test('a replay plays at its recorded tempo and says so, and hashes no chart', async () => {
    const h = await harness();
    const play = await playing(h, chartEntry('a'), { replay: REPLAY });
    expect(h.deps.records.resolveChartHashes).not.toHaveBeenCalled();
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith(describePlayingStatus('a', { tempoPercent: 20, replay: true }));
    expect(h.deps.lockReplayOptionsForPlay).toHaveBeenCalledWith(false);
    expect(play.options.replay).toBe(REPLAY);
    expect(play.options.settings).not.toHaveProperty('chartSHA256');
  });

  test('the LR2 and beatoraja plays take the settings without a touch layout', async () => {
    for (const family of ['lr2', 'beatoraja'] as const) {
      const h = await harness({ family });
      const play = await playing(h, chartEntry('a'));
      expect(play.options.settings).not.toHaveProperty('layoutMode');
    }
  });

  test('"Ghost" hands a built-in play the picked source in its mode, and a replay or another family none', async () => {
    const replays = { slots: vi.fn(() => []), read: vi.fn(async () => undefined) };
    /** A harness whose Options dialog asks for a ghost. */
    async function withGhost(
      family: Family = 'built-in',
      ghost: Pick<PlayerGUIState, 'ghost' | 'ghostMode'> = { ghost: 'OWN_BEST', ghostMode: 'PLAYFIELD' },
    ): Promise<Harness> {
      const h = await harness({ family });
      const route = new PlayRoute({
        ...h.deps,
        guiState: { ...h.deps.guiState, ...ghost },
        ghostSources: { replays },
        optionsDialog: h.deps.optionsDialog as unknown as OptionsDialog,
      });
      return { ...h, route };
    }
    const play = await playing(await withGhost(), chartEntry('a'));
    expect(play.options.settings.ghost?.kind).toBe('own-best');
    expect(play.options.settings.ghostMode).toBe('side-playfield');
    await expect(play.options.settings.ghost?.load()).resolves.toBeUndefined();
    expect(replays.slots).toHaveBeenCalledOnce();
    const replayed = await playing(await withGhost(), chartEntry('a'), { replay: REPLAY });
    expect(replayed.options.settings).not.toHaveProperty('ghost');
    expect((await playing(await withGhost('lr2'), chartEntry('a'))).options.settings).not.toHaveProperty('ghost');
    // Off by default.
    expect((await playing(await harness(), chartEntry('a'))).options.settings).not.toHaveProperty('ghost');
  });

  test('a pacemaker ghost goes to every family; a source without a reader gives none', async () => {
    const replays = { slots: vi.fn(() => []), read: vi.fn(async () => undefined) };
    async function withGhost(family: Family, ghost: PlayerGUIState['ghost']): Promise<Harness> {
      const h = await harness({ family });
      const route = new PlayRoute({
        ...h.deps,
        guiState: { ...h.deps.guiState, ghost, ghostMode: 'PACEMAKER' },
        ghostSources: { replays },
        optionsDialog: h.deps.optionsDialog as unknown as OptionsDialog,
      });
      return { ...h, route };
    }
    const lr2 = await playing(await withGhost('lr2', 'REPLAY_SLOT_2'), chartEntry('a'));
    expect(lr2.options.settings.ghost?.kind).toBe('replay-slot');
    expect(lr2.options.settings.ghost?.label).toBe('SLOT 2');
    expect(lr2.options.settings.ghostMode).toBe('pacemaker');
    // No Scoreboard reader was given.
    const top = await playing(await withGhost('beatoraja', 'SCOREBOARD_TOP'), chartEntry('a'));
    expect(top.options.settings).not.toHaveProperty('ghost');
  });

  test('a course stage carries its run on, with its course handed to the play', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const courseStage = nextCourseStagePlay(active)!;
    const play = await playing(h, chartEntry('a'), { courseStage });
    expect(h.onInterrupt).not.toHaveBeenCalled();
    expect(h.deps.familyKits.resolvePlayKit).toHaveBeenCalledWith(chartEntry('a'), { courseStage });
    expect(play.options.course).toEqual({ stage: courseStage.course, view: courseStage.courseInfo });
  });

  test('a NONSTOP run carries its run on too, and its stitched chart has no file to hash', async () => {
    const h = await harness();
    const nonstop = nonstopPlay();
    await playing(h, nonstop.prepared.chart, { nonstop });
    expect(h.onInterrupt).not.toHaveBeenCalled();
    expect(h.deps.records.resolveChartHashes).not.toHaveBeenCalled();
  });

  test('a Registry chart that does not load says why over the select screen, and Try again plays it', async () => {
    const h = await harness();
    const chart = chartEntry('a');
    h.deps.library.needsRegistryChart.mockReturnValue(true);
    h.deps.library.loadRegistryChart.mockResolvedValueOnce({ kind: 'invalid', detail: 'digest' });
    await h.route.playChart(h.router.begin(), chart);
    expect(createPlayScene).not.toHaveBeenCalled();
    expect(h.deps.showChartLoadFailure).toHaveBeenCalledAfter(h.deps.showSelect);
    const [failure, retry] = h.deps.showChartLoadFailure.mock.calls[0]!;
    expect(failure).toEqual({ kind: 'invalid', detail: 'digest' });
    retry!();
    await vi.waitFor(() => expect(createPlayScene).toHaveBeenCalledOnce());
    expect(h.deps.library.loadRegistryChart).toHaveBeenCalledTimes(2);
  });

  test('a Registry chart whose load is cancelled goes back to the select screen and says nothing', async () => {
    const h = await harness();
    h.deps.library.needsRegistryChart.mockReturnValue(true);
    h.deps.library.loadRegistryChart.mockResolvedValueOnce('cancelled');
    await h.route.playChart(h.router.begin(), chartEntry('a'));
    // The select screen itself, which ends a folder's AUTO run, not the run's next chart.
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.selectRoute.goOn).not.toHaveBeenCalled();
    expect(h.deps.showChartLoadFailure).not.toHaveBeenCalled();
  });

  test('a chart with no play kit goes back to the select screen', async () => {
    const h = await harness();
    h.deps.familyKits.resolvePlayKit.mockResolvedValueOnce(undefined);
    await h.route.playChart(h.router.begin(), chartEntry('a'));
    expect(h.deps.selectRoute.goOn).toHaveBeenCalledExactlyOnceWith(CURRENT);
    expect(createPlayScene).not.toHaveBeenCalled();
  });
  test('a chart the selected options do not fit names them, and goes back to select when dismissed', async () => {
    const h = await harness();
    const started = h.route.playChart(h.router.begin(), chartEntry('a'));
    await vi.waitFor(() => expect(h.plays.at(-1)?.prepare).toHaveBeenCalled());
    const play = h.plays.at(-1)!;
    play.load.reject(new PlayOptionMismatchError(['Random 1P: CONVERGE'], undefined));
    await started;
    expect(play.start).not.toHaveBeenCalled();
    expect(h.deps.setPlayStatus).toHaveBeenLastCalledWith('Cannot play a with Random 1P: CONVERGE');
    expect(h.deps.showPlayOptionMismatch).toHaveBeenCalledWith(['Random 1P: CONVERGE'], expect.any(Function));
    expect(h.deps.selectRoute.goOn).not.toHaveBeenCalled();
    h.deps.showPlayOptionMismatch.mock.calls[0]![1]();
    expect(h.deps.selectRoute.goOn).toHaveBeenCalledExactlyOnceWith(CURRENT);
  });

  test('a failed play preparation reports its error and returns to select', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const courseStage = nextCourseStagePlay(active)!;
    const abandon = vi.spyOn(h.deps.courses, 'abandonRun');
    const started = h.route.playChart(h.router.begin({ continuesRun: true }), chartEntry('a'), { courseStage });
    await vi.waitFor(() => expect(h.plays.at(-1)?.prepare).toHaveBeenCalled());
    const play = h.plays.at(-1)!;
    play.load.reject(new Error('decode failed'));
    await started;
    expect(play.start).not.toHaveBeenCalled();
    expect(abandon).toHaveBeenCalledOnce();
    expect(h.deps.selectRoute.goOn).not.toHaveBeenCalled();
    expect(h.deps.setStatus).toHaveBeenCalledWith('Could not load a. decode failed');
    expect(h.deps.showSelect).toHaveBeenCalledAfter(h.deps.setStatus);
    expect(h.deps.showPlayOptionMismatch).not.toHaveBeenCalled();
  });

  test('a failed play preparation cannot override a newer route', async () => {
    const h = await harness();
    const started = h.route.playChart(h.router.begin(), chartEntry('a'));
    await vi.waitFor(() => expect(h.plays.at(-1)?.prepare).toHaveBeenCalled());
    h.deps.router.begin();
    h.plays.at(-1)!.load.reject(new Error('decode failed'));
    await started;
    expect(h.deps.setStatus).not.toHaveBeenCalled();
    expect(h.deps.showSelect).not.toHaveBeenCalled();
  });
});

describe('PlayRoute: what the player starts while a play still loads', () => {
  test.each(['its skin', 'its chart’s hashes'] as const)(
    'a play overtaken while waiting for %s locks no option and says nothing',
    async (slow) => {
      const h = await harness();
      let load!: () => void;
      const loading = new Promise<void>((resolve) => (load = resolve));
      if (slow === 'its skin')
        h.deps.familyKits.resolvePlayKit.mockImplementationOnce(async () => {
          await loading;
          return { kit: kitOf('built-in') };
        });
      else
        h.deps.records.resolveChartHashes.mockImplementationOnce(async () => {
          await loading;
          return HASHES;
        });
      const starting = h.route.playChart(h.router.begin(), chartEntry('a'));
      await vi.waitFor(() => expect(h.deps.familyKits.resolvePlayKit).toHaveBeenCalled());
      await settle();
      h.router.begin();
      load();
      await starting;
      expect(h.plays).toHaveLength(0);
      expect(h.deps.lockReplayOptionsForPlay).not.toHaveBeenCalled();
      expect(h.deps.setPlayStatus).not.toHaveBeenCalled();
    },
  );

  test('the options of a chart that did not fit are dismissed after something newer began: nothing shows', async () => {
    const h = await harness();
    const play = await playing(h, chartEntry('a'));
    play.load.reject(new PlayOptionMismatchError(['Random 1P: CONVERGE'], undefined));
    await vi.waitFor(() => expect(h.deps.showPlayOptionMismatch).toHaveBeenCalled());
    h.router.begin();
    h.deps.showPlayOptionMismatch.mock.calls[0]![1]();
    // `goOn` shows nothing for a navigation that is over (`select.test.ts`).
    expect(h.deps.selectRoute.goOn.mock.calls[0]![0].current).toBe(false);
  });
});

describe('PlayRoute: where a play leads', () => {
  test('a stage given up counts as played, and leads nowhere, when a drop ends the run before its replay is in', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.progress.mockReturnValue(resultOf(chartEntry('a')));
    let record!: (replay: BeMusicReplay) => void;
    play.waitForReplay.mockReturnValueOnce(new Promise((resolve) => (record = resolve)));
    play.options.on.exit();
    h.router.begin();
    h.deps.courses.endRun();
    record({
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'quit', timeUs: 1_000_000 },
      },
    } as unknown as BeMusicReplay);
    await settle();
    expect(h.deps.records.countPlay).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'course-stage');
    expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
    expect(h.deps.results.showPlayResult).not.toHaveBeenCalled();
    expect(active.run.finished).toBe(false);
  });

  test('a stage whose run a drop has ended counts as a stage only: it is no single play to send or record', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.progress.mockReturnValue(resultOf(chartEntry('a')));
    play.waitForReplay.mockResolvedValue(REPLAY);
    h.deps.courses.endRun();
    play.options.on.exit();
    await settle();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.records.countPlay).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'course-stage');
    expect(h.deps.records.recordPlayUnder).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmit).not.toHaveBeenCalled();
  });

  test('a finished play shows its result', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    play.options.on.finish(resultOf(chartEntry('a')), undefined);
    expect(h.deps.results.showPlayResult).toHaveBeenCalledWith(
      CURRENT,
      { kind: 'single' },
      resultOf(chartEntry('a')),
      play.resolved,
    );
  });

  test('a play on the beatoraja play screen hands its result on with the chart as it played it', async () => {
    const h = await harness({ family: 'beatoraja', beatorajaPlay: ENTRY_7 });
    const play = await started(h, chartEntry('a'));
    play.options.on.finish(resultOf(chartEntry('a')), undefined);
    expect(h.deps.results.showPlayResult).toHaveBeenCalledWith(
      CURRENT,
      { kind: 'single' },
      resultOf(chartEntry('a')),
      play.resolved,
    );
  });

  test('a NONSTOP run that ends shows the run’s result, with the stitched chart as it played it', async () => {
    const h = await harness();
    const nonstop = nonstopPlay();
    const play = await started(h, nonstop.prepared.chart, { nonstop });
    const result = resultOf(nonstop.prepared.chart);
    play.options.on.finish(result, undefined);
    expect(h.deps.nonstopRoute.showNonstopCourseResult).toHaveBeenCalledWith(
      CURRENT,
      { kind: 'nonstop', nonstop },
      result.replay,
      result,
      play.resolved,
    );
    expect(h.deps.results.showPlayResult).not.toHaveBeenCalled();
  });

  test('a course stage whose result is skipped goes straight on, its last samples ringing out', async () => {
    const h = await harness();
    h.deps.guiState.courseAutoAdvance = true;
    const active = h.deps.courses.beginRun(course());
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    const result = resultOf(chartEntry('a'));
    play.options.on.finish(result, undefined);
    await vi.waitFor(() => expect(h.deps.courseRoute.continueCourse).toHaveBeenCalledOnce());
    expect(h.deps.testHook.recordReplay).toHaveBeenCalledWith(result.replay);
    expect(h.settling.records.recordActiveCourseStage).toHaveBeenCalledOnce();
    expect(h.stage.at(-1)).toBeUndefined();
    expect(play.dispose).toHaveBeenCalledWith({ preserveAudioTail: true });
    expect(h.deps.unlockReplayOptions).toHaveBeenCalledOnce();
    // The course asked for its next stage: the run goes on.
    expect(h.onInterrupt).not.toHaveBeenCalled();
    expect(h.deps.results.showPlayResult).not.toHaveBeenCalled();
    // The course result reads the chart of the stage last played.
    expect(active.lastStageChart).toBe(play.resolved.chart);
  });

  test('a course stage whose result shows goes to the result screen', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.options.on.finish(resultOf(chartEntry('a')), undefined);
    expect(h.deps.results.showPlayResult).toHaveBeenCalledOnce();
    expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
    expect(active.lastStageChart).toBe(play.resolved.chart);
  });

  test('Escape leaves a single play for the select screen', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    play.options.on.exit();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
  });

  test('Escape saves a single play as a failed one, the notes it never reached in its BP, and sends it', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    const progress = {
      ...resultOf(chartEntry('a')),
      score: { total: 10, perfect: 3, great: 1, good: 0, bad: 1, poor: 1, emptyPoor: 2, exScore: 7 },
      maxCombo: 4,
      cleared: false,
    } as PlayResult;
    play.progress.mockReturnValue(progress);
    const replay = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'quit', timeUs: 1_000_000 },
      },
    } as unknown as BeMusicReplay;
    play.waitForReplay.mockResolvedValueOnce(replay);
    const key = h.deps.records.activePlayRecordKey;
    expect(key).toBeDefined();
    play.options.on.exit();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    // The record waits for the replay, under the key the play had: its options decide what it keeps.
    expect(h.deps.records.activePlayRecordKey).toBeUndefined();
    // BP: 1 BAD + 1 POOR + 2 empty POORs + the 4 notes never reached.
    await vi.waitFor(() =>
      expect(h.deps.records.recordPlayUnder).toHaveBeenCalledWith(
        key,
        {
          lamp: 'FAILED',
          exScore: 7,
          maxCombo: 4,
          missCount: 8,
          judgments: { perfect: 3, great: 1, good: 0, bad: 1, poor: 1, emptyPoor: 2 },
        },
        replay,
      ),
    );
    // It counts among the player's plays as a failed one.
    expect(h.deps.records.countPlay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cleared: false, replay }),
      'play',
    );
    await vi.waitFor(() =>
      expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledWith(TERMS, replay, chartEntry('a'), 7),
    );
  });

  test('Escape from a play at another tempo keeps no record but still sends it', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    play.progress.mockReturnValue(resultOf(chartEntry('a')));
    const replay = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'quit', timeUs: 1_000_000 },
        tempo: 0.8,
      },
    } as unknown as BeMusicReplay;
    play.waitForReplay.mockResolvedValueOnce(replay);
    // A live tempo change drops the record key (`followLiveTempo`).
    h.deps.records.activePlayRecordKey = undefined;
    play.options.on.exit();
    await vi.waitFor(() =>
      expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledWith(TERMS, replay, chartEntry('a'), 18),
    );
    expect(h.deps.records.recordPlayUnder).not.toHaveBeenCalled();
  });

  test('Escape from a play that keeps no record (a replay) saves and sends nothing', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'), { replay: REPLAY });
    play.progress.mockReturnValue(resultOf(chartEntry('a')));
    play.waitForReplay.mockResolvedValue(REPLAY);
    play.options.on.exit();
    await settle();
    expect(h.deps.records.recordPlayUnder).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmit).not.toHaveBeenCalled();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
  });

  test('Escape before a note is judged, or in practice, saves nothing', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    play.progress.mockReturnValue({
      ...resultOf(chartEntry('a')),
      score: { total: 10, perfect: 0, great: 0, good: 0, bad: 0, poor: 2, emptyPoor: 1, exScore: 0 },
    } as PlayResult);
    play.options.on.exit();
    play.progress.mockReturnValue({ ...resultOf(chartEntry('a')), practice: true } as PlayResult);
    play.options.on.exit();
    await settle();
    expect(h.deps.records.recordPlayUnder).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmit).not.toHaveBeenCalled();
  });

  test('Escape gives a course stage up: the stage is recorded with its replay, and the course goes on or ends', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    const replay = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'quit', timeUs: 1_000_000 },
      },
    } as unknown as BeMusicReplay;
    play.waitForReplay.mockResolvedValueOnce(replay);
    play.options.on.exit();
    // The course route plays the next stage or shows the course result, as the run says.
    await vi.waitFor(() => expect(h.deps.courseRoute.continueCourse).toHaveBeenCalledOnce());
    expect(h.deps.testHook.recordReplay).toHaveBeenCalledWith(replay);
    expect(h.deps.courses.active).toBe(active);
    // A stage with no result to go on from ends the run.
    expect(active.run.finished).toBe(true);
    expect(active.lastStageChart).toBe(play.resolved.chart);
    expect(h.deps.showSelect).not.toHaveBeenCalled();
  });

  test('Escape ends a NONSTOP run on its result', async () => {
    const h = await harness();
    const nonstop = nonstopPlay();
    const play = await started(h, nonstop.prepared.chart, { nonstop });
    const replay = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay;
    play.waitForReplay.mockResolvedValueOnce(replay);
    play.options.on.exit();
    await vi.waitFor(() => expect(h.deps.nonstopRoute.showNonstopCourseResult).toHaveBeenCalledOnce());
    expect(h.deps.nonstopRoute.showNonstopCourseResult).toHaveBeenCalledWith(
      CURRENT,
      { kind: 'nonstop', nonstop },
      replay,
      undefined,
      play.resolved,
    );
  });

  test('F5 plays a single chart again as it was played: AUTO stays AUTO and a replay stays a replay', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'), { replay: AUTO_REPLAY });
    const again = vi.spyOn(h.route, 'playChart');
    play.options.on.restart();
    expect(again).toHaveBeenCalledWith(CURRENT, chartEntry('a'), { replay: AUTO_REPLAY });
    await vi.waitFor(() => expect(h.plays).toHaveLength(2));
    expect(h.plays[1]!.options.replay).toBe(AUTO_REPLAY);
    expect(h.plays[1]!.options.settings.autoPlay).toBe(true);
  });

  test('F5 in a course stage drops the run and goes back to the select screen', async () => {
    const h = await harness();
    const active = h.deps.courses.beginRun(course());
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.options.on.restart();
    expect(h.deps.courses.active).toBeUndefined();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
  });

  test('F5 in a NONSTOP run stitches the course again', async () => {
    const h = await harness();
    const nonstop = nonstopPlay();
    const play = await started(h, nonstop.prepared.chart, { nonstop });
    play.options.on.restart();
    expect(h.deps.nonstopRoute.startNonstopCourse).toHaveBeenCalledWith(CURRENT, nonstop.course, {});
  });

  test('F5 in a NONSTOP replay plays the recorded run again', async () => {
    const h = await harness();
    const courseLog = { nonstop: { replay: REPLAY } } as unknown as NonstopCourseReplay;
    const nonstop = { ...nonstopPlay(), replay: courseLog };
    const play = await started(h, nonstop.prepared.chart, { nonstop });
    play.options.on.restart();
    expect(h.deps.nonstopRoute.startNonstopCourse).toHaveBeenCalledWith(CURRENT, nonstop.course, { replay: courseLog });
  });
});

describe('PlayRoute: a course replay', () => {
  /** A course replay of `course()` whose stages were played with `stages`. */
  function courseReplay(stages: BeMusicReplay[]): StagedCourseReplay {
    return {
      format: 'be-music-course-replay',
      version: '0.0.0',
      course: { name: 'Dan', kind: 'grade', constraints: [], trophies: [] },
      stages: stages.map((replay) => ({ played: true, replay })),
    } as StagedCourseReplay;
  }

  test('Escape stops a course replay where it is: back to the select screen, with no course result', async () => {
    const h = await harness();
    const recorded = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay;
    const active = h.deps.courses.beginRun(course(), courseReplay([recorded, recorded]));
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.options.on.exit();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.courses.active).toBeUndefined();
    expect(h.deps.courseRoute.showCourseResult).not.toHaveBeenCalled();
  });

  test('Escape stops a NONSTOP replay too, with no result', async () => {
    const h = await harness();
    const nonstop = { ...nonstopPlay(), replay: { nonstop: { replay: REPLAY } } as unknown as NonstopCourseReplay };
    const play = await started(h, nonstop.prepared.chart, { nonstop });
    play.options.on.exit();
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.nonstopRoute.showNonstopCourseResult).not.toHaveBeenCalled();
  });

  test('the stage the recorded run gave up goes straight on to the course result, as the run did', async () => {
    const h = await harness();
    // Left before a note was hit, which shows no result under LR2's gauge either. The file holds no results.
    const givenUp = {
      chart: { sourceFormat: 'bms', laneMode: '7 KEY SP', lnMode: 1, judgeRank: {}, notes: [] },
      inputs: [],
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'quit', timeUs: 1_000_000 },
        inputSources: [],
      },
    } as unknown as BeMusicReplay;
    const active = h.deps.courses.beginRun(course(), courseReplay([givenUp]));
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.options.on.finish({ ...resultOf(chartEntry('a')), replay: undefined, fromReplay: true }, undefined);
    await vi.waitFor(() => expect(h.deps.courseRoute.continueCourse).toHaveBeenCalledOnce());
    expect(active.run.finished).toBe(true);
    expect(h.deps.results.showPlayResult).not.toHaveBeenCalled();
  });

  test('the stage the recorded run gave up under the LR2 gauge shows its result as FAILED, as the run did', async () => {
    const h = await harness();
    const givenUp = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'quit', timeUs: 1_000_000 },
      },
      results: {
        native: {
          ruleset: 'lr2',
          judge: { pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
          gauge: { type: 'GRADE', final: 90, cleared: true },
        },
      },
    } as unknown as BeMusicReplay;
    const active = h.deps.courses.beginRun(course(), courseReplay([givenUp]));
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.options.on.finish(
      { ...resultOf(chartEntry('a')), cleared: true, replay: undefined, fromReplay: true },
      undefined,
    );
    expect(h.deps.results.showPlayResult).toHaveBeenCalledOnce();
    expect(h.deps.results.showPlayResult.mock.calls[0]![2]).toMatchObject({ cleared: false, lamp: 'FAILED' });
    expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
  });

  test('a stage the recorded run went on after shows its result', async () => {
    const h = await harness();
    const recorded = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay;
    const active = h.deps.courses.beginRun(course(), courseReplay([recorded, recorded]));
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    play.options.on.finish({ ...resultOf(chartEntry('a')), replay: undefined, fromReplay: true }, undefined);
    expect(h.deps.results.showPlayResult).toHaveBeenCalledOnce();
    expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
  });
});

describe('PlayRoute.switchPlayFamily: another family picked during a play', () => {
  /** The play on the stage, whose family changes land in `installed` in the order they are asked of it. */
  async function drawn(h: Harness) {
    const play = await playing(h, chartEntry('a'));
    const installed: Family[] = [];
    const view = Object.assign(play, {
      disposed: false,
      replaceFamily: async (kit: PlaySceneKit) => void installed.push(kit.family),
    }) as unknown as PlayScene;
    return { view, installed };
  }

  test('draws the play with the family, and its beatoraja entry goes into force', async () => {
    const h = await harness();
    const { view, installed } = await drawn(h);
    h.deps.familyKits.resolvePlayKit.mockResolvedValueOnce({ kit: kitOf('beatoraja'), beatorajaPlay: ENTRY_7 });
    await h.route.switchPlayFamily(view);
    expect(installed).toEqual(['beatoraja']);
    expect(h.deps.beatoraja.activeBeatorajaPlay).toBe(ENTRY_7);
  });

  test('the family picked last stays, though the one picked before it loads longer', async () => {
    const h = await harness();
    const { view, installed } = await drawn(h);
    const slow = deferred();
    h.deps.familyKits.resolvePlayKit.mockImplementationOnce(async () => {
      await slow.promise;
      return { kit: kitOf('beatoraja'), beatorajaPlay: ENTRY_7 };
    });
    const first = h.route.switchPlayFamily(view);
    h.deps.familyKits.resolvePlayKit.mockResolvedValueOnce({ kit: kitOf('lr2') });
    await h.route.switchPlayFamily(view);
    slow.resolve();
    await first;
    expect(installed).toEqual(['lr2']);
    expect(h.deps.beatoraja.activeBeatorajaPlay).toBeUndefined();
  });
});

describe('PlayRoute: the hi-speed and the tempo', () => {
  test('a hi-speed stepped in the play is remembered and mirrored onto the menu and the select screen', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    play.options.on.hiSpeed?.(3.25);
    expect(h.deps.guiState.hiSpeed).toBe(3.25);
    expect(h.deps.optionsDialog.scheduleSettingsSave).toHaveBeenCalledOnce();
    expect(h.deps.optionsDialog.refreshHiSpeed).toHaveBeenCalledOnce();
    expect(h.deps.setPlayOptions).toHaveBeenCalledWith({ hiSpeed: 3.25 });
    // The play took it already.
    expect(play.setHiSpeed).not.toHaveBeenCalled();
  });

  test('one from the menu goes to the running play, one from the select screen to the menu only', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    h.route.rememberHiSpeed(2.5, 'menu');
    expect(play.setHiSpeed).toHaveBeenCalledWith(2.5);
    expect(h.deps.optionsDialog.refreshHiSpeed).not.toHaveBeenCalled();
    expect(h.deps.setPlayOptions).toHaveBeenCalledWith({ hiSpeed: 2.5 });

    h.route.rememberHiSpeed(4, 'select');
    expect(h.deps.guiState.hiSpeed).toBe(4);
    expect(h.deps.optionsDialog.refreshHiSpeed).toHaveBeenCalledOnce();
    expect(h.deps.setPlayOptions).toHaveBeenCalledOnce();
    expect(play.setHiSpeed).toHaveBeenCalledOnce();

    // Not a number: nothing is remembered.
    h.route.rememberHiSpeed(Number.NaN, 'menu');
    expect(h.deps.guiState.hiSpeed).toBe(4);
  });

  test('a tempo change shows on the status line, and a play at another tempo leaves the records alone', async () => {
    const h = await harness();
    const play = await started(h, chartEntry('a'));
    expect(h.deps.records.activePlayRecordKey).toBeDefined();
    play.options.on.tempo?.(1);
    expect(h.deps.records.activePlayRecordKey).toBeDefined();
    play.options.on.tempo?.(1.1);
    expect(h.deps.setPlayStatus).toHaveBeenLastCalledWith(describePlayingStatus('a', { tempoPercent: 10 }));
    expect(h.deps.records.activePlayRecordKey).toBeUndefined();
    expect(h.deps.records.activeStageRecordKey).toBeUndefined();
    await settle();
  });
});

test('an interrupted practice stage keeps its live outcome without a replay', async () => {
  const h = await harness();
  // With stage results skipped, the stage given up goes straight on.
  h.deps.guiState.courseAutoAdvance = true;
  const active = h.deps.courses.beginRun(course());
  const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
  const outcome = {
    ruleset: 'lr2',
    judge: { pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
    fast: 0,
    slow: 0,
    exScore: 2,
    noteCount: 10,
    maxCombo: 1,
    gauge: { type: 'GRADE', final: 90, cleared: true },
    course: { combo: 1, maxCombo: 1 },
  };
  play.progress.mockReturnValue({ ...resultOf(chartEntry('a')), practice: true, stageOutcome: outcome });
  play.options.on.exit();
  await vi.waitFor(() => expect(h.deps.courseRoute.continueCourse).toHaveBeenCalledOnce());
  expect(active.run.practice).toBe(true);
  expect(active.run.stagesPlayed).toBe(1);
  expect(() => active.run.buildReplay()).toThrow('practice course');
});

test.each(['built-in', 'beatoraja'] as const)(
  'a stage given up under the LR2 gauge with a GOOD or better shows its result as FAILED on the %s result',
  async (family) => {
    const h = await harness({ family });
    const active = h.deps.courses.beginRun(course());
    const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
    const outcome = {
      ruleset: 'lr2',
      judge: { pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
      gauge: { type: 'GRADE', final: 90, cleared: true },
    };
    play.progress.mockReturnValue({ ...resultOf(chartEntry('a')), cleared: true, stageOutcome: outcome as never });
    play.options.on.exit();
    const shown = h.deps.results.showPlayResult;
    await vi.waitFor(() => expect(shown).toHaveBeenCalledOnce());
    expect(shown.mock.calls[0]![1].kind).toBe('stage');
    expect(shown.mock.calls[0]![2]).toMatchObject({ cleared: false, lamp: 'FAILED' });
    // The result screen records the stage and leads on, so the play does not.
    expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
    expect(active.run.stagesPlayed).toBe(0);
  },
);

test('a stage given up that judged no GOOD or better shows no result and goes on to what follows', async () => {
  const h = await harness();
  const active = h.deps.courses.beginRun(course());
  const play = await started(h, chartEntry('a'), { courseStage: nextCourseStagePlay(active)! });
  const outcome = {
    ruleset: 'lr2',
    judge: { pgreat: 0, great: 0, good: 0, bad: 1, poor: 0, emptyPoor: 0 },
    gauge: { type: 'GRADE', final: 90, cleared: true },
  };
  play.progress.mockReturnValue({ ...resultOf(chartEntry('a')), stageOutcome: outcome as never });
  play.options.on.exit();
  await vi.waitFor(() => expect(h.deps.courseRoute.continueCourse).toHaveBeenCalledOnce());
  expect(h.deps.results.showPlayResult).not.toHaveBeenCalled();
});

test.each(['built-in', 'lr2', 'beatoraja'] as const)(
  'passes the %s theme stop cue to the play scene',
  async (family) => {
    const h = await harness({ family });
    const sound = { path: 'sound/playstop.wav' };
    vi.mocked(h.deps.familyKits.selectSoundSet).mockReturnValue({ playStop: sound });
    const play = await playing(h, chartEntry('a'));
    expect(h.deps.familyKits.selectSoundSet).toHaveBeenCalledWith(family);
    expect(play.options.sounds).toEqual({ playStop: sound });
    play.load.resolve();
  },
);

test('CHART HEADER resolves once before picking a kit and hands the same branch to gameplay', async () => {
  const h = await harness();
  const options = { ...h.deps.playOptions.current, battleMode: 'AUTO' as const };
  vi.spyOn(h.deps.playOptions, 'current', 'get').mockReturnValue(options);
  const chart = parseChart(
    ['#CONDITIONAL 1', '#WHEN COMBO>=1', '#00111:01', '#DEFAULT', '#00112:01', '#ENDCONDITIONAL'].join('\n'),
    'bms',
  );
  const play = await playing(h, { ...chartEntry('header'), chart });
  const passed = h.deps.familyKits.resolvePlayKit.mock.calls[0]![1].preResolved;
  expect(passed).toBeDefined();
  expect(play.options.preResolved).toBe(passed);
  // The play picks among the `#CONDITIONAL` branches, so they all come along.
  expect(play.options.preResolved?.chart.events.map((event) => event.channel)).toEqual(['12']);
  expect(play.options.preResolved?.conditionalChart?.events.map((event) => event.channel)).toEqual(['11', '12']);
});

test('Escape from a zero-total spec play keeps no local best but still submits its replay', async () => {
  const h = await harness();
  h.deps.playOptions.update({ bmsonTotalMode: 'spec' });
  const play = await started(h, chartEntry('zero'));
  play.resolved.chart.sourceFormat = 'bmson';
  play.resolved.chart.metadata.total = { value: 0, unit: 'percent' };
  play.progress.mockReturnValue(resultOf(chartEntry('zero')));
  const replay = {
    play: {
      autoScratch: { p1: false, p2: false },
      gauge: { p1: 'GROOVE' },
      mode: 'manual',
      rules: createReplayRules('lr2'),
      end: { reason: 'quit', timeUs: 1_000_000 },
      bmsonTotalMode: 'spec',
    },
  } as unknown as BeMusicReplay;
  play.waitForReplay.mockResolvedValue(replay);
  play.options.on.exit();
  await vi.waitFor(() =>
    expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledWith(TERMS, replay, chartEntry('zero'), 18),
  );
  expect(h.deps.records.recordPlayUnder).not.toHaveBeenCalled();
});

describe('PlayRoute: what each kind of play does', () => {
  const recordedAs = (mode: 'manual' | 'auto') =>
    ({
      chart: { sourceFormat: 'bms', laneMode: '7 KEY SP', lnMode: 1, judgeRank: {}, notes: [] },
      inputs: [],
      play: { ...REPLAY.play, mode, tempo: 1, inputSources: [] },
    }) as unknown as BeMusicReplay;
  const PINNED = { chart: { notes: [] }, play: recordedAs('manual').play } as unknown as BeMusicReplay;

  const stageOf = (h: Harness, replay?: BeMusicReplay) => {
    const log = replay && ({ course: { name: 'Dan', kind: 'grade' }, stages: [{ played: true, replay }] } as never);
    return nextCourseStagePlay(h.deps.courses.beginRun(course(), log))!;
  };
  const nonstopReplay = (): ReplayedNonstopPlay => ({
    ...nonstopPlay(),
    replay: { nonstop: { replay: recordedAs('manual') } } as unknown as NonstopCourseReplay,
  });

  /** A play of a chart on its own, as a single play is made and led. */
  const CHART = {
    autoPlay: false,
    record: undefined,
    ghost: true,
    fixed: true,
    paced: 40,
    range: false,
    lamp: 'NORMAL',
    esc: ['select'],
    f5: ['again'],
    end: ['result', 'rememberArrangement'],
  };
  const PRACTICE = { ...CHART, paced: 20, range: true, end: ['again'] };
  const REPLAYED = { ...CHART, ghost: false, fixed: false, lamp: undefined, end: ['result'] };
  const STAGE = {
    ...CHART,
    ghost: false,
    fixed: false,
    esc: ['nextStage'],
    f5: ['select', 'abandonRun'],
    end: ['result'],
  };
  const NONSTOP = { ...STAGE, paced: 77, esc: ['nonstopResult'], f5: ['restitch'], end: ['nonstopResult'] };
  /** How a play of each kind is started, with the Options dialog's AUTO, and all that then happens. */
  const PLAYS: Record<string, { start: (h: Harness) => PlayStart; auto?: true; kind: PlayKind; does: object }> = {
    'a play': {
      start: () => ({}),
      kind: 'single',
      does: { ...CHART, record: 'play', esc: ['select', 'record', 'count', 'send'] },
    },
    AUTO: { start: () => ({ autoPlay: true }), kind: 'auto', does: { ...CHART, autoPlay: true } },
    'AUTO by the option': { start: () => ({}), auto: true, kind: 'auto', does: { ...CHART, autoPlay: true } },
    'a manual start with the AUTO option on': {
      start: () => ({ autoPlay: false }),
      auto: true,
      kind: 'single',
      does: { ...CHART, record: 'play', esc: ['select', 'record', 'count', 'send'] },
    },
    PRACTICE: { start: () => ({ practice: true }), kind: 'practice', does: PRACTICE },
    'PRACTICE on AUTO': {
      start: () => ({ practice: true, autoPlay: true }),
      kind: 'practice',
      does: { ...PRACTICE, autoPlay: true },
    },
    'a replay': { start: () => ({ replay: recordedAs('manual') }), kind: 'replay', does: REPLAYED },
    'a replay with the AUTO option on': {
      start: () => ({ replay: recordedAs('manual') }),
      auto: true,
      kind: 'replay',
      does: REPLAYED,
    },
    'a replay of an AUTO play': {
      start: () => ({ replay: recordedAs('auto') }),
      kind: 'replay',
      does: { ...REPLAYED, autoPlay: true },
    },
    'a course stage': {
      start: (h) => ({ courseStage: stageOf(h) }),
      kind: 'stage',
      does: { ...STAGE, record: 'stage', esc: ['nextStage', 'count'] },
    },
    'an AUTO course’s stage': {
      start: (h) => ({ courseStage: stageOf(h), autoPlay: true }),
      kind: 'auto-stage',
      does: { ...STAGE, autoPlay: true },
    },
    'a course replay’s stage': {
      start: (h) => ({ courseStage: stageOf(h, recordedAs('manual')) }),
      kind: 'replay-stage',
      does: { ...STAGE, lamp: undefined, esc: ['select', 'abandonRun'] },
    },
    'a NONSTOP run': { start: () => ({ nonstop: nonstopPlay() }), kind: 'nonstop', does: NONSTOP },
    'an AUTO NONSTOP run': {
      start: () => ({ nonstop: nonstopPlay(), autoPlay: true }),
      kind: 'auto-nonstop',
      does: { ...NONSTOP, autoPlay: true },
    },
    'a NONSTOP replay': {
      start: () => ({ nonstop: nonstopReplay() }),
      kind: 'replay-nonstop',
      does: { ...NONSTOP, lamp: undefined, esc: ['select', 'abandonRun'] },
    },
  };

  test.each(Object.entries(PLAYS))('%s', async (_, { start, auto, kind, does }) => {
    /** The play started and running, with every option that some kinds leave out set. */
    async function begun() {
      const h = await harness({ family: 'lr2' });
      const request = start(h);
      const chart = request.nonstop?.prepared.chart ?? chartEntry('a');
      const rememberArrangement = vi.fn();
      vi.mocked(h.deps.records.lookupChartBestRecord).mockReturnValue({ lamp: 'NORMAL', exScore: 40 });
      vi.mocked(h.deps.records.peekCourseRecord).mockReturnValue({ lamp: 'HARD', exScore: 77 });
      const abandonRun = vi.spyOn(h.deps.courses, 'abandonRun');
      const route = new PlayRoute({
        ...h.deps,
        playOptions: { current: h.deps.playOptions.current, arrangementFor: () => PINNED, rememberArrangement },
        guiState: { ...h.deps.guiState, autoPlay: auto === true, ghost: 'OWN_BEST', ghostMode: 'PACEMAKER' },
        ghostSources: { replays: { slots: () => [], read: async () => undefined } },
        practiceNoteShare: () => 0.5,
        practiceRange: () => ({ startMeasure: 1, endMeasure: 2 }) as never,
        optionsDialog: h.deps.optionsDialog as unknown as OptionsDialog,
      });
      const play = await started({ ...h, route }, chart, request);
      play.progress.mockReturnValue(resultOf(chart));
      play.waitForReplay.mockResolvedValue(recordedAs('manual'));
      const calls = {
        select: h.deps.showSelect,
        abandonRun,
        again: vi.spyOn(route, 'playChart').mockResolvedValue(),
        result: h.deps.results.showPlayResult,
        nonstopResult: h.deps.nonstopRoute.showNonstopCourseResult,
        restitch: h.deps.nonstopRoute.startNonstopCourse,
        nextStage: h.deps.courseRoute.continueCourse,
        record: h.deps.records.recordPlayUnder,
        count: h.deps.records.countPlay,
        send: h.deps.scoreboard.maybeSubmit,
        rememberArrangement,
      };
      return { h, route, play, chart, calls };
    }
    /** Where an event of the play leads, by the names of the calls it makes. */
    async function leads(act: (play: FakePlay, chart: LibraryChart) => void): Promise<string[]> {
      const { play, chart, calls } = await begun();
      act(play, chart);
      await settle();
      await settle();
      return Object.entries(calls)
        .filter(([, call]) => vi.mocked(call as () => void).mock.calls.length > 0)
        .map(([name]) => name);
    }
    const { h, route, play } = await begun();
    const { settings, scoreTargets, practiceRange, conditionalLamp } = play.options;
    const { activePlayRecordKey, activeStageRecordKey } = h.deps.records;
    expect(route.lastPlay?.play.kind).toBe(kind);
    expect({
      autoPlay: settings.autoPlay,
      record: activePlayRecordKey !== undefined ? 'play' : activeStageRecordKey !== undefined ? 'stage' : undefined,
      ghost: settings.ghost !== undefined,
      fixed: settings.fixedArrangement !== undefined,
      paced: scoreTargets?.bestEXScore,
      range: practiceRange !== undefined,
      lamp: conditionalLamp,
      esc: await leads((left) => left.options.on.exit()),
      f5: await leads((left) => left.options.on.restart()),
      end: await leads((over, chart) =>
        over.options.on.finish({ ...resultOf(chart), replay: recordedAs('manual') }, undefined),
      ),
    }).toEqual(does);
  });
});

test('a play given up is kept and sent as it was started, though the next play starts before its replay is in', async () => {
  const h = await harness();
  const play = await started(h, chartEntry('a'));
  play.progress.mockReturnValue(resultOf(chartEntry('a')));
  let record!: (replay: BeMusicReplay) => void;
  play.waitForReplay.mockReturnValueOnce(new Promise((resolve) => (record = resolve)));
  const key = h.deps.records.activePlayRecordKey;
  play.options.on.exit();
  // The next play starts with "Submit to Scoreboard" turned off and another rule.
  h.settling.scoreboard.submitTerms = { submit: false, rule: 'always' };
  vi.mocked(h.deps.records.resolveChartHashes).mockResolvedValueOnce({ ...HASHES, sha256: 'b'.repeat(64) });
  void h.route.playChart(h.router.begin(), chartEntry('b'));
  await vi.waitFor(() => expect(h.plays.at(-1)?.prepare).toHaveBeenCalled());
  await vi.waitFor(() => expect(h.route.lastPlay?.chart.id).toBe('b'));
  const nextKey = h.deps.records.activePlayRecordKey;
  record(REPLAY);
  await vi.waitFor(() =>
    expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledExactlyOnceWith(TERMS, REPLAY, chartEntry('a'), 18),
  );
  expect(h.deps.records.recordPlayUnder).toHaveBeenCalledExactlyOnceWith(key, expect.anything(), REPLAY);
  expect(nextKey).toMatch(/^lr2:sha256:b+$/);
  expect(h.deps.records.activePlayRecordKey).toBe(nextKey);
});
