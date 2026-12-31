import type { LR2Skin } from '@be-music/skin-lr2';
import { clampFloatingHiSpeed } from '@be-music/player-scene-model';
// The play route: the play screen (`createPlayScene`), whichever family draws it. A chart plays at once (no decide
// screen, a retry, F5, a course stage, a NONSTOP run or a replay): the select screen goes off the stage, kept, the play
// takes it and loads there, then starts. The decide route (`decide.ts`) has the play made here and loads it behind its
// screen. Every play is made with the play options in force, and leads to its result (`result.ts`), to the next stage
// of a course, or back to the select screen.

import type { ResolvedPlayChart } from '@be-music/player-engine';
import { resolvePlayChart, isReplayGivenUp } from '@be-music/player-engine/replay';
import type { AudioService } from '@be-music/player-browser/audio';
import { resolveChartSource, type ChartFileHashes, type SceneChartFacts } from '@be-music/player-browser/collection';
import {
  createPlayScene,
  PlayOptionMismatchError,
  type GhostSource,
  type PixiSceneHost,
  type PlayScene,
  type PlaySceneEvents,
  type PlaySceneKit,
  type PlaySceneOptions,
  type PlaySceneSettings,
  type SelectScene,
  type SkinAdjust,
} from '@be-music/player-browser/host';
import { logger } from '@be-music/player-browser';
import type { ReplayRecorderInfo } from '@be-music/player-engine/replay';
import {
  snapHiSpeed,
  type LibraryChart,
  type RankingScoreTarget,
  type PlayOptions,
  type PlayResult,
  type PracticeRange,
} from '@be-music/player-scene-model';
import {
  courseGoesOnAfter,
  courseReplayStageGivenUp,
  givenUpStageShowsResult,
  type ActiveCourse,
} from '../../course-flow.ts';
import { skipsCourseStageResult } from '../../course-result.ts';
import { withoutUndefined } from '@be-music/shared-utils/core';
import { sanitizeFilenameStem } from '../../player-utils.ts';
import { resolvePlayLayoutMode, type DeviceProfile } from '../../device-profile.ts';
import { Latest } from '../../latest.ts';
import { allowsLiveTempo, describePlayingStatus, tempoPercentFromTempo } from '../../play-tempo-settings.ts';
import { startAutomaticRecording, type RecordingDeps } from '../../recording-controller.ts';
import type { ScoreboardPanel } from '../../scoreboard-ui.ts';
import type { CourseRunService } from '../../services/courses.ts';
import type { LibraryService } from '../../services/library.ts';
import type { ReleaseLoadFailure } from '../../services/release-load-failure.ts';
import {
  createGhostSource,
  createBestScoreReplaySource,
  ghostModeDrawsOnPlayfield,
  toGhostPresentationMode,
  type GhostSourceDeps,
} from '../../services/ghost.ts';
import type { PlayOptionsService } from '../../services/play-options.ts';
import type { RecordsService } from '../../services/records.ts';
import type { SceneSettings } from '../../services/scene-settings.ts';
import { libraryChartReplaySlotTarget } from '../../services/replay-slots.ts';
import {
  resolveRankingTargetEXScore,
  resolveRivalIndexRankingTargetEXScore,
  resolveRivalRankingTargetEXScore,
  type FetchRivalOrder,
  type RankingPage,
} from '../../services/ranking-target.ts';
import type { BeatorajaPlayEntry, BeatorajaThemeService } from '../../services/themes/beatoraja.ts';
import { chartCopiesItself, courseStageRecordKey, playRecordKey } from '../../chart-best-records.ts';
import type { TestHookRecorder } from '../../test-hook.ts';
import type { PlayerGUIState, PlayerNavigation, PlayerRouter, PlayAppElements } from '../../types.ts';
import type { OptionsDialog } from '../../ui/options/index.ts';
import type { FamilyKits, ResolvedPlayKit } from '../family-kits.ts';
import { isAutoPlay, playAgain, PLAY_RULES, replayOf, resolvePlay, type Play, type PlayStart } from '../play-kind.ts';
import { resolvePlaySceneOptions, type PlaySceneGUIState } from '../play-scene-options.ts';
import type { PlaySettlement } from '../play-settlement.ts';
import type { CourseRoute } from './course.ts';
import { playingFamily } from './decide.ts';
import type { NonstopRoute } from './nonstop.ts';
import { disposeKeepingAudioTail, type ResultRoute } from './result.ts';
import { practiceBestEXScore } from '../../ui/practice-bars-model.ts';
import type { SelectRoute } from './select.ts';

const ghostLog = logger('gameplay');

/** A play started and its chart: what R on its result plays again. */
export interface LastPlay {
  readonly chart: LibraryChart;
  readonly play: Play;
}

/**
 * What a play puts in force as it takes the stage ({@link PlayRoute.latchPlay}), worked out as it is made: its start
 * (R's retry, the test hook's `play`), the record keys its result is kept under, and its beatoraja play entry.
 */
interface PlayLatches {
  readonly lastPlay: LastPlay;
  readonly playRecordKey: string | undefined;
  readonly stageRecordKey: string | undefined;
  readonly beatorajaPlay: BeatorajaPlayEntry | undefined;
}

export interface PlayRouteDeps {
  /** The player's settings a skin's own controls show and change. */
  readonly sceneSettings: Pick<SceneSettings, 'volumes' | 'savesScore'>;
  /** The scene router: the select scene it keeps, the play it holds, and the navigation of where a play leads. */
  readonly router: Pick<PlayerRouter, 'select' | 'play' | 'begin'>;
  /**
   * The select route: where its screen was, for its next showing to come back to, and where a chart that cannot play
   * leads (`goOn`).
   */
  readonly selectRoute: Pick<SelectRoute, 'lastSelectNavigation' | 'goOn'>;
  /** The page: the shell's `playing` class. */
  readonly elements: Pick<PlayAppElements, 'shell'>;
  /** The library: the chart's asset source. */
  readonly library: Pick<LibraryService, 'collection' | 'needsRegistryChart' | 'loadRegistryChart'>;
  /** The chart hashes the play's log records, and the record keys of the play in flight. */
  readonly records: Pick<
    RecordsService,
    'resolveChartHashes' | 'lookupChartBestRecord' | 'peekCourseRecord' | 'activePlayRecordKey' | 'activeStageRecordKey'
  >;
  /** Settles what shows no result: a course stage passed over or given up, and a single play given up. */
  readonly settlement: Pick<PlaySettlement, 'settleStage' | 'settleGivenUpPlay' | 'countGivenUpStage'>;
  /** The signed-in player's name, which the skins show. */
  readonly scoreboard: Pick<ScoreboardPanel, 'playerName'>;
  /** The kit the play is drawn with. */
  readonly familyKits: Pick<FamilyKits, 'resolvePlayKit' | 'selectSoundSet'>;
  /** The beatoraja play entry in force, which the Options dialog's skin pickers and the skin-options panel apply to. */
  readonly beatoraja: Pick<BeatorajaThemeService, 'activeBeatorajaPlay'>;
  /** The course run in progress: a stage's lane limits, and giving the course up. */
  readonly courses: Pick<CourseRunService, 'active' | 'giveUp' | 'abandonRun'>;
  /** A course's next stage, and its course result. */
  readonly courseRoute: Pick<CourseRoute, 'continueCourse' | 'showCourseResult'>;
  /** A NONSTOP run's result, and its restitch on F5. */
  readonly nonstopRoute: Pick<NonstopRoute, 'showNonstopCourseResult' | 'startNonstopCourse'>;
  /** The play's result, on the skin the result screen takes. */
  readonly results: Pick<ResultRoute, 'showPlayResult'>;
  /** The play options in force: the covers, HS-FIX, BGA and score graph the play is made with. */
  readonly playOptions: Pick<PlayOptionsService, 'current'> &
    Partial<Pick<PlayOptionsService, 'arrangementFor' | 'rememberArrangement'>>;
  /** The Options dialog's state: the lane, gauge, tempo, audio and debug options the play is made with. */
  readonly guiState: PlaySceneGUIState &
    Pick<PlayerGUIState, 'courseAutoAdvance' | 'playLayout' | 'ghost' | 'ghostMode'>;
  /**
   * Where a ghost's replay is read from (the replay slots, the Scoreboard, a picked replay file); a source it has no
   * reader for shows no ghost.
   */
  readonly ghostSources?: GhostSourceDeps;
  /**
   * Reads a stretch of a chart's Scoreboard ranking, for the score target's ranking places; without it they show
   * nothing. `board` `'rivals'` reads the ranking of the signed-in player's rivals instead of everyone's.
   */
  readonly fetchRankingPage?: (
    chartFingerprint: string,
    offset: number,
    limit: number,
    board: RankingScoreTarget['board'],
  ) => Promise<RankingPage | undefined>;
  /** Reads the player's rivals in their own order, for `RIVAL_<n>`; without it that target shows nothing. */
  readonly fetchRivalOrder?: FetchRivalOrder;
  /** The Options dialog: the compressor's tuned parameters, and the hi-speed slider. */
  readonly optionsDialog: OptionsDialog;
  /** The compressor architecture every play mounts with (`?compressor=`). */
  readonly compressorMode: 'split' | 'legacy';
  /** The device: the built-in play's layout follows it. */
  readonly deviceProfile: DeviceProfile;
  /** What the player and the library have on a chart, which the screens of a classic skin show. */
  readonly chartFacts: (chartEntry: LibraryChart) => SceneChartFacts;
  readonly audio: AudioService;
  /** The host the play shows on: it builds its layers as it loads. */
  readonly sceneHost: PixiSceneHost;
  /** This app as the recorder of its replays. */
  readonly replayRecorder: Omit<ReplayRecorderInfo, 'engine'>;
  /** `window.__beMusicTest`, when installed: the replay of a stage that shows no result. */
  readonly testHook: Pick<TestHookRecorder, 'recordReplay'> | undefined;
  /** The video recording's deps: automatic recording starts with the play. */
  readonly recordingDeps: () => RecordingDeps;
  /** Names the next saved recording after the chart. */
  readonly setRecordingFilenameBase: (base: string) => void;
  readonly setStatus: (text: string) => void;
  /** Shows a status about the play, which the select screen replaces when it comes back. */
  readonly setPlayStatus: (text: string) => void;
  /** Latches the options a play takes for it, and disables their controls. */
  readonly lockReplayOptionsForPlay: (liveTempo?: boolean) => void;
  /** Re-enables the options a play latched. */
  readonly unlockReplayOptions: () => void;
  /** Tells why a Registry chart did not load; Try again is offered with `retry`, for a failure that may pass. */
  readonly showChartLoadFailure: (failure: ReleaseLoadFailure, retry?: () => void) => void;
  readonly showSelect: (navigation: PlayerNavigation) => Promise<void>;
  /** The bars a PRACTICE play of the chart loops, as picked on its score (`PracticeBarsMemory`); none loops it whole. */
  readonly practiceRange?: (chartEntry: LibraryChart) => PracticeRange | undefined;
  /** Whether the chart was last started without practice on the PRACTICE bar picker, so it plays as a regular play. */
  readonly practiceSkipped?: (chartEntry: LibraryChart) => boolean;
  /** The share of the chart's notes a PRACTICE play loops (`PracticeBarsMemory.noteShareFor`), 1 for the whole chart. */
  readonly practiceNoteShare?: (chartEntry: LibraryChart) => number;
  /** Names the selected options a chart cannot be played with; `onClose` runs once the player dismisses it. */
  readonly showPlayOptionMismatch: (options: readonly string[], onClose: () => void) => void;
  /** Keeps a play option for every screen and play, and pushes it to the select screen. */
  readonly setPlayOptions: (changes: Partial<PlayOptions>) => void;
  /** A play has taken the stage, with what it was made with in force. */
  readonly playShown?: () => void;
}

/** What a play's exit, finish and restart callbacks need from the play {@link PlayRoute.buildPlayScene} made. */
interface PlayCallbackContext {
  readonly chartEntry: LibraryChart;
  readonly play: Play;
  readonly playOptions: PlayOptionsService['current'];
}

/** A start, with the chart as a decide screen drew it when the play goes with one. */
type DrawnPlayStart = PlayStart & { readonly preResolved?: ResolvedPlayChart };

/** A play, from its start to where it leads. */
export class PlayRoute {
  /**
   * The chart and the play of the most recent start (LR2 / default and beatoraja alike), so the result screen's R key can
   * start the same chart again. The play's kind was decided as it was made, so a retry keeps AUTO even when the toggle
   * changes on the result screen; the remaining play options are read from the GUI state as on any play start. Set as the
   * play takes the stage ({@link latchPlay}), not as it is made.
   */
  public lastPlay: LastPlay | undefined;
  /** What each play made and not yet on the stage puts in force once it takes it ({@link latchPlay}). */
  private readonly latches = new WeakMap<PlayScene, PlayLatches>();
  /** The player's move and scale of the play skin (LR2's 1 / 2 + the arrows), kept from play to play. */
  private skinAdjust: SkinAdjust | undefined;
  /**
   * The chart the latest play was made for and what it was started with, so a family change during that play can resolve
   * the same chart's kit without starting the play again.
   */
  private liveDrawing:
    | {
        chart: LibraryChart;
        start: DrawnPlayStart;
        /** The LR2 skin it is drawn with. */
        lr2Skin?: LR2Skin;
      }
    | undefined;
  /** The family changes of the play on the stage ({@link switchPlayFamily}): the one picked last stays. */
  private readonly familySwitches = new Latest();
  private readonly router: PlayRouteDeps['router'];
  private readonly selectRoute: PlayRouteDeps['selectRoute'];
  private readonly elements: PlayRouteDeps['elements'];
  private readonly library: PlayRouteDeps['library'];
  private readonly records: PlayRouteDeps['records'];
  private readonly settlement: PlayRouteDeps['settlement'];
  private readonly scoreboard: PlayRouteDeps['scoreboard'];
  private readonly familyKits: PlayRouteDeps['familyKits'];
  private readonly beatoraja: PlayRouteDeps['beatoraja'];
  private readonly courses: PlayRouteDeps['courses'];
  private readonly courseRoute: PlayRouteDeps['courseRoute'];
  private readonly nonstopRoute: PlayRouteDeps['nonstopRoute'];
  private readonly results: PlayRouteDeps['results'];
  private readonly playOptions: PlayRouteDeps['playOptions'];
  private readonly guiState: PlayRouteDeps['guiState'];
  private readonly ghostSources: PlayRouteDeps['ghostSources'];
  private readonly fetchRankingPage: PlayRouteDeps['fetchRankingPage'];
  private readonly fetchRivalOrder: PlayRouteDeps['fetchRivalOrder'];
  private readonly optionsDialog: PlayRouteDeps['optionsDialog'];
  private readonly sceneSettings: PlayRouteDeps['sceneSettings'];
  private readonly compressorMode: PlayRouteDeps['compressorMode'];
  private readonly deviceProfile: PlayRouteDeps['deviceProfile'];
  private readonly chartFacts: PlayRouteDeps['chartFacts'];
  private readonly audio: PlayRouteDeps['audio'];
  private readonly sceneHost: PlayRouteDeps['sceneHost'];
  private readonly replayRecorder: PlayRouteDeps['replayRecorder'];
  private readonly testHook: PlayRouteDeps['testHook'];
  private readonly recordingDeps: PlayRouteDeps['recordingDeps'];
  private readonly setRecordingFilenameBase: PlayRouteDeps['setRecordingFilenameBase'];
  private readonly setStatus: PlayRouteDeps['setStatus'];
  private readonly setPlayStatus: PlayRouteDeps['setPlayStatus'];
  private readonly lockReplayOptionsForPlay: PlayRouteDeps['lockReplayOptionsForPlay'];
  private readonly unlockReplayOptions: PlayRouteDeps['unlockReplayOptions'];
  private readonly showChartLoadFailure: PlayRouteDeps['showChartLoadFailure'];
  private readonly showSelect: PlayRouteDeps['showSelect'];
  private readonly practiceRange: PlayRouteDeps['practiceRange'];
  private readonly practiceSkipped: PlayRouteDeps['practiceSkipped'];
  private readonly practiceNoteShare: PlayRouteDeps['practiceNoteShare'];
  private readonly showPlayOptionMismatch: PlayRouteDeps['showPlayOptionMismatch'];
  private readonly setPlayOptions: PlayRouteDeps['setPlayOptions'];
  private readonly playShown: PlayRouteDeps['playShown'];

  public constructor(deps: PlayRouteDeps) {
    this.router = deps.router;
    this.selectRoute = deps.selectRoute;
    this.elements = deps.elements;
    this.library = deps.library;
    this.records = deps.records;
    this.settlement = deps.settlement;
    this.scoreboard = deps.scoreboard;
    this.familyKits = deps.familyKits;
    this.beatoraja = deps.beatoraja;
    this.courses = deps.courses;
    this.courseRoute = deps.courseRoute;
    this.nonstopRoute = deps.nonstopRoute;
    this.results = deps.results;
    this.playOptions = deps.playOptions;
    this.guiState = deps.guiState;
    this.ghostSources = deps.ghostSources;
    this.fetchRankingPage = deps.fetchRankingPage;
    this.fetchRivalOrder = deps.fetchRivalOrder;
    this.optionsDialog = deps.optionsDialog;
    this.sceneSettings = deps.sceneSettings;
    this.compressorMode = deps.compressorMode;
    this.deviceProfile = deps.deviceProfile;
    this.chartFacts = deps.chartFacts;
    this.audio = deps.audio;
    this.sceneHost = deps.sceneHost;
    this.replayRecorder = deps.replayRecorder;
    this.testHook = deps.testHook;
    this.recordingDeps = deps.recordingDeps;
    this.setRecordingFilenameBase = deps.setRecordingFilenameBase;
    this.setStatus = deps.setStatus;
    this.setPlayStatus = deps.setPlayStatus;
    this.lockReplayOptionsForPlay = deps.lockReplayOptionsForPlay;
    this.unlockReplayOptions = deps.unlockReplayOptions;
    this.showChartLoadFailure = deps.showChartLoadFailure;
    this.showSelect = deps.showSelect;
    this.practiceRange = deps.practiceRange;
    this.practiceSkipped = deps.practiceSkipped;
    this.practiceNoteShare = deps.practiceNoteShare;
    this.showPlayOptionMismatch = deps.showPlayOptionMismatch;
    this.setPlayOptions = deps.setPlayOptions;
    this.playShown = deps.playShown;
  }

  /** The select screen (`createSelectScene`), whichever family draws it, kept by the router across the other screens. */
  private get selectView(): SelectScene | undefined {
    return this.router.select;
  }

  /**
   * The ghost a play of `chartEntry` shows (`services/ghost.ts`): the source "Ghost" picks, shown as "Ghost mode" says,
   * for the kinds of play that may have one. A mode that draws a field of its own (the second playfield, the
   * lane overlay) is for the built-in family only; a pacemaker goes to every family. The play itself leaves the ghost
   * out where it has no room.
   */
  private resolveGhost(
    chartEntry: LibraryChart,
    family: PlaySceneKit['family'],
    play: Play,
  ): Pick<PlaySceneSettings, 'ghost' | 'ghostMode'> {
    const { ghost, ghostMode } = this.guiState;
    if (ghost === 'OFF' || this.ghostSources === undefined) return {};
    const leftOut = (reason: string): Pick<PlaySceneSettings, 'ghost' | 'ghostMode'> => {
      ghostLog.info(`ghost ${ghost} left out: ${reason}`);
      return {};
    };
    if (family !== 'built-in' && ghostModeDrawsOnPlayfield(ghostMode))
      return leftOut(`ghost mode ${ghostMode} needs the built-in skin, not ${family}`);
    if (!PLAY_RULES[play.kind].ghost) return leftOut(`a ${play.kind} play has none`);
    const target = libraryChartReplaySlotTarget(chartEntry);
    if (target === undefined) return leftOut('the chart has no fingerprint');
    const source = createGhostSource(ghost, target, this.ghostSources);
    if (source === undefined)
      return leftOut(
        target.id.startsWith('sha256:') ? `the Scoreboard does not know chart ${target.id}` : 'nothing to read it from',
      );
    return { ghost: source, ghostMode: toGhostPresentationMode(ghostMode) };
  }

  /**
   * The replay the best score on `chartEntry` was made in, for the pacemakers of the classic skins. The built-in screens
   * pace by a share of the score.
   */
  private resolveBestScoreReplay(
    chartEntry: LibraryChart,
    family: PlaySceneKit['family'],
    bestEXScore: number,
  ): GhostSource | undefined {
    const replays = this.ghostSources?.replays;
    if (family === 'built-in' || bestEXScore === 0 || replays === undefined) return undefined;
    const target = libraryChartReplaySlotTarget(chartEntry);
    return target && createBestScoreReplaySource(replays, target, bestEXScore);
  }

  /**
   * The score at a ranking target's place on the chart's Scoreboard ranking, counted from the best record for NEXT;
   * a rival target's among the player's rivals and their own best record, when there is one.
   * The Scoreboard keys charts by their chart fingerprint, so a chart with only a file hash has no ranking.
   */
  private rankingTargetOf(
    chartEntry: LibraryChart,
  ): ((target: RankingScoreTarget) => Promise<number | undefined>) | undefined {
    const fetchPage = this.fetchRankingPage;
    const chart = libraryChartReplaySlotTarget(chartEntry);
    if (fetchPage === undefined || chart === undefined || chart.id.startsWith('sha256:')) return undefined;
    return (target) => {
      const best = this.records.lookupChartBestRecord(chartEntry)?.exScore;
      const page = (offset: number, limit: number) => fetchPage(chart.id, offset, limit, target.board);
      if (target.kind === 'INDEX') {
        const fetchOrder = this.fetchRivalOrder;
        return fetchOrder === undefined
          ? Promise.resolve(undefined)
          : resolveRivalIndexRankingTargetEXScore(target, fetchOrder, page);
      }
      return target.board === 'rivals'
        ? resolveRivalRankingTargetEXScore(target, best, page)
        : resolveRankingTargetEXScore(target, best ?? 0, page);
    };
  }

  /** The play (`createPlayScene`), whichever family draws it: loading behind a decide screen, or on the stage. */
  private get gameplayView(): PlayScene | undefined {
    return this.router.play;
  }

  /** The EXPERT / GRADE course being played, between its stages (the course run service's). */
  private get activeCourse(): ActiveCourse | undefined {
    return this.courses.active;
  }

  /**
   * Makes the play scene for `song` with `kit` (`resolvePlayKit`: built-in, LR2 or beatoraja) and the current option
   * snapshot (`createPlayScene`). Every family shares every other option, so `preloadGameplay` and `playChart` marshal
   * them in one place. Making a play puts nothing in force: it may load behind a decide screen that is backed out of.
   * It does so as it takes the stage ({@link latchPlay}).
   */
  public buildPlayScene(
    chartEntry: LibraryChart,
    { kit, beatorajaPlay }: ResolvedPlayKit,
    start: DrawnPlayStart & { readonly chartHashes?: ChartFileHashes },
  ): PlayScene {
    this.liveDrawing = {
      chart: chartEntry,
      start,
      ...(kit.family === 'lr2' ? { lr2Skin: kit.skin } : {}),
    };
    const judgeRuleset = this.guiState.judgeRuleset;
    // "Play without practice" on the PRACTICE bar picker plays the chart as a regular play, leaving PRACTICE on.
    const pickedPlayOptions = {
      ...this.playOptions.current,
      practice: !this.practiceSkipped?.(chartEntry) && (start.practice ?? this.playOptions.current.practice),
    };
    // What the play is, and so what it keeps, shows and leads to, is decided here and nowhere else.
    const play = resolvePlay(start, {
      autoPlay: start.autoPlay ?? this.guiState.autoPlay,
      practice: pickedPlayOptions.practice,
    });
    const rules = PLAY_RULES[play.kind];
    const replay = replayOf(play);
    // The Options dialog's picks and the play options in force, with a course's lane limits, a replay's recorded setup and
    // the tempo chosen (`play-scene-options.ts`).
    const { tempo, settings, playOptions, course } = resolvePlaySceneOptions({
      guiState: this.guiState,
      playOptions: pickedPlayOptions,
      play,
      // The arrangement asked for with the play (the result's retry on the same one), left out when the judgment rules
      // changed since, for a retry then draws a new one. Else the one pinned in the Options dialog, under every
      // ruleset; the play refuses it by name under other rules than its own.
      fixedArrangement: !rules.fixedArrangement
        ? undefined
        : start.fixedArrangement !== undefined && start.fixedArrangement.play.rules.ruleset === judgeRuleset
          ? start.fixedArrangement
          : this.playOptions.arrangementFor?.(chartEntry.id),
      chartHashes: start.chartHashes,
      activeCourse: this.activeCourse,
      audioCompressorParams: this.optionsDialog.resolveCompressorParamOverrides(),
      audioCompressorMode: this.compressorMode,
      replayRecorder: this.replayRecorder,
    });
    // A play keeps the record of the judge ruleset it runs under. One at another tempo is practice: it is not ranked, and
    // leaves the records alone too.
    const recorded = { record: rules.record, tempo, judgeRuleset };
    const latches: PlayLatches = {
      lastPlay: { chart: chartEntry, play },
      playRecordKey: playRecordKey(chartEntry, start.chartHashes?.sha256, recorded),
      stageRecordKey: courseStageRecordKey(chartEntry, start.chartHashes?.sha256, {
        ...recorded,
        // The stage plays without the chart's NOTES COPY, so its record (of the double-play chart) stays (#932).
        chartCopyLeftOut: play.courseStage !== undefined && chartCopiesItself(chartEntry),
      }),
      beatorajaPlay,
    };
    const context: PlayCallbackContext = { chartEntry, play, playOptions };
    const callbacks = {
      // In-play hi-speed changes come back to be remembered for the next play.
      onHiSpeedChange: (hiSpeed: number, normalLevel?: number, floating?: boolean) => {
        if (floating !== undefined) {
          this.setPlayOptions({ floatingHiSpeed: floating });
        }
        if (normalLevel !== undefined) {
          this.setPlayOptions({ normalHiSpeedLevel: normalLevel });
        }
        this.rememberHiSpeed(hiSpeed, 'play');
      },
      // A tempo change during the play (the tempo slider in pitch mode, or a replay following its log).
      onTempoChange: (changed: number) => this.followLiveTempo(changed),
      onExit: () => this.exitGameplay(context),
      onChartFinished: (finished: PlayResult) => this.finishChart(context, finished),
      onRestart: () => this.restartGameplay(context),
    };
    const { onExit, onChartFinished, onRestart, onHiSpeedChange, onTempoChange } = callbacks;
    const source = resolveChartSource(this.library.collection, chartEntry);
    const bestEXScore = this.pacedByEXScore(chartEntry, play);
    const options = withoutUndefined<PlaySceneOptions>({
      // The scene's own: the play listens for its keys and pads itself.
      keyTarget: undefined,
      now: undefined,
      controls: undefined,
      gamepad: undefined,
      shouldSkipGamepad: undefined,
      chart: chartEntry,
      allowSeek: 'practice',
      // For a play that goes on from another one, or hands its lanes to AUTO: the preview's.
      autoPlaySwitch: undefined,
      skipIntro: undefined,
      // PRACTICE (beatoraja's, under every ruleset since #933) plays a single chart's range over and over.
      practiceRange: play.kind === 'practice' ? this.practiceRange?.(chartEntry) : undefined,
      source,
      settings:
        kit.family === 'built-in'
          ? {
              ...settings,
              skinAdjust: this.skinAdjust,
              layoutMode: resolvePlayLayoutMode(this.guiState.playLayout, this.deviceProfile),
              ...this.resolveGhost(chartEntry, kit.family, play),
            }
          : {
              ...settings,
              skinAdjust: this.skinAdjust,
              ...this.resolveGhost(chartEntry, kit.family, play),
            },
      course:
        course !== undefined
          ? { ...course, ...(this.activeCourse?.run.practice === true ? { practice: true } : {}) }
          : undefined,
      replay,
      preResolved: start.preResolved,
      // KaleidBeat `#CONDITIONAL` conditions read `LAMP`: the chart's best clear lamp as the play starts.
      conditionalLamp:
        replay === undefined ? (this.records.lookupChartBestRecord(chartEntry)?.lamp ?? 'NO_PLAY') : undefined,
      audio: this.audio,
      sounds: this.familyKits.selectSoundSet(kit.family),
      host: this.sceneHost,
      volumes: this.sceneSettings.volumes,
      savesScore: this.sceneSettings.savesScore({
        practice: playOptions.practice,
        ...(replay !== undefined ? { replay } : {}),
      }),
      playOptions,
      scoreTargets: { bestEXScore },
      // The replay the chart's record was made in paces only a play of the notes that record is of.
      bestScoreReplay:
        rules.pacedBy === 'chart' ? this.resolveBestScoreReplay(chartEntry, kit.family, bestEXScore) : undefined,
      rankingTarget: this.rankingTargetOf(chartEntry),
      chartFacts: this.chartFacts(chartEntry),
      playerName: this.scoreboard.playerName,
      on: withoutUndefined<PlaySceneEvents>({
        exit: onExit,
        finish: (result) => onChartFinished(result),
        restart: onRestart,
        hiSpeed: onHiSpeedChange,
        judgeTiming: (value) => {
          this.setPlayOptions({ judgeTimingMs: value });
          this.optionsDialog.refreshJudgeTiming?.();
          this.optionsDialog.scheduleSettingsSave();
        },
        tempo: onTempoChange,
        // A LIFT changed during the play is kept for the next play, as the hi-speed is.
        lift: (side, lift, liftOn) => {
          const changes = side === '1P' ? { lift1P: lift, liftOn1P: liftOn } : { lift2P: lift, liftOn2P: liftOn };
          this.setPlayOptions(changes);
          this.optionsDialog.scheduleSettingsSave();
        },
        outputLatency: (latency) => this.optionsDialog.showOutputLatency?.(latency),
        // LR2's skin moves carry over to the next play.
        skinAdjust: (adjust) => {
          this.skinAdjust = adjust;
        },
        // The play waits for the analysis as it loads, and says nothing of it.
        loudnessAnalysis: undefined,
      }),
    });
    const view = createPlayScene(kit, options);
    this.latches.set(view, latches);
    return view;
  }

  /** The EX-SCORE a play is paced against: 0 without the record its kind reads. */
  private pacedByEXScore(chartEntry: LibraryChart, play: Play): number {
    const { nonstop } = play;
    // A NONSTOP run is paced by its course's record, the one its result compares it with: the stitched chart has none.
    if (nonstop !== undefined) {
      const ruleset = replayOf(play)?.play.rules.ruleset ?? this.guiState.judgeRuleset;
      return this.records.peekCourseRecord(nonstop.course, ruleset, nonstop.prepared.stitched.placement)?.exScore ?? 0;
    }
    const bestEXScore = this.records.lookupChartBestRecord(chartEntry)?.exScore ?? 0;
    return PLAY_RULES[play.kind].pacedBy === 'practice-bars'
      ? practiceBestEXScore(bestEXScore, this.practiceNoteShare?.(chartEntry) ?? 1)
      : bestEXScore;
  }

  /** ESC during a play: gives a course stage up, ends a NONSTOP run, or saves a single play given up as a failed one. */
  private exitGameplay({ chartEntry, play, playOptions }: PlayCallbackContext): void {
    const view = this.gameplayView;
    const navigation = this.router.begin({ continuesRun: true });
    switch (PLAY_RULES[play.kind].onExit) {
      case 'give-up-course':
        this.giveUpStage(navigation, play, view);
        return;
      case 'nonstop-result':
        void this.showGivenUpNonstop(navigation, play, view);
        return;
      // ESC stops a course replay where it is, as it stops a dropped replay: back to the select screen, no result.
      case 'stop-course-replay':
        this.courses.abandonRun();
        break;
      case 'save-as-failed':
        if (view !== undefined)
          this.settlement.settleGivenUpPlay(play, chartEntry, view, { bmsonTotalMode: playOptions.bmsonTotalMode });
        break;
      case 'leave':
        break;
    }
    void this.showSelect(navigation);
  }

  /**
   * ESC gives a running course's stage up, recorded once the engine hands its replay over. The course gauge's rule decides
   * what follows (`courseGoesOnAfterGivingUp`): LR2's goes on to the next stage while the gauge holds, the other sources end
   * the run as a failed one and show the course result.
   */
  private giveUpStage(navigation: PlayerNavigation, play: Play, view: PlayScene | undefined): void {
    const active = this.activeCourse;
    // A drop or a link has ended the run: the stage counts as played, and leads nowhere.
    if (active === undefined) {
      const progress = view?.progress();
      void view?.waitForReplay().then((replay) => this.settlement.countGivenUpStage(play, progress, replay));
      void this.showSelect(navigation);
      return;
    }
    active.lastStageChart = view?.resolved?.chart;
    void (async () => {
      const replay = await view?.waitForReplay();
      const progress = view?.progress();
      // One has ended it meanwhile.
      if (!navigation.current) {
        this.settlement.countGivenUpStage(play, progress, replay);
        return;
      }
      // LR2 shows the stage given up as FAILED before its run goes on or ends (`givenUpStageShowsResult`), as a
      // failed stage's result shows: unless stage results are skipped, or an AUTO run goes on past it.
      if (
        progress !== undefined &&
        givenUpStageShowsResult(replay, progress) &&
        !skipsCourseStageResult({
          skipStageResults: this.guiState.courseAutoAdvance,
          autoPlay: isAutoPlay(play),
          courseGoesOn: active.run.goesOnAfterGivingUp(replay, progress.stageOutcome),
        })
      ) {
        const data: PlayResult = {
          ...progress,
          ...(replay !== undefined ? { replay } : {}),
          cleared: false,
          lamp: 'FAILED',
        };
        void this.results.showPlayResult(navigation, play, data, view?.resolved);
        return;
      }
      this.testHook?.recordReplay(replay);
      this.settlement.countGivenUpStage(play, progress, replay);
      this.courses.giveUp(active, replay, progress);
      this.courseRoute.continueCourse(navigation);
    })();
  }

  /** ESC ends a NONSTOP run on its result as it stands. */
  private async showGivenUpNonstop(
    navigation: PlayerNavigation,
    play: Play,
    view: PlayScene | undefined,
  ): Promise<void> {
    if (play.nonstop === undefined) return;
    // The stitched chart as the play played it, for a result skin's graphs.
    const resolved = view?.resolved;
    const replay = await view?.waitForReplay();
    await this.nonstopRoute.showNonstopCourseResult(navigation, play, replay, view?.progress(), resolved);
  }

  /** A play reached its end: loops a PRACTICE range, goes on with a course, or shows the result. */
  private finishChart({ chartEntry, play }: PlayCallbackContext, finished: PlayResult): void {
    const navigation = this.router.begin({ continuesRun: true });
    const { onFinish, remembersArrangement } = PLAY_RULES[play.kind];
    const active = play.courseStage !== undefined ? this.activeCourse : undefined;
    // A course replay's stage that its run gave up shows FAILED, as the stage given up live did.
    const recorded = active?.replay?.stages[active.run.stagesPlayed]?.replay;
    const result: PlayResult =
      recorded !== undefined && isReplayGivenUp(recorded.play)
        ? { ...finished, cleared: false, lamp: 'FAILED' }
        : finished;
    const resolved = this.gameplayView?.resolved;
    if (remembersArrangement) this.playOptions.rememberArrangement?.(chartEntry.id, result.replay);
    switch (onFinish) {
      // A PRACTICE play loops its range in place until ESC (#949), so it only finishes when its judge cannot go back to
      // the start; it is then made again, as the range would play again from beatoraja's practice setup.
      case 'play-again':
        void this.playChart(navigation, chartEntry, playAgain(play));
        return;
      case 'nonstop-result':
        if (play.nonstop !== undefined)
          void this.nonstopRoute.showNonstopCourseResult(navigation, play, result.replay, result, resolved);
        return;
      case 'stage':
        if (active === undefined) break;
        active.lastStageChart = resolved?.chart;
        // A course stage with stage results skipped (or an auto-played one the course goes on after, as LR2 skips it)
        // goes straight on to the next stage (or the course result). So does the stage a course replay's run gave up,
        // as the run did.
        if (
          courseReplayStageGivenUp(active, result) ||
          skipsCourseStageResult({
            skipStageResults: this.guiState.courseAutoAdvance,
            autoPlay: isAutoPlay(play),
            courseGoesOn: courseGoesOnAfter(active, result),
          })
        ) {
          void this.passStageOver(navigation, active, play, result);
          return;
        }
        break;
      case 'result':
        break;
    }
    void this.results.showPlayResult(navigation, play, result, resolved);
  }

  /** Goes on from a stage that shows no result: to the next stage, or the course result. */
  private async passStageOver(
    navigation: PlayerNavigation,
    active: ActiveCourse,
    play: Play,
    result: PlayResult,
  ): Promise<void> {
    this.settlement.settleStage(active, play, result);
    // No screen comes between the stages: the play leaves the stage, its last samples ringing out, and the next
    // stage (or the course result) shows.
    if (!(await navigation.leave({ playDispose: disposeKeepingAudioTail }))) return;
    this.unlockReplayOptions();
    this.courseRoute.continueCourse(navigation);
  }

  /** F5 during a play: restitches a NONSTOP run, gives a course up, or plays a single chart again as it was played. */
  private restartGameplay({ chartEntry, play }: PlayCallbackContext): void {
    const navigation = this.router.begin({ continuesRun: true });
    switch (PLAY_RULES[play.kind].onRestart) {
      // A NONSTOP course allows quick retry, as LR2 does (OpenLR2 L2854). A NONSTOP replay plays its recorded run again.
      case 'restitch':
        if (play.nonstop !== undefined) {
          const { course, replay } = play.nonstop;
          void this.nonstopRoute.startNonstopCourse(navigation, course, replay !== undefined ? { replay } : {});
        }
        return;
      case 'abandon-course':
        this.courses.abandonRun();
        void this.showSelect(navigation);
        return;
      case 'play-again':
        void this.playChart(navigation, chartEntry, playAgain(play));
        return;
    }
  }

  /**
   * Draws `view` with the family the Options dialog just picked, for the chart it is already playing. The play is not
   * started again. Nothing happens when `view` is not the play in flight, or once another family has been picked while
   * this one's skin loaded.
   */
  public async switchPlayFamily(view: PlayScene): Promise<void> {
    const drawing = this.liveDrawing;
    if (drawing === undefined || this.router.play !== view || view.disposed) return;
    const request = this.familySwitches.begin();
    const resolved = await this.familyKits.resolvePlayKit(drawing.chart, drawing.start);
    if (resolved === undefined || !request.current || this.router.play !== view || view.disposed) return;
    await view.replaceFamily(resolved.kit);
    if (!request.current || view.disposed) return;
    this.beatoraja.activeBeatorajaPlay = resolved.beatorajaPlay;
    drawing.lr2Skin = resolved.kit.family === 'lr2' ? resolved.kit.skin : undefined;
  }

  /** The LR2 skin the latest play is drawn with. */
  public get lr2PlaySkin(): LR2Skin | undefined {
    return this.liveDrawing?.lr2Skin;
  }

  /**
   * The play `view` takes the stage (with no decide screen it loads there; after one it starts at once): what it was
   * made with goes into force — its start, which R on its result plays again and the test hook reports, the record
   * keys its result is kept under, and its beatoraja play entry. A play that never takes the stage, like one loading
   * behind a decide screen that is backed out of, leaves them as they were. Once per play.
   */
  public latchPlay(view: PlayScene): void {
    const latches = this.latches.get(view);
    if (latches === undefined) return;
    this.latches.delete(view);
    this.lastPlay = latches.lastPlay;
    this.records.activePlayRecordKey = latches.playRecordKey;
    this.records.activeStageRecordKey = latches.stageRecordKey;
    this.beatoraja.activeBeatorajaPlay = latches.beatorajaPlay;
    this.playShown?.();
  }

  /**
   * Plays `chartEntry` with no decide screen: the play loads on the stage. `navigation` is the start's, from the
   * download of a Registry chart to the play.
   */
  public async playChart(
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    start: DrawnPlayStart = {},
  ): Promise<void> {
    if (!navigation.current) return;
    this.elements.shell.classList.add('playing');
    this.selectRoute.lastSelectNavigation = this.selectView?.snapshot();
    // The select screen goes off the stage (kept) while the play is made. A decide splash goes before the play shows —
    // a live one would keep taking its keys and clicks — and so does a play being restarted (F5).
    if (!(await navigation.leave())) return;
    if (this.library.needsRegistryChart(chartEntry)) {
      const failure = await this.library.loadRegistryChart(chartEntry);
      if (!navigation.current) return;
      if (failure !== undefined) {
        this.courses.abandonRun();
        await this.showSelect(navigation);
        if (failure === 'cancelled') return;
        // A stage's course run is over: it is started anew from its own bar.
        this.showChartLoadFailure(
          failure,
          start.courseStage === undefined
            ? () => void this.playChart(this.router.begin(), chartEntry, start)
            : undefined,
        );
        return;
      }
    }
    // Refresh the recording filename base for the upcoming play — each session writes to a unique file in the user's
    // downloads folder rather than overwriting the previous one.
    this.setRecordingFilenameBase(sanitizeFilenameStem(chartEntry.title) || `gameplay-${Date.now()}`);
    // The kit for the gameplay family the Options dialog's "Skin family" pick (or the auto chain, beatoraja → LR2 →
    // default) gives the chart, a replay and a NONSTOP run included (`playsOnBeatoraja`). `preloadGameplay` asks the
    // same.
    const replay = replayOf(start);
    if (this.playOptions.current.battleMode === 'AUTO' && !replay && !start.preResolved)
      start = {
        ...start,
        preResolved: resolvePlayChart(chartEntry.chart, { conditionalBranches: true }),
      };
    const kit = await this.familyKits.resolvePlayKit(chartEntry, start);
    if (!navigation.current) return;
    if (kit === undefined) {
      void this.selectRoute.goOn(navigation);
      return;
    }
    // Chart-file hash for the recorded replay (skipped for replays — they record nothing — and for a stitched
    // NONSTOP chart, which has no file).
    const chartHashes =
      replay === undefined && start.nonstop === undefined
        ? await this.records.resolveChartHashes(chartEntry)
        : undefined;
    if (!navigation.current) return;
    const view = this.buildPlayScene(chartEntry, kit, {
      ...start,
      ...(chartHashes !== undefined ? { chartHashes } : {}),
    });
    // A replay plays at its recorded tempo, unless the Replay / ghost options keep the viewer's own.
    const tempoPercent =
      replay !== undefined
        ? tempoPercentFromTempo(view.getTempo())
        : this.guiState.tempoEnabled
          ? this.guiState.tempoPercent
          : 0;
    this.setPlayStatus(
      describePlayingStatus(chartEntry.title, {
        ...playingFamily(view),
        tempoPercent,
        replay: replay !== undefined,
      }),
    );
    this.lockReplayOptionsForPlay(
      allowsLiveTempo(this.guiState, { replay: replay !== undefined, tempo: view.getTempo() }),
    );
    // No splash covers the load window here: the play shows first, so `prepare` draws the playfield in its loading
    // state while the chart's audio decodes, then the play starts.
    if (!(await navigation.show(view, { role: 'play' }))) return;
    this.latchPlay(view);
    try {
      if (!(await navigation.prepare(view))) return;
    } catch (error) {
      if (!navigation.current) return;
      if (start.courseStage !== undefined || start.nonstop !== undefined) this.courses.abandonRun();
      if (!(error instanceof PlayOptionMismatchError)) {
        this.setStatus(`Could not load ${chartEntry.title}. ${error instanceof Error ? error.message : String(error)}`);
        await this.showSelect(navigation);
        return;
      }
      // The chart cannot be played with the selected options: say which, and go back to select to change them.
      this.setPlayStatus(`Cannot play ${chartEntry.title} with ${error.options.join(', ')}`);
      this.showPlayOptionMismatch(error.options, () => {
        void this.selectRoute.goOn(navigation);
      });
      return;
    }
    startAutomaticRecording(this.recordingDeps());
    view.start();
  }

  /**
   * Follows a tempo change during the play: the status line shows the new tempo, and a play that ran at another tempo
   * at any point is practice, so it leaves the records alone (the Scoreboard refuses its log as `tempo`).
   */
  private followLiveTempo(tempo: number): void {
    const { lastPlay } = this;
    if (lastPlay !== undefined) {
      this.setPlayStatus(
        describePlayingStatus(lastPlay.chart.title, {
          ...(this.gameplayView !== undefined ? playingFamily(this.gameplayView) : {}),
          tempoPercent: tempoPercentFromTempo(tempo),
          replay: replayOf(lastPlay.play) !== undefined,
        }),
      );
    }
    if (tempo !== 1) {
      this.records.activePlayRecordKey = undefined;
      this.records.activeStageRecordKey = undefined;
    }
  }

  /**
   * Takes a new hi-speed from one surface — the Options dialog slider, the LR2 select panel, or the running play's keys —
   * remembers it for the next play and mirrors it onto the others: the slider, the select panel, and (for a menu
   * change) the running play.
   */
  public rememberHiSpeed(value: number, source: 'menu' | 'select' | 'play'): void {
    const hiSpeed = this.playOptions.current.floatingHiSpeed
      ? clampFloatingHiSpeed(value)
      : this.playOptions.current.classicHiSpeed || this.playOptions.current.normalHiSpeedLevel > 0
        ? Number.isFinite(value) && value > 0
          ? value
          : undefined
        : snapHiSpeed(value);
    if (hiSpeed === undefined) return;
    this.guiState.hiSpeed = hiSpeed;
    this.optionsDialog.scheduleSettingsSave();
    if (source !== 'menu') this.optionsDialog.refreshHiSpeed();
    if (source !== 'select') this.setPlayOptions({ hiSpeed });
    if (source === 'menu') {
      this.gameplayView?.setHiSpeed(hiSpeed);
    }
  }
}
