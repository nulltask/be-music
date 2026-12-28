import type { ResultReplaySlots } from '../../services/replay-slot-service.ts';
import { createEmptyJSON } from '@be-music/chart-source';
import { drawBrowserRandomCourse, type BrowserChartCollection } from '@be-music/player-browser/collection';
import type { BeatorajaThemeBundle } from '@be-music/player-browser/skin';
import {
  DEFAULT_LR2_RANDOM_MIX_SETTINGS,
  DEFAULT_RANDOM_MIX_CONDITIONS,
  parseBeatorajaCourseData,
  type RandomMixConditions,
} from '@be-music/player-engine/course';
import type { BeMusicCourseReplay, BeMusicReplay, ReplayCourseResult } from '@be-music/player-engine/replay';
import { DEFAULT_PLAY_OPTIONS, type PlayOptions, type PlayResult } from '@be-music/player-scene-model';
import type { BrowseSnapshot, LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import type { FamilyDispatchState } from '../../family-dispatch.ts';
import { recordCourseStage } from '../../course-flow.ts';
import { CourseRunService } from '../../services/courses.ts';
import { stagelessRouter } from '../test-support.ts';
import type { PlayerNavigation } from '../../types.ts';
import { CourseRoute, type CourseRouteDeps } from './course.ts';

vi.mock('@be-music/player-browser/collection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@be-music/player-browser/collection')>();
  return { ...actual, drawBrowserRandomCourse: vi.fn(actual.drawBrowserRandomCourse) };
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
    subtitle: `${id} [ANOTHER]`,
    artist: 'artist',
    totalNotes: 10,
    chart: createEmptyJSON('bms'),
  };
}

/** A GRADE course whose stages are `ids`, all in the collection. */
function grade(ids: string[] = ['a', 'b'], overrides: Partial<LibraryCourse> = {}): LibraryCourse {
  const definition = parseBeatorajaCourseData({
    name: 'Dan',
    hash: ids.map((_, index) => ({ md5: String(index + 1).repeat(32) })),
    constraint: ['CLASS'],
  })!;
  return {
    id: 'dan#0',
    definition,
    stages: ids.map((id) => ({ title: id, chart: chartEntry(id) })),
    playable: true,
    ...overrides,
  };
}

/** What the dialog confirms: `conditions` with LR2's settings (no BPM range) and FADE. */
function choice(conditions: RandomMixConditions, confirmed = true) {
  return {
    choice: {
      conditions,
      settings: { ...DEFAULT_LR2_RANDOM_MIX_SETTINGS, bpmRange: 0 },
      defaultConnection: 'fade' as const,
    },
    confirmed,
  };
}

/** RANDOM MIX conditions for the fixture songs, which read as 5 keys (they have no notes). */
const MIX5: RandomMixConditions = { ...DEFAULT_RANDOM_MIX_CONDITIONS, keyMode: 5 };

/** The RANDOM MIX bar of a course folder. */
function randomMixBar(kind: 'expert' | 'nonstop'): LibraryCourse {
  const bar = grade([], { id: `maker:${kind}#random-mix`, randomMix: true });
  return { ...bar, definition: { ...bar.definition, kind } };
}

/** Every song hashes, each to its own MD5, and sits in its own folder. */
function hashAll(h: ReturnType<typeof harness>): void {
  h.deps.library.collection = {
    ...h.deps.library.collection,
    charts: ['a', 'b'].map((id) => ({ ...chartEntry(id), chartPath: `${id}/${id}.bms` })),
  };
  h.deps.records.resolveChartHashes.mockImplementation(async (chart) => ({
    md5: (chart.id === 'a' ? 'a' : 'b').repeat(32),
    sha256: 'c'.repeat(64),
  }));
}

/** A stage's replay: played by hand, its gauge left at `final` (0 fails the run). */
function stageLog(final = 80, play: Partial<BeMusicReplay['play']> = {}): BeMusicReplay {
  return {
    play: { mode: 'manual', autoScratch: false, gauge: 'GROOVE', course: { kind: 'grade' }, ...play },
    results: {
      native: {
        ruleset: 'be-music/native',
        judge: { pgreat: 10, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
        fast: 0,
        slow: 0,
        exScore: 20,
        noteCount: 10,
        maxCombo: 10,
        gauge: { type: 'GRADE', final, cleared: final > 0, ...(final <= 0 ? { failedMidPlay: true } : {}) },
        course: { combo: 10, maxCombo: 10 },
      },
    },
  } as unknown as BeMusicReplay;
}

/** When a RANDOM MIX run ends in these tests. */
const ENDED_AT = new Date(2026, 10, 9, 21, 34, 56);

/** Where the select screen was when the course bar was started. */
const AT_COURSE_BAR = { folderPath: ['courses'] } as unknown as BrowseSnapshot;

/** The family state with no theme (every screen built-in), or a beatoraja theme with a result skin. */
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

/** The course route on fake screens and services, recording what it shows. */
function harness(options: { family?: 'built-in' | 'beatoraja'; beatorajaMounts?: boolean } = {}) {
  const courses = new CourseRunService();
  const router = stagelessRouter(() => void courses.endRun());
  const mix = {
    conditions: { ...DEFAULT_RANDOM_MIX_CONDITIONS } as RandomMixConditions,
  };
  const maker = {
    start: vi.fn<CourseRouteDeps['courseMaker']['maker']['start']>(),
    keepRandomMix: vi.fn<CourseRouteDeps['courseMaker']['maker']['keepRandomMix']>(),
    get randomMixConditions() {
      return mix.conditions;
    },
    setRandomMixConditions: vi.fn((conditions: RandomMixConditions) => {
      mix.conditions = conditions;
    }),
    randomMixSettings: { ...DEFAULT_LR2_RANDOM_MIX_SETTINGS, bpmRange: 0 },
    setRandomMixSettings: vi.fn<CourseRouteDeps['courseMaker']['maker']['setRandomMixSettings']>(),
    defaultConnection: 'fade' as const,
    setDefaultConnection: vi.fn<CourseRouteDeps['courseMaker']['maker']['setDefaultConnection']>(),
    saveRandomMix: vi.fn<CourseRouteDeps['courseMaker']['maker']['saveRandomMix']>((course, name) => ({
      ...course,
      name,
    })),
  };
  const deps = {
    router,
    courses,
    library: {
      prepareDrawnCourse: vi.fn<CourseRouteDeps['library']['prepareDrawnCourse']>((course) => ({
        course,
        remember: vi.fn(),
      })),
      noteRecentCourse: vi.fn(),
      loadCourseReleases: vi.fn<CourseRouteDeps['library']['loadCourseReleases']>(async () => undefined),
      collection: { sources: [], charts: [chartEntry('a'), chartEntry('b')], errors: [] } as BrowserChartCollection,
    },
    records: {
      resolveChartHashes: vi.fn<CourseRouteDeps['records']['resolveChartHashes']>(async () => undefined),
      peekChartBestRecord: vi.fn<CourseRouteDeps['records']['peekChartBestRecord']>(() => undefined),
      peekCourseRecord: vi.fn<CourseRouteDeps['records']['peekCourseRecord']>(() => undefined),
      recordCourseResult: vi.fn<CourseRouteDeps['records']['recordCourseResult']>(),
      countCourseRun: vi.fn<CourseRouteDeps['records']['countCourseRun']>(),
      recordDanRank: vi.fn<CourseRouteDeps['records']['recordDanRank']>(),
    },
    courseMaker: { maker },
    promptRandomMix: vi.fn<CourseRouteDeps['promptRandomMix']>(async () => undefined),
    promptRandomMixSave: vi.fn<CourseRouteDeps['promptRandomMixSave']>(async () => undefined),
    now: () => ENDED_AT,
    random: () => 0.5,
    replayAutoSave: { saveCourse: vi.fn<CourseRouteDeps['replayAutoSave']['saveCourse']>() },
    scoreboard: { maybeSubmitCourse: vi.fn<CourseRouteDeps['scoreboard']['maybeSubmitCourse']>() },
    familyKits: { familyDispatchState: () => familyState(options.family ?? 'built-in') },
    replayRecorder: { name: 'be-music-web' },
    selectNavigation: () => AT_COURSE_BAR,
    setStatus: vi.fn<CourseRouteDeps['setStatus']>(),
    reviewCourse: vi.fn(async () => true),
    showMissingCourseStages: vi.fn<CourseRouteDeps['showMissingCourseStages']>(),
    showCourseLoadFailure: vi.fn<CourseRouteDeps['showCourseLoadFailure']>(),
    startNonstopCourse: vi.fn<CourseRouteDeps['startNonstopCourse']>(async () => {}),
    showSelect: vi.fn<CourseRouteDeps['showSelect']>(async () => {}),
    showDecide: vi.fn<CourseRouteDeps['showDecide']>(async () => {}),
    playChart: vi.fn<CourseRouteDeps['playChart']>(async () => {}),
    showResult: vi.fn<CourseRouteDeps['showResult']>(async () => {}),
    showBeatorajaResult: vi.fn<CourseRouteDeps['showBeatorajaResult']>(async () => options.beatorajaMounts ?? true),
    courseReplaySlots: vi.fn<CourseRouteDeps['courseReplaySlots']>(() => ({}) as ResultReplaySlots),
    unlockReplayOptions: vi.fn<CourseRouteDeps['unlockReplayOptions']>(),
  };
  const route = new CourseRoute(deps);
  /** What the decide screen shown for the course leads to. */
  const decided = (): Parameters<CourseRouteDeps['showDecide']>[3] => deps.showDecide.mock.calls.at(-1)![3];
  /** The navigation a screen of the run itself begins: its stage's result dismissed, ESC. */
  const goOn = (): PlayerNavigation => router.begin({ continuesRun: true });
  return { courses, deps, route, router, decided, goOn, maker };
}

/** The navigation a call was handed: the newest one. */
const CURRENT = expect.objectContaining({ current: true }) as PlayerNavigation;

/** Starts `course` and plays its first stage from its decide screen. */
async function startFirstStage(h: ReturnType<typeof harness>, course = grade(), autoPlay?: boolean): Promise<void> {
  await h.route.startCourse(h.router.begin(), course, autoPlay === true ? { autoPlay } : {});
  await h.decided().start(h.goOn());
}

describe('CourseRoute: starting a course', () => {
  test('only a confirmed playable course is noted for Recent', async () => {
    const h = harness();
    const ready = grade();
    await h.route.startCourse(h.router.begin(), { ...ready, playable: false });
    expect(h.deps.library.noteRecentCourse).not.toHaveBeenCalled();
    h.deps.reviewCourse.mockResolvedValueOnce(false);
    await h.route.startCourse(h.router.begin(), ready);
    expect(h.deps.library.noteRecentCourse).not.toHaveBeenCalled();
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    await h.route.startCourse(h.router.begin(), ready);
    expect(h.deps.library.noteRecentCourse).toHaveBeenCalledWith(ready);
  });

  test('a course bar starts its run on the decide screen, which plays the first stage with the course’s AUTO', async () => {
    const h = harness();
    await h.route.startCourse(h.router.begin(), grade(), { autoPlay: true });
    expect(h.courses.active?.course.id).toBe('dan#0');
    expect(h.courses.autoPlay).toBe(true);
    // The decide screen names the course, as LR2's does.
    const [, decideSong, overrides] = h.deps.showDecide.mock.calls[0]!;
    expect(decideSong).toMatchObject({ id: 'a', title: 'Dan' });
    expect(decideSong).not.toHaveProperty('subtitle');
    expect(overrides).toEqual({});
    // A beatoraja skin shows the first stage's subtitle, which it reads off the course.
    expect(h.decided().course).toMatchObject({
      title: 'Dan',
      stageIndex: 0,
      stages: [{ subtitle: 'a [ANOTHER]' }, {}],
    });
    expect(h.deps.playChart).not.toHaveBeenCalled();

    await h.decided().start(h.goOn());
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Dan: stage 1 / 2');
    const [, stage, play] = h.deps.playChart.mock.calls[0]!;
    expect(stage.id).toBe('a');
    expect(play).toMatchObject({ courseStage: { index: 0, stageCount: 2 }, autoPlay: true });
    expect(play.courseStage.courseInfo).toMatchObject({ title: 'Dan', stageIndex: 0 });
  });

  test('PLAY on a course bar follows the Options dialog’s auto play', async () => {
    const h = harness();
    await startFirstStage(h);
    expect(h.courses.autoPlay).toBeUndefined();
    expect(h.deps.playChart.mock.calls[0]![2]).not.toHaveProperty('autoPlay');
  });

  test('backing out of the decide screen drops the run, and the select screen goes back to the course bar', async () => {
    const h = harness();
    await h.route.startCourse(h.router.begin(), grade());
    h.decided().cancel!();
    expect(h.courses.active).toBeUndefined();
    expect(h.courses.takeReturnNavigation()).toBe(AT_COURSE_BAR);
  });

  test('a NEW COURSE bar starts making a course, and a course with a missing stage lists it; neither runs', async () => {
    const h = harness();
    await h.route.startCourse(h.router.begin(), grade(['a'], { newCourse: true }));
    expect(h.deps.courseMaker.maker.start).toHaveBeenCalledWith('grade');
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Making a course: decide charts to add them, then save');
    expect(h.deps.showMissingCourseStages).not.toHaveBeenCalled();

    const missing = grade(['a'], { playable: false, stages: [{ title: 'a', chart: chartEntry('a') }, { title: 'x' }] });
    await h.route.startCourse(h.router.begin(), missing);
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Dan: 1 stage is not in the collection');
    expect(h.deps.showMissingCourseStages).toHaveBeenCalledWith(missing);
    expect(h.courses.active).toBeUndefined();
    expect(h.courses.takeReturnNavigation()).toBeUndefined();
    expect(h.deps.showDecide).not.toHaveBeenCalled();
  });

  test('a course whose missing stages the Registry delivers loads them, then starts as listed again', async () => {
    const h = harness();
    const onRegistry = grade(['a'], {
      playable: false,
      stages: [{ title: 'a', chart: chartEntry('a') }, { title: 'b' }],
      registryReleases: ['https://registry.test/m.json'],
    });
    h.deps.library.loadCourseReleases.mockResolvedValueOnce(grade());
    await h.route.startCourse(h.router.begin(), onRegistry);
    expect(h.deps.library.loadCourseReleases).toHaveBeenCalledWith(onRegistry);
    expect(h.courses.active?.course.id).toBe('dan#0');
    expect(h.deps.showMissingCourseStages).not.toHaveBeenCalled();
  });

  test('cancelling the resolved course after confirming its download starts no stage', async () => {
    const h = harness();
    const request = grade(['a'], {
      playable: false,
      stages: [{ title: 'a' }],
      registryReleases: ['https://registry.test/m.json'],
    });
    const resolved = grade();
    h.deps.library.loadCourseReleases.mockResolvedValueOnce(resolved);
    h.deps.reviewCourse.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await h.route.startCourse(h.router.begin(), request);
    expect(h.deps.reviewCourse).toHaveBeenNthCalledWith(2, resolved);
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    expect(h.deps.library.noteRecentCourse).not.toHaveBeenCalled();
    expect(h.courses.active).toBeUndefined();
  });

  test('a Registry course still missing a stage once loaded lists it; one that fails to load starts nothing', async () => {
    const h = harness();
    const onRegistry = grade(['a'], {
      playable: false,
      stages: [{ title: 'a', chart: chartEntry('a') }, { title: 'x' }],
      registryReleases: ['https://registry.test/m.json'],
    });
    const stillMissing = grade(['a'], { playable: false, stages: onRegistry.stages });
    h.deps.library.loadCourseReleases.mockResolvedValueOnce(stillMissing);
    await h.route.startCourse(h.router.begin(), onRegistry);
    expect(h.deps.showMissingCourseStages).toHaveBeenCalledWith(stillMissing);
    expect(h.courses.active).toBeUndefined();

    h.deps.showMissingCourseStages.mockClear();
    await h.route.startCourse(h.router.begin(), onRegistry);
    expect(h.deps.showMissingCourseStages).not.toHaveBeenCalled();
    expect(h.courses.active).toBeUndefined();
    expect(h.deps.showDecide).not.toHaveBeenCalled();
  });

  test('a Registry course whose stage fails to load says why, and starts on a retry that loads it', async () => {
    const h = harness();
    const onRegistry = grade(['a'], {
      playable: false,
      stages: [{ title: 'a' }],
      registryReleases: ['https://registry.test/m.json'],
    });
    h.deps.library.loadCourseReleases.mockResolvedValueOnce({ kind: 'network' });
    await h.route.startCourse(h.router.begin(), onRegistry);
    expect(h.courses.active).toBeUndefined();
    const [failure, retry] = h.deps.showCourseLoadFailure.mock.calls[0]!;
    expect(failure).toEqual({ kind: 'network' });
    h.deps.library.loadCourseReleases.mockResolvedValueOnce(grade());
    retry();
    await vi.waitFor(() => expect(h.courses.active?.course.id).toBe('dan#0'));
  });

  test('a RANDOM MIX bar asks for its conditions first; cancelling starts nothing but keeps the edits', async () => {
    const h = harness();
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    const [request] = h.deps.promptRandomMix.mock.calls[0]!;
    expect(request).toMatchObject({
      kind: 'expert',
      keyModes: [5],
      initial: DEFAULT_RANDOM_MIX_CONDITIONS,
      settings: h.maker.randomMixSettings,
      defaultConnection: 'fade',
    });
    expect(request.countMatches(MIX5)).toBe(2);
    expect(request.countMatches({ ...MIX5, keyMode: 14 })).toBe(0);
    // Charts can fit the conditions yet give no stage 1 under the draw settings (the BPM limits here), which OK checks.
    const settings = { ...DEFAULT_LR2_RANDOM_MIX_SETTINGS, bpmRange: 0 };
    expect(request.canStart({ conditions: MIX5, settings, defaultConnection: 'fade' })).toBe(true);
    expect(request.countMatches(MIX5)).toBeGreaterThan(0);
    expect(
      request.canStart({ conditions: MIX5, settings: { ...settings, maxBPM: 10 }, defaultConnection: 'fade' }),
    ).toBe(false);
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    expect(h.maker.setRandomMixConditions).not.toHaveBeenCalled();
    // Nothing was hashed to open the dialog.
    expect(h.deps.records.resolveChartHashes).not.toHaveBeenCalled();
    // A dialog cancelled after edits keeps them for the next one, and starts nothing.
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 7 }, false));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    expect(h.maker.randomMixConditions).toMatchObject({ count: 7 });
    expect(h.maker.setRandomMixSettings).toHaveBeenCalled();
    expect(h.deps.showDecide).not.toHaveBeenCalled();
  });

  test('confirmed conditions draw a kept course, hashing only the songs drawn, then play it', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 1 }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'), { autoPlay: true });
    expect(h.maker.setRandomMixConditions).toHaveBeenCalledWith(expect.objectContaining({ count: 1 }));
    expect(h.maker.setRandomMixSettings).toHaveBeenCalledWith(expect.objectContaining({ bpmRange: 0 }));
    // Only a NONSTOP mix sets the connection.
    expect(h.maker.setDefaultConnection).not.toHaveBeenCalled();
    expect(h.deps.records.resolveChartHashes).toHaveBeenCalledTimes(1);
    const kept = h.maker.keepRandomMix.mock.calls[0]![0];
    expect(kept).toMatchObject({ name: 'RANDOM MIX', kind: 'expert', release: false });
    expect(kept.stages).toHaveLength(1);
    expect(h.courses.active?.course).toMatchObject({ id: 'maker:expert#0', definition: kept });
    expect(h.courses.active?.unkept).toBeUndefined();
    expect(h.courses.autoPlay).toBe(true);
    // Back on the select screen, the cursor is on the drawn course, the newest of its folder.
    h.decided().cancel!();
    expect(h.courses.takeReturnNavigation()).toEqual({ ...AT_COURSE_BAR, focusKey: 'course:maker:expert#0' });
  });

  test('says so when no song can be drawn', async () => {
    const h = harness();
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 3 }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('RANDOM MIX: no chart matches the conditions');
    expect(h.deps.showSelect).toHaveBeenCalled();
    expect(h.maker.keepRandomMix).not.toHaveBeenCalled();
  });

  test('an endless mix draws each stage as the run reaches it and keeps no course or record', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 'infinity' }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    const active = h.courses.active!;
    expect(active.unkept).toBe(true);
    expect(active.run.endless).toBe(true);
    expect(active.run.stageCount).toBe(1);
    // The bar lists the stage drawn ahead, so stage 1 is not the final one.
    expect(active.course.stages).toHaveLength(2);
    expect(h.maker.keepRandomMix).not.toHaveBeenCalled();
    await h.decided().start(h.goOn());
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('RANDOM MIX: stage 1 / ∞');
    active.run.recordStage(stageLog(70, { course: { kind: 'expert' } }));
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    expect(active.run.stageCount).toBe(2);
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('RANDOM MIX: stage 2 / ∞');
    // The run ends when a stage fails: its course result keeps no record.
    active.run.recordStage(stageLog(0, { course: { kind: 'expert' } }));
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalled());
    expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
    expect(h.deps.replayAutoSave.saveCourse).toHaveBeenCalled();
    expect(h.deps.showResult.mock.calls[0]![2].course.stages).toHaveLength(2);
  });

  test('a RANDOM MIX is one draw: its course result leads back to the select screen, drawing no other run', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 1 }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    await h.decided().start(h.goOn());
    h.courses.active!.run.recordStage(stageLog(70, { course: { kind: 'expert' } }));
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalledTimes(1));
    // Dismissing the course result goes on to nothing: the run is over, and the select screen comes back.
    expect(h.courses.active).toBeUndefined();
    expect(h.route.continueCourse(h.goOn())).toBe(false);
    expect(h.courses.takeReturnNavigation()).toEqual({ ...AT_COURSE_BAR, focusKey: 'course:maker:expert#0' });
    expect(h.deps.promptRandomMix).toHaveBeenCalledTimes(1);
    expect(h.deps.showDecide).toHaveBeenCalledTimes(1);
  });

  test('a NONSTOP mix goes to the NONSTOP route with its decide screen, never endless', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 'infinity' }));
    await h.route.startCourse(h.router.begin(), randomMixBar('nonstop'));
    const [, course, options] = h.deps.startNonstopCourse.mock.calls[0]!;
    expect(course.definition.kind).toBe('nonstop');
    expect(course.stages).toHaveLength(2);
    expect(options).toEqual({ decide: true });
    expect(h.maker.keepRandomMix).toHaveBeenCalled();
    expect(h.maker.setDefaultConnection).toHaveBeenCalledWith('fade');
    expect(h.courses.takeReturnNavigation()).toEqual({ ...AT_COURSE_BAR, focusKey: 'course:maker:nonstop#0' });
  });

  test('a NONSTOP course goes to the NONSTOP route with its decide screen, and keeps no run', async () => {
    const h = harness();
    const base = grade();
    const nonstop = { ...base, definition: { ...base.definition, kind: 'nonstop' as const } };
    await h.route.startCourse(h.router.begin(), nonstop, { autoPlay: true });
    expect(h.deps.startNonstopCourse).toHaveBeenCalledWith(CURRENT, nonstop, { decide: true });
    expect(h.courses.active).toBeUndefined();
    expect(h.courses.autoPlay).toBe(true);
    expect(h.courses.takeReturnNavigation()).toBe(AT_COURSE_BAR);
  });

  test('a random course draws its stages from the library first, or says which stage found no chart', async () => {
    const h = harness();
    const random = grade(['a'], { random: {} as LibraryCourse['random'] });
    vi.mocked(drawBrowserRandomCourse).mockReturnValueOnce({ ok: false, stage: 0, reason: 'no-candidates' });
    await h.route.startCourse(h.router.begin(), random);
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Dan: stage 1 matches no chart');
    expect(h.deps.showDecide).not.toHaveBeenCalled();

    const drawn = grade(['b']);
    vi.mocked(drawBrowserRandomCourse).mockReturnValueOnce({ ok: true, course: drawn });
    await h.route.startCourse(h.router.begin(), random);
    // Every chart of the library is a candidate, with its hashes.
    expect(vi.mocked(drawBrowserRandomCourse).mock.calls.at(-1)![1]).toEqual([
      { chart: chartEntry('a') },
      { chart: chartEntry('b') },
    ]);
    expect(h.courses.active?.course).toBe(drawn);
    expect(h.deps.showDecide.mock.calls[0]![1]).toMatchObject({ id: 'b', title: 'Dan' });
  });
});

describe('CourseRoute: the stages and the course result', () => {
  test('dismissing a stage’s result plays the next stage, with the gauge the stage left', async () => {
    const h = harness();
    await startFirstStage(h, grade(), true);
    h.courses.active!.run.recordStage(stageLog(70));
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    const [, stage, play] = h.deps.playChart.mock.calls[1]!;
    expect(stage.id).toBe('b');
    expect(play).toMatchObject({ courseStage: { index: 1, course: { carryIn: { gauge: 70 } } }, autoPlay: true });
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Dan: stage 2 / 2');
  });

  test('outside a course, dismissing a result does nothing here', () => {
    const h = harness();
    expect(h.route.continueCourse(h.goOn())).toBe(false);
    expect(h.deps.playChart).not.toHaveBeenCalled();
    expect(h.deps.showResult).not.toHaveBeenCalled();
  });

  test('after the last stage, the course result shows the run as one play, kept, saved and ranked as one', async () => {
    const h = harness();
    await startFirstStage(h);
    const active = h.courses.active!;
    active.run.recordStage(stageLog(70));
    active.run.recordStage(stageLog(60));
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalled());
    // The course result takes the run: the select screen goes back to the course bar after it.
    expect(h.courses.active).toBeUndefined();
    expect(h.courses.takeReturnNavigation()).toBe(AT_COURSE_BAR);

    const courseLog = h.deps.replayAutoSave.saveCourse.mock.calls[0]![0];
    expect(courseLog).toMatchObject({ course: { name: 'Dan', kind: 'grade' }, recorder: { name: 'be-music-web' } });
    expect(courseLog.stages.map((stage) => stage.played)).toEqual([true, true]);
    expect(h.deps.records.recordCourseResult.mock.calls[0]![0]?.key).toMatch(/^lr2:course:grade:/);
    // `Dan` names no dan rank, so the run certifies none.
    expect(h.deps.records.recordDanRank).toHaveBeenCalledWith(undefined);
    expect(h.deps.scoreboard.maybeSubmitCourse).toHaveBeenCalledWith(courseLog, active.run.stages);
    const [, data, mode] = h.deps.showResult.mock.calls[0]!;
    expect(data).toMatchObject({ run: 'course', chart: { title: 'Dan' }, cleared: true });
    expect(mode.course).toMatchObject({ title: 'Dan' });
    expect(mode.courseLog!.log).toBe(courseLog);
    expect(h.deps.showBeatorajaResult).not.toHaveBeenCalled();
  });

  test('a cleared GRADE course named after a dan raises the dan rank of its key mode', async () => {
    const h = harness();
    const base = grade();
    await startFirstStage(h, { ...base, definition: { ...base.definition, name: 'GENOCIDE 2018 七段' } });
    h.courses.active!.run.recordStage(stageLog(70));
    h.courses.active!.run.recordStage(stageLog(60));
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalled());
    // The stages' empty charts are 5-key charts.
    expect(h.deps.records.recordDanRank).toHaveBeenCalledWith({ key: 'lr2:5', rank: 'dan-7' });
  });

  test('a course given up with ESC shows its course result as a failed run', async () => {
    const h = harness();
    await startFirstStage(h);
    const active = h.courses.active!;
    h.courses.giveUp(active, stageLog(40, { aborted: true }));
    await h.route.showCourseResult(h.goOn());
    const [, data, mode] = h.deps.showResult.mock.calls[0]!;
    expect(data).toMatchObject({ run: 'course', cleared: false, lamp: 'FAILED' });
    expect(mode.courseLog!.native.stagesPlayed).toBe(1);
    expect(h.courses.active).toBeUndefined();
  });

  test('a course result with no stage played goes back to the select screen', async () => {
    const h = harness();
    await h.route.startCourse(h.router.begin(), grade());
    await h.route.showCourseResult(h.goOn());
    expect(h.deps.showSelect).toHaveBeenCalledOnce();
    expect(h.deps.showResult).not.toHaveBeenCalled();
    expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
  });

  test('a beatoraja theme shows the course result on its skin, every stage joined', async () => {
    const h = harness({ family: 'beatoraja' });
    await startFirstStage(h);
    h.courses.active!.run.recordStage(stageLog(70));
    h.courses.active!.run.recordStage(stageLog(60));
    await h.route.showCourseResult(h.goOn());
    const [, data, options] = h.deps.showBeatorajaResult.mock.calls[0]!;
    expect(options.run).toBe('course');
    expect(options.course.info).toMatchObject({ title: 'Dan' });
    expect(data.courseRun?.stageHistories).toHaveLength(2);
    expect(options).not.toHaveProperty('playChart');
    expect(h.deps.unlockReplayOptions).toHaveBeenCalledOnce();
    expect(h.deps.showResult).not.toHaveBeenCalled();
  });

  test.each(['built-in', 'beatoraja'] as const)(
    'a %s course result adds its stages’ early and late hits up',
    async (family) => {
      const h = harness({ family });
      await startFirstStage(h);
      const none = { early: 0, late: 0 };
      const history = (early: number, late: number) => ({
        gaugeHistory: [],
        scoreHistory: [],
        earlyLate: { PERFECT: { early, late }, GREAT: { early: late, late: early }, GOOD: none, BAD: none, POOR: none },
      });
      h.courses.active!.run.recordStage(stageLog(70), history(3, 1));
      h.courses.active!.run.recordStage(stageLog(60), history(4, 5));
      await h.route.showCourseResult(h.goOn());
      const show = family === 'beatoraja' ? h.deps.showBeatorajaResult : h.deps.showResult;
      expect(show.mock.calls[0]![1].earlyLate).toMatchObject({
        PERFECT: { early: 7, late: 6 },
        GREAT: { early: 6, late: 7 },
        POOR: none,
      });
    },
  );

  test('a beatoraja theme compares the course run with the course’s record from before it', async () => {
    const PREVIOUS = { lamp: 'EASY' as const, exScore: 30, maxCombo: 12, missCount: 8 };
    const STORED = { lamp: 'HARD' as const, exScore: 40, maxCombo: 20, missCount: 0 };
    const h = harness({ family: 'beatoraja' });
    h.deps.records.peekCourseRecord.mockReturnValue(STORED);
    const finish = async (autoPlay = false) => {
      await startFirstStage(h, grade(), autoPlay);
      const play = autoPlay ? { mode: 'auto' as const } : {};
      h.courses.active!.run.recordStage(stageLog(70, play));
      h.courses.active!.run.recordStage(stageLog(60, play));
      await h.route.showCourseResult(h.goOn());
      return h.deps.showBeatorajaResult.mock.calls.at(-1)![2];
    };
    h.deps.records.recordCourseResult.mockReturnValueOnce({ previous: PREVIOUS });
    expect((await finish()).previousBest).toBe(PREVIOUS);
    // The course's first run.
    h.deps.records.recordCourseResult.mockReturnValueOnce({ previous: undefined });
    expect(await finish()).not.toHaveProperty('previousBest');
    expect(h.deps.records.peekCourseRecord).not.toHaveBeenCalled();
    // An AUTO run keeps no record, and is compared with the stored one.
    expect((await finish(true)).previousBest).toBe(STORED);
    expect(h.deps.records.peekCourseRecord).toHaveBeenCalledExactlyOnceWith(grade(), 'lr2');
  });

  test("a course result on a beatoraja skin is compared with the target of the run's options over the whole course", async () => {
    const h = harness({ family: 'beatoraja' });
    const finish = async (scoreTarget?: PlayOptions['scoreTarget']) => {
      await startFirstStage(h);
      const { run } = h.courses.active!;
      const playOptions = scoreTarget !== undefined ? { ...DEFAULT_PLAY_OPTIONS, scoreTarget } : undefined;
      for (const gauge of [70, 60]) {
        run.recordStage(stageLog(gauge), {
          gaugeHistory: [],
          scoreHistory: [],
          ...(playOptions ? { playOptions } : {}),
        });
      }
      await h.route.showCourseResult(h.goOn());
      const [, data] = h.deps.showBeatorajaResult.mock.calls.at(-1)!;
      return { target: data.target, notes: data.score.total };
    };
    const { target, notes } = await finish('MAX');
    expect(target?.exScore).toBe(notes * 2);
    expect((await finish()).target).toBeUndefined();
  });

  test('a course result on a beatoraja skin reads the chart of the stage last played, as its scroll modifier left it', async () => {
    const h = harness({ family: 'beatoraja' });
    await startFirstStage(h);
    const active = h.courses.active!;
    active.run.recordStage(stageLog(70));
    active.run.recordStage(stageLog(60), { gaugeHistory: [], scoreHistory: [], scrollModifier: 'REMOVE' });
    active.lastStageChart = createEmptyJSON('bms');
    await h.route.showCourseResult(h.goOn());
    const [, data, options] = h.deps.showBeatorajaResult.mock.calls[0]!;
    expect(options.playChart).toBe(active.lastStageChart);
    expect(data.scrollModifier).toBe('REMOVE');
  });

  test('a course result names the song of the stage last played on a beatoraja skin, and the stages reached elsewhere', async () => {
    const shown = async (family: 'beatoraja' | 'built-in', gauges: readonly number[]) => {
      const h = harness({ family });
      await startFirstStage(h, grade(['a', 'b', 'c']));
      for (const gauge of gauges) h.courses.active!.run.recordStage(stageLog(gauge));
      await h.route.showCourseResult(h.goOn());
      return (family === 'beatoraja' ? h.deps.showBeatorajaResult : h.deps.showResult).mock.calls[0]![1].chart;
    };
    expect(await shown('beatoraja', [70, 60, 50])).toMatchObject({ title: 'Dan', subtitle: 'c [ANOTHER]' });
    // Failed on the second stage.
    expect(await shown('beatoraja', [70, 0])).toMatchObject({ title: 'Dan', subtitle: 'b [ANOTHER]' });
    expect((await shown('built-in', [70, 0])).subtitle).toMatch(/^2 \/ 3 STAGES/);
  });

  test('a beatoraja theme with no result skin to show leaves the course result to the LR2 or built-in screen', async () => {
    const h = harness({ family: 'beatoraja', beatorajaMounts: false });
    await startFirstStage(h);
    h.courses.active!.run.recordStage(stageLog(0));
    await h.route.showCourseResult(h.goOn());
    expect(h.deps.showBeatorajaResult).toHaveBeenCalledOnce();
    expect(h.deps.unlockReplayOptions).not.toHaveBeenCalled();
    expect(h.deps.showResult.mock.calls[0]![1]).toMatchObject({ run: 'course', cleared: false });
  });
});

test('a practice course shows its summed result without recording, ranking or auto-saving', async () => {
  const h = harness();
  await startFirstStage(h);
  const active = h.courses.active!;
  active.run.recordStage(stageLog(70));
  active.run.recordStage(undefined, {
    gaugeHistory: [],
    scoreHistory: [],
    playSeconds: 10,
    practice: true,
    stageOutcome: stageLog(60).results!.native!,
  });
  await h.route.showCourseResult(h.goOn());
  expect(h.deps.showResult.mock.calls[0]?.[1]).toMatchObject({ practice: true, run: 'course', cleared: true });
  expect(h.deps.showResult.mock.calls[0]?.[2].courseLog).toBeUndefined();
  expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
  expect(h.deps.replayAutoSave.saveCourse).not.toHaveBeenCalled();
  expect(h.deps.scoreboard.maybeSubmitCourse).not.toHaveBeenCalled();
});

describe('CourseRoute kept draws', () => {
  test.each([undefined, true])('keeps a draw only when the decide screen shows (AUTO %s)', async (autoPlay) => {
    const h = harness();
    const random = grade(['a'], { random: {} as LibraryCourse['random'] });
    const drawn = grade(['b']);
    const kept = {
      ...drawn,
      id: 'kept-draw',
      definition: { ...drawn.definition, name: 'Dan 20261024_123456', release: false },
    };
    const remember = vi.fn();
    h.deps.library.prepareDrawnCourse.mockReturnValueOnce({ course: kept, remember });
    vi.mocked(drawBrowserRandomCourse).mockReturnValueOnce({ ok: true, course: drawn });
    await h.route.startCourse(h.router.begin(), random, { autoPlay });
    expect(h.courses.active?.course).toBe(kept);
    expect(h.courses.autoPlay).toBe(autoPlay);
    expect(remember).not.toHaveBeenCalled();
    const continuation = h.deps.showDecide.mock.calls[0]![3];
    continuation.shown!();
    expect(remember).toHaveBeenCalledOnce();
    h.courses.finishRun();
    expect(h.courses.takeReturnNavigation()).toMatchObject({ folderPath: ['courses'], focusKey: 'course:kept-draw' });
  });

  test('does not keep a stale draw after the run was interrupted', async () => {
    const h = harness();
    vi.mocked(drawBrowserRandomCourse).mockReturnValueOnce({ ok: true, course: grade(['b']) });
    await h.route.startCourse(h.router.begin(), grade(['a'], { random: {} as LibraryCourse['random'] }));
    const prepared = h.deps.library.prepareDrawnCourse.mock.results[0]!.value;
    h.courses.endRun();
    h.deps.showDecide.mock.calls[0]![3].shown!();
    expect(prepared.remember).not.toHaveBeenCalled();
  });
});

/**
 * A course replay of the GRADE course `grade(ids)`, its stages played with `stages` (the rest never reached), with the
 * course result it recorded: the last stage's gauge, cleared when every stage was reached.
 */
function gradeReplay(stages: BeMusicReplay[], ids: string[] = ['a', 'b', 'c']): BeMusicCourseReplay {
  const last = stages.at(-1)!.results!.native!;
  const cleared = stages.length === ids.length && last.gauge.cleared;
  const native = {
    ...last,
    noteCount: 10 * ids.length,
    missCount: 0,
    djLevel: 'AAA',
    gauge: { ...last.gauge, cleared },
    stagesPlayed: stages.length,
    lamp: cleared ? 'NORMAL' : 'FAILED',
    stages: stages.map((stage) => stage.results!.native!),
  } as ReplayCourseResult;
  return {
    format: 'be-music-course-replay',
    version: 1,
    course: { name: 'Dan', kind: 'grade', constraints: ['grade'], trophies: [] },
    stages: ids.map((_, index) =>
      stages[index] !== undefined
        ? { played: true, replay: stages[index]! }
        : { played: false, md5: String(index + 1).repeat(32), facts: {} as never },
    ),
    results: { native },
  };
}

/** The live result of a stage played back from its replay: a replay played back records none. */
const PLAYED_BACK = { gaugeHistory: [], scoreHistory: [], playSeconds: 30, fromReplay: true } as unknown as PlayResult;

describe('CourseRoute: a course replay', () => {
  test('plays each recorded stage with its own replay, in order, through the decide screen', async () => {
    const h = harness();
    const first = stageLog(70);
    const second = stageLog(60);
    const log = gradeReplay([first, second], ['a', 'b']);
    await h.route.startCourseReplay(h.router.begin(), grade(), log);
    expect(h.courses.active?.replay?.log).toBe(log);
    expect(h.deps.showDecide.mock.calls[0]![1]).toMatchObject({ id: 'a', title: 'Dan' });
    expect(h.decided()).toMatchObject({ replay: true, course: { title: 'Dan', stageIndex: 0 } });
    await h.decided().start(h.goOn());
    expect(h.deps.playChart).toHaveBeenLastCalledWith(
      CURRENT,
      expect.objectContaining({ id: 'a' }),
      expect.objectContaining({ replay: first, autoPlay: false, courseStage: expect.objectContaining({ index: 0 }) }),
    );
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Dan: stage 1 / 2 (replay)');
    recordCourseStage(h.courses.active!, PLAYED_BACK);
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    expect(h.deps.playChart.mock.calls[1]![2]).toMatchObject({ replay: second, courseStage: { index: 1 } });
  });

  test('stops where the recorded run failed, and shows its course result without keeping anything', async () => {
    const h = harness();
    const log = gradeReplay([stageLog(70), stageLog(0)]);
    await h.route.startCourseReplay(h.router.begin(), grade(['a', 'b', 'c']), log);
    await h.decided().start(h.goOn());
    recordCourseStage(h.courses.active!, PLAYED_BACK);
    h.route.continueCourse(h.goOn());
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    recordCourseStage(h.courses.active!, PLAYED_BACK);
    // The failed stage ends the run: the course result, not the third stage.
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalled());
    expect(h.deps.playChart).toHaveBeenCalledTimes(2);
    const [, data, mode] = h.deps.showResult.mock.calls[0]!;
    expect(data).toMatchObject({ run: 'course', cleared: false, fromReplay: true });
    expect(mode.courseLog?.log).toBe(log);
    expect(mode.courseLog?.native.stagesPlayed).toBe(2);
    // A replay keeps no course record, saves no replay and ranks nothing.
    expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
    expect(h.deps.replayAutoSave.saveCourse).not.toHaveBeenCalled();
    expect(h.deps.scoreboard.maybeSubmitCourse).not.toHaveBeenCalled();
  });

  test('on a beatoraja theme the run played back is compared with the course’s stored record', async () => {
    const h = harness({ family: 'beatoraja' });
    const stored = { lamp: 'HARD' as const, exScore: 40 };
    h.deps.records.peekCourseRecord.mockReturnValue(stored);
    await h.route.startCourseReplay(h.router.begin(), grade(['a']), gradeReplay([stageLog(70)], ['a']));
    await h.decided().start(h.goOn());
    recordCourseStage(h.courses.active!, PLAYED_BACK);
    await h.route.showCourseResult(h.goOn());
    expect(h.deps.showBeatorajaResult.mock.calls[0]![2].previousBest).toBe(stored);
    expect(h.deps.records.recordCourseResult).not.toHaveBeenCalled();
  });

  test('a stage the recorded run gave up and ended on ends the playback there, as given up', async () => {
    const h = harness();
    const log = gradeReplay([stageLog(70), stageLog(50, { aborted: true })]);
    await h.route.startCourseReplay(h.router.begin(), grade(['a', 'b', 'c']), log);
    await h.decided().start(h.goOn());
    recordCourseStage(h.courses.active!, PLAYED_BACK);
    h.route.continueCourse(h.goOn());
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    recordCourseStage(h.courses.active!, PLAYED_BACK);
    // The recorded run has no third stage, so the playback goes to the course result, whatever LR2's gauge would do.
    expect(h.route.continueCourse(h.goOn())).toBe(true);
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalled());
    expect(h.deps.playChart).toHaveBeenCalledTimes(2);
    expect(h.deps.showResult.mock.calls[0]![1]).toMatchObject({ cleared: false, lamp: 'FAILED', fromReplay: true });
  });

  test('a course replay with no stage played starts nothing', async () => {
    const h = harness();
    const log = gradeReplay([stageLog(70)]);
    log.stages[0] = { played: false, md5: '1'.repeat(32), facts: {} as never };
    await h.route.startCourseReplay(h.router.begin(), grade(['a', 'b', 'c']), log);
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    expect(h.courses.active).toBeUndefined();
  });
});

describe('CourseRoute: saving a RANDOM MIX once it is over', () => {
  test('a run played through offers, back on the select screen, to save its kept draw under the time it ended', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 2 }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    const kept = h.maker.keepRandomMix.mock.calls[0]![0];
    // Nothing is offered before the run is over.
    await h.route.offerRandomMixSave();
    expect(h.deps.promptRandomMixSave).not.toHaveBeenCalled();
    await h.decided().start(h.goOn());
    h.courses.active!.run.recordStage(stageLog(70, { course: { kind: 'expert' } }));
    h.route.continueCourse(h.goOn());
    await vi.waitFor(() => expect(h.deps.playChart).toHaveBeenCalledTimes(2));
    h.courses.active!.run.recordStage(stageLog(70, { course: { kind: 'expert' } }));
    h.route.continueCourse(h.goOn());
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalledTimes(1));
    // The dialog waits for the select screen: the course result is shown first.
    expect(h.deps.promptRandomMixSave).not.toHaveBeenCalled();
    h.deps.promptRandomMixSave.mockResolvedValue('My mix');
    await h.route.offerRandomMixSave();
    const [request] = h.deps.promptRandomMixSave.mock.calls[0]!;
    expect(request.endedAt).toBe(ENDED_AT);
    // Every stage drawn, in the order drawn.
    expect(request.course.stages.map((stage) => stage.title).sort()).toEqual(['a', 'b']);
    expect(request.course.stages.map((stage) => stage.title)).toEqual(kept.stages.map((stage) => stage.title));
    expect(request.setup).toMatchObject({
      kind: 'expert',
      conditions: { ...MIX5, count: 2 },
      settings: h.maker.randomMixSettings,
      defaultConnection: 'fade',
    });
    expect(h.maker.saveRandomMix).toHaveBeenCalledWith(kept, 'My mix');
    expect(h.deps.setStatus).toHaveBeenLastCalledWith('Saved the course "My mix"');
    // It is offered once.
    await h.route.offerRandomMixSave();
    expect(h.deps.promptRandomMixSave).toHaveBeenCalledTimes(1);
  });

  test('a run given up offers every stage drawn; not saving keeps nothing', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 2 }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    await h.decided().start(h.goOn());
    h.courses.giveUp(h.courses.active!, stageLog(40, { aborted: true, course: { kind: 'expert' } }));
    await h.route.showCourseResult(h.goOn());
    await h.route.offerRandomMixSave();
    const [request] = h.deps.promptRandomMixSave.mock.calls[0]!;
    expect(request.course.stages).toHaveLength(2);
    expect(h.maker.saveRandomMix).not.toHaveBeenCalled();
  });

  test('backing out of the decide screen offers nothing', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 2 }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    h.decided().cancel!();
    await h.route.offerRandomMixSave();
    expect(h.deps.promptRandomMixSave).not.toHaveBeenCalled();
  });

  test('an endless run saves the stages it played as a new course, its count shown as endless', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 'infinity' }));
    await h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    await h.decided().start(h.goOn());
    h.courses.active!.run.recordStage(stageLog(0, { course: { kind: 'expert' } }));
    h.route.continueCourse(h.goOn());
    await vi.waitFor(() => expect(h.deps.showResult).toHaveBeenCalled());
    h.deps.promptRandomMixSave.mockResolvedValue('');
    await h.route.offerRandomMixSave();
    const [request] = h.deps.promptRandomMixSave.mock.calls[0]!;
    expect(request.setup.conditions.count).toBe('infinity');
    // The stage drawn ahead is not part of the run.
    expect(request.course.stages).toHaveLength(1);
    const [course, name] = h.maker.saveRandomMix.mock.calls[0]!;
    expect(course.stages).toHaveLength(1);
    // A blank name saves under the offered one.
    expect(name).toBe('2026-11-09 21:34');
  });

  test('a NONSTOP mix is offered once its own run reaches its result', async () => {
    const h = harness();
    hashAll(h);
    h.deps.promptRandomMix.mockResolvedValue(choice({ ...MIX5, count: 'infinity' }));
    await h.route.startCourse(h.router.begin(), randomMixBar('nonstop'));
    const [, entry] = h.deps.startNonstopCourse.mock.calls[0]!;
    // Another NONSTOP course's result is not the mix's.
    h.route.noteNonstopResult({ ...entry });
    await h.route.offerRandomMixSave();
    expect(h.deps.promptRandomMixSave).not.toHaveBeenCalled();
    h.route.noteNonstopResult(entry);
    h.deps.promptRandomMixSave.mockResolvedValue('Nonstop mix');
    await h.route.offerRandomMixSave();
    const [request] = h.deps.promptRandomMixSave.mock.calls[0]!;
    // An endless count asked of a NONSTOP mix drew five stages, which the dialog shows.
    expect(request.setup).toMatchObject({ kind: 'nonstop', conditions: { count: 5 } });
    expect(h.maker.saveRandomMix).toHaveBeenCalledWith(entry.definition, 'Nonstop mix');
  });
});

describe('CourseRoute: what the player starts while a course still loads', () => {
  test('a course whose stages load after another chart was started does not take the stage from it', async () => {
    const h = harness();
    const onRegistry = grade(['a'], {
      playable: false,
      stages: [{ title: 'a' }],
      registryReleases: ['https://registry.test/m.json'],
    });
    let deliver!: (course: LibraryCourse) => void;
    h.deps.library.loadCourseReleases.mockReturnValueOnce(new Promise((resolve) => (deliver = resolve)));
    const starting = h.route.startCourse(h.router.begin(), onRegistry);
    await vi.waitFor(() => expect(h.deps.library.loadCourseReleases).toHaveBeenCalled());
    // The select screen takes another pick while the stages download.
    h.router.begin();
    deliver(grade());
    await starting;
    expect(h.courses.active).toBeUndefined();
    expect(h.deps.showDecide).not.toHaveBeenCalled();
    expect(h.deps.showCourseLoadFailure).not.toHaveBeenCalled();
  });

  test('conditions confirmed for a RANDOM MIX after a drop draw nothing', async () => {
    const h = harness();
    let answer!: (result: ReturnType<typeof choice>) => void;
    h.deps.promptRandomMix.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const starting = h.route.startCourse(h.router.begin(), randomMixBar('expert'));
    await vi.waitFor(() => expect(h.deps.promptRandomMix).toHaveBeenCalled());
    h.router.begin();
    answer(choice({ ...MIX5, count: 2 }));
    await starting;
    expect(h.maker.keepRandomMix).not.toHaveBeenCalled();
    expect(h.courses.active).toBeUndefined();
    expect(h.deps.showSelect).not.toHaveBeenCalled();
  });
});
