import { isBmsonRecoveryDisabled } from '@be-music/player-engine/ruleset';
// The result route: the result screen (`createResultScene`) of a play, a course stage, a course run or a NONSTOP run,
// on the LR2 theme's result (or course-result) skin, the Be-Music Skin's, or the beatoraja theme's. The play behind it
// exits as it enters and goes once it shows, its last samples ringing out. It keeps the play's record, saves its play
// log and ranks it, and leads on: the next stage of a course, R's retry, or back to the select screen.

import type { ResolvedPlayChart } from '@be-music/player-engine';
import type { AudioService } from '@be-music/player-browser/audio';
import { resolveChartSource, type SceneChartFacts } from '@be-music/player-browser/collection';
import {
  createBeatorajaResultLoadState,
  createResultScene,
  type PlayScene,
  type ResultSceneKit,
  type ControlSettings,
} from '@be-music/player-browser/host';
import {
  computeCourseReplayFingerprint,
  type BeMusicCourseReplay,
  type BeMusicReplay,
  type ReplayCourseResult,
  isReplayGivenUp,
  listCoursePlays,
} from '@be-music/player-engine/replay';
import {
  courseStageRecordPlayFromResult,
  recordPlayFromResult,
  type BestRecord,
  type RecordPlay,
  resolveReplayRecordPolicy,
} from '@be-music/player-engine/records';
import {
  resolveResultJingle,
  resolveResultJingles,
  systemSoundSetFromBeatoraja,
  type ChartRanking,
  type CourseView,
  type LibraryChart,
  type PlayResult,
  type PlayRunKind,
  type ReplaySlotState,
} from '@be-music/player-scene-model';
import { activeCourseInfo, recordCourseStage, resolveResultRetry, type ActiveCourse } from '../../course-flow.ts';
import { chartCopiesItself } from '../../chart-best-records.ts';
import { resolveResultPresentation } from '../../course-result.ts';
import { pickActiveFamilyForScene } from '../../family-dispatch.ts';
import type { ScoreboardPanel } from '../../scoreboard-ui.ts';
import { resolveResultSoundSet, resolveResultViewJingles } from '../../result-jingles.ts';
import type { CourseRunService } from '../../services/courses.ts';
import type { LibraryService } from '../../services/library.ts';
import type { ReplayAutoSave } from '../../services/replays.ts';
import {
  replaySlotTargetOfReplay,
  type ReplayAutoSaveRule,
  type ReplaySlotStore,
} from '../../services/replay-slots.ts';
import { ResultReplaySlots } from '../../services/replay-slot-service.ts';
import { describeResultRecord } from '../../services/record-consequence.ts';
import { resolveResultGaugeGraphs } from '../../services/gauge-graphs.ts';
import type { ReplaySlotsPanel } from '../../replay-slots-panel.ts';
import type { RecordsService } from '../../services/records.ts';
import type { SceneSettings } from '../../services/scene-settings.ts';
import type { BeatorajaThemeService } from '../../services/themes/beatoraja.ts';
import type { BuiltInThemeService } from '../../services/themes/built-in.ts';
import type { LR2ThemeService } from '../../services/themes/lr2.ts';
import { resultFromCourseLog, resultFromData, type TestHookRecorder } from '../../test-hook.ts';
import type { PlayerNavigation, PlayerRouter } from '../../types.ts';
import type { FamilyKits } from '../family-kits.ts';
import type { PlayDispose } from '../scene-router.ts';
import type { CourseRoute } from './course.ts';
import type { LastPlay } from './play.ts';

/** Ends a play whose result shows: it exited as the result entered, and its last samples ring out. */
export const disposeKeepingAudioTail: PlayDispose<PlayScene> = (play) => play.dispose({ preserveAudioTail: true });

export interface ResultRouteDeps {
  /** The player's keys the screen reads its control buttons by (`ControlSettings`), as it opens. */
  readonly controls: () => ControlSettings;
  /** The player's settings a skin's own controls show and change. */
  readonly sceneSettings: Pick<SceneSettings, 'volumes'>;
  /** The scene router: the play the result takes the stage from, and the navigation of where the result leads. */
  readonly router: Pick<PlayerRouter, 'begin' | 'play'>;
  /** The library: the chart's asset source. */
  readonly library: Pick<LibraryService, 'collection'>;
  /**
   * The replay slots a result saves into: the store, the rule each slot auto-saves by, and the card that shows them on
   * the skins without a replay-slot UI of their own.
   */
  readonly replaySlots: {
    readonly store: ReplaySlotStore;
    readonly rules: () => readonly ReplayAutoSaveRule[];
    readonly panel: Pick<ReplaySlotsPanel, 'showResult'>;
  };
  /** Reports a replay slot save. */
  readonly setStatus: (text: string) => void;
  /** The best records the play, or the course stage, is kept in. */
  readonly records: Pick<
    RecordsService,
    'recordActivePlay' | 'recordActiveCourseStage' | 'peekPlayRecord' | 'countPlay' | 'playerTotals'
  >;
  /** The course run in progress: a stage's result records the stage on it. */
  readonly courses: Pick<CourseRunService, 'active'>;
  /** Plays a course's next stage, or shows its course result, once a stage's result is dismissed. */
  readonly courseRoute: Pick<CourseRoute, 'continueCourse'>;
  /** The family the result is drawn by. */
  readonly familyKits: Pick<FamilyKits, 'familyDispatchState'>;
  /** The LR2 theme's result and course-result skins, and its jingles. */
  readonly lr2: Pick<LR2ThemeService, 'resultSkin' | 'courseResultSkin' | 'startingSkin' | 'resultJingles'>;
  /** The beatoraja theme's result entries, loaded as kits, and its jingles. */
  readonly beatoraja: Pick<BeatorajaThemeService, 'loadBeatorajaResultKit' | 'beatorajaThemeBGM'>;
  /** The Be-Music Skin the built-in family draws with. */
  readonly builtIn: Pick<BuiltInThemeService, 'builtInKit'> & Partial<Pick<BuiltInThemeService, 'recordableKit'>>;
  /** A single play's replay auto-save, by the setting latched at the play's start. */
  readonly replayAutoSave: Pick<ReplayAutoSave, 'savePlay'>;
  /** Ranks a single play. */
  readonly scoreboard: Pick<ScoreboardPanel, 'maybeSubmit' | 'setFirstResult'> &
    Partial<Pick<ScoreboardPanel, 'playerName'>>;
  /** What the player and the library have on a chart, which the screens of a classic skin show. */
  readonly chartFacts?: (chartEntry: LibraryChart) => SceneChartFacts;
  readonly audio: AudioService;
  /** `window.__beMusicTest`, when installed: every result screen shown, and the replay it shows. */
  readonly testHook: Pick<TestHookRecorder, 'recordReplay' | 'recordResult'> | undefined;
  /** The play last started: the chart R plays again. */
  readonly lastPlay: () => LastPlay | undefined;
  /** Which theme slot a result jingle came from, for the test hook. */
  readonly nameResultJingle: (bytes: Uint8Array | undefined) => string | undefined;
  /** Shows a status about the result, which the select screen replaces when it comes back. */
  readonly setPlayStatus: (text: string) => void;
  /** Where the result leads when no course goes on: the next chart of beatoraja's F10, or the select screen. */
  readonly goOn: (navigation: PlayerNavigation) => Promise<void>;
  /** Plays a chart again (R on the result). */
  readonly playChart: (
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    overrides: {
      autoPlay: boolean;
      replay?: BeMusicReplay;
      /** The play whose note arrangement the chart is played on again. */
      fixedArrangement?: Pick<BeMusicReplay, 'chart' | 'play'>;
    },
  ) => Promise<void>;
  /** Re-enables the options a play latched, once its result shows. */
  readonly unlockReplayOptions: () => void;
}

/** The ranking a play was sent to, read as it stands ({@link ScoreboardPanel.maybeSubmit}); none until it is sent. */
type SentRanking = (() => ChartRanking) | undefined;

/** A play's, a course's or a NONSTOP run's result screen, and where it leads. */
export class ResultRoute {
  /**
   * The most recently resolved chart for a beatoraja run, paired with the song's `chartPath` so
   * subsequent stages can verify the cached chart still matches the song they're handling.
   *
   * `showPlayResult` stamps it from the chart the play played (`PlayScene.resolved`, the decide screen's draws when it
   * went through one), so the result screen's bpmgraph plots the same branches.
   *
   * `resolved` holds the chart together with the `#RANDOM` / `#SWITCH` draws it was resolved with; both are plain
   * JSON, so retaining them is cheap.
   */
  public lastBeatorajaChart: { resolved: ResolvedPlayChart; chartPath: string } | undefined;
  private readonly router: ResultRouteDeps['router'];
  private readonly controls: ResultRouteDeps['controls'];
  private readonly sceneSettings: ResultRouteDeps['sceneSettings'];
  private readonly library: ResultRouteDeps['library'];
  private readonly records: ResultRouteDeps['records'];
  private readonly courses: ResultRouteDeps['courses'];
  private readonly courseRoute: ResultRouteDeps['courseRoute'];
  private readonly familyKits: ResultRouteDeps['familyKits'];
  private readonly lr2: ResultRouteDeps['lr2'];
  private readonly beatoraja: ResultRouteDeps['beatoraja'];
  private readonly builtIn: ResultRouteDeps['builtIn'];
  private readonly replayAutoSave: ResultRouteDeps['replayAutoSave'];
  private readonly scoreboard: ResultRouteDeps['scoreboard'];
  private readonly chartFacts: ResultRouteDeps['chartFacts'];
  private readonly audio: ResultRouteDeps['audio'];
  private readonly testHook: ResultRouteDeps['testHook'];
  private readonly lastPlay: ResultRouteDeps['lastPlay'];
  private readonly nameResultJingle: ResultRouteDeps['nameResultJingle'];
  private readonly setPlayStatus: ResultRouteDeps['setPlayStatus'];
  private readonly goOn: ResultRouteDeps['goOn'];
  private readonly playChart: ResultRouteDeps['playChart'];
  private readonly unlockReplayOptions: ResultRouteDeps['unlockReplayOptions'];
  private readonly replaySlots: ResultRouteDeps['replaySlots'];
  private readonly setStatus: ResultRouteDeps['setStatus'];

  public constructor(deps: ResultRouteDeps) {
    this.replaySlots = deps.replaySlots;
    this.setStatus = deps.setStatus;
    this.router = deps.router;
    this.controls = deps.controls;
    this.sceneSettings = deps.sceneSettings;
    this.library = deps.library;
    this.records = deps.records;
    this.courses = deps.courses;
    this.courseRoute = deps.courseRoute;
    this.familyKits = deps.familyKits;
    this.lr2 = deps.lr2;
    this.beatoraja = deps.beatoraja;
    this.builtIn = deps.builtIn;
    this.replayAutoSave = deps.replayAutoSave;
    this.scoreboard = deps.scoreboard;
    this.chartFacts = deps.chartFacts;
    this.audio = deps.audio;
    this.testHook = deps.testHook;
    this.lastPlay = deps.lastPlay;
    this.nameResultJingle = deps.nameResultJingle;
    this.setPlayStatus = deps.setPlayStatus;
    this.goOn = deps.goOn;
    this.playChart = deps.playChart;
    this.unlockReplayOptions = deps.unlockReplayOptions;
  }

  /** The EXPERT / GRADE course being played, between its stages (the course run service's). */
  private get activeCourse(): ActiveCourse | undefined {
    return this.courses.active;
  }

  /**
   * Takes the screen showing off the stage and disposes it (a result screen), then runs `next` (the next stage, a
   * retry) in the same navigation, unless a newer one has begun meanwhile. `next` may take a while to show anything,
   * and a live screen would keep taking its keys and clicks meanwhile, starting it over. The result screen asks for it,
   * so it carries the run on.
   */
  private async leaveThen(next: (navigation: PlayerNavigation) => unknown): Promise<void> {
    const navigation = this.router.begin({ continuesRun: true });
    if (await navigation.leave()) next(navigation);
  }

  /** Keeps a finished manual replay and updates slots when the play is eligible for a record. */
  private playReplaySlots(data: PlayResult, kept: { previous: BestRecord | undefined } | undefined): ResultReplaySlots {
    const replay = data.replay ?? this.lastPlay()?.overrides.replay;
    const target = replay !== undefined ? replaySlotTargetOfReplay(replay) : undefined;
    const save =
      data.replay !== undefined &&
      data.practice !== true &&
      data.fromReplay !== true &&
      data.replay.play.mode !== 'auto'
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

  /** Keeps a course replay as one history entry. Playback only reads the existing selections. */
  public courseReplaySlots(
    courseLog: BeMusicCourseReplay,
    native: ReplayCourseResult,
    kept: { play: RecordPlay; previous: BestRecord | undefined } | undefined,
    fromReplay = false,
  ): ResultReplaySlots {
    const fingerprint = computeCourseReplayFingerprint(courseLog);
    const target = fingerprint !== undefined ? { kind: 'course' as const, id: fingerprint } : undefined;
    const save =
      !fromReplay && listCoursePlays(courseLog).some(({ play }) => play.mode !== 'auto')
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
    const slots = new ResultReplaySlots({ store: this.replaySlots.store, target, save, report: this.setStatus });
    void slots.autoSave(this.replaySlots.rules());
    return slots;
  }

  /**
   * The result of a single play, a replay or a course stage, on the family the result screen takes, whichever family
   * drew the play: each screen of a theme takes its own skin, as in beatoraja and LR2. A beatoraja theme without a
   * result skin shows the built-in result, as beatoraja falls back to its default skin (`SkinLoader.load`).
   *
   * What the play did is kept, saved and sent either way; the screen shows only while `navigation` is the newest.
   */
  public async showPlayResult(
    navigation: PlayerNavigation,
    data: PlayResult,
    options: {
      courseStage: boolean;
      /** The chart as the play played it, which a skin's graphs plot. */
      played?: ResolvedPlayChart | undefined;
    },
  ): Promise<void> {
    if (pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'result') !== 'beatoraja') {
      await this.showResult(navigation, data, options.played !== undefined ? { playChart: options.played.chart } : {});
      return;
    }
    if (options.played !== undefined)
      this.lastBeatorajaChart = { resolved: options.played, chartPath: data.chart.chartPath };
    await this.showBeatorajaPlayResult(navigation, data, options.courseStage);
  }

  /**
   * The result of a play on a beatoraja theme's result skin: a course stage is recorded on the run, a single play keeps
   * its record, saves its replay and goes to the Scoreboard. When the skin does not load, a course goes straight on and
   * a single play goes back to select.
   */
  public async showBeatorajaPlayResult(
    navigation: PlayerNavigation,
    data: PlayResult,
    courseStage: boolean,
  ): Promise<void> {
    this.testHook?.recordReplay(data.replay);
    // Before the play is recorded: the result compares the play with the record it was played against.
    const chartFacts = this.chartFacts?.(data.chart);
    const active = this.activeCourse;
    if (courseStage && active !== undefined) {
      recordCourseStage(active, data);
      this.records.countPlay(data, 'course-stage');
      // A stage given up keeps no stage record here, as when it shows no result.
      const keptStage =
        !data.practice &&
        (data.replay === undefined ||
          (!isReplayGivenUp(data.replay.play) &&
            !isBmsonRecoveryDisabled(data.replay.chart, data.replay.play.bmsonTotalMode)))
          ? this.records.recordActiveCourseStage(courseStageRecordPlayFromResult(data), data.replay)
          : undefined;
      // beatoraja compares a stage with its chart's own record. A chart with a NOTES COPY keeps the record of the
      // double-play chart, which the stage did not play (#932).
      const previousBest =
        keptStage !== undefined
          ? keptStage.previous
          : chartCopiesItself(data.chart)
            ? undefined
            : this.records.peekPlayRecord(data.chart, data.judgeRuleset);
      const mounted = await this.showBeatorajaResult(navigation, data, {
        run: 'stage',
        course: { info: activeCourseInfo(active) },
        ...(chartFacts !== undefined ? { chartFacts: factsWithRecord(chartFacts, previousBest) } : {}),
        ...(previousBest !== undefined ? { previousBest } : {}),
      });
      if (!mounted) this.courseRoute.continueCourse(navigation);
      this.unlockOptions(navigation);
      return;
    }
    const firstPlay = this.countSinglePlay(data);
    // LR2 saves no score from two-player BATTLE: its replay is kept, its record and ranking are not.
    const recorded = !data.practice && data.secondPlayer === undefined;
    const kept =
      recorded &&
      (data.replay === undefined || !isBmsonRecoveryDisabled(data.replay.chart, data.replay.play.bmsonTotalMode))
        ? this.records.recordActivePlay(recordPlayFromResult(data), data.replay)
        : undefined;
    // The record from before the play: the one it was merged into, or, as beatoraja reads it in every play mode, the
    // stored one when the play kept none (a replay, an AUTO play).
    const previousBest =
      kept !== undefined
        ? kept.previous
        : this.records.peekPlayRecord(data.chart, data.judgeRuleset, data.replay ?? this.lastPlay()?.overrides.replay);
    let sent: SentRanking;
    const mounted = await this.showBeatorajaResult(navigation, data, {
      run: 'single',
      ranking: () => sent?.(),
      replaySlots: this.playReplaySlots(data, kept),
      ...(chartFacts !== undefined ? { chartFacts: factsWithRecord(chartFacts, previousBest) } : {}),
      ...(previousBest !== undefined ? { previousBest } : {}),
    });
    if (mounted && navigation.current && firstPlay) this.scoreboard.setFirstResult(true);
    if (!mounted) await this.goOn(navigation);
    // Auto-save fires even when the theme ships no result skin, so going back to select costs no replay file.
    if (!data.practice) this.replayAutoSave.savePlay(data.replay);
    if (recorded) sent = this.scoreboard.maybeSubmit(data.replay, data.chart, data.score.exScore);
    this.unlockOptions(navigation);
  }

  /** Totals exclude practice, autoplay and replay viewing. A new chart alone is not a first play. */
  private countSinglePlay(data: PlayResult): boolean {
    const before = this.records.playerTotals.plays;
    this.records.countPlay(data);
    return before === 0 && this.records.playerTotals.plays === 1 && data.secondPlayer === undefined;
  }

  /** The play is over, and its options with it, unless a newer navigation has started another play meanwhile. */
  private unlockOptions(navigation: PlayerNavigation): void {
    if (navigation.current) this.unlockReplayOptions();
  }

  /**
   * Mount the beatoraja result screen with `createResultScene`: `data`, a play's result (a single play, a replay or a
   * course stage), a NONSTOP run's (`run: 'nonstop'`, R stitching it again through
   * `options.nonstopRetry`) or, with `options.course.result`, a course run's, on the theme's result skin (its
   * course-result skin for a course run). `options.playChart` is the chart its graphs plot when it is not the last
   * beatoraja play's (`lastBeatorajaChart`): a NONSTOP run's stitched chart, a course run's last stage. Returns `true`
   * when the screen actually mounted, or a newer navigation took the stage first — `false` falls through to the
   * no-result fast-path (no result skin in the bundle, or skin load failed). The play behind it goes once the screen
   * shows, its last samples ringing out.
   */
  public async showBeatorajaResult(
    navigation: PlayerNavigation,
    data: PlayResult,
    options: {
      run: PlayRunKind;
      course?: { info: CourseView; result?: { log: BeMusicCourseReplay; native: ReplayCourseResult } };
      nonstopRetry?: (navigation: PlayerNavigation) => void;
      playChart?: ResolvedPlayChart['chart'];
      /** What the player and the library had on the chart before the play; a run of several charts has none. */
      chartFacts?: SceneChartFacts;
      /** The run's replay slots, which the skin shows and its keys and buttons save into; a course stage has none. */
      replaySlots?: ResultReplaySlots;
      /** The best record on the chart, or the course, from before the run, which the skin compares the run with. */
      previousBest?: BestRecord;
      /** The internet ranking the play is sent to, once it is. */
      ranking?: () => ChartRanking | undefined;
    },
  ): Promise<boolean> {
    const chartEntry = data.chart;
    const course = options.course;
    // The course result (`course.result`) shows on the theme's COURSE_RESULT skin, falling back to its result skin.
    const courseResult = course?.result !== undefined;
    const run = options.run;
    const presentation = resolveResultPresentation(run);
    // The skin shows the course of the result: the stage's course, or the course run.
    const result: PlayResult =
      course !== undefined && data.course === undefined ? { ...data, course: course.info } : data;
    // The chart as the play played it, for any `bpmgraph[]` and note-kind graph of the result skin. The play is disposed
    // as the result shows, so the chart is kept in `lastBeatorajaChart`; it is only handed on when it is this song's, so a
    // graph never plots another chart. A course run's result is no single song's and plots only the chart it is given.
    const playChart =
      options.playChart ??
      (run !== 'course' && this.lastBeatorajaChart?.chartPath === chartEntry.chartPath
        ? this.lastBeatorajaChart.resolved.chart
        : undefined);
    const shownPlay = {
      result,
      ...(playChart !== undefined ? { playChart } : {}),
      ...(options.chartFacts !== undefined ? { chartFacts: options.chartFacts } : {}),
      ...(options.previousBest !== undefined ? { previousBest: options.previousBest } : {}),
      ...(this.scoreboard.playerName !== undefined ? { playerName: this.scoreboard.playerName } : {}),
    };
    // The skin loads with the result at hand, as beatoraja's does: its script may lay the screen out by the score.
    const kit = await this.beatoraja.loadBeatorajaResultKit(
      chartEntry,
      courseResult,
      createBeatorajaResultLoadState(shownPlay),
    );
    if (!navigation.current) return true;
    if (kit === undefined) return false;
    // R on the result plays the same chart again — only offered when the recorded play start is this chart's, and
    // never in a course (beatoraja disables quick retry there); a NONSTOP run is stitched and played again.
    const lastPlay = this.lastPlay();
    const retryTarget = resolveResultRetry({
      quickRetry: presentation.quickRetry,
      ...(options.nonstopRetry !== undefined ? { nonstopRetry: options.nonstopRetry } : {}),
      chartId: chartEntry.id,
      ...(lastPlay !== undefined ? { lastPlay: { chartId: lastPlay.chart.id, play: lastPlay } } : {}),
    });
    // beatoraja plays every result from its theme's one set: a course run's `course_clear` / `course_fail`, falling back
    // to the clear / fail ones, else the generic `result` one.
    const sounds = systemSoundSetFromBeatoraja({ bgm: this.beatoraja.beatorajaThemeBGM });
    const jingleBytes = resolveResultJingle(
      resolveResultJingles([sounds], presentation.courseJingles),
      result.cleared,
    )?.bytes;
    const onContinue = (): void => {
      // The next stage does not show at once, and a live result screen would keep taking its keys meanwhile: it goes
      // first.
      void this.leaveThen((next) => {
        if (!courseResult && this.courseRoute.continueCourse(next)) return;
        void this.goOn(next);
      });
    };
    const onRetry =
      retryTarget === undefined
        ? undefined
        : (asked?: { readonly sameArrangement?: boolean }): void => {
            // Straight back into the chart, the result screen gone first.
            void this.leaveThen((next) => {
              if (retryTarget.kind === 'nonstop') retryTarget.retry(next);
              else
                void this.playChart(
                  next,
                  retryTarget.play.chart,
                  withSameArrangement(retryTarget.play.overrides, asked?.sameArrangement === true ? result : undefined),
                );
            });
          };
    const resultScene = createResultScene(kit, {
      controls: this.controls(),
      volumes: this.sceneSettings.volumes,
      ...shownPlay,
      ...(options.ranking !== undefined ? { ranking: options.ranking } : {}),
      run,
      source: resolveChartSource(this.library.collection, chartEntry),

      sounds,
      audio: this.audio,
      ...resultSceneReplaySlots(options.replaySlots),
      gaugeGraphs: () => resolveResultGaugeGraphs(result),
      on: {
        continue: onContinue,
        ...(onRetry !== undefined ? { retry: onRetry } : {}),
        ...resultSaveReplay(options.replaySlots),
      },
    });
    // The play exits as the result enters; its audio tail rings on until it is disposed (`preserveAudioTail`).
    const shown = await navigation.show(resultScene, {
      role: 'result',
      resultRecordingEntranceMs: resultScene.recordingEntranceMs,
      playDispose: disposeKeepingAudioTail,
    });
    if (!shown) return true;
    this.setPlayStatus(
      `Result (beatoraja): ${courseResult ? course!.info.title : chartEntry.title} · ex=${result.score.exScore} maxCombo=${result.maxCombo}`,
    );
    const jingle = this.nameResultJingle(jingleBytes);
    this.testHook?.recordResult(
      course?.result !== undefined
        ? resultFromCourseLog(course.result.log, course.result.native, {
            family: 'beatoraja',
            jingle,
            ...(result.fromReplay === true ? { fromReplay: true } : {}),
          })
        : resultFromData(result, run, 'beatoraja', jingle),
    );
    return true;
  }

  /**
   * Mounts the result scene for a play, or — with `mode.course` — for a whole course (the course result, shown on the
   * LR2 theme's course-result skin when it has one).
   */
  public async showResult(
    navigation: PlayerNavigation,
    data: PlayResult,
    mode: {
      course?: CourseView;
      /** The course result's replay and native result (what the test hook reports of it). */
      courseLog?: { log: BeMusicCourseReplay; native: ReplayCourseResult };
      nonstop?: { info: CourseView; retry: (navigation: PlayerNavigation) => void };
      /** A course run's replay slots ({@link courseReplaySlots}); a single play's are made here. */
      replaySlots?: ResultReplaySlots;
      /** The chart as the play played it, for the graphs of a skin; a course run has no one chart. */
      playChart?: ResolvedPlayChart['chart'];
    } = {},
  ): Promise<void> {
    // A stage of a running course: its replay carries the course on, and dismissing its result plays the next stage.
    const courseStage = mode.course === undefined && mode.nonstop === undefined && this.activeCourse !== undefined;
    const run =
      mode.course !== undefined ? 'course' : mode.nonstop !== undefined ? 'nonstop' : courseStage ? 'stage' : 'single';
    const presentation = resolveResultPresentation(run);
    // Before the play is recorded: the result compares the play with the record it was played against. A course's or a
    // NONSTOP run's result is of no one chart.
    const chartFacts = run === 'single' || run === 'stage' ? this.chartFacts?.(data.chart) : undefined;
    if (courseStage) {
      recordCourseStage(this.activeCourse!, data);
      this.records.countPlay(data, 'course-stage');
      // A stage given up keeps no stage record here, as when it shows no result.
      if (
        !data.practice &&
        (data.replay === undefined ||
          (!isReplayGivenUp(data.replay.play) &&
            !isBmsonRecoveryDisabled(data.replay.chart, data.replay.play.bmsonTotalMode)))
      )
        this.records.recordActiveCourseStage(courseStageRecordPlayFromResult(data), data.replay);
    }
    // Family dispatch for result. Only the LR2 / default split is modelled here — with a beatoraja result skin a play
    // shows its result on it (`showPlayResult`), a NONSTOP run too
    // (`showNonstopCourseResult`), and one whose theme has no result skin falls back to the built-in result with the
    // theme's jingles. Pick the LR2 result skin only when the family pick says so; defaulting strips the slot even if
    // the loaded theme has a result skin.
    const resultFamily = pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'result');
    // A course's results show the course on the skin (LR2 ops 280-293, texts 150-170): a stage's result at its stage,
    // the course result on the course-result skin.
    const courseInfo =
      mode.course ?? mode.nonstop?.info ?? (courseStage ? activeCourseInfo(this.activeCourse!) : undefined);
    const lr2ResultSkin =
      resultFamily !== 'lr2'
        ? undefined
        : presentation.courseResultSkin
          ? (this.lr2.courseResultSkin ?? this.lr2.resultSkin)
          : this.lr2.resultSkin;
    // R on the result plays the same chart again — only offered when the recorded play start is this chart's, and
    // never in a course (LR2 and beatoraja disable quick retry there), except that a NONSTOP run is stitched and played
    // again, as LR2 allows.
    const lastPlay = this.lastPlay();
    const retryTarget = resolveResultRetry({
      quickRetry: presentation.quickRetry,
      ...(mode.nonstop !== undefined ? { nonstopRetry: mode.nonstop.retry } : {}),
      chartId: data.chart.id,
      ...(lastPlay !== undefined ? { lastPlay: { chartId: lastPlay.chart.id, play: lastPlay } } : {}),
    });
    const retry =
      retryTarget?.kind === 'nonstop'
        ? retryTarget.retry
        : retryTarget?.kind === 'replay'
          ? (next: PlayerNavigation, asked?: { readonly sameArrangement?: boolean }) =>
              void this.playChart(
                next,
                retryTarget.play.chart,
                withSameArrangement(retryTarget.play.overrides, asked?.sameArrangement === true ? data : undefined),
              )
          : undefined;
    // The active theme's jingles: a beatoraja theme's when its result falls back to this view (a NONSTOP course on a
    // theme without a result skin).
    const themeJingles = {
      lr2: this.lr2.resultJingles(),
      beatoraja: this.beatoraja.beatorajaThemeBGM,
    };
    const jingles = resolveResultViewJingles(resultFamily, presentation.courseJingles, themeJingles);
    const onContinue = (): void => {
      if (courseStage && this.activeCourse !== undefined) {
        // The next stage does not show at once, and a live result screen would keep taking its clicks and keys (Enter /
        // Space / Escape) meanwhile, starting it over: it goes first.
        void this.leaveThen((next) => this.courseRoute.continueCourse(next));
        return;
      }
      void this.goOn(this.router.begin({ continuesRun: true }));
    };
    const onRetry =
      retry === undefined
        ? undefined
        : (asked?: { readonly sameArrangement?: boolean }): void => {
            // Straight back into the chart, skipping select and decide: the result screen (and its jingle) goes first.
            void this.leaveThen((next) => retry(next, asked));
          };
    const firstPlay = run === 'single' && this.countSinglePlay(data);
    // LR2 saves no score from two-player BATTLE: its replay is kept, its record and ranking are not.
    const recorded = !data.practice && data.secondPlayer === undefined;
    const kept =
      recorded &&
      (data.replay === undefined || !isBmsonRecoveryDisabled(data.replay.chart, data.replay.play.bmsonTotalMode))
        ? this.records.recordActivePlay(recordPlayFromResult(data), data.replay)
        : undefined;
    // A single play's slots, or the course run's; a course stage has none (beatoraja saves the course as one run).
    const replaySlots = run === 'single' ? this.playReplaySlots(data, kept) : mode.replaySlots;
    const builtInKit = this.router.play?.recording?.isRecording()
      ? (this.builtIn.recordableKit ?? this.builtIn.builtInKit)
      : this.builtIn.builtInKit;
    const kit: ResultSceneKit =
      lr2ResultSkin !== undefined ? { family: 'lr2', skin: this.lr2.startingSkin(lr2ResultSkin) } : builtInKit;
    // LR2 has counted the play into the totals by its result; beatoraja reads them on select alone.
    const shownFacts =
      chartFacts !== undefined && lr2ResultSkin !== undefined && lr2ResultSkin.dialect !== 'beatoraja'
        ? { ...chartFacts, playerTotals: this.records.playerTotals }
        : chartFacts;
    let sent: SentRanking;
    const resultScene = createResultScene(kit, {
      controls: this.controls(),
      volumes: this.sceneSettings.volumes,
      // The LR2 skin shows the course of the result (`result.course`): the stage's course, or the course run.
      result: lr2ResultSkin !== undefined && courseInfo !== undefined ? { ...data, course: courseInfo } : data,
      run,
      ...(mode.playChart !== undefined ? { playChart: mode.playChart } : {}),
      ...(shownFacts !== undefined ? { chartFacts: shownFacts } : {}),
      ranking: () => sent?.(),
      ...(this.scoreboard.playerName !== undefined ? { playerName: this.scoreboard.playerName } : {}),
      source: resolveChartSource(this.library.collection, data.chart),
      sounds: resolveResultSoundSet(resultFamily, themeJingles),
      // The chart's first-play result sound (KaleidBeat's `#RESULTFIRSTFILE`): a recorded play with no record before it.
      ...(kept !== undefined ? { firstPlay: kept.previous === undefined } : {}),
      audio: this.audio,
      ...resultSceneReplaySlots(replaySlots),
      gaugeGraphs: () => resolveResultGaugeGraphs(data),
      on: {
        continue: onContinue,
        ...(onRetry !== undefined ? { retry: onRetry } : {}),
        ...resultSaveReplay(replaySlots),
      },
    });
    // The play exits as the result enters; its audio tail rings on until it is disposed (`preserveAudioTail`).
    const shown = await navigation.show(resultScene, {
      role: 'result',
      resultRecordingEntranceMs: resultScene.recordingEntranceMs,
      playDispose: disposeKeepingAudioTail,
    });
    // A newer navigation that took the stage first keeps its own status; the play is still kept, saved and ranked.
    if (shown) {
      if (firstPlay) this.scoreboard.setFirstResult(true);
      // What the play did to its record, from the policy the record went through; the Scoreboard's line follows it.
      const record = run === 'single' ? describeResultRecord(data, kept !== undefined) : undefined;
      this.setPlayStatus(`Result: ${data.chart.title}${record !== undefined ? ` — ${record}` : ''}`);
      // The built-in, Native and LR2 skins have no replay-slot UI: the card stands in for one.
      if (replaySlots !== undefined) this.replaySlots.panel.showResult(replaySlots);
    }
    if (this.testHook !== undefined) {
      if (mode.course === undefined) this.testHook.recordReplay(data.replay);
      const family = lr2ResultSkin !== undefined ? 'lr2' : 'built-in';
      const jingle = this.nameResultJingle(data.cleared ? jingles.clearBGM : jingles.failBGM);
      if (shown) {
        this.testHook.recordResult(
          mode.courseLog !== undefined
            ? resultFromCourseLog(mode.courseLog.log, mode.courseLog.native, {
                family,
                playSeconds: data.playSeconds,
                jingle,
                ...(data.fromReplay === true ? { fromReplay: true } : {}),
              })
            : resultFromData(data, run, family, jingle),
        );
      }
    }
    // A course's stages are saved and ranked as the course, not one by one (a NONSTOP run's course log already was).
    if (!data.practice && presentation.quickRetry && mode.nonstop === undefined) {
      this.replayAutoSave.savePlay(data.replay);
      if (recorded) sent = this.scoreboard.maybeSubmit(data.replay, data.chart, data.score.exScore);
    }
    this.unlockOptions(navigation);
  }
}

/** The library's facts of a chart with `record` as the player's: a stage or a replay may be compared with another one. */
function factsWithRecord({ record: _own, ...facts }: SceneChartFacts, record: BestRecord | undefined): SceneChartFacts {
  return { ...facts, ...(record !== undefined ? { record } : {}) };
}

/** The result scene's replay slot states, when the run has slots. */
function resultSceneReplaySlots(slots: ResultReplaySlots | undefined): { replaySlots?: () => ReplaySlotState[] } {
  return slots !== undefined ? { replaySlots: () => slots.states() } : {};
}

/** The result scene's save into a replay slot (keys 1-4, a beatoraja skin's buttons), when the run has slots. */
function resultSaveReplay(slots: ResultReplaySlots | undefined): { saveReplay?: (slot: number) => void } {
  return slots !== undefined ? { saveReplay: (slot) => void slots.save(slot) } : {};
}

/**
 * A retry's overrides on the note arrangement of the play just finished (`played`), as beatoraja's REPLAY_SAME plays
 * it: only a live play's (not a replay's or an AUTO play's), and not an assisted one's, which beatoraja plays again on
 * a new arrangement (`MusicResult`: "アシストモード時は同じ譜面でリプレイできません"). Otherwise the overrides as they are.
 */
export function withSameArrangement<T extends { autoPlay: boolean; replay?: BeMusicReplay }>(
  overrides: T,
  played: Pick<PlayResult, 'replay' | 'fromReplay' | 'autoPlay'> | undefined,
): T & { fixedArrangement?: Pick<BeMusicReplay, 'chart' | 'play'> } {
  const replay = played?.replay;
  if (replay === undefined || played?.fromReplay === true || played?.autoPlay === true) return overrides;
  if (overrides.autoPlay || overrides.replay !== undefined) return overrides;
  if (!resolveReplayRecordPolicy(replay).updatesScore) return overrides;
  return { ...overrides, fixedArrangement: { chart: replay.chart, play: replay.play } };
}
