import { createEmptyJSON } from '@be-music/chart-source';
import { parseChart } from '@be-music/chart-parser';
import type { LR2Skin } from '@be-music/skin-lr2';
import type { ResolvedPlayChart } from '@be-music/player-engine';
import type { AudioService } from '@be-music/player-browser/audio';
import type { BrowserChartCollection } from '@be-music/player-browser/collection';
import {
  createResultScene,
  type BeatorajaKit,
  type PlayScene,
  type ResultScene,
  type ResultSceneKit,
  type ResultSceneOptions,
  type SelectScene,
} from '@be-music/player-browser/host';
import type { BeatorajaThemeBGM, BeatorajaThemeBundle } from '@be-music/player-browser/skin';
import type { CourseDefinition } from '@be-music/player-engine/course';
import {
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseResult,
  createReplayRules,
} from '@be-music/player-engine/replay';
import {
  courseStageRecordPlayFromResult,
  EMPTY_PLAYER_TOTALS,
  recordPlayFromResult,
} from '@be-music/player-engine/records';
import {
  resolveCourseView,
  systemSoundSetFromBeatoraja,
  type LibraryChart,
  type LibraryCourse,
  type PlayResult,
} from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { activeCourseInfo } from '../../course-flow.ts';
import type { FamilyDispatchState } from '../../family-dispatch.ts';
import { resolveResultSoundSet, type LR2ResultJingles } from '../../result-jingles.ts';
import { CourseRunService } from '../../services/courses.ts';
import { RecordsService } from '../../services/records.ts';
import { resultFromCourseLog, resultFromData } from '../../test-hook.ts';
import type { PlayerNavigation, PlayerScene } from '../../types.ts';
import type { SettledPlay } from '../play-settlement.ts';
import { SceneRouter } from '../scene-router.ts';
import { settlementHarness } from '../test-support.ts';
import type { LastPlay } from './play.ts';
import type { Play } from '../play-kind.ts';
import { ResultRoute, withSameArrangement, type ResultRouteDeps, type ShownResult } from './result.ts';

vi.mock('@be-music/player-browser/host', () => ({
  createBeatorajaResultLoadState: vi.fn((load: unknown) => ({ load })),
  createResultScene: vi.fn(),
}));

type Family = ResultSceneKit['family'];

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

/** A GRADE course of charts `a` and `b`. */
function course(): LibraryCourse {
  const definition: CourseDefinition = {
    name: 'Dan',
    kind: 'grade',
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

/** A play's result as the engine hands it over. */
function resultOf(chart: LibraryChart, cleared = true): PlayResult {
  return {
    chart: chart,
    score: { total: 10, perfect: 8, great: 2, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 18 },
    maxCombo: 10,
    gauge: 90,
    gaugeType: 'GROOVE',
    cleared,
    playSeconds: 30,
    gaugeHistory: [],
    scoreHistory: [],
    replay: {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
      },
    } as unknown as BeMusicReplay,
  } as unknown as PlayResult;
}

/** A course run's replay and native result. */
const COURSE_LOG = {
  log: { course: { name: 'Dan', kind: 'grade' }, stages: [] } as unknown as BeMusicCourseReplay,
  native: {
    lamp: 'NORMAL',
    exScore: 40,
    judge: { pgreat: 20, great: 0, good: 0, bad: 0, poor: 0 },
    gauge: { type: 'CLASS', final: 50, cleared: true },
    stagesPlayed: 2,
  } as unknown as ReplayCourseResult,
};

const LR2_RESULT = { name: 'result' } as unknown as LR2Skin;
const LR2_COURSE_RESULT = { name: 'course result' } as unknown as LR2Skin;
const BUILT_IN_KIT = { family: 'built-in' } as unknown as ResultSceneKit;
const RECORDABLE_KIT = { family: 'built-in', recordable: true } as unknown as ResultSceneKit;
/** What the player and the library have on a chart, unless a test says. */
const FACTS = { siblings: [], readme: false, replayExists: false };
const BEATORAJA_KIT = { family: 'beatoraja', kit: { entryPath: 'result/result.json' } } as unknown as BeatorajaKit;
const LR2_JINGLES: LR2ResultJingles = { clear: new Uint8Array([1]), fail: new Uint8Array([2]) };
const BEATORAJA_BGM = { clear: new Uint8Array([3]), fail: new Uint8Array([4]) } as BeatorajaThemeBGM;
const PLAYED = { chart: createEmptyJSON('bms'), draws: [1] } as unknown as ResolvedPlayChart;

/** A result screen as `createResultScene` makes it: the kit and options it was made with. */
interface FakeResult {
  readonly identity: { readonly kind: 'result'; readonly family: Family };
  readonly kit: ResultSceneKit;
  readonly options: ResultSceneOptions;
  readonly dispose: ReturnType<typeof vi.fn<() => void>>;
}

/**
 * The result route on a real scene router over a fake stage, with a play on the stage and fake services. `family` is
 * the theme loaded: LR2 (with a result skin), beatoraja (with one) or none.
 */
async function harness(
  options: {
    family?: 'lr2' | 'beatoraja' | 'none';
    lastPlay?: LastPlay;
    playerName?: string;
    chartFacts?: ResultSceneOptions['chartFacts'];
  } = {},
) {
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
  const play = { identity: { kind: 'play', family: 'built-in' }, prepare: vi.fn(), dispose: vi.fn() };
  await router.begin().show(play as unknown as PlayScene, { role: 'play' });
  onInterrupt.mockClear();

  const results: FakeResult[] = [];
  vi.mocked(createResultScene).mockImplementation((kit, sceneOptions) => {
    const scene: FakeResult = {
      identity: { kind: 'result', family: kit.family },
      kit,
      options: sceneOptions,
      dispose: vi.fn(),
    };
    results.push(scene);
    return scene as unknown as ResultScene;
  });
  const family = options.family ?? 'none';
  const state: FamilyDispatchState = {
    beatorajaTheme:
      family === 'beatoraja' ? ({ theme: { resultSkin: {} } } as unknown as BeatorajaThemeBundle) : undefined,
    selectSkin: undefined,
    decideSkin: undefined,
    resultSkin: family === 'lr2' ? LR2_RESULT : undefined,
    playSkins: {},
    skinFamilyOverride: 'auto',
  };
  const courses = new CourseRunService();
  const settling = settlementHarness({
    chartFacts: () => options.chartFacts ?? FACTS,
  });
  const deps = {
    router,
    controls: () => ({}),
    sceneSettings: { volumes: { read: () => ({ master: 1, key: 1, bgm: 1 }), set: vi.fn() } },
    library: { collection: { sources: [], charts: [chartEntry('a')], errors: [] } as BrowserChartCollection },
    records: settling.records,
    courses,
    courseRoute: { continueCourse: vi.fn<ResultRouteDeps['courseRoute']['continueCourse']>(() => true) },
    familyKits: { familyDispatchState: () => state },
    lr2: {
      resultSkin: family === 'lr2' ? LR2_RESULT : undefined,
      courseResultSkin: family === 'lr2' ? LR2_COURSE_RESULT : undefined,
      startingSkin: (skin: LR2Skin) => skin,
      resultJingles: vi.fn(() => LR2_JINGLES),
    },
    beatoraja: {
      loadBeatorajaResultKit: vi.fn<ResultRouteDeps['beatoraja']['loadBeatorajaResultKit']>(async () =>
        family === 'beatoraja' ? BEATORAJA_KIT : undefined,
      ),
      beatorajaThemeBGM: family === 'beatoraja' ? BEATORAJA_BGM : {},
    },
    builtIn: { builtInKit: BUILT_IN_KIT, recordableKit: RECORDABLE_KIT },
    settlement: settling.settlement,
    replayAutoSave: settling.replayAutoSave,
    scoreboard: { ...settling.scoreboard, setFirstResult: vi.fn(), playerName: options.playerName },
    audio: {} as AudioService,
    testHook: { ...settling.testHook, recordResult: vi.fn() },
    lastPlay: vi.fn<ResultRouteDeps['lastPlay']>(() => options.lastPlay),
    nameResultJingle: vi.fn<ResultRouteDeps['nameResultJingle']>(() => 'jingle'),
    setPlayStatus: vi.fn<ResultRouteDeps['setPlayStatus']>(),
    goOn: vi.fn<ResultRouteDeps['goOn']>(async () => {}),
    playChart: vi.fn<ResultRouteDeps['playChart']>(async () => {}),
    unlockReplayOptions: vi.fn<ResultRouteDeps['unlockReplayOptions']>(),
    replaySlotsPanel: { showResult: vi.fn<ResultRouteDeps['replaySlotsPanel']['showResult']>() },
  };
  const route = new ResultRoute({
    ...deps,
    // The fakes stand in for the services' types.
    lr2: deps.lr2 as unknown as ResultRouteDeps['lr2'],
    builtIn: deps.builtIn as unknown as ResultRouteDeps['builtIn'],
  });
  /** The navigation the play begins as it is over. */
  const over = (): PlayerNavigation => router.begin({ continuesRun: true });
  return { route, router, over, deps, play, results, stage, onInterrupt };
}

type Harness = Awaited<ReturnType<typeof harness>>;

/** What the harness's Scoreboard sends a play by. */
const TERMS = { submit: true, rule: 'improved' };

/** The navigation a call was handed: the newest one. */
const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

/** The result screen shown last. */
function shown(h: Harness): FakeResult {
  return h.results.at(-1)!;
}

/** Shows `data` as the result of a single play, or of the running course's stage. */
function showPlay(
  h: Harness,
  data: PlayResult,
  options: { play?: Play; played?: ResolvedPlayChart } = {},
): Promise<void> {
  return h.route.showPlayResult(h.over(), options.play ?? { kind: 'single' }, data, options.played);
}

/** A stage of the running course, played by hand. */
const STAGE = { kind: 'stage', courseStage: {} } as Play;

/** What a settled run leaves: nothing but what a test says. */
function settled(left: Partial<SettledPlay> = {}): SettledPlay {
  return {
    chartFacts: undefined,
    playerTotals: undefined,
    previousBest: undefined,
    target: undefined,
    firstPlay: undefined,
    firstResult: false,
    record: undefined,
    replaySlots: undefined,
    ranking: () => undefined,
    send: vi.fn(),
    ...left,
  };
}

/** An EXPERT / GRADE run's result, or a NONSTOP run's. */
function runResult(run: 'course' | 'nonstop', options: Partial<ShownResult> = {}): ShownResult {
  return {
    run,
    data: () => resultOf(chartEntry('a')),
    course: resolveCourseView(course()),
    courseLog: run === 'course' ? COURSE_LOG : undefined,
    playChart: undefined,
    nonstopRetry: undefined,
    settled: settled(),
    ...options,
  };
}

describe('ResultRoute.showPlayResult: a single play', () => {
  test('the result takes the stage from the play, which rings out, and the play is kept, saved and ranked', async () => {
    const h = await harness();
    const data = resultOf(chartEntry('a'));
    await showPlay(h, data);
    const result = shown(h);
    expect(result.kit).toBe(BUILT_IN_KIT);
    expect(result.options).toMatchObject({
      result: data,
      run: 'single',
      sounds: resolveResultSoundSet('default', { lr2: LR2_JINGLES, beatoraja: {} }),
      audio: h.deps.audio,
    });
    expect(h.router.current).toBe(result);
    expect(h.play.dispose).toHaveBeenCalledWith({ preserveAudioTail: true });
    // The play asked for its result: the run goes on.
    expect(h.onInterrupt).not.toHaveBeenCalled();
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Result: a');
    expect(h.deps.testHook.recordReplay).toHaveBeenCalledWith(data.replay);
    expect(h.deps.nameResultJingle).toHaveBeenCalledWith(LR2_JINGLES.clear);
    expect(h.deps.testHook.recordResult).toHaveBeenCalledWith(resultFromData(data, 'single', 'built-in', 'jingle'));
    expect(h.deps.records.recordActivePlay).toHaveBeenCalledWith(recordPlayFromResult(data), data.replay);
    expect(h.deps.replayAutoSave.savePlay).toHaveBeenCalledWith(data.replay);
    expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledWith(TERMS, data.replay, chartEntry('a'), data.score.exScore);
    expect(h.deps.unlockReplayOptions).toHaveBeenCalledOnce();
  });

  test('offers ranking sign-in only when a single play raises the total from zero to one', async () => {
    for (const [before, after] of [
      [0, 1],
      [1, 2],
      [0, 0],
      [1, 1],
    ] as const) {
      const h = await harness();
      h.deps.records.playerTotals.plays = before;
      h.deps.records.countPlay.mockImplementation(() => {
        h.deps.records.playerTotals.plays = after;
      });
      await showPlay(h, resultOf(chartEntry('a')));
      expect(h.deps.scoreboard.setFirstResult).toHaveBeenCalledTimes(before === 0 && after === 1 ? 1 : 0);
    }
  });

  test('the screen names the signed-in player', async () => {
    const h = await harness();
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options).not.toHaveProperty('playerName');
    const signedIn = await harness({ playerName: 'NAME' });
    await showPlay(signedIn, resultOf(chartEntry('a')));
    expect(shown(signedIn).options.playerName).toBe('NAME');
  });

  test('the screen takes the player’s volumes', async () => {
    const h = await harness();
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options.volumes).toBe(h.deps.sceneSettings.volumes);
  });

  test('on an LR2 theme the result shows on its result skin, and a fail names the fail jingle', async () => {
    const h = await harness({ family: 'lr2' });
    await showPlay(h, resultOf(chartEntry('a'), false));
    expect(shown(h).kit).toEqual({ family: 'lr2', skin: LR2_RESULT });
    expect(h.deps.nameResultJingle).toHaveBeenCalledWith(LR2_JINGLES.fail);
    expect(h.deps.testHook.recordResult).toHaveBeenCalledWith(expect.objectContaining({ family: 'lr2' }));
  });

  test('reads the ranking of the play once it is sent, on either classic family', async () => {
    for (const family of ['lr2', 'beatoraja'] as const) {
      const h = await harness({ family });
      const sent = { state: 'loading', sinceMs: 1 } as const;
      vi.mocked(h.deps.scoreboard.maybeSubmit).mockImplementation(() => {
        // The screen is up before the play is sent.
        expect(shown(h).options.ranking?.()).toBeUndefined();
        return () => sent;
      });
      await showPlay(h, resultOf(chartEntry('a')), { played: PLAYED });
      expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledOnce();
      expect(shown(h).options.ranking?.()).toBe(sent);
    }
  });

  test('an LR2 result counts the play into the totals it shows, another shows those from before', async () => {
    const before = { ...EMPTY_PLAYER_TOTALS, plays: 2 };
    for (const [family, plays] of [
      ['lr2', 3],
      ['none', 2],
    ] as const) {
      const h = await harness({ family, chartFacts: { ...FACTS, playerTotals: before } });
      await showPlay(h, resultOf(chartEntry('a')));
      expect(shown(h).options.chartFacts?.playerTotals?.plays).toBe(plays);
    }
  });

  test('dismissed, it goes back to the select screen', async () => {
    const h = await harness();
    await showPlay(h, resultOf(chartEntry('a')));
    shown(h).options.on.continue();
    expect(h.deps.goOn).toHaveBeenCalledOnce();
  });

  test('R plays the chart again as it was started, the result screen going first', async () => {
    const lastPlay: LastPlay = { chart: chartEntry('a'), play: { kind: 'auto' } };
    const h = await harness({ lastPlay });
    await showPlay(h, resultOf(chartEntry('a')));
    shown(h).options.on.retry!();
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, chartEntry('a'), { autoPlay: true }));
    expect(h.stage.at(-1)).toBeUndefined();
    expect(shown(h).dispose).toHaveBeenCalledOnce();
    // The result asked for the retry: the run goes on.
    expect(h.onInterrupt).not.toHaveBeenCalled();
  });

  test('R is offered only when the play last started is this chart’s', async () => {
    const h = await harness({ lastPlay: { chart: chartEntry('b'), play: { kind: 'single' } } });
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options.on.retry).toBeUndefined();
  });

  test.each(['before', 'as'] as const)(
    'a newer navigation %s the screen is made keeps its status; the play is still kept, saved and ranked',
    async (when) => {
      const h = await harness();
      const make = vi.mocked(createResultScene).getMockImplementation()!;
      vi.mocked(createResultScene).mockImplementation((...made) => {
        if (when === 'as') h.router.begin();
        return make(...made);
      });
      const showing = showPlay(h, resultOf(chartEntry('a')));
      // A drop, say, begins a navigation before the result's turn.
      if (when === 'before') h.router.begin();
      await showing;
      expect(h.results).toHaveLength(when === 'as' ? 1 : 0);
      if (when === 'as') expect(shown(h).dispose).toHaveBeenCalledOnce();
      expect(h.deps.setPlayStatus).not.toHaveBeenCalled();
      expect(h.deps.testHook.recordResult).not.toHaveBeenCalled();
      expect(h.deps.records.recordActivePlay).toHaveBeenCalledOnce();
      expect(h.deps.replayAutoSave.savePlay).toHaveBeenCalledOnce();
      expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledOnce();
      // The replay options are the newer navigation's: it may have locked them for a play of its own.
      expect(h.deps.unlockReplayOptions).not.toHaveBeenCalled();
    },
  );
});

describe('ResultRoute: a course', () => {
  test('a stage’s result records the stage on the run, shows the course, and leads to the next stage', async () => {
    const h = await harness({ family: 'lr2', lastPlay: { chart: chartEntry('a'), play: { kind: 'single' } } });
    const active = h.deps.courses.beginRun(course());
    const data = resultOf(chartEntry('a'));
    await showPlay(h, data, { play: STAGE });
    expect(h.deps.records.recordActiveCourseStage).toHaveBeenCalledWith(
      courseStageRecordPlayFromResult(data),
      data.replay,
    );
    const info = activeCourseInfo(active);
    const result = shown(h);
    expect(result.kit).toMatchObject({ family: 'lr2', skin: LR2_RESULT });
    expect(result.options).toMatchObject({ run: 'stage', result: { ...data, course: info } });
    // No quick retry in a course, and its stages are saved and ranked as the course.
    expect(result.options.on.retry).toBeUndefined();
    expect(h.deps.replayAutoSave.savePlay).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmit).not.toHaveBeenCalled();

    result.options.on.continue();
    await vi.waitFor(() => expect(h.deps.courseRoute.continueCourse).toHaveBeenCalledOnce());
    expect(h.stage.at(-1)).toBeUndefined();
    expect(h.deps.goOn).not.toHaveBeenCalled();
  });

  test('a stage given up shows its FAILED result, recorded on the run as given up, with no stage record', async () => {
    const h = await harness({ family: 'lr2' });
    const active = h.deps.courses.beginRun(course());
    const base = resultOf(chartEntry('a'));
    const data = {
      ...base,
      cleared: false,
      lamp: 'FAILED' as const,
      replay: { ...base.replay!, play: { ...base.replay!.play, end: { reason: 'quit' as const, timeUs: 1_000_000 } } },
      stageOutcome: {
        ruleset: 'lr2',
        judge: { pgreat: 1, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
        gauge: { type: 'GRADE', final: 90, cleared: true },
      } as never,
    };
    await showPlay(h, data, { play: STAGE });
    expect(h.deps.records.recordActiveCourseStage).not.toHaveBeenCalled();
    expect(active.run.stagesPlayed).toBe(1);
    // Given up, the stage does not clear, whatever its gauge stood at.
    expect(active.run.buildReplay().stages[0]).toMatchObject({ played: true });
    expect(shown(h).options).toMatchObject({ run: 'stage', result: { cleared: false, lamp: 'FAILED' } });
  });

  test('the course result shows on the course-result skin and reports the course run', async () => {
    const h = await harness({ family: 'lr2' });
    await h.route.showResult(h.over(), runResult('course', { playChart: PLAYED.chart }));
    expect(shown(h).kit).toMatchObject({ family: 'lr2', skin: LR2_COURSE_RESULT });
    expect(shown(h).options.run).toBe('course');
    expect(shown(h).options.result.course).toEqual(resolveCourseView(course()));
    // LR2's course result is of no one chart.
    expect(shown(h).options).not.toHaveProperty('playChart');
    expect(h.deps.testHook.recordReplay).not.toHaveBeenCalled();
    expect(h.deps.testHook.recordResult).toHaveBeenCalledWith(
      resultFromCourseLog(COURSE_LOG.log, COURSE_LOG.native, { family: 'lr2', playSeconds: 30, jingle: 'jingle' }),
    );
    expect(h.deps.replayAutoSave.savePlay).not.toHaveBeenCalled();
  });

  test('a NONSTOP run’s result: R stitches it again, and its course log was saved already', async () => {
    const h = await harness();
    const retry = vi.fn();
    await h.route.showResult(h.over(), runResult('nonstop', { nonstopRetry: retry }));
    expect(shown(h).options.run).toBe('nonstop');
    shown(h).options.on.retry!();
    await vi.waitFor(() => expect(retry).toHaveBeenCalledOnce());
    expect(h.deps.replayAutoSave.savePlay).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmit).not.toHaveBeenCalled();
    // The run was settled as a course run before it came here.
    expect(h.deps.records.recordActivePlay).not.toHaveBeenCalled();
  });
});

describe('ResultRoute: the beatoraja result', () => {
  test('a skin that loads after something newer began does not show, nor sends the player anywhere', async () => {
    const h = await harness({ family: 'beatoraja' });
    let load!: () => void;
    const loading = new Promise<void>((resolve) => (load = resolve));
    for (const kit of [BEATORAJA_KIT, undefined]) {
      h.deps.beatoraja.loadBeatorajaResultKit.mockImplementationOnce(async () => {
        await loading;
        return kit;
      });
      const showing = showPlay(h, resultOf(chartEntry('a')));
      h.router.begin();
      load();
      await showing;
    }
    expect(createResultScene).not.toHaveBeenCalled();
    expect(h.deps.goOn).not.toHaveBeenCalled();
    expect(h.deps.unlockReplayOptions).not.toHaveBeenCalled();
    // What the plays did is kept and sent all the same.
    expect(h.deps.records.recordActivePlay).toHaveBeenCalledTimes(2);
    expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledTimes(2);
  });

  test('a result skin that does not load leaves every result to the built-in screen, with the theme’s jingles', async () => {
    for (const run of ['single', 'stage', 'course', 'nonstop'] as const) {
      const h = await harness({ family: 'beatoraja' });
      h.deps.beatoraja.loadBeatorajaResultKit.mockResolvedValue(undefined);
      if (run === 'stage') h.deps.courses.beginRun(course());
      if (run === 'single' || run === 'stage')
        await showPlay(h, resultOf(chartEntry('a')), run === 'stage' ? { play: STAGE } : {});
      else await h.route.showResult(h.over(), runResult(run));
      expect(h.deps.beatoraja.loadBeatorajaResultKit).toHaveBeenCalledOnce();
      expect(h.router.current).toBe(shown(h));
      expect(shown(h).kit).toBe(BUILT_IN_KIT);
      expect(shown(h).options).toMatchObject({
        run,
        sounds: resolveResultSoundSet('beatoraja', { lr2: LR2_JINGLES, beatoraja: BEATORAJA_BGM }),
      });
      // It is shown, not passed over.
      expect(h.deps.goOn).not.toHaveBeenCalled();
      expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
    }
  });

  test('it shows on the theme’s result skin, with the chart as the play played it', async () => {
    const h = await harness({
      family: 'beatoraja',
      lastPlay: { chart: chartEntry('a'), play: { kind: 'single' } },
    });
    const data = resultOf(chartEntry('a'));
    await showPlay(h, data, { played: PLAYED });
    // The skin's script reads the result as the skin loads.
    expect(h.deps.beatoraja.loadBeatorajaResultKit).toHaveBeenCalledWith(chartEntry('a'), false, {
      load: { result: data, playChart: PLAYED.chart, chartFacts: FACTS },
    });
    const result = shown(h);
    expect(result.kit).toBe(BEATORAJA_KIT);
    expect(result.options).toMatchObject({
      result: data,
      run: 'single',
      playChart: PLAYED.chart,
      sounds: systemSoundSetFromBeatoraja({ bgm: BEATORAJA_BGM }),
    });
    expect(h.play.dispose).toHaveBeenCalledWith({ preserveAudioTail: true });
    expect(h.deps.setPlayStatus).toHaveBeenCalledWith('Result: a');
    expect(h.deps.nameResultJingle).toHaveBeenCalledWith(BEATORAJA_BGM.clear);
    expect(h.deps.testHook.recordResult).toHaveBeenCalledWith(resultFromData(data, 'single', 'beatoraja', 'jingle'));

    result.options.on.retry!();
    await vi.waitFor(() =>
      expect(h.deps.playChart).toHaveBeenCalledWith(CURRENT, chartEntry('a'), { autoPlay: false }),
    );
  });

  test('a NONSTOP run’s result plots the stitched chart, and R stitches it again', async () => {
    const h = await harness({ family: 'beatoraja' });
    const stitched = createEmptyJSON('bms');
    const retry = vi.fn();
    await h.route.showResult(h.over(), runResult('nonstop', { nonstopRetry: retry, playChart: stitched }));
    expect(shown(h).options.playChart).toBe(stitched);
    shown(h).options.on.retry!();
    await vi.waitFor(() => expect(retry).toHaveBeenCalledOnce());
  });

  test('a result plots only the chart it is given, not one an earlier play left', async () => {
    const h = await harness({ family: 'beatoraja' });
    await showPlay(h, resultOf(chartEntry('a')), { played: PLAYED });
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options).not.toHaveProperty('playChart');
    await h.route.showResult(h.over(), runResult('course'));
    expect(shown(h).options).not.toHaveProperty('playChart');
  });

  test('a course run’s result shows on the course-result skin as beatoraja reads it, and goes back to select', async () => {
    const h = await harness({ family: 'beatoraja' });
    const joined = { ...resultOf(chartEntry('a')), maxCombo: 12 };
    const data = vi.fn<ShownResult['data']>((family) => (family === 'beatoraja' ? joined : resultOf(chartEntry('a'))));
    const target = { name: 'MAX', exScore: 20 };
    await h.route.showResult(
      h.over(),
      runResult('course', { data, playChart: PLAYED.chart, settled: settled({ target }) }),
    );
    const info = resolveCourseView(course());
    expect(h.deps.beatoraja.loadBeatorajaResultKit).toHaveBeenCalledWith(chartEntry('a'), true, {
      load: { result: { ...joined, course: info, target }, playChart: PLAYED.chart },
    });
    // The stage last played, which beatoraja's course result still holds.
    expect(shown(h).options.playChart).toBe(PLAYED.chart);
    expect(shown(h).options.result).toMatchObject({ maxCombo: 12, course: info });
    shown(h).options.on.continue();
    await vi.waitFor(() => expect(h.deps.goOn).toHaveBeenCalledOnce());
    expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
  });

  test('a play shows on the theme’s result skin whichever family drew it, with the chart as it played it', async () => {
    const h = await harness({ family: 'beatoraja' });
    // The play on the stage is the built-in one (`harness`): a theme of a result skin alone.
    await showPlay(h, resultOf(chartEntry('a')), { played: PLAYED });
    expect(shown(h).kit).toBe(BEATORAJA_KIT);
    expect(shown(h).options).toMatchObject({ run: 'single', playChart: PLAYED.chart });
    expect(h.deps.records.recordActivePlay).toHaveBeenCalledOnce();
  });

  test('a play shows on the LR2 or built-in result when that is the family of the result screen', async () => {
    const lr2 = await harness({ family: 'lr2' });
    await showPlay(lr2, resultOf(chartEntry('a')), { played: PLAYED });
    expect(shown(lr2).kit).toEqual({ family: 'lr2', skin: LR2_RESULT });
    // The graphs of a skin of beatoraja's LR2 dialect plot it.
    expect(shown(lr2).options.playChart).toBe(PLAYED.chart);
    // A beatoraja theme without a result skin, too: beatoraja shows its default one.
    const none = await harness();
    await showPlay(none, resultOf(chartEntry('a')), { played: PLAYED });
    expect(shown(none).kit).toBe(BUILT_IN_KIT);
    expect(none.deps.goOn).not.toHaveBeenCalled();
    expect(none.deps.records.recordActivePlay).toHaveBeenCalledOnce();
  });

  test('a single play is kept, saved and ranked, also when its result cannot be shown', async () => {
    for (const fails of [false, true]) {
      const h = await harness({ family: 'beatoraja' });
      const data = resultOf(chartEntry('a'));
      if (fails) h.deps.beatoraja.loadBeatorajaResultKit.mockRejectedValue(new Error('broken skin'));
      const showing = showPlay(h, data);
      await (fails ? expect(showing).rejects.toThrow('broken skin') : showing);
      expect(h.deps.testHook.recordReplay).toHaveBeenCalledWith(data.replay);
      expect(h.deps.records.recordActivePlay).toHaveBeenCalledWith(recordPlayFromResult(data), data.replay);
      expect(h.deps.replayAutoSave.savePlay).toHaveBeenCalledWith(data.replay);
      expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledWith(
        TERMS,
        data.replay,
        chartEntry('a'),
        data.score.exScore,
      );
      expect(h.deps.unlockReplayOptions).toHaveBeenCalledOnce();
    }
  });

  test('a course stage is recorded on the run and its result shows', async () => {
    const h = await harness({ family: 'beatoraja' });
    const running = h.deps.courses.beginRun(course());
    const data = resultOf(chartEntry('a'));
    await showPlay(h, data, { play: STAGE });
    expect(h.deps.records.recordActiveCourseStage).toHaveBeenCalledWith(
      courseStageRecordPlayFromResult(data),
      data.replay,
    );
    expect(h.deps.records.recordActivePlay).not.toHaveBeenCalled();
    expect(h.deps.unlockReplayOptions).toHaveBeenCalledOnce();
    expect(shown(h).options).toMatchObject({ run: 'stage', result: { course: activeCourseInfo(running) } });
    expect(h.deps.courseRoute.continueCourse).not.toHaveBeenCalled();
  });
});

describe('ResultRoute: what every family is told of a play', () => {
  for (const family of ['none', 'lr2', 'beatoraja'] as const) {
    test(`${family}: whether it is the chart's first kept play`, async () => {
      const h = await harness({ family });
      h.deps.records.recordActivePlay.mockReturnValueOnce({ previous: undefined });
      await showPlay(h, resultOf(chartEntry('a')));
      expect(shown(h).options.firstPlay).toBe(true);
      h.deps.records.recordActivePlay.mockReturnValueOnce({ previous: { lamp: 'EASY', exScore: 12 } });
      await showPlay(h, resultOf(chartEntry('a')));
      expect(shown(h).options.firstPlay).toBe(false);
      // A play that kept no record says nothing of the ones before it.
      await showPlay(h, resultOf(chartEntry('a')));
      expect(shown(h).options).not.toHaveProperty('firstPlay');
    });

    test(`${family}: what it did to its record, in the status line`, async () => {
      const h = await harness({ family });
      await showPlay(h, { ...resultOf(chartEntry('a')), autoPlay: true });
      expect(h.deps.setPlayStatus).toHaveBeenCalledWith(
        'Result: a — AUTO PLAY: no record, and nothing is sent to the Scoreboard',
      );
    });
  }

  test('its replay slots, on the card where the skin has none of its own', async () => {
    for (const [family, onCard] of [
      ['none', 1],
      ['lr2', 1],
      ['beatoraja', 0],
    ] as const) {
      const h = await harness({ family });
      await showPlay(h, resultOf(chartEntry('a')));
      expect(shown(h).options.replaySlots?.()).toHaveLength(4);
      expect(h.deps.replaySlotsPanel.showResult).toHaveBeenCalledTimes(onCard);
    }
  });
});

describe('ResultRoute: what a result is compared with', () => {
  const previousBest = { lamp: 'EASY' as const, exScore: 12, maxCombo: 6, missCount: 4 };
  const target = { name: 'NEXT RANK', exScore: 13 };

  test.each(['none', 'lr2', 'beatoraja'] as const)(
    'a result on the %s family has the record and the target the run was settled with, whatever the run',
    async (family) => {
      for (const run of ['single', 'course', 'nonstop'] as const) {
        const h = await harness({ family });
        const left = { settled: settled({ previousBest, target }) };
        await h.route.showResult(
          h.over(),
          run === 'single' ? { ...runResult('nonstop', left), run } : runResult(run, left),
        );
        expect(shown(h).options.result.target).toBe(target);
        expect(shown(h).options.previousBest).toBe(previousBest);
      }
    },
  );

  test('a play is compared with the target it paced against, and with none when it had none', async () => {
    const h = await harness({ family: 'beatoraja' });
    await showPlay(h, { ...resultOf(chartEntry('a')), target });
    expect(shown(h).options.result.target).toBe(target);
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options.result).not.toHaveProperty('target');
  });
});

describe('ResultRoute: the record a beatoraja result is compared with', () => {
  const PREVIOUS = { lamp: 'EASY' as const, exScore: 12, maxCombo: 6, missCount: 4 };
  const STORED = { lamp: 'HARD' as const, exScore: 16, maxCombo: 9, missCount: 1 };

  test('a play is compared with the record it was merged into, and a first play with none', async () => {
    const h = await harness({ family: 'beatoraja' });
    h.deps.records.peekPlayRecord.mockReturnValue(STORED);
    h.deps.records.recordActivePlay.mockReturnValueOnce({ previous: PREVIOUS });
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options.previousBest).toBe(PREVIOUS);
    h.deps.records.recordActivePlay.mockReturnValueOnce({ previous: undefined });
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options).not.toHaveProperty('previousBest');
    // The stored record already holds the play by then.
    expect(h.deps.records.peekPlayRecord).not.toHaveBeenCalled();
  });

  test('a play that kept no record is compared with the stored one, by the options of the replay it played', async () => {
    const replay = {
      play: {
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        mode: 'manual',
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        battle: { mode: 'D-BATTLE', sourceVariant: '7', tempo: 1, assist: { p1: false, p2: false } },
      },
    } as unknown as BeMusicReplay;
    const h = await harness({ family: 'beatoraja' });
    h.deps.records.peekPlayRecord.mockReturnValue(STORED);
    const { replay: _none, ...played } = resultOf(chartEntry('a'));
    await showPlay(h, { ...played, fromReplay: true, judgeRuleset: 'beatoraja' }, { play: { kind: 'replay', replay } });
    expect(h.deps.records.peekPlayRecord).toHaveBeenCalledWith(chartEntry('a'), 'beatoraja', replay);
    expect(shown(h).options.previousBest).toBe(STORED);
  });

  test('a course stage is compared with the record of its chart from before the stage', async () => {
    const h = await harness({ family: 'beatoraja' });
    h.deps.courses.beginRun(course());
    h.deps.records.peekPlayRecord.mockReturnValue(STORED);
    h.deps.records.recordActiveCourseStage.mockReturnValueOnce({ previous: PREVIOUS });
    const data = { ...resultOf(chartEntry('a')), judgeRuleset: 'lr2' };
    await showPlay(h, data, { play: STAGE });
    expect(shown(h).options.previousBest).toBe(PREVIOUS);
    // A stage that counted for no record (an AUTO course) reads the stored one.
    await showPlay(h, data, { play: STAGE });
    expect(h.deps.records.peekPlayRecord).toHaveBeenCalledExactlyOnceWith(chartEntry('a'), 'lr2');
    expect(shown(h).options.previousBest).toBe(STORED);
  });

  test('a course stage without its chart’s NOTES COPY is compared with no record: that is of the double-play chart', async () => {
    const h = await harness({ family: 'beatoraja' });
    h.deps.courses.beginRun(course());
    h.deps.records.peekPlayRecord.mockReturnValue(STORED);
    const copied = chartEntry('a');
    copied.chart = parseChart('#OPTION 774:NOTES_COPY\n#00111:01', 'bms');
    await showPlay(h, resultOf(copied), { play: STAGE });
    expect(shown(h).options).not.toHaveProperty('previousBest');
  });

  test('an LR2 CSV skin written for beatoraja is compared as a beatoraja skin is', async () => {
    const h = await harness({ family: 'lr2' });
    h.deps.lr2.resultSkin = { ...LR2_RESULT, dialect: 'beatoraja' };
    h.deps.records.recordActivePlay.mockReturnValueOnce({ previous: PREVIOUS });
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options.previousBest).toBe(PREVIOUS);
    expect(shown(h).options.chartFacts?.record).toBe(PREVIOUS);
  });

  test('the library’s facts of the chart on an LR2 result keep the record LR2 reads', async () => {
    const h = await harness({ family: 'lr2', chartFacts: { ...FACTS, record: STORED } });
    h.deps.records.recordActivePlay.mockReturnValueOnce({ previous: PREVIOUS });
    await showPlay(h, resultOf(chartEntry('a')));
    expect(shown(h).options.chartFacts?.record).toBe(STORED);
    expect(h.deps.records.peekPlayRecord).not.toHaveBeenCalled();
  });

  test('the record is read before the play updates it', async () => {
    const records = new RecordsService({
      collection: () => ({ sources: [], charts: [], errors: [] }),
      judgeRuleset: () => 'lr2',
    });
    const h = await harness({ family: 'beatoraja' });
    h.deps.records.recordActivePlay.mockImplementation((play, replay) => records.recordActivePlay(play, replay));
    h.deps.records.peekPlayRecord.mockImplementation((...asked) => records.peekPlayRecord(...asked));
    records.chartBestRecords.set('lr2:path:a.bms', PREVIOUS);
    records.activePlayRecordKey = 'lr2:path:a.bms';
    const { replay: _none, ...data } = resultOf(chartEntry('a'));
    await showPlay(h, data);
    expect(shown(h).options.previousBest).toEqual(PREVIOUS);
    expect(records.chartBestRecords.get('lr2:path:a.bms')).toMatchObject({ exScore: 18, maxCombo: 10, missCount: 0 });
    // Played back, the run is compared with what it left.
    await showPlay(h, { ...data, fromReplay: true });
    expect(shown(h).options.previousBest).toMatchObject({ exScore: 18, maxCombo: 10, missCount: 0 });
  });
});

describe('practice results', () => {
  for (const family of ['none', 'lr2', 'beatoraja'] as const) {
    test(`${family}: shows a result without writing records, ranking or auto-saving`, async () => {
      const h = await harness({ family });
      const data = { ...resultOf(chartEntry('a')), practice: true };
      await showPlay(h, data);
      expect(h.deps.records.recordActivePlay).not.toHaveBeenCalled();
      expect(h.deps.records.recordActiveCourseStage).not.toHaveBeenCalled();
      expect(h.deps.replayAutoSave.savePlay).not.toHaveBeenCalled();
      expect(h.deps.scoreboard.maybeSubmit).not.toHaveBeenCalled();
    });
  }
});

for (const family of ['none', 'lr2', 'beatoraja'] as const) {
  test(`${family}: zero-total no-recovery keeps replay/submission without updating ordinary bests`, async () => {
    const h = await harness({ family });
    const data = resultOf(chartEntry('a'));
    data.replay = {
      format: 'be-music-replay',
      version: '0.0.0',
      clock: { unit: 'us', origin: 'chart-zero' },
      chart: {
        sourceFormat: 'bmson',
        total: { value: 0, unit: 'percent' },
        laneMode: '7 KEY SP',
        lnMode: 1,
        judgeRank: {},
        notes: [],
      },
      play: {
        inputSources: [{ id: 0, kind: 'key', device: 'keyboard', label: 'z' }],
        mode: 'manual',
        autoScratch: { p1: false, p2: false },
        rules: createReplayRules('lr2'),
        end: { reason: 'complete' },
        gauge: { p1: 'GROOVE' },
        bmsonTotalMode: 'spec',
      },
      inputs: [],
    };
    await showPlay(h, data);
    expect(h.deps.records.recordActivePlay).not.toHaveBeenCalled();
    expect(h.deps.replayAutoSave.savePlay).toHaveBeenCalledWith(data.replay);
    expect(h.deps.scoreboard.maybeSubmit).toHaveBeenCalledWith(TERMS, data.replay, data.chart, data.score.exScore);
  });
}

describe('withSameArrangement', () => {
  const replay = (play: Partial<BeMusicReplay['play']> = {}): BeMusicReplay =>
    ({
      chart: { notes: [] },
      play: {
        inputSources: [],
        mode: 'manual',
        rules: createReplayRules('lr2'),
        autoScratch: { p1: false, p2: false },
        gauge: { p1: 'GROOVE' },
        ...play,
      },
    }) as unknown as BeMusicReplay;
  const single: Play = { kind: 'single' };
  const again = { autoPlay: false };

  test('a live, unassisted play is played again on its own arrangement', () => {
    const played = replay({ randomLane: { p1: 'RANDOM' } });
    expect(withSameArrangement(single, { replay: played })).toEqual({
      autoPlay: false,
      fixedArrangement: { chart: played.chart, play: played.play },
    });
  });

  test('an assisted play, a replay, an AUTO play and a retry that asked for none keep a new arrangement', () => {
    // beatoraja plays an assisted play again on a new arrangement.
    const assisted = replay({ autoScratch: { p1: true, p2: false } });
    expect(withSameArrangement(single, { replay: assisted })).toEqual(again);
    expect(withSameArrangement(single, { replay: replay(), fromReplay: true })).toEqual(again);
    expect(withSameArrangement(single, { replay: replay(), autoPlay: true })).toEqual(again);
    expect(withSameArrangement(single, {})).toEqual(again);
    expect(withSameArrangement(single, undefined)).toEqual(again);
    expect(withSameArrangement({ kind: 'auto' }, { replay: replay() })).toEqual({ autoPlay: true });
    const recorded = replay();
    expect(withSameArrangement({ kind: 'replay', replay: recorded }, { replay: replay() })).toEqual({
      replay: recorded,
    });
  });
});
