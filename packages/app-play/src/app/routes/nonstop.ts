// The NONSTOP route: a NONSTOP course stitched into one chart and played in one go, as LR2 plays one (with its decide
// screen when the course bar starts it, without one on a quick retry), and its course result built from the stitched
// play. The AUTO the course was started with is the course run service's (`services/courses.ts`), kept through every
// restitch (F5 during the play, R on the result).

import { resolveChartSource, type ChartFileHashes } from '@be-music/player-browser/collection';
import { logger } from '@be-music/player-browser';
import type { ResolvedPlayChart } from '@be-music/player-engine';
import { buildNonstopCourseReplay } from '@be-music/player-engine/course';
import {
  type BeMusicReplay,
  type ReplayRecorderInfo,
  type NonstopCourseReplay,
  resolveCourseReplayNativeResult,
} from '@be-music/player-engine/replay';
import {
  playResultFromNonstopRun,
  resolveCourseView,
  type CourseView,
  type LibraryChart,
  type LibraryCourse,
  type PlayResult,
} from '@be-music/player-scene-model';
import { describeNonstopPrepareFailure } from '../../course-flow.ts';
import { buildCourseResultData } from '../../course-result.ts';
import { prepareNonstopPlay, type PreparedNonstopPlay } from '../../nonstop-course.ts';
import { playerText } from '../../player-copy.ts';
import type { CourseRunService } from '../../services/courses.ts';
import type { LibraryService } from '../../services/library.ts';
import type { ReleaseLoadFailure } from '../../services/release-load-failure.ts';
import type { RecordsService } from '../../services/records.ts';
import type { DecideContinuation } from './decide.ts';
import type { ResultRoute } from './result.ts';
import type { TestHookRecorder } from '../../test-hook.ts';
import type { PlayerGUIState, PlayerNavigation, PlayerRouter } from '../../types.ts';
import type { NonstopRunPlay } from '../play-kind.ts';
import type { PlaySettlement } from '../play-settlement.ts';

const gameplay = logger('gameplay');

/** A NONSTOP course being played as its stitched chart. */
interface NonstopRun {
  course: LibraryCourse;
  prepared: PreparedNonstopPlay;
}

/** A NONSTOP run the player, or AUTO, plays. */
export interface LiveNonstopPlay extends NonstopRun {
  replay?: undefined;
}

/** A NONSTOP course replay played back: its stitched replay plays, and its course result shows. */
export interface ReplayedNonstopPlay extends NonstopRun {
  replay: NonstopCourseReplay;
}

export type NonstopPlay = LiveNonstopPlay | ReplayedNonstopPlay;

export interface NonstopRouteDeps {
  /** The course run in progress: the AUTO the course was started with. */
  readonly courses: Pick<CourseRunService, 'autoPlay'>;
  /** The library: the stages' sources, and the composite source the stitched chart loads from. */
  readonly library: Pick<LibraryService, 'collection' | 'needsRegistryChart' | 'loadRegistryChart'>;
  /** The stages' chart hashes, which the course replay names them by. */
  readonly records: Pick<RecordsService, 'resolveChartHashes'>;
  /** Options dialog → Course → NONSTOP placement. */
  readonly guiState: Pick<PlayerGUIState, 'nonstopPlacement'>;
  /** Keeps, saves and sends the run as one course run, before its result shows. */
  readonly settlement: Pick<PlaySettlement, 'settleCourseRun'>;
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
    start: { nonstop: NonstopPlay; autoPlay?: boolean },
  ) => Promise<void>;
  /** Shows the run's result, on the family the result screen takes. */
  readonly showResult: ResultRoute['showResult'];
  /** Shows the stitched play's own result, when it left no course log. */
  readonly showPlayResult: ResultRoute['showPlayResult'];
  /** Told when a NONSTOP run played live (not a replay played back) reaches its result: a RANDOM MIX is over then. */
  readonly onRunResult: (course: LibraryCourse) => void;
}

/** A NONSTOP course from its start (or a restitch) to its result. */
export class NonstopRoute {
  private readonly courses: NonstopRouteDeps['courses'];
  private readonly library: NonstopRouteDeps['library'];
  private readonly records: NonstopRouteDeps['records'];
  private readonly guiState: NonstopRouteDeps['guiState'];
  private readonly settlement: NonstopRouteDeps['settlement'];
  private readonly replayRecorder: NonstopRouteDeps['replayRecorder'];
  private readonly testHook: NonstopRouteDeps['testHook'];
  private readonly router: NonstopRouteDeps['router'];
  private readonly setStatus: NonstopRouteDeps['setStatus'];
  private readonly showChartLoadFailure: NonstopRouteDeps['showChartLoadFailure'];
  private readonly showSelect: NonstopRouteDeps['showSelect'];
  private readonly showDecide: NonstopRouteDeps['showDecide'];
  private readonly playChart: NonstopRouteDeps['playChart'];
  private readonly showResult: NonstopRouteDeps['showResult'];
  private readonly showPlayResult: NonstopRouteDeps['showPlayResult'];
  private readonly onRunResult: NonstopRouteDeps['onRunResult'];

  public constructor(deps: NonstopRouteDeps) {
    this.courses = deps.courses;
    this.library = deps.library;
    this.records = deps.records;
    this.guiState = deps.guiState;
    this.settlement = deps.settlement;
    this.replayRecorder = deps.replayRecorder;
    this.testHook = deps.testHook;
    this.router = deps.router;
    this.setStatus = deps.setStatus;
    this.showChartLoadFailure = deps.showChartLoadFailure;
    this.showSelect = deps.showSelect;
    this.showDecide = deps.showDecide;
    this.playChart = deps.playChart;
    this.showResult = deps.showResult;
    this.showPlayResult = deps.showPlayResult;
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
    options: { decide?: boolean; replay?: NonstopCourseReplay } = {},
  ): Promise<void> {
    const run = options.replay?.nonstop;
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
        {
          start: play,
          course: resolveCourseView(course, 0),
          ...(run !== undefined ? { replay: true, playedReplay: run.replay } : {}),
        },
      );
      return;
    }
    await play(navigation);
  }

  /**
   * The course result of a NONSTOP run: its course log built from the stitched play, kept and shown as one run, as LR2
   * shows a NONSTOP run: on the result skin with the clear / fail jingles (no course-result step), and R stitches and
   * plays the course again. `resolved` is the stitched chart as played, for the skin's graphs.
   *
   * A NONSTOP course replay played back shows the run it recorded, with its replay flag on, and keeps nothing; R plays
   * it again. A practice run keeps nothing either.
   */
  public async showNonstopCourseResult(
    navigation: PlayerNavigation,
    run: NonstopRunPlay,
    replay: BeMusicReplay | undefined,
    play?: PlayResult,
    resolved?: ResolvedPlayChart,
  ): Promise<void> {
    this.testHook?.recordReplay(replay);
    const { nonstop } = run;
    const { course, prepared } = nonstop;
    const practice = play?.practice === true;
    const playedBack = practice ? undefined : nonstop.replay;
    if (playedBack === undefined) this.onRunResult(course);
    const courseLog = practice ? undefined : (playedBack ?? this.buildCourseReplay(nonstop, replay));
    const native =
      courseLog === undefined
        ? undefined
        : playedBack !== undefined
          ? resolveCourseReplayNativeResult(courseLog)
          : courseLog.results?.native;
    // A run given up reads its play before the play's replay is recorded.
    const played = play !== undefined && replay !== undefined ? { ...play, replay } : play;
    let result: PlayResult;
    if (played !== undefined && (practice || native !== undefined)) {
      result = playResultFromNonstopRun(course, played, native);
    } else if (courseLog !== undefined && native !== undefined) {
      result = buildCourseResultData(course, native, courseLog, undefined, { fromReplay: playedBack !== undefined });
    } else {
      // The stitched play left no course log: its own result shows.
      await (play !== undefined ? this.showPlayResult(navigation, run, play, resolved) : this.showSelect(navigation));
      return;
    }
    const settled = this.settlement.settleCourseRun({
      course,
      courseLog: courseLog !== undefined && native !== undefined ? { log: courseLog, native } : undefined,
      fromReplay: playedBack !== undefined,
      result,
      nonstop: { kind: run.kind, placement: prepared.stitched.placement, play: played },
      // The Scoreboard stitches the stage charts again to check the stitched play.
      stages: course.stages.flatMap((stage) => (stage.chart !== undefined ? [stage.chart] : [])),
      unkept: false,
    });
    await this.showResult(navigation, {
      run: 'nonstop',
      data: () => result,
      course: resolveCourseView(course),
      courseLog: undefined,
      playChart: resolved?.chart,
      nonstopRetry: (again) =>
        void this.startNonstopCourse(again, course, playedBack !== undefined ? { replay: playedBack } : {}),
      settled,
    });
  }

  /** The course replay of a stitched play, or `undefined` when the play recorded none. */
  private buildCourseReplay(
    { course, prepared }: NonstopPlay,
    replay: BeMusicReplay | undefined,
  ): NonstopCourseReplay | undefined {
    if (replay === undefined) return undefined;
    return buildNonstopCourseReplay(course.definition, prepared.stitched, replay, {
      createdAt: new Date().toISOString(),
      recorder: this.replayRecorder,
    });
  }
}
