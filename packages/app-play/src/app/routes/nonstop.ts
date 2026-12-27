// The NONSTOP route: a NONSTOP course stitched into one chart and played in one go, as LR2 plays one (with its decide
// screen when the course bar starts it, without one on a quick retry), and its course result built from the stitched
// play. The AUTO the course was started with is the course run service's (`services/courses.ts`), kept through every
// restitch (F5 during the play, R on the result).

import { resolveChartSource, type ChartFileHashes } from '@be-music/player-browser/collection';
import { logger } from '@be-music/player-browser';
import type { ResolvedPlayChart } from '@be-music/player-engine';
import { buildNonstopCourseReplay } from '@be-music/player-engine/course';
import type { BestRecord } from '@be-music/player-engine/records';
import type { BeMusicCourseReplay, BeMusicReplay, ReplayRecorderInfo } from '@be-music/player-engine/replay';
import {
  resolveCourseView,
  type CourseView,
  type LibraryChart,
  type LibraryCourse,
  type PlayResult,
} from '@be-music/player-scene-model';
import { describeNonstopPrepareFailure, resolveCourseBestRecordUpdate } from '../../course-flow.ts';
import { buildCourseResultData, courseBestRecordKey } from '../../course-result.ts';
import { pickActiveFamilyForScene } from '../../family-dispatch.ts';
import type { ScoreboardPanel } from '../../scoreboard-ui.ts';
import { prepareNonstopPlay, type PreparedNonstopPlay } from '../../nonstop-course.ts';
import { playerText } from '../../player-copy.ts';
import type { CourseRunService } from '../../services/courses.ts';
import type { LibraryService } from '../../services/library.ts';
import type { ReleaseLoadFailure } from '../../services/release-load-failure.ts';
import type { ReplayAutoSave } from '../../services/replays.ts';
import type { RecordsService } from '../../services/records.ts';
import type { ResultReplaySlots } from '../../services/replay-slot-service.ts';
import type { DecideContinuation } from './decide.ts';
import type { ResultRoute } from './result.ts';
import type { TestHookRecorder } from '../../test-hook.ts';
import type { PlayerGUIState, PlayerNavigation, PlayerRouter } from '../../types.ts';
import type { FamilyKits } from '../family-kits.ts';

const gameplay = logger('gameplay');

/** A NONSTOP course being played as its stitched chart. */
export interface NonstopPlay {
  course: LibraryCourse;
  prepared: PreparedNonstopPlay;
  /** Set when the run plays a NONSTOP course replay back: its stitched replay plays, and its course result shows. */
  replay?: BeMusicCourseReplay;
}

export interface NonstopRouteDeps {
  /** The course run in progress: the AUTO the course was started with. */
  readonly courses: Pick<CourseRunService, 'autoPlay'>;
  /** The library: the stages' sources, and the composite source the stitched chart loads from. */
  readonly library: Pick<LibraryService, 'collection' | 'needsRegistryChart' | 'loadRegistryChart'>;
  /** The stages' chart hashes, which their cut-out replays record, and the course's best record. */
  readonly records: Pick<
    RecordsService,
    'resolveChartHashes' | 'recordCourseResult' | 'peekCourseRecord' | 'countPlay'
  >;
  /** Options dialog → Course → NONSTOP placement. */
  readonly guiState: Pick<PlayerGUIState, 'nonstopPlacement'>;
  /** The course replay's auto-save, by the setting latched at the play's start. */
  readonly replayAutoSave: Pick<ReplayAutoSave, 'saveCourse'>;
  /** Ranks the NONSTOP run as one course run. */
  readonly scoreboard: Pick<ScoreboardPanel, 'maybeSubmitCourse'>;
  /** The family the result is drawn by. */
  readonly familyKits: Pick<FamilyKits, 'familyDispatchState'>;
  /** This app as the recorder of its replays (`recorder` in the course replay). */
  readonly replayRecorder: Omit<ReplayRecorderInfo, 'engine'>;
  /** `window.__beMusicTest`, when installed: the replay the run recorded. */
  readonly testHook: Pick<TestHookRecorder, 'recordReplay'> | undefined;
  readonly setStatus: (text: string) => void;
  /** Tells why a Registry chart did not load; Try again is offered with `retry`, for a failure that may pass. */
  readonly showChartLoadFailure: (failure: ReleaseLoadFailure, retry?: () => void) => void;
  /** The scene router: the navigation of a start begun again (Try again, and R on the result). */
  readonly router: Pick<PlayerRouter, 'begin'>;
  readonly showSelect: (navigation: PlayerNavigation) => Promise<void>;
  /** Shows the decide screen for the stitched song, which leads to `then.start` instead of playing it. */
  readonly showDecide: (
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    overrides: { autoPlay?: boolean },
    then: DecideContinuation & { readonly course: CourseView },
  ) => Promise<void>;
  /** Plays the stitched chart, with the course's AUTO when it was started with one, or a run's recorded replay. */
  readonly playChart: (
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    overrides: { nonstop: NonstopPlay; autoPlay?: boolean; replay?: BeMusicReplay },
  ) => Promise<void>;
  /**
   * Shows the result on the LR2 or built-in result screen: the run's (`mode.nonstop`), or the play's own when the
   * stitched play left no course log.
   */
  readonly showResult: (
    navigation: PlayerNavigation,
    data: PlayResult,
    mode?: {
      nonstop: { info: CourseView; retry: (navigation: PlayerNavigation) => void };
      replaySlots?: ResultReplaySlots;
      playChart?: ResolvedPlayChart['chart'];
    },
  ) => Promise<void>;
  /** The run's replay slots (`ResultRoute.courseReplaySlots`). */
  readonly courseReplaySlots: ResultRoute['courseReplaySlots'];
  /** Shows the run's result on the beatoraja theme's result skin; `false` when the theme has none or it failed to load. */
  readonly showBeatorajaResult: (
    navigation: PlayerNavigation,
    data: PlayResult,
    options: {
      run: 'nonstop';
      course: { info: CourseView };
      nonstopRetry: (navigation: PlayerNavigation) => void;
      playChart?: ResolvedPlayChart['chart'];
      replaySlots?: ResultReplaySlots;
      /** The course's best record from before the run. */
      previousBest?: BestRecord;
    },
  ) => Promise<boolean>;
  /** Re-enables the options a play latched, once its result shows. */
  readonly unlockReplayOptions: () => void;
  /** Told when a NONSTOP run played live (not a replay played back) reaches its result: a RANDOM MIX is over then. */
  readonly onRunResult?: (course: LibraryCourse) => void;
}

/** A NONSTOP course from its start (or a restitch) to its result. */
export class NonstopRoute {
  private readonly courses: NonstopRouteDeps['courses'];
  private readonly library: NonstopRouteDeps['library'];
  private readonly records: NonstopRouteDeps['records'];
  private readonly guiState: NonstopRouteDeps['guiState'];
  private readonly replayAutoSave: NonstopRouteDeps['replayAutoSave'];
  private readonly scoreboard: NonstopRouteDeps['scoreboard'];
  private readonly familyKits: NonstopRouteDeps['familyKits'];
  private readonly replayRecorder: NonstopRouteDeps['replayRecorder'];
  private readonly testHook: NonstopRouteDeps['testHook'];
  private readonly router: NonstopRouteDeps['router'];
  private readonly setStatus: NonstopRouteDeps['setStatus'];
  private readonly showChartLoadFailure: NonstopRouteDeps['showChartLoadFailure'];
  private readonly showSelect: NonstopRouteDeps['showSelect'];
  private readonly showDecide: NonstopRouteDeps['showDecide'];
  private readonly playChart: NonstopRouteDeps['playChart'];
  private readonly showResult: NonstopRouteDeps['showResult'];
  private readonly courseReplaySlots: NonstopRouteDeps['courseReplaySlots'];
  private readonly showBeatorajaResult: NonstopRouteDeps['showBeatorajaResult'];
  private readonly unlockReplayOptions: NonstopRouteDeps['unlockReplayOptions'];
  private readonly onRunResult: NonstopRouteDeps['onRunResult'];

  public constructor(deps: NonstopRouteDeps) {
    this.courses = deps.courses;
    this.library = deps.library;
    this.records = deps.records;
    this.guiState = deps.guiState;
    this.replayAutoSave = deps.replayAutoSave;
    this.scoreboard = deps.scoreboard;
    this.familyKits = deps.familyKits;
    this.replayRecorder = deps.replayRecorder;
    this.testHook = deps.testHook;
    this.router = deps.router;
    this.setStatus = deps.setStatus;
    this.showChartLoadFailure = deps.showChartLoadFailure;
    this.showSelect = deps.showSelect;
    this.showDecide = deps.showDecide;
    this.playChart = deps.playChart;
    this.showResult = deps.showResult;
    this.courseReplaySlots = deps.courseReplaySlots;
    this.showBeatorajaResult = deps.showBeatorajaResult;
    this.unlockReplayOptions = deps.unlockReplayOptions;
    this.onRunResult = deps.onRunResult;
  }

  /**
   * Starts a NONSTOP course: its stages are stitched into one chart (`prepareNonstopPlay`, on the shared NONSTOP
   * pipeline) played from their own files, as LR2 plays a NONSTOP course in one go. Quick retry stitches and plays it
   * again.
   *
   * With `replay`, a NONSTOP course replay plays back as LR2 replays a NONSTOP run, as one chart: the course is stitched
   * as the run recorded it (its placement, stitching rules and each stage's draws) and its stitched replay plays.
   *
   * `navigation` is the start's: what the player starts while the stages load leaves this course unstarted.
   */
  public async startNonstopCourse(
    navigation: PlayerNavigation,
    course: LibraryCourse,
    options: { decide?: boolean; replay?: BeMusicCourseReplay } = {},
  ): Promise<void> {
    const run = options.replay?.nonstop;
    if (options.replay !== undefined && run === undefined) {
      this.setStatus(`${course.definition.name}: the course replay has no NONSTOP run to play`);
      return;
    }
    const hashes = new Map<string, ChartFileHashes>();
    for (const stage of course.stages) {
      if (stage.chart === undefined) continue;
      if (this.library.needsRegistryChart(stage.chart)) {
        const failure = await this.library.loadRegistryChart(stage.chart);
        if (failure === 'cancelled' || !navigation.current) return;
        if (failure !== undefined) {
          this.showChartLoadFailure(failure, () => void this.startNonstopCourse(this.router.begin(), course, options));
          return;
        }
      }
      const found = await this.records.resolveChartHashes(stage.chart);
      if (found !== undefined) hashes.set(stage.chart.id, found);
    }
    let prepared: Awaited<ReturnType<typeof prepareNonstopPlay>>;
    try {
      prepared = await prepareNonstopPlay(course, {
        sourceOf: (chartEntry) => resolveChartSource(this.library.collection, chartEntry),
        hashesOf: (chartEntry) => hashes.get(chartEntry.id),
        ...(run !== undefined
          ? {
              placement: run.placement,
              stitch: run.stitch ?? 1,
              stageDraws: run.stages.map((stage) => stage.randomDraws),
            }
          : { placement: this.guiState.nonstopPlacement }),
      });
    } catch (error) {
      if (!navigation.current) return;
      // Nothing above this reports an error: the course bar would do nothing.
      gameplay.warn('NONSTOP course stitching failed', error);
      const message = error instanceof Error ? error.message : String(error);
      this.setStatus(playerText().course.nonstopStitch(course.definition.name, message, ''));
      return;
    }
    if (!navigation.current) return;
    if (!prepared.ok) {
      this.setStatus(describeNonstopPrepareFailure(course.definition.name, prepared));
      return;
    }
    // The stitched chart loads its assets from a composite source; keep one at a time.
    this.library.collection = {
      ...this.library.collection,
      sources: [
        ...this.library.collection.sources.filter((source) => !source.id.startsWith('nonstop:')),
        prepared.prepared.source,
      ],
    };
    const play = (started: PlayerNavigation) =>
      run !== undefined
        ? this.playChart(started, prepared.prepared.chart, {
            nonstop: { course, prepared: prepared.prepared, replay: options.replay! },
            replay: run.replay,
            autoPlay: run.replay.play.mode === 'auto',
          })
        : this.playChart(started, prepared.prepared.chart, {
            nonstop: { course, prepared: prepared.prepared },
            ...(this.courses.autoPlay !== undefined ? { autoPlay: this.courses.autoPlay } : {}),
          });
    // The decide screen names the course (the stitched song's title); a quick retry skips it, as LR2's does.
    if (options.decide === true) {
      await this.showDecide(
        navigation,
        prepared.prepared.chart,
        {},
        { start: play, course: resolveCourseView(course, 0), ...(run !== undefined ? { replay: true } : {}) },
      );
      return;
    }
    await play(navigation);
  }

  /**
   * The course result of a NONSTOP run: its course log built from the stitched play, kept and shown as one run, on a
   * beatoraja theme's result skin when the result family is beatoraja, else on the LR2 or built-in result; `resolved`
   * is the stitched chart as played, for the skin's graphs.
   */
  public async showNonstopCourseResult(
    navigation: PlayerNavigation,
    nonstop: NonstopPlay,
    replay: BeMusicReplay | undefined,
    fallback?: PlayResult,
    resolved?: ResolvedPlayChart,
  ): Promise<void> {
    this.testHook?.recordReplay(replay);
    const playChart = resolved !== undefined ? { playChart: resolved.chart } : {};
    if (nonstop.replay !== undefined && fallback?.practice !== true) {
      await this.showNonstopReplayResult(navigation, nonstop, nonstop.replay, fallback, resolved);
      return;
    }
    this.onRunResult?.(nonstop.course);
    if (fallback?.practice) {
      const info = resolveCourseView(nonstop.course);
      const retry = (again: PlayerNavigation): void => void this.startNonstopCourse(again, nonstop.course);
      const result: PlayResult = { ...fallback, run: 'nonstop', course: info };
      if (pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'result') === 'beatoraja') {
        const mounted = await this.showBeatorajaResult(navigation, result, {
          run: 'nonstop',
          course: { info },
          nonstopRetry: retry,
          ...playChart,
          ...this.storedRecord(nonstop, result),
        });
        if (mounted) {
          this.unlockReplayOptions();
          return;
        }
      }
      await this.showResult(navigation, result, { nonstop: { info, retry }, ...playChart });
      return;
    }
    if (replay === undefined) {
      await (fallback !== undefined ? this.showResult(navigation, fallback) : this.showSelect(navigation));
      return;
    }
    const courseLog = buildNonstopCourseReplay(nonstop.course.definition, nonstop.prepared.stitched, replay, {
      createdAt: new Date().toISOString(),
      recorder: this.replayRecorder,
    });
    const native = courseLog.results?.native;
    if (native === undefined) {
      await (fallback !== undefined ? this.showResult(navigation, fallback) : this.showSelect(navigation));
      return;
    }
    const update = resolveCourseBestRecordUpdate(
      courseLog,
      native,
      courseBestRecordKey(nonstop.course, nonstop.prepared.stitched.placement),
    );
    const kept = this.records.recordCourseResult(update);
    if (fallback !== undefined) this.records.countPlay({ ...fallback, replay, cleared: native.lamp !== 'FAILED' });
    // Saved into the course's replay slots only when the run kept a record, as beatoraja's `CourseResult` does.
    const replaySlots = this.courseReplaySlots(
      courseLog,
      native,
      update !== undefined && kept !== undefined ? { play: update.play, previous: kept.previous } : undefined,
    );
    this.replayAutoSave.saveCourse(courseLog);
    // Ranked as one course run: the Scoreboard stitches the stage charts again to check the stitched play.
    this.scoreboard.maybeSubmitCourse(
      courseLog,
      nonstop.course.stages.flatMap((stage) => (stage.chart !== undefined ? [stage.chart] : [])),
    );
    // As LR2 shows a NONSTOP run: on the result skin with the clear / fail jingles (no course-result step), and R
    // stitches and plays the course again.
    const result = buildCourseResultData(nonstop.course, native, courseLog, fallback);
    const info = resolveCourseView(nonstop.course);
    const retry = (again: PlayerNavigation): void => void this.startNonstopCourse(again, nonstop.course);
    if (pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'result') === 'beatoraja') {
      const mounted = await this.showBeatorajaResult(navigation, result, {
        run: 'nonstop',
        course: { info },
        nonstopRetry: retry,
        ...playChart,
        replaySlots,
        // The record the run was merged into, as it was before; the stored one when the run kept none (an AUTO run).
        ...(kept === undefined
          ? this.storedRecord(nonstop, result)
          : kept.previous !== undefined
            ? { previousBest: kept.previous }
            : {}),
      });
      if (mounted) {
        this.unlockReplayOptions();
        return;
      }
    }
    await this.showResult(navigation, result, { nonstop: { info, retry }, replaySlots, ...playChart });
  }

  /**
   * The course result of a NONSTOP course replay played back: the run it recorded, shown as the live run's is, with
   * its replay flag on. Nothing is kept: no course record, no saved replay, no Scoreboard run. R plays it again.
   */
  private async showNonstopReplayResult(
    navigation: PlayerNavigation,
    nonstop: NonstopPlay,
    courseLog: BeMusicCourseReplay,
    fallback?: PlayResult,
    resolved?: ResolvedPlayChart,
  ): Promise<void> {
    const playChart = resolved !== undefined ? { playChart: resolved.chart } : {};
    const native = courseLog.results?.native;
    if (native === undefined) {
      await (fallback !== undefined ? this.showResult(navigation, fallback) : this.showSelect(navigation));
      return;
    }
    const result: PlayResult = {
      ...buildCourseResultData(nonstop.course, native, courseLog, fallback),
      fromReplay: true,
    };
    const info = resolveCourseView(nonstop.course);
    const retry = (again: PlayerNavigation): void =>
      void this.startNonstopCourse(again, nonstop.course, { replay: courseLog });
    if (pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'result') === 'beatoraja') {
      const mounted = await this.showBeatorajaResult(navigation, result, {
        run: 'nonstop',
        course: { info },
        nonstopRetry: retry,
        ...playChart,
        ...this.storedRecord(nonstop, result),
      });
      if (mounted) {
        this.unlockReplayOptions();
        return;
      }
    }
    await this.showResult(navigation, result, { nonstop: { info, retry }, ...playChart });
  }

  /** The course's stored record, which a run that kept none (a replay, a practice run) is compared with. */
  private storedRecord(nonstop: NonstopPlay, result: PlayResult): { previousBest?: BestRecord } {
    const { placement } = nonstop.prepared.stitched;
    const previousBest = this.records.peekCourseRecord(nonstop.course, result.judgeRuleset, placement);
    return previousBest !== undefined ? { previousBest } : {};
  }
}
