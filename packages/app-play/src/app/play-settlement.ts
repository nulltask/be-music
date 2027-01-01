// What a play that is over leaves behind: its records, the player's totals, its replay in the slots and on disk, and
// its Scoreboard entry. It is settled once, before a screen is picked for its result, so a result skin of another
// family, one that does not load, or no result at all costs none of it. The result route (`routes/result.ts`) shows
// what comes out of it; the play, course and NONSTOP routes hand it what they played.

import { resolveChart } from '@be-music/chart-model';
import type { SceneChartFacts } from '@be-music/player-browser/collection';
import type { PlayScene } from '@be-music/player-browser/host';
import {
  abortedRecordPlayFromResult,
  courseStageRecordPlayFromResult,
  isCourseRunAutoPlayed,
  recordPlayFromResult,
  type BestRecord,
  type PlayerTotals,
  type RecordPlay,
} from '@be-music/player-engine/records';
import {
  computeCourseReplayFingerprint,
  isReplayGivenUp,
  listCoursePlays,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseResult,
} from '@be-music/player-engine/replay';
import { isBmsonRecoveryDisabled } from '@be-music/player-engine/ruleset';
import type { ChartRanking, LibraryChart, LibraryCourse, PlayOptions, PlayResult } from '@be-music/player-scene-model';
import { chartCopiesItself } from '../chart-best-records.ts';
import {
  recordCourseStage,
  resolveCourseBestRecordUpdate,
  resolveCourseDanRankUpdate,
  type ActiveCourse,
} from '../course-flow.ts';
import { courseBestRecordKey, resolveCourseTarget } from '../course-result.ts';
import type { ScoreboardPanel } from '../scoreboard-ui.ts';
import { describeResultRecord } from '../services/record-consequence.ts';
import type { RecordsService } from '../services/records.ts';
import { ResultReplaySlots } from '../services/replay-slot-service.ts';
import { replaySlotTargetOfReplay, type ReplayAutoSaveRule, type ReplaySlotStore } from '../services/replay-slots.ts';
import type { ReplayAutoSave } from '../services/replays.ts';
import type { TestHookRecorder } from '../test-hook.ts';
import { PLAY_RULES, replayOf, type NonstopRunPlay, type Play } from './play-kind.ts';

/** A course run's replay and its native result. */
export interface CourseResultLog {
  log: BeMusicCourseReplay;
  native: ReplayCourseResult;
}

/** What a play (or a course run) that was settled leaves for its result screen to show. */
export interface SettledPlay {
  /** What the player and the library had on the chart before the play was counted; a course run is of no one chart. */
  readonly chartFacts: SceneChartFacts | undefined;
  /** The player's totals with the play counted in; a course run has none. */
  readonly playerTotals: PlayerTotals | undefined;
  /**
   * The record the play is compared with: the one it was merged into, as it was before, or the stored one when it kept
   * none (a replay, an AUTO play), as beatoraja reads the old score in every play mode.
   */
  readonly previousBest: BestRecord | undefined;
  /**
   * The target the play is compared with: the one it was paced against, or for a course run the player's target over the
   * whole course (`resolveCourseTarget`).
   */
  readonly target: PlayResult['target'];
  /** Whether the chart had no record before a play that kept one; `undefined` for a play that kept none. */
  readonly firstPlay: boolean | undefined;
  /** Whether this is the first play the player ever counted. */
  readonly firstResult: boolean;
  /** What the play did to its record, in one line for the status, when there is something to say. */
  readonly record: string | undefined;
  /** The replay slots the result saves into; a course stage has none, as beatoraja saves the course as one run. */
  readonly replaySlots: ResultReplaySlots | undefined;
  /** The internet ranking the play was sent to, read as it stands; none until {@link send}. */
  readonly ranking: () => ChartRanking | undefined;
  /**
   * Saves a single play's replay file and sends the play to the Scoreboard. Call it once the result is on the stage, or
   * known not to come: the Scoreboard's status line follows the result's. A course run was saved and sent as it was
   * settled, and a stage goes nowhere on its own.
   */
  readonly send: () => void;
}

/** An EXPERT, GRADE or NONSTOP run that is over. */
export interface FinishedCourseRun {
  readonly course: LibraryCourse;
  /** The run's replay and native result; a practice run has none, and keeps nothing. */
  readonly courseLog: CourseResultLog | undefined;
  /** The run is a course replay played back, which keeps nothing. */
  readonly fromReplay: boolean;
  /** The run read as one play: the judge ruleset it was played under, and the notes its target is taken over. */
  readonly result: Pick<PlayResult, 'judgeRuleset' | 'score'>;
  /** Set for a NONSTOP run, which is one play of its stitched chart. */
  readonly nonstop:
    | {
        readonly kind: NonstopRunPlay['kind'];
        /** Where the stages were placed, which the record is kept under. */
        readonly placement: 'intended' | 'lr2';
        /** The stitched chart's play, which the player's totals count. */
        readonly play: PlayResult | undefined;
      }
    | undefined;
  /** The stages' charts, in order, which the Scoreboard rebuilds the run from. */
  readonly stages: readonly LibraryChart[];
  /** The run is of a RANDOM MIX no bar lists ({@link ActiveCourse.unkept}): it has no record. */
  readonly unkept: boolean;
}

export interface PlaySettlementDeps {
  readonly records: Pick<
    RecordsService,
    | 'recordActivePlay'
    | 'takeActivePlayRecordKey'
    | 'recordPlayUnder'
    | 'recordActiveCourseStage'
    | 'recordCourseResult'
    | 'recordDanRank'
    | 'peekPlayRecord'
    | 'peekCourseRecord'
    | 'countPlay'
    | 'countCourseRun'
    | 'playerTotals'
  >;
  /** The replay slots a play is saved into, and the rule each slot auto-saves by. */
  readonly replaySlots: {
    readonly store: ReplaySlotStore;
    readonly rules: () => readonly ReplayAutoSaveRule[];
  };
  /** Reports a replay slot save. */
  readonly setStatus: (text: string) => void;
  /** The replay file's auto-save, by the setting latched at the play's start. */
  readonly replayAutoSave: Pick<ReplayAutoSave, 'savePlay' | 'saveCourse'>;
  readonly scoreboard: Pick<ScoreboardPanel, 'submitTerms' | 'maybeSubmit' | 'maybeSubmitCourse'>;
  /** What the player and the library have on a chart. */
  readonly chartFacts: (chartEntry: LibraryChart) => SceneChartFacts;
  /** The play options in force, whose target a course run is compared with. */
  readonly playOptions: { readonly current: Pick<PlayOptions, 'scoreTarget' | 'scoreTargetRate'> };
  /** `window.__beMusicTest`, when installed: the replay each play recorded. */
  readonly testHook: Pick<TestHookRecorder, 'recordReplay'> | undefined;
}

/** What a play that keeps and sends nothing leaves. */
const NOTHING_LEFT: SettledPlay = {
  chartFacts: undefined,
  playerTotals: undefined,
  previousBest: undefined,
  target: undefined,
  firstPlay: undefined,
  firstResult: false,
  record: undefined,
  replaySlots: undefined,
  ranking: () => undefined,
  send: () => {},
};

/** Whether a `bmson` chart's `total: 0` left the gauge without recovery, which keeps the play out of the records. */
function recoversNothing({ replay }: PlayResult): boolean {
  return replay !== undefined && isBmsonRecoveryDisabled(replay.chart, replay.play.bmsonTotalMode);
}

/** Settles each play as it ends: a single play, a course's stage, or a course run. */
export class PlaySettlement {
  private readonly deps: PlaySettlementDeps;

  public constructor(deps: PlaySettlementDeps) {
    this.deps = deps;
  }

  /** Settles `play`, a single play or a replay played back, by what its kind keeps and sends (`PLAY_RULES`). */
  public settlePlay(play: Play, data: PlayResult): SettledPlay {
    const { records, replayAutoSave, scoreboard } = this.deps;
    const rules = PLAY_RULES[play.kind];
    // The next play may start before this one is sent.
    const terms = scoreboard.submitTerms;
    this.deps.testHook?.recordReplay(data.replay);
    // Before the play is recorded: the result compares the play with the record it was played against.
    const chartFacts = this.deps.chartFacts(data.chart);
    const playsBefore = records.playerTotals.plays;
    if (rules.totals !== 'none') records.countPlay(data, rules.totals);
    // LR2 saves no score from two-player BATTLE: its replay is kept, its record and ranking are not.
    const recorded = data.practice !== true && data.secondPlayer === undefined;
    const kept =
      recorded && !recoversNothing(data)
        ? records.recordActivePlay(recordPlayFromResult(data), data.replay)
        : undefined;
    let sent: (() => ChartRanking) | undefined;
    return {
      chartFacts,
      playerTotals: records.playerTotals,
      previousBest:
        kept !== undefined
          ? kept.previous
          : records.peekPlayRecord(data.chart, data.judgeRuleset, data.replay ?? replayOf(play)),
      target: data.target,
      firstPlay: kept !== undefined ? kept.previous === undefined : undefined,
      // Totals exclude practice, autoplay and replay viewing. A new chart alone is not a first play.
      firstResult: playsBefore === 0 && records.playerTotals.plays === 1 && data.secondPlayer === undefined,
      record: describeResultRecord(data, kept !== undefined),
      replaySlots: rules.replaySlots === 'none' ? undefined : this.playReplaySlots(play, data, kept),
      ranking: () => sent?.(),
      send: () => {
        if (rules.replayFile && data.practice !== true) replayAutoSave.savePlay(data.replay);
        if (rules.sent !== 'no' && recorded)
          sent = scoreboard.maybeSubmit(terms, data.replay, data.chart, data.score.exScore);
      },
    };
  }

  /**
   * Settles a single play given up with ESC, as a failed play, as LR2 and beatoraja save one: its record (the notes it
   * never reached counted in its BP) and its Scoreboard entry. One that judged no note yet saves nothing. One that keeps
   * no record but is the player's own (at another tempo) still goes to the Scoreboard, which decides whether it ranks.
   *
   * The record waits for the replay, whose options decide what the play keeps (#602). What the play was started with, its
   * record's key and the terms it is sent by, is taken now: the next play may start before the replay is there.
   */
  public settleGivenUpPlay(
    play: Play,
    chartEntry: LibraryChart,
    view: Pick<PlayScene, 'progress' | 'resolved' | 'waitForReplay'>,
    { bmsonTotalMode }: Pick<PlayOptions, 'bmsonTotalMode'>,
  ): void {
    const { records, scoreboard } = this.deps;
    const rules = PLAY_RULES[play.kind];
    const progress = view.progress();
    if (progress === undefined || progress.practice === true || progress.secondPlayer !== undefined) return;
    const aborted = abortedRecordPlayFromResult(progress);
    if (aborted === undefined) return;
    const total = view.resolved === undefined ? undefined : resolveChart(view.resolved.chart).total;
    const recoveryDisabled = bmsonTotalMode === 'spec' && total?.value === 0 && total.unit === 'percent';
    const recordKey = recoveryDisabled ? undefined : records.takeActivePlayRecordKey();
    const terms = scoreboard.submitTerms;
    void view.waitForReplay().then((replay) => {
      if (recordKey !== undefined) records.recordPlayUnder(recordKey, aborted, replay);
      if (rules.totals !== 'none')
        records.countPlay({ ...progress, cleared: false, ...(replay !== undefined ? { replay } : {}) }, rules.totals);
      if (rules.sent === 'yes') scoreboard.maybeSubmit(terms, replay, chartEntry, aborted.exScore);
    });
  }

  /** Counts a course stage given up with ESC, as far as it was played, when no result settles it. */
  public countGivenUpStage(play: Play, progress: PlayResult | undefined, replay: BeMusicReplay | undefined): void {
    const { totals } = PLAY_RULES[play.kind];
    if (progress === undefined || totals === 'none') return;
    this.deps.records.countPlay({ ...progress, ...(replay !== undefined ? { replay } : {}) }, totals);
  }

  /**
   * Settles a stage of the running course `active`, recording it on the run. The stage is neither saved nor sent: the
   * course is, as one run.
   */
  public settleStage(active: ActiveCourse, play: Play, data: PlayResult): SettledPlay {
    const { records } = this.deps;
    const { totals } = PLAY_RULES[play.kind];
    this.deps.testHook?.recordReplay(data.replay);
    const chartFacts = this.deps.chartFacts(data.chart);
    recordCourseStage(active, data);
    if (totals !== 'none') records.countPlay(data, totals);
    const givenUp = data.replay !== undefined && isReplayGivenUp(data.replay.play);
    const kept =
      data.practice === true || givenUp || recoversNothing(data)
        ? undefined
        : records.recordActiveCourseStage(courseStageRecordPlayFromResult(data), data.replay);
    return {
      ...NOTHING_LEFT,
      chartFacts,
      playerTotals: records.playerTotals,
      // beatoraja compares a stage with its chart's own record. A chart with a NOTES COPY keeps the record of the
      // double-play chart, which the stage did not play (#932).
      previousBest:
        kept !== undefined
          ? kept.previous
          : chartCopiesItself(data.chart)
            ? undefined
            : records.peekPlayRecord(data.chart, data.judgeRuleset),
      target: data.target,
    };
  }

  /** Settles a course run as one: its best record, the dan rank it certified, its replay and its Scoreboard entry. */
  public settleCourseRun(run: FinishedCourseRun): SettledPlay {
    const { records, replayAutoSave, scoreboard } = this.deps;
    const { course, courseLog, nonstop } = run;
    const placement = nonstop?.placement;
    // A RANDOM MIX no bar lists is drawn anew each time, and has no record.
    const storedRecord = (): BestRecord | undefined =>
      run.unkept ? undefined : records.peekCourseRecord(course, run.result.judgeRuleset, placement);
    /** What the run is compared with, on every skin: the record from before it, and the target over the course. */
    const comparedWith = (previousBest: BestRecord | undefined) => ({
      previousBest,
      target: resolveCourseTarget(this.deps.playOptions.current, {
        totalNotes: run.result.score.total,
        ...(previousBest?.exScore !== undefined ? { bestEXScore: previousBest.exScore } : {}),
      }),
    });
    if (courseLog === undefined) return { ...NOTHING_LEFT, ...comparedWith(storedRecord()) };
    const { log, native } = courseLog;
    if (run.fromReplay) {
      // A course replay shows its course's replay slots and saves into none, as a single replay does.
      return {
        ...NOTHING_LEFT,
        ...comparedWith(storedRecord()),
        replaySlots: this.courseReplaySlots(log, native, { save: false, kept: undefined }),
      };
    }
    const cleared = native.lamp !== 'FAILED';
    if (nonstop !== undefined) {
      const { totals } = PLAY_RULES[nonstop.kind];
      if (nonstop.play !== undefined && totals !== 'none') records.countPlay({ ...nonstop.play, cleared }, totals);
    } else if (!isCourseRunAutoPlayed(log)) records.countCourseRun(cleared);
    const update = run.unkept
      ? undefined
      : resolveCourseBestRecordUpdate(log, native, courseBestRecordKey(course, placement));
    const kept = update !== undefined ? records.recordCourseResult(update) : undefined;
    // A cleared GRADE course named after a dan raises the player's dan rank in its key mode.
    if (!run.unkept) records.recordDanRank(resolveCourseDanRankUpdate(course, log, native));
    replayAutoSave.saveCourse(log);
    scoreboard.maybeSubmitCourse(log, run.stages);
    return {
      ...NOTHING_LEFT,
      ...comparedWith(kept !== undefined ? kept.previous : storedRecord()),
      // The run saves into its course's replay slots only when it kept a record, as beatoraja's `CourseResult` does; a
      // run that kept none is in the history all the same.
      replaySlots: this.courseReplaySlots(log, native, {
        save: true,
        kept: update !== undefined && kept !== undefined ? { play: update.play, previous: kept.previous } : undefined,
      }),
    };
  }

  /** Keeps a finished manual replay and updates slots when the play is eligible for a record. */
  private playReplaySlots(
    play: Play,
    data: PlayResult,
    kept: { previous: BestRecord | undefined } | undefined,
  ): ResultReplaySlots {
    const replay = data.replay ?? replayOf(play);
    const target = replay !== undefined ? replaySlotTargetOfReplay(replay) : undefined;
    const save =
      PLAY_RULES[play.kind].replaySlots === 'saves' && data.replay !== undefined && data.practice !== true
        ? {
            payload: { kind: 'chart' as const, replay: data.replay },
            score: {
              ...recordPlayFromResult(data),
              noteCount: data.replay.results?.native?.noteCount ?? data.score.total,
            },
            title: data.chart.title,
            previous: kept?.previous,
            ...(kept === undefined ? { historyOnly: true } : {}),
          }
        : undefined;
    return this.openReplaySlots(target, save);
  }

  /** Keeps a course replay as one history entry. Playback (`save: false`) only reads the existing selections. */
  private courseReplaySlots(
    courseLog: BeMusicCourseReplay,
    native: ReplayCourseResult,
    options: { save: boolean; kept: { play: RecordPlay; previous: BestRecord | undefined } | undefined },
  ): ResultReplaySlots {
    const fingerprint = computeCourseReplayFingerprint(courseLog);
    const target = fingerprint !== undefined ? { kind: 'course' as const, id: fingerprint } : undefined;
    const { kept } = options;
    const save =
      options.save && listCoursePlays(courseLog).some(({ play }) => play.mode !== 'auto')
        ? {
            payload: { kind: 'course' as const, replay: courseLog },
            score: { ...(kept?.play ?? native), noteCount: native.noteCount },
            title: courseLog.course.name,
            previous: kept?.previous,
            ...(kept === undefined ? { historyOnly: true } : {}),
          }
        : undefined;
    return this.openReplaySlots(target, save);
  }

  /** A result's replay slots, saved into at once by each slot's auto-save rule. */
  private openReplaySlots(
    target: ResultReplaySlots['target'],
    save: ConstructorParameters<typeof ResultReplaySlots>[0]['save'],
  ): ResultReplaySlots {
    const { replaySlots, setStatus } = this.deps;
    const slots = new ResultReplaySlots({ store: replaySlots.store, target, save, report: setStatus });
    void slots.autoSave(replaySlots.rules());
    return slots;
  }
}
