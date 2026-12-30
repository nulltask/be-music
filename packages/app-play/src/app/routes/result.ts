// The result route: the result screen (`createResultScene`) of a play, a course stage, a course run or a NONSTOP run,
// on the LR2 theme's result (or course-result) skin, the Be-Music Skin's, or the beatoraja theme's. Every one of them is
// built by `showResult`, whichever family draws it: what the play left (`PlaySettlement`) is settled before a skin is
// picked, and a family only changes how it reads. The play behind it exits as it enters and goes once it shows, its
// last samples ringing out. The screen leads on: the next stage of a course, R's retry, or back to the select screen.

import type { ResolvedPlayChart } from '@be-music/player-engine';
import type { AudioService } from '@be-music/player-browser/audio';
import { resolveChartSource, type SceneChartFacts } from '@be-music/player-browser/collection';
import {
  createBeatorajaResultLoadState,
  createResultScene,
  type PlayScene,
  type ResultSceneKit,
  type ResultSceneOptions,
  type ControlSettings,
} from '@be-music/player-browser/host';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import { resolveReplayRecordPolicy, type BestRecord } from '@be-music/player-engine/records';
import {
  resolveResultJingle,
  resolveResultJingles,
  systemSoundSetFromBeatoraja,
  type CourseView,
  type LibraryChart,
  type PlayOptions,
  type PlayResult,
  type PlayRunKind,
  type SystemSoundSet,
} from '@be-music/player-scene-model';
import { withoutUndefined } from '@be-music/shared-utils/core';
import { activeCourseInfo, resolveResultRetry } from '../../course-flow.ts';
import { resolveCourseTarget, resolveResultPresentation } from '../../course-result.ts';
import { pickActiveFamilyForScene } from '../../family-dispatch.ts';
import type { ScoreboardPanel } from '../../scoreboard-ui.ts';
import { resolveResultSoundSet } from '../../result-jingles.ts';
import type { CourseRunService } from '../../services/courses.ts';
import type { LibraryService } from '../../services/library.ts';
import { resolveResultGaugeGraphs } from '../../services/gauge-graphs.ts';
import type { ReplaySlotsPanel } from '../../replay-slots-panel.ts';
import type { SceneSettings } from '../../services/scene-settings.ts';
import type { BeatorajaThemeService } from '../../services/themes/beatoraja.ts';
import type { BuiltInThemeService } from '../../services/themes/built-in.ts';
import type { LR2ThemeService } from '../../services/themes/lr2.ts';
import { resultFromCourseLog, resultFromData, type TestHookRecorder } from '../../test-hook.ts';
import type { PlayerNavigation, PlayerRouter } from '../../types.ts';
import type { FamilyKits } from '../family-kits.ts';
import type { CourseResultLog, PlaySettlement, SettledPlay } from '../play-settlement.ts';
import type { PlayDispose } from '../scene-router.ts';
import type { CourseRoute } from './course.ts';
import type { LastPlay } from './play.ts';

/** Ends a play whose result shows: it exited as the result entered, and its last samples ring out. */
export const disposeKeepingAudioTail: PlayDispose<PlayScene> = (play) => play.dispose({ preserveAudioTail: true });

/**
 * A result to show. Every field is named, `undefined` where a run has none, so what one kind of run adds to its result
 * is decided for the others too.
 */
export interface ShownResult {
  /** What the result is of: it decides the course-result skin, the course jingles and whether R is offered. */
  readonly run: PlayRunKind;
  /**
   * The play, or the run read as one play. An EXPERT / GRADE run reads differently on a beatoraja skin
   * (`playResultFromCourseRun`); every other result is the same on every family.
   */
  readonly data: (family: 'beatoraja' | 'classic') => PlayResult;
  /** The course a stage is of, at that stage, or the course of the run, which the skins show. */
  readonly course: CourseView | undefined;
  /** An EXPERT / GRADE run's replay and native result, which the test hook reports. */
  readonly courseLog: CourseResultLog | undefined;
  /**
   * The chart as the play played it, which a skin's graphs plot: a NONSTOP run's stitched one, and for an EXPERT /
   * GRADE run the stage last played, which beatoraja's course result still holds.
   */
  readonly playChart: ResolvedPlayChart['chart'] | undefined;
  /** What R does on a NONSTOP run: the course is stitched and played again. A single play's is its last start. */
  readonly nonstopRetry: ((navigation: PlayerNavigation) => void) | undefined;
  /** What the play left ({@link PlaySettlement}). */
  readonly settled: SettledPlay;
}

export interface ResultRouteDeps {
  /** The player's keys the screen reads its control buttons by (`ControlSettings`), as it opens. */
  readonly controls: () => ControlSettings;
  /** The player's settings a skin's own controls show and change. */
  readonly sceneSettings: Pick<SceneSettings, 'volumes'>;
  /** The scene router: the play the result takes the stage from, and the navigation of where the result leads. */
  readonly router: Pick<PlayerRouter, 'begin' | 'play'>;
  /** The library: the chart's asset source. */
  readonly library: Pick<LibraryService, 'collection'>;
  /** What a play leaves behind, settled before its result shows. */
  readonly settlement: Pick<PlaySettlement, 'settlePlay' | 'settleStage'>;
  /** The card that shows the replay slots on the skins without a replay-slot UI of their own. */
  readonly replaySlotsPanel: Pick<ReplaySlotsPanel, 'showResult'>;
  /** The course run in progress, whose stage's result shows the course. */
  readonly courses: Pick<CourseRunService, 'active'>;
  /** Plays a course's next stage, or shows its course result, once a stage's result is dismissed. */
  readonly courseRoute: Pick<CourseRoute, 'continueCourse'>;
  /** The play options in force, whose target a beatoraja skin's course result is compared with. */
  readonly playOptions: { readonly current: Pick<PlayOptions, 'scoreTarget' | 'scoreTargetRate'> };
  /** The family the result is drawn by. */
  readonly familyKits: Pick<FamilyKits, 'familyDispatchState'>;
  /** The LR2 theme's result and course-result skins, and its jingles. */
  readonly lr2: Pick<LR2ThemeService, 'resultSkin' | 'courseResultSkin' | 'startingSkin' | 'resultJingles'>;
  /** The beatoraja theme's result entries, loaded as kits, and its jingles. */
  readonly beatoraja: Pick<BeatorajaThemeService, 'loadBeatorajaResultKit' | 'beatorajaThemeBGM'>;
  /** The Be-Music Skin the built-in family draws with, and the one a video recording draws with. */
  readonly builtIn: Pick<BuiltInThemeService, 'builtInKit' | 'recordableKit'>;
  /** The signed-in player's name, and the sign-in the player's first result offers. */
  readonly scoreboard: Pick<ScoreboardPanel, 'playerName' | 'setFirstResult'>;
  readonly audio: AudioService;
  /** `window.__beMusicTest`, when installed: every result screen shown. */
  readonly testHook: Pick<TestHookRecorder, 'recordResult'> | undefined;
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

/** What a result screen shows of the play, which a beatoraja skin's script reads as the skin loads too. */
type ShownFacts = Pick<ResultSceneOptions, 'result' | 'playChart' | 'chartFacts' | 'previousBest' | 'playerName'>;

/** A result ready for its screen: the skin it is drawn with, what it shows and the sounds it plays. */
interface ResultScreen {
  readonly kit: ResultSceneKit;
  readonly facts: ShownFacts;
  readonly sounds: SystemSoundSet;
}

/** A play's, a course's or a NONSTOP run's result screen, and where it leads. */
export class ResultRoute {
  private readonly deps: ResultRouteDeps;

  public constructor(deps: ResultRouteDeps) {
    this.deps = deps;
  }

  /**
   * The result of a single play, a replay or a course stage. What the play did is kept, saved and sent either way; the
   * screen shows only while `navigation` is the newest.
   */
  public async showPlayResult(
    navigation: PlayerNavigation,
    data: PlayResult,
    options: {
      courseStage: boolean;
      /** The chart as the play played it, which a skin's graphs plot. */
      played: ResolvedPlayChart | undefined;
    },
  ): Promise<void> {
    const active = options.courseStage ? this.deps.courses.active : undefined;
    const { settlement } = this.deps;
    const settled = active !== undefined ? settlement.settleStage(active, data) : settlement.settlePlay(data);
    await this.showResult(navigation, {
      run: active !== undefined ? 'stage' : 'single',
      data: () => data,
      course: active !== undefined ? activeCourseInfo(active) : undefined,
      courseLog: undefined,
      playChart: options.played?.chart,
      nonstopRetry: undefined,
      settled,
    });
  }

  /**
   * Shows a result that was settled, on the family the result screen takes, whichever family drew the play: each screen
   * of a theme takes its own skin, as in beatoraja and LR2. A beatoraja theme without a result skin, or whose result
   * skin does not load, shows the built-in result, as beatoraja falls back to its default skin (`SkinLoader.load`).
   */
  public async showResult(navigation: PlayerNavigation, shown: ShownResult): Promise<void> {
    try {
      await this.showScreen(navigation, shown);
    } finally {
      shown.settled.send();
      // The play is over, and its options with it, unless a newer navigation has started another play meanwhile.
      if (navigation.current) this.deps.unlockReplayOptions();
    }
  }

  private async showScreen(navigation: PlayerNavigation, shown: ShownResult): Promise<void> {
    const { run, settled } = shown;
    const { replaySlots } = settled;
    const screen = await this.prepareScreen(shown);
    // Something newer took over while the skin loaded.
    if (!navigation.current) return;
    const { kit, facts, sounds } = screen;
    const { result } = facts;
    const retry = this.retryOf(shown, result);
    const resultScene = createResultScene(
      kit,
      withoutUndefined<ResultSceneOptions>({
        keyTarget: undefined,
        now: undefined,
        gamepad: undefined,
        shouldSkipGamepad: undefined,
        controls: this.deps.controls(),
        volumes: this.deps.sceneSettings.volumes,
        result,
        run,
        source: resolveChartSource(this.deps.library.collection, result.chart),
        playChart: facts.playChart,
        chartFacts: facts.chartFacts,
        previousBest: facts.previousBest,
        playerName: facts.playerName,
        // The chart's first-play result sound (KaleidBeat's `#RESULTFIRSTFILE`).
        firstPlay: settled.firstPlay,
        ranking: settled.ranking,
        sounds,
        audio: this.deps.audio,
        replaySlots: replaySlots !== undefined ? () => replaySlots.states() : undefined,
        gaugeGraphs: () => resolveResultGaugeGraphs(result),
        on: {
          continue: () => this.leaveResult(run),
          ...(retry !== undefined ? { retry } : {}),
          ...(replaySlots !== undefined ? { saveReplay: (slot: number) => void replaySlots.save(slot) } : {}),
        },
      }),
    );
    // The play exits as the result enters; its audio tail rings on until it is disposed (`preserveAudioTail`).
    const onStage = await navigation.show(resultScene, {
      role: 'result',
      resultRecordingEntranceMs: resultScene.recordingEntranceMs,
      playDispose: disposeKeepingAudioTail,
    });
    // A newer navigation that took the stage first keeps its own status.
    if (!onStage) return;
    if (settled.firstResult) this.deps.scoreboard.setFirstResult(true);
    // What the play did to its record, from the policy the record went through; the Scoreboard's line follows it.
    this.deps.setPlayStatus(
      `Result: ${result.chart.title}${settled.record !== undefined ? ` — ${settled.record}` : ''}`,
    );
    // The built-in, Native and LR2 skins have no replay-slot UI: the card stands in for one.
    if (replaySlots !== undefined && kit.family !== 'beatoraja') this.deps.replaySlotsPanel.showResult(replaySlots);
    this.reportResult(shown, screen);
  }

  /** The skin the result is drawn with and what it shows, by the family picked for the result screen. */
  private async prepareScreen(shown: ShownResult): Promise<ResultScreen> {
    const { courseResultSkin } = resolveResultPresentation(shown.run);
    const family = pickActiveFamilyForScene(this.deps.familyKits.familyDispatchState(), 'result');
    if (family === 'beatoraja') {
      const result = this.withCourseTarget(shown, resultOf(shown, 'beatoraja'));
      const facts = this.factsOf(shown, result, 'beatoraja');
      // The skin loads with the result at hand, as beatoraja's does: its script may lay the screen out by the score.
      const kit = await this.deps.beatoraja.loadBeatorajaResultKit(
        result.chart,
        courseResultSkin,
        createBeatorajaResultLoadState(facts),
      );
      // beatoraja plays every result from its theme's one set: a course run's `course_clear` / `course_fail`, falling
      // back to the clear / fail ones, else the generic `result` one.
      const sounds = systemSoundSetFromBeatoraja({ bgm: this.deps.beatoraja.beatorajaThemeBGM });
      if (kit !== undefined) return { kit, facts, sounds };
    }
    const { lr2 } = this.deps;
    const lr2Skin =
      family !== 'lr2' ? undefined : courseResultSkin ? (lr2.courseResultSkin ?? lr2.resultSkin) : lr2.resultSkin;
    const readsAs = lr2Skin === undefined ? 'built-in' : lr2Skin.dialect === 'beatoraja' ? 'beatoraja-csv' : 'lr2';
    return {
      kit: lr2Skin !== undefined ? { family: 'lr2', skin: lr2.startingSkin(lr2Skin) } : this.builtInKit(),
      facts: this.factsOf(shown, resultOf(shown, 'classic'), readsAs),
      sounds: resolveResultSoundSet(family, {
        lr2: lr2.resultJingles(),
        beatoraja: this.deps.beatoraja.beatorajaThemeBGM,
      }),
    };
  }

  /** The Be-Music Skin, the one a video is recorded with while the play is being recorded. */
  private builtInKit(): ResultSceneKit {
    const { builtIn, router } = this.deps;
    return router.play?.recording?.isRecording() ? builtIn.recordableKit : builtIn.builtInKit;
  }

  /**
   * What the skin shows of the play, by whose rules it reads: beatoraja's (its own skins, and LR2 CSV skins written for
   * it), LR2's, or the Be-Music Skin's.
   */
  private factsOf(
    { run, playChart, settled }: ShownResult,
    result: PlayResult,
    readsAs: 'beatoraja' | 'beatoraja-csv' | 'lr2' | 'built-in',
  ): ShownFacts {
    const { chartFacts, playerTotals, previousBest } = settled;
    const { playerName } = this.deps.scoreboard;
    const comparesWithOldScore = readsAs === 'beatoraja' || readsAs === 'beatoraja-csv';
    return withoutUndefined<ShownFacts>({
      result,
      // LR2's course result is of no one chart.
      playChart: run === 'course' && readsAs !== 'beatoraja' ? undefined : playChart,
      chartFacts:
        chartFacts === undefined
          ? undefined
          : comparesWithOldScore
            ? factsWithRecord(chartFacts, previousBest)
            : // LR2 has counted the play into the totals by its result; beatoraja reads them on select alone.
              readsAs === 'lr2' && playerTotals !== undefined
              ? { ...chartFacts, playerTotals }
              : chartFacts,
      previousBest: comparesWithOldScore ? previousBest : undefined,
      playerName,
    });
  }

  /**
   * The target a beatoraja skin compares a course's or a NONSTOP run's result with (`resolveCourseTarget`); a play
   * carries the one it was paced against.
   */
  private withCourseTarget({ run, settled }: ShownResult, result: PlayResult): PlayResult {
    if (run !== 'course' && run !== 'nonstop') return result;
    const target = resolveCourseTarget(this.deps.playOptions.current, {
      totalNotes: result.score.total,
      ...(settled.previousBest?.exScore !== undefined ? { bestEXScore: settled.previousBest.exScore } : {}),
    });
    return { ...result, target };
  }

  /**
   * R on the result: the same chart again, offered only when the recorded play start is this chart's and never in a
   * course, as LR2 and beatoraja disable quick retry there; a NONSTOP run is stitched and played again, as LR2 allows.
   * Straight back into the chart, skipping select and decide: the result screen (and its jingle) goes first.
   */
  private retryOf(
    { run, nonstopRetry }: ShownResult,
    result: PlayResult,
  ): ((asked?: { readonly sameArrangement?: boolean }) => void) | undefined {
    const lastPlay = this.deps.lastPlay();
    const target = resolveResultRetry({
      quickRetry: resolveResultPresentation(run).quickRetry,
      ...(nonstopRetry !== undefined ? { nonstopRetry } : {}),
      chartId: result.chart.id,
      ...(lastPlay !== undefined ? { lastPlay: { chartId: lastPlay.chart.id, play: lastPlay } } : {}),
    });
    if (target === undefined) return undefined;
    if (target.kind === 'nonstop') return () => void this.leaveThen(target.retry);
    const { chart, overrides } = target.play;
    return (asked) =>
      void this.leaveThen(
        (next) =>
          void this.deps.playChart(
            next,
            chart,
            withSameArrangement(overrides, asked?.sameArrangement === true ? result : undefined),
          ),
      );
  }

  /** The result dismissed: a stage's leads to the next stage or the course result, any other on (`goOn`). */
  private leaveResult(run: PlayRunKind): void {
    if (run !== 'stage') {
      void this.deps.goOn(this.deps.router.begin({ continuesRun: true }));
      return;
    }
    // The next stage does not show at once, and a live result screen would keep taking its clicks and keys (Enter /
    // Space / Escape) meanwhile, starting it over: it goes first.
    void this.leaveThen((next) => {
      if (!this.deps.courseRoute.continueCourse(next)) void this.deps.goOn(next);
    });
  }

  /**
   * Takes the screen showing off the stage and disposes it (a result screen), then runs `next` (the next stage, a
   * retry) in the same navigation, unless a newer one has begun meanwhile. `next` may take a while to show anything,
   * and a live screen would keep taking its keys and clicks meanwhile, starting it over. The result screen asks for it,
   * so it carries the run on.
   */
  private async leaveThen(next: (navigation: PlayerNavigation) => unknown): Promise<void> {
    const navigation = this.deps.router.begin({ continuesRun: true });
    if (await navigation.leave()) next(navigation);
  }

  /** Tells the test hook of the result on the stage. */
  private reportResult({ run, courseLog }: ShownResult, { kit, facts, sounds }: ResultScreen): void {
    const { testHook } = this.deps;
    if (testHook === undefined) return;
    const { result } = facts;
    const jingles = resolveResultJingles([sounds], resolveResultPresentation(run).courseJingles);
    const jingle = this.deps.nameResultJingle(resolveResultJingle(jingles, result.cleared)?.bytes);
    testHook.recordResult(
      courseLog !== undefined
        ? resultFromCourseLog(courseLog.log, courseLog.native, {
            family: kit.family,
            playSeconds: result.playSeconds,
            jingle,
            ...(result.fromReplay === true ? { fromReplay: true } : {}),
          })
        : resultFromData(result, run, kit.family, jingle),
    );
  }
}

/** The result as a skin of `family` shows it, with the course it is of. */
function resultOf({ data, course }: ShownResult, family: 'beatoraja' | 'classic'): PlayResult {
  const result = data(family);
  return course !== undefined && result.course === undefined ? { ...result, course } : result;
}

/** The library's facts of a chart with `record` as the player's: a stage or a replay may be compared with another one. */
function factsWithRecord({ record: _own, ...facts }: SceneChartFacts, record: BestRecord | undefined): SceneChartFacts {
  return { ...facts, ...(record !== undefined ? { record } : {}) };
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
