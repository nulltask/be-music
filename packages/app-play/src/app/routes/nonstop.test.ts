import type { ResultReplaySlots } from '../../services/replay-slot-service.ts';
import { createEmptyJSON } from '@be-music/chart-source';
import type { ResolvedPlayChart } from '@be-music/player-engine';
import type { BrowserAssetSource, BrowserChartCollection } from '@be-music/player-browser/collection';
import type { BeatorajaThemeBundle } from '@be-music/player-browser/skin';
import {
  buildNonstopCourseReplay,
  parseBeatorajaCourseData,
  type PreparedNonstopCourse,
} from '@be-music/player-engine/course';
import type { BeMusicCourseReplay, BeMusicReplay, ReplayCourseResult } from '@be-music/player-engine/replay';
import type { LibraryChart, LibraryCourse, PlayResult } from '@be-music/player-scene-model';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { FamilyDispatchState } from '../../family-dispatch.ts';
import { prepareNonstopPlay } from '../../nonstop-course.ts';
import { CourseRunService } from '../../services/courses.ts';
import type { PlayerNavigation } from '../../types.ts';
import { stagelessRouter } from '../test-support.ts';
import { NonstopRoute, type NonstopPlay, type NonstopRouteDeps } from './nonstop.ts';

vi.mock('../../nonstop-course.ts', () => ({ prepareNonstopPlay: vi.fn() }));
vi.mock('@be-music/player-engine/course', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@be-music/player-engine/course')>();
  return { ...actual, buildNonstopCourseReplay: vi.fn() };
});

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
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

/** A NONSTOP course of two stages, both in the collection. */
function nonstopCourse(): LibraryCourse {
  const parsed = parseBeatorajaCourseData({
    name: 'Nonstop',
    hash: ['1', '2'].map((digit) => ({ md5: digit.repeat(32) })),
    constraint: [],
  })!;
  const definition = { ...parsed, kind: 'nonstop' as const };
  return {
    id: 'ns#0',
    definition,
    stages: ['a', 'b'].map((id) => ({ title: id, chart: chartEntry(id) })),
    playable: true,
  };
}

/** The course stitched (`prepareNonstopPlay`) with `placement`: the stitched song, its composite source and the stitch. */
function stitched(
  course: LibraryCourse,
  placement: 'intended' | 'lr2' = 'intended',
): { ok: true; prepared: NonstopPlay['prepared'] } {
  return {
    ok: true,
    prepared: {
      chart: { ...chartEntry('a'), id: `nonstop:${course.id}`, title: course.definition.name },
      source: { id: `nonstop:${course.id}` } as BrowserAssetSource,
      stitched: { placement } as PreparedNonstopCourse,
    },
  };
}

const RESULT = {
  ruleset: 'lr2',
  judge: { pgreat: 18, great: 2, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
  fast: 0,
  slow: 0,
  exScore: 38,
  noteCount: 20,
  missCount: 0,
  maxCombo: 20,
  gauge: { type: 'GROOVE', final: 90, cleared: true },
  lamp: 'NORMAL',
  stagesPlayed: 2,
} as ReplayCourseResult;

/** The stitched play's replay, played by hand. */
const REPLAY = {
  play: { mode: 'manual', end: { reason: 'complete' }, judgeRuleset: 'lr2', gauge: 'GROOVE' },
} as unknown as BeMusicReplay;

/** The NONSTOP run's course log (`buildNonstopCourseReplay`), with its result. */
function nonstopLog(): BeMusicCourseReplay {
  return {
    course: { name: 'Nonstop', kind: 'nonstop' },
    stages: [],
    nonstop: { replay: REPLAY },
    results: { native: RESULT },
  } as unknown as BeMusicCourseReplay;
}

function familyState(family: 'built-in' | 'beatoraja'): FamilyDispatchState {
  return {
    beatorajaTheme:
      family === 'beatoraja' ? ({ theme: { resultSkin: {} } } as unknown as BeatorajaThemeBundle) : undefined,
    selectSkin: undefined,
    decideSkin: undefined,
    resultSkin: undefined,
    playSkins: {},
    skinFamilyOverride: 'auto',
  };
}

/** The NONSTOP route on fake screens and services, recording what it shows. */
function harness(options: { family?: 'built-in' | 'beatoraja' } = {}) {
  const courses = new CourseRunService();
  const collection: BrowserChartCollection = {
    sources: [{ id: 'drop1' } as BrowserAssetSource],
    charts: [chartEntry('a'), chartEntry('b')],
    errors: [],
  };
  const router = stagelessRouter();
  const deps = {
    router,
    courses,
    library: {
      collection,
      needsRegistryChart: vi.fn<NonstopRouteDeps['library']['needsRegistryChart']>(() => false),
      loadRegistryChart: vi.fn<NonstopRouteDeps['library']['loadRegistryChart']>(async () => undefined),
    },
    records: {
      resolveChartHashes: vi.fn<NonstopRouteDeps['records']['resolveChartHashes']>(async (chart) => ({
        sha256: `${chart.id}-sha256`,
        md5: `${chart.id}-md5`,
      })),
      recordCourseResult: vi.fn<NonstopRouteDeps['records']['recordCourseResult']>(),
      countPlay: vi.fn<NonstopRouteDeps['records']['countPlay']>(),
      peekCourseRecord: vi.fn<NonstopRouteDeps['records']['peekCourseRecord']>(() => undefined),
    },
    guiState: { nonstopPlacement: 'lr2' as const },
    replayAutoSave: { saveCourse: vi.fn<NonstopRouteDeps['replayAutoSave']['saveCourse']>() },
    scoreboard: { maybeSubmitCourse: vi.fn<NonstopRouteDeps['scoreboard']['maybeSubmitCourse']>() },
    familyKits: { familyDispatchState: () => familyState(options.family ?? 'built-in') },
    replayRecorder: { name: 'be-music-web' },
    testHook: { recordReplay: vi.fn<(replay: BeMusicReplay | undefined) => void>() },
    setStatus: vi.fn<NonstopRouteDeps['setStatus']>(),
    showSelect: vi.fn<NonstopRouteDeps['showSelect']>(async () => {}),
    showChartLoadFailure: vi.fn<NonstopRouteDeps['showChartLoadFailure']>(),
    showDecide: vi.fn<NonstopRouteDeps['showDecide']>(async () => {}),
    playChart: vi.fn<NonstopRouteDeps['playChart']>(async () => {}),
    showResult: vi.fn<NonstopRouteDeps['showResult']>(async () => {}),
    showBeatorajaResult: vi.fn<NonstopRouteDeps['showBeatorajaResult']>(async () => true),
    courseReplaySlots: vi.fn<NonstopRouteDeps['courseReplaySlots']>(() => ({}) as ResultReplaySlots),
    unlockReplayOptions: vi.fn<NonstopRouteDeps['unlockReplayOptions']>(),
  };
  /** The navigation a screen of the run itself begins: the play finished, R on its result. */
  const goOn = (): PlayerNavigation => router.begin({ continuesRun: true });
  return { courses, deps, router, goOn, route: new NonstopRoute(deps) };
}

/** The navigation a call was handed: the newest one. */
const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

beforeEach(() => {
  vi.mocked(prepareNonstopPlay).mockReset();
  vi.mocked(prepareNonstopPlay).mockImplementation(async (course, options) => stitched(course, options.placement));
  vi.mocked(buildNonstopCourseReplay).mockReset();
  vi.mocked(buildNonstopCourseReplay).mockImplementation(() => nonstopLog());
});

describe('NonstopRoute: starting and restitching', () => {
  test('a NONSTOP course bar stitches the course and plays it after its decide screen, with the course’s AUTO', async () => {
    const h = harness();
    const course = nonstopCourse();
    h.courses.start(true);
    await h.route.startNonstopCourse(h.router.begin(), course, { decide: true });
    // Stitched with each stage's hashes and the Options dialog's placement.
    const [stitchedCourse, stitchOptions] = vi.mocked(prepareNonstopPlay).mock.calls[0]!;
    expect(stitchedCourse).toBe(course);
    expect(stitchOptions.placement).toBe('lr2');
    expect(stitchOptions.hashesOf!(chartEntry('b'))).toEqual({ sha256: 'b-sha256', md5: 'b-md5' });
    // The decide screen names the course; the play waits for it.
    const [, decideSong, overrides, then] = h.deps.showDecide.mock.calls[0]!;
    expect(decideSong).toMatchObject({ id: 'nonstop:ns#0', title: 'Nonstop' });
    expect(overrides).toEqual({});
    expect(then.course).toMatchObject({ kind: 'nonstop', title: 'Nonstop', stageIndex: 0 });
    expect(h.deps.playChart).not.toHaveBeenCalled();

    await then.start(h.goOn());
    const [, played, play] = h.deps.playChart.mock.calls[0]!;
    expect(played).toBe(decideSong);
    expect(play).toEqual({ nonstop: { course, prepared: stitched(course, 'lr2').prepared }, autoPlay: true });
  });

  test('F5 and R stitch it again without the decide screen, keeping the course’s AUTO and one composite source', async () => {
    const h = harness();
    const course = nonstopCourse();
    h.courses.start(true);
    await h.route.startNonstopCourse(h.router.begin(), course, { decide: true });
    await h.route.startNonstopCourse(h.router.begin(), course);
    await h.route.startNonstopCourse(h.router.begin(), course);
    expect(h.deps.showDecide).toHaveBeenCalledOnce();
    expect(h.deps.playChart).toHaveBeenCalledTimes(2);
    expect(h.deps.playChart.mock.calls.every(([, , play]) => play.autoPlay === true)).toBe(true);
    expect(h.deps.library.collection.sources.map((source) => source.id)).toEqual(['drop1', 'nonstop:ns#0']);
  });

  test('a stage the Registry does not deliver says why, and Try again starts the course', async () => {
    const h = harness();
    h.deps.library.needsRegistryChart.mockReturnValue(true);
    h.deps.library.loadRegistryChart.mockResolvedValueOnce({ kind: 'network' });
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse(), { decide: true });
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    const [failure, retry] = h.deps.showChartLoadFailure.mock.calls[0]!;
    expect(failure).toEqual({ kind: 'network' });
    retry!();
    await vi.waitFor(() => expect(h.deps.showDecide).toHaveBeenCalledOnce());
  });

  test('a NONSTOP course started with PLAY follows the Options dialog’s auto play', async () => {
    const h = harness();
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse());
    expect(h.deps.playChart.mock.calls[0]![2]).not.toHaveProperty('autoPlay');
  });

  test('a course whose stitching throws says so and plays nothing', async () => {
    const h = harness();
    vi.mocked(prepareNonstopPlay).mockRejectedValueOnce(new RangeError('Maximum call stack size exceeded'));
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse(), { decide: true });
    expect(h.deps.setStatus).toHaveBeenCalledWith(
      'Nonstop: cannot stitch the NONSTOP course: Maximum call stack size exceeded',
    );
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    expect(h.deps.playChart).not.toHaveBeenCalled();
  });

  test('a course that cannot be stitched says why and plays nothing', async () => {
    const h = harness();
    vi.mocked(prepareNonstopPlay).mockResolvedValueOnce({ ok: false, reason: 'missing-stage', stage: 1 });
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse(), { decide: true });
    expect(h.deps.setStatus).toHaveBeenCalledWith('Nonstop: cannot stitch the NONSTOP course: missing-stage (stage 2)');
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    expect(h.deps.playChart).not.toHaveBeenCalled();
    expect(h.deps.library.collection.sources).toHaveLength(1);
  });
});

describe('NonstopRoute: the run’s result', () => {
  async function playing(h: ReturnType<typeof harness>): Promise<NonstopPlay> {
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse());
    return h.deps.playChart.mock.calls.at(-1)![2].nonstop;
  }

  test('is kept, saved and ranked as one course run, and R on it stitches the course again', async () => {
    const h = harness();
    const nonstop = await playing(h);
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, REPLAY);
    expect(h.deps.testHook.recordReplay).toHaveBeenCalledWith(REPLAY);
    expect(vi.mocked(buildNonstopCourseReplay).mock.calls[0]![3]).toMatchObject({
      recorder: { name: 'be-music-web' },
    });
    const courseLog = h.deps.replayAutoSave.saveCourse.mock.calls[0]![0];
    // Kept under the placement the run was stitched with.
    expect(h.deps.records.recordCourseResult.mock.calls[0]![0]?.key).toMatch(/^lr2:course:nonstop:.*:lr2$/);
    expect(h.deps.scoreboard.maybeSubmitCourse).toHaveBeenCalledWith(courseLog, [chartEntry('a'), chartEntry('b')]);
    const [, data, mode] = h.deps.showResult.mock.calls[0]!;
    expect(data).toMatchObject({ run: 'nonstop', chart: { title: 'Nonstop' }, cleared: true });
    expect(mode!.nonstop.info).toMatchObject({ kind: 'nonstop', title: 'Nonstop' });

    mode!.nonstop.retry(h.goOn());
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    expect(h.deps.showDecide).not.toHaveBeenCalled();
  });

  test('a beatoraja theme shows it on its result skin, its graphs on the stitched chart as played', async () => {
    const h = harness({ family: 'beatoraja' });
    const nonstop = await playing(h);
    const resolved = { chart: { notes: [] } } as unknown as ResolvedPlayChart;
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, REPLAY, undefined, resolved);
    const [, data, options] = h.deps.showBeatorajaResult.mock.calls[0]!;
    expect(data.run).toBe('nonstop');
    expect(options).toMatchObject({ run: 'nonstop', course: { info: { title: 'Nonstop' } } });
    expect(options.playChart).toBe(resolved.chart);
    expect(h.deps.unlockReplayOptions).toHaveBeenCalledOnce();
    expect(h.deps.showResult).not.toHaveBeenCalled();
  });

  test('the LR2 and built-in results get the stitched chart as played too', async () => {
    const h = harness();
    const nonstop = await playing(h);
    const resolved = { chart: { notes: [] } } as unknown as ResolvedPlayChart;
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, REPLAY, undefined, resolved);
    expect(h.deps.showResult.mock.calls[0]![2]!.playChart).toBe(resolved.chart);
  });

  test('on a beatoraja theme it is compared with the course’s record from before it', async () => {
    const previous = { lamp: 'EASY' as const, exScore: 30, maxCombo: 12, missCount: 8 };
    const stored = { lamp: 'HARD' as const, exScore: 38, maxCombo: 20, missCount: 0 };
    const h = harness({ family: 'beatoraja' });
    h.deps.records.peekCourseRecord.mockReturnValue(stored);
    const nonstop = await playing(h);
    const shownWith = () => h.deps.showBeatorajaResult.mock.calls.at(-1)![2];
    h.deps.records.recordCourseResult.mockReturnValueOnce({ previous });
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, REPLAY);
    expect(shownWith().previousBest).toBe(previous);
    h.deps.records.recordCourseResult.mockReturnValueOnce({ previous: undefined });
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, REPLAY);
    expect(shownWith()).not.toHaveProperty('previousBest');
    expect(h.deps.records.peekCourseRecord).not.toHaveBeenCalled();
    // A run that kept none (AUTO), a run played back and a practice run read the stored one, of the same placement.
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, REPLAY);
    expect(shownWith().previousBest).toBe(stored);
    await h.route.showNonstopCourseResult(h.goOn(), { ...nonstop, replay: nonstopLog() }, REPLAY);
    expect(shownWith().previousBest).toBe(stored);
    const practice = { practice: true, chart: chartEntry('a'), judgeRuleset: 'lr2' } as unknown as PlayResult;
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, undefined, practice);
    expect(shownWith().previousBest).toBe(stored);
    expect(h.deps.records.peekCourseRecord.mock.calls).toEqual(
      Array.from({ length: 3 }, () => [nonstop.course, 'lr2', 'lr2']),
    );
  });

  test('a practice NONSTOP run preserves retry and skips course record, ranking and replay writes', async () => {
    const h = harness();
    const nonstop = await playing(h);
    const data = { practice: true, chart: chartEntry('a') } as unknown as PlayResult;
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, undefined, data);
    expect(h.deps.showResult.mock.calls[0]?.[1]).toMatchObject({ practice: true, run: 'nonstop' });
    expect(h.deps.showResult.mock.calls[0]?.[2]?.nonstop.retry).toBeTypeOf('function');
    expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
    expect(h.deps.replayAutoSave.saveCourse).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmitCourse).not.toHaveBeenCalled();
  });

  test('a play that left no replay shows its own result, or goes back to the select screen', async () => {
    const h = harness();
    const nonstop = await playing(h);
    const fallback = { run: 'single', chart: chartEntry('a') } as unknown as PlayResult;
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, undefined, fallback);
    expect(h.deps.showResult).toHaveBeenCalledWith(CURRENT, fallback);
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, undefined);
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.testHook.recordReplay).toHaveBeenCalledWith(undefined);
    expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
    expect(h.deps.replayAutoSave.saveCourse).not.toHaveBeenCalled();
  });
});

describe('NonstopRoute: a NONSTOP course replay', () => {
  /** The course replay of a NONSTOP run: stitched with LR2 placement, the second stage's draws recorded. */
  function recordedRun(): BeMusicCourseReplay {
    const log = nonstopLog();
    log.nonstop = {
      connections: ['cut'],
      placement: 'intended',
      stitch: 1,
      replay: { play: { mode: 'auto', end: { reason: 'complete' } } } as unknown as BeMusicReplay,
      stages: [
        { offsetUs: 0, windowStartUs: 0, rate: 1 },
        { offsetUs: 1, windowStartUs: 1, rate: 1, randomDraws: [{ kind: 'random', max: 2, value: 2 }] },
      ],
      noteStages: [],
    } as unknown as BeMusicCourseReplay['nonstop'];
    return log;
  }

  test('stitches the course as the run recorded it and plays its stitched replay as one chart', async () => {
    const h = harness();
    const log = recordedRun();
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse(), { decide: true, replay: log });
    const stitchOptions = vi.mocked(prepareNonstopPlay).mock.calls[0]![1];
    // The run's placement, not the Options dialog's, its stitching rules and each stage's draws.
    expect(stitchOptions).toMatchObject({
      placement: 'intended',
      stitch: 1,
      stageDraws: [undefined, [{ kind: 'random', max: 2, value: 2 }]],
    });
    const then = h.deps.showDecide.mock.calls[0]![3];
    expect(then.replay).toBe(true);
    await then.start(h.goOn());
    const play = h.deps.playChart.mock.calls[0]![2];
    expect(play.replay).toBe(log.nonstop!.replay);
    expect(play.autoPlay).toBe(true);
    expect(play.nonstop.replay).toBe(log);
  });

  test('shows the recorded run’s course result, keeping nothing, and R replays it again', async () => {
    const h = harness();
    const log = recordedRun();
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse(), { replay: log });
    const nonstop = h.deps.playChart.mock.calls.at(-1)![2].nonstop;
    // A replay played back records none.
    await h.route.showNonstopCourseResult(h.goOn(), nonstop, undefined);
    expect(buildNonstopCourseReplay).not.toHaveBeenCalled();
    expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
    expect(h.deps.replayAutoSave.saveCourse).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmitCourse).not.toHaveBeenCalled();
    const [, data, mode] = h.deps.showResult.mock.calls[0]!;
    expect(data).toMatchObject({ run: 'nonstop', chart: { title: 'Nonstop' }, fromReplay: true });
    mode!.nonstop.retry(h.goOn());
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    expect(h.deps.playChart.mock.calls[1]![2].replay).toBe(log.nonstop!.replay);
  });

  test('a course replay without its NONSTOP run plays nothing', async () => {
    const h = harness();
    const log = nonstopLog();
    delete log.nonstop;
    await h.route.startNonstopCourse(h.router.begin(), nonstopCourse(), { replay: log });
    expect(prepareNonstopPlay).not.toHaveBeenCalled();
    expect(h.deps.setStatus).toHaveBeenCalledWith('Nonstop: the course replay has no NONSTOP run to play');
  });
});

describe('NonstopRoute: what the player starts while a course is stitched', () => {
  test.each(['stitched', 'refused'] as const)('a course %s after a newer start plays and says nothing', async (end) => {
    const h = harness();
    const course = nonstopCourse();
    let settle!: () => void;
    const gate = new Promise<void>((resolve) => (settle = resolve));
    vi.mocked(prepareNonstopPlay).mockImplementationOnce(async () => {
      await gate;
      return end === 'stitched' ? stitched(course) : { ok: false, reason: 'missing-stage', stage: 1 };
    });
    const starting = h.route.startNonstopCourse(h.router.begin(), course);
    await vi.waitFor(() => expect(prepareNonstopPlay).toHaveBeenCalled());
    h.router.begin();
    h.deps.setStatus.mockClear();
    settle();
    await starting;
    expect(h.deps.playChart).not.toHaveBeenCalled();
    expect(h.deps.setStatus).not.toHaveBeenCalled();
    expect(h.deps.library.collection.sources).toHaveLength(1);
  });
});
