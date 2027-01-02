import type { BeMusicJSON } from '@be-music/chart-source';
// The decide route: the decide screen (`createDecideScene`), whichever family draws it, between a start on the select
// screen and its play. A chart's play is made and loads off stage behind the screen (the scene router's `prepare`), and
// takes the stage once the screen is done: that play and no other, or one made again with the screen's draws when its
// load failed (`decide-handoff.ts`). The screen, the play and its load share the navigation of the start. A course's
// screen leads to its first stage instead. Without a decide screen the chart plays at once.

import { logger } from '@be-music/player-browser';
import type { ResolvedPlayChart } from '@be-music/player-engine';
import type { AudioService } from '@be-music/player-browser/audio';
import { resolveChartSource, type ChartFileHashes, type SceneChartFacts } from '@be-music/player-browser/collection';
import {
  createBeatorajaDecideLoadState,
  createDecideScene,
  type ControlSettings,
  type DecideSceneOptions,
  type PlayScene,
  type SelectScene,
} from '@be-music/player-browser/host';
import { resolveLR2GradeCoursePlaySettings, type CourseDefinition } from '@be-music/player-engine/course';
import { resolvePlayChart, type BeMusicReplay } from '@be-music/player-engine/replay';
import {
  systemSoundSetFromBeatoraja,
  type CourseView,
  type LibraryChart,
  type PlayOptions,
} from '@be-music/player-scene-model';
import { withoutUndefined } from '@be-music/shared-utils/core';
import { sanitizeFilenameStem } from '../../player-utils.ts';
import { pickActiveFamilyForScene } from '../../family-dispatch.ts';
import {
  describePlayingStatus,
  liveTempoOf,
  tempoPercentFromTempo,
  type LiveTempo,
  type PracticeTempoSettings,
} from '../../play-tempo-settings.ts';
import { startAutomaticRecording, type RecordingDeps } from '../../recording-controller.ts';
import type { LibraryService } from '../../services/library.ts';
import type { ReleaseLoadFailure } from '../../services/release-load-failure.ts';
import type { PlayOptionsService } from '../../services/play-options.ts';
import type { RecordsService } from '../../services/records.ts';
import type { SceneSettings } from '../../services/scene-settings.ts';
import type { BeatorajaThemeService } from '../../services/themes/beatoraja.ts';
import type { ScoreboardPanel } from '../../scoreboard-ui.ts';
import type { PlayerGUIState, PlayerNavigation, PlayerRouter, PlayAppElements } from '../../types.ts';
import type { BeatorajaSkinOptionsPanel } from '../../ui/beatoraja-skin-options.ts';
import { settleDecidePreload, type DecidePreload } from '../decide-handoff.ts';
import type { FamilyKits, ResolvedPlayKit } from '../family-kits.ts';
import { replayOf } from '../play-kind.ts';
import type { LastPlay } from './play.ts';
import type { SelectRoute } from './select.ts';

const gamereplay = logger('gameplay');

/** What a play loading behind a decide screen is made with: the start's AUTO, and the chart as the screen drew it. */
interface DecidePlayOverrides {
  readonly autoPlay?: boolean;
  readonly practice?: boolean;
  readonly preResolved: ResolvedPlayChart;
}

/**
 * A chart picked on the select screen, while the screen's launch outro plays (`preloadOnLaunch`): the start that follows
 * takes its navigation over (`beginStart`), and the decide screen its draws and its play once that is loading.
 */
interface Launch {
  readonly chartEntry: LibraryChart;
  readonly autoPlay: boolean | undefined;
  readonly navigation: PlayerNavigation;
  loading?: {
    readonly resolved: ResolvedPlayChart;
    readonly preload: DecidePreload<PlayScene, DecidePlayOverrides>;
  };
}

/** What a decide screen shows of the play about to start: a beatoraja skin loads with it, too. */
type DecideShownPlay = Pick<
  DecideSceneOptions,
  'chart' | 'savesScore' | 'judgeRuleset' | 'chartFacts' | 'playerName' | 'course' | 'replay'
> & { readonly playOptions: PlayOptions };

/** What a decide screen leads to instead of playing its song: a course's first stage, and what backing out undoes. */
export interface DecideContinuation {
  /** What plays once the screen is done, in the screen's navigation. */
  start: (navigation: PlayerNavigation) => Promise<void>;
  /** The course and the stage about to be played, which the skin shows. */
  course?: CourseView;
  /** The course's definition: an LR2 GRADE course turns play options off, which the skin shows as off. */
  definition?: CourseDefinition;
  /** A recorded run is played back, which the skin shows. */
  replay?: boolean;
  /** The recorded play of that run the screen leads to, whose options say whether its score is saved. */
  playedReplay?: BeMusicReplay;
  cancel?: () => void;
  /** The decide screen mounted, or a direct play loaded successfully. */
  shown?: () => void;
}

/** The family a play's status line names: the beatoraja play's; the built-in and LR2 plays name none. */
export function playingFamily(view: PlayScene): { family?: 'beatoraja' } {
  return view.identity.family === 'beatoraja' ? { family: 'beatoraja' } : {};
}

export interface DecideRouteDeps {
  /** The player's keys the screen reads its control buttons by (`ControlSettings`), as it opens. */
  readonly controls: () => ControlSettings;
  /** The player's settings a skin's own controls show and change. */
  readonly sceneSettings: Pick<SceneSettings, 'volumes' | 'savesScore'>;
  /** The scene router: the select scene it keeps, and the navigation of a chart picked there. */
  readonly router: Pick<PlayerRouter, 'select' | 'begin'>;
  /** The select route: where its screen was, for its next showing to come back to. */
  readonly selectRoute: Pick<SelectRoute, 'lastSelectNavigation'>;
  /** The page: the shell's `playing` class. */
  readonly elements: Pick<PlayAppElements, 'shell'>;
  /** The library: the chart's asset source. */
  readonly library: Pick<LibraryService, 'collection' | 'needsRegistryChart' | 'loadRegistryChart'>;
  /** The chart hashes the play's log records. */
  readonly records: Pick<RecordsService, 'resolveChartHashes'>;
  /** The family that draws the screen and the play, and the kits they draw with. */
  readonly familyKits: Pick<FamilyKits, 'familyDispatchState' | 'playsOnBeatoraja' | 'decideKitFor' | 'resolvePlayKit'>;
  /** The beatoraja theme's sounds: its decide sound. */
  readonly beatoraja: Pick<BeatorajaThemeService, 'beatorajaThemeBGM'>;
  /** The play options in force, which the screen shows. */
  readonly playOptions: Pick<PlayOptionsService, 'current'>;
  /** The Options dialog's auto play, and the tempos, whose slider may change the play live. */
  readonly guiState: Pick<
    PlayerGUIState,
    'autoPlay' | 'judgeRuleset' | 'tempoEnabled' | 'tempoPercent' | 'tempoPitchMode' | keyof PracticeTempoSettings
  >;
  /** What the player and the library have on a chart, which the screens of a classic skin show. */
  readonly chartFacts: (chartEntry: LibraryChart) => SceneChartFacts;
  /** Whether the chart plays without PRACTICE while the option is on, as picked on its bar picker (`PlayRouteDeps`). */
  readonly practiceSkipped?: (chartEntry: LibraryChart) => boolean;
  /** The signed-in player's name, which a classic skin shows. */
  readonly scoreboard: Pick<ScoreboardPanel, 'playerName'>;
  readonly audio: AudioService;
  /** The skin-options panel of the beatoraja play showing. */
  readonly beatorajaSkinOptions: Pick<BeatorajaSkinOptionsPanel, 'refreshBeatorajaPlaySkinOptions'>;
  /** The play last made: whether it is a replay. */
  readonly lastPlay: () => Pick<LastPlay, 'play'> | undefined;
  /** The video recording's deps: automatic recording starts with the play. */
  readonly recordingDeps: () => RecordingDeps;
  /** Names the next saved recording after the chart. */
  readonly setRecordingFilenameBase: (base: string) => void;
  readonly setStatus: (text: string) => void;
  readonly showChartDiagnostics: (chart?: BeMusicJSON, chartPath?: string) => void;
  /** Shows a status about the play, which the select screen replaces when it comes back. */
  readonly setPlayStatus: (text: string) => void;
  /** Latches the options a play takes for it, and disables their controls. */
  readonly lockReplayOptionsForPlay: (liveTempo?: LiveTempo) => void;
  /** Tells why a Registry chart did not load; Try again is offered with `retry`, for a failure that may pass. */
  readonly showChartLoadFailure: (failure: ReleaseLoadFailure, retry?: () => void) => void;
  readonly showSelect: (navigation: PlayerNavigation) => Promise<void>;
  /** Plays a chart with no decide screen: one with none, or a play made again after its load failed. */
  readonly playChart: (
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    overrides: { autoPlay?: boolean; practice?: boolean; preResolved?: ResolvedPlayChart },
  ) => Promise<void>;
  /** Makes the play scene for a chart with the play options in force. */
  readonly buildPlayScene: (
    chartEntry: LibraryChart,
    kit: ResolvedPlayKit,
    overrides: {
      autoPlay?: boolean;
      practice?: boolean;
      preResolved?: ResolvedPlayChart;
      chartHashes?: ChartFileHashes;
    },
  ) => PlayScene;
  /** Puts in force what the play was made with, as it takes the stage (`PlayRoute.latchPlay`). */
  readonly latchPlay: (view: PlayScene) => void;
}

/** A start's decide screen, and the play it hands the stage to. */
export class DecideRoute {
  private readonly router: DecideRouteDeps['router'];
  private readonly controls: DecideRouteDeps['controls'];
  private readonly sceneSettings: DecideRouteDeps['sceneSettings'];
  private readonly selectRoute: DecideRouteDeps['selectRoute'];
  private readonly elements: DecideRouteDeps['elements'];
  private readonly library: DecideRouteDeps['library'];
  private readonly records: DecideRouteDeps['records'];
  private readonly familyKits: DecideRouteDeps['familyKits'];
  private readonly beatoraja: DecideRouteDeps['beatoraja'];
  private readonly playOptions: DecideRouteDeps['playOptions'];
  private readonly guiState: DecideRouteDeps['guiState'];
  private readonly chartFacts: DecideRouteDeps['chartFacts'];
  private readonly practiceSkipped: DecideRouteDeps['practiceSkipped'];
  private readonly scoreboard: DecideRouteDeps['scoreboard'];
  private readonly audio: DecideRouteDeps['audio'];
  private readonly beatorajaSkinOptions: DecideRouteDeps['beatorajaSkinOptions'];
  private readonly lastPlay: DecideRouteDeps['lastPlay'];
  private readonly recordingDeps: DecideRouteDeps['recordingDeps'];
  private readonly setRecordingFilenameBase: DecideRouteDeps['setRecordingFilenameBase'];
  private readonly setStatus: DecideRouteDeps['setStatus'];
  private readonly showChartDiagnostics: DecideRouteDeps['showChartDiagnostics'];
  private readonly setPlayStatus: DecideRouteDeps['setPlayStatus'];
  private readonly lockReplayOptionsForPlay: DecideRouteDeps['lockReplayOptionsForPlay'];
  private readonly showChartLoadFailure: DecideRouteDeps['showChartLoadFailure'];
  private readonly showSelect: DecideRouteDeps['showSelect'];
  private readonly playChart: DecideRouteDeps['playChart'];
  private readonly buildPlayScene: DecideRouteDeps['buildPlayScene'];
  private readonly latchPlay: DecideRouteDeps['latchPlay'];
  /** The chart picked last, until its start takes it over. */
  private launch: Launch | undefined;

  public constructor(deps: DecideRouteDeps) {
    this.router = deps.router;
    this.controls = deps.controls;
    this.sceneSettings = deps.sceneSettings;
    this.selectRoute = deps.selectRoute;
    this.elements = deps.elements;
    this.library = deps.library;
    this.records = deps.records;
    this.familyKits = deps.familyKits;
    this.beatoraja = deps.beatoraja;
    this.playOptions = deps.playOptions;
    this.guiState = deps.guiState;
    this.chartFacts = deps.chartFacts;
    this.practiceSkipped = deps.practiceSkipped;
    this.scoreboard = deps.scoreboard;
    this.audio = deps.audio;
    this.beatorajaSkinOptions = deps.beatorajaSkinOptions;
    this.lastPlay = deps.lastPlay;
    this.recordingDeps = deps.recordingDeps;
    this.setRecordingFilenameBase = deps.setRecordingFilenameBase;
    this.setStatus = deps.setStatus;
    this.showChartDiagnostics = deps.showChartDiagnostics;
    this.setPlayStatus = deps.setPlayStatus;
    this.lockReplayOptionsForPlay = deps.lockReplayOptionsForPlay;
    this.showChartLoadFailure = deps.showChartLoadFailure;
    this.showSelect = deps.showSelect;
    this.playChart = deps.playChart;
    this.buildPlayScene = deps.buildPlayScene;
    this.latchPlay = deps.latchPlay;
  }

  /** The select screen (`createSelectScene`), whichever family draws it, kept by the router across the other screens. */
  private get selectView(): SelectScene | undefined {
    return this.router.select;
  }

  /**
   * Starts loading the play of a chart picked on the select screen as the pick is made, so the load runs through the
   * select screen's launch outro as well as the decide screen. Only when a decide screen will follow that is known at
   * once (the Be-Music Skin's or an LR2 theme's; a beatoraja theme's decide entry loads first): the start that follows
   * ({@link beginStart}) takes the navigation over, and `showDecide` the chart's draws and the play. A start that goes
   * elsewhere (no decide screen, or another chart) begins its own navigation, and the play loaded here is disposed as
   * stale.
   */
  public preloadOnLaunch(chartEntry: LibraryChart, overrides: { autoPlay?: boolean } = {}): void {
    this.launch = undefined;
    if (this.library.needsRegistryChart(chartEntry)) {
      void this.library.loadRegistryChart(chartEntry, true);
      return;
    }
    const decideFamily = pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'decide', chartEntry);
    if (decideFamily === 'beatoraja') return;
    const navigation = this.router.begin();
    const launch: Launch = { chartEntry, autoPlay: overrides.autoPlay, navigation };
    this.launch = launch;
    void (async () => {
      const kit = await this.familyKits.decideKitFor(
        decideFamily,
        chartEntry,
        this.familyKits.playsOnBeatoraja(chartEntry),
      );
      // The start that took the launch over before its play was loading loads that play itself.
      if (kit === undefined || !navigation.current || this.launch !== launch) return;
      // The decide screen shows the branches drawn here, and the play plays them.
      const resolved = resolvePlayChart(chartEntry.chart, { conditionalBranches: true });
      const options: DecidePlayOverrides = { ...overrides, preResolved: resolved };
      const play = this.preloadGameplay(navigation, chartEntry, options);
      // A load nobody takes over fails quietly: the decide screen that takes it reports its failure.
      play.catch(() => undefined);
      launch.loading = { resolved, preload: { options, play } };
    })();
  }

  /**
   * The navigation of a start of `chartEntry` on the select screen: the one begun as the chart was picked, whose play is
   * loading by now ({@link preloadOnLaunch}), or a new one.
   */
  public beginStart(
    chartEntry: LibraryChart,
    overrides: { autoPlay?: boolean; practice?: boolean } = {},
  ): PlayerNavigation {
    const { launch } = this;
    const picked =
      launch !== undefined &&
      overrides.practice !== true &&
      launch.chartEntry.id === chartEntry.id &&
      launch.autoPlay === overrides.autoPlay &&
      launch.navigation.current;
    if (picked) return launch.navigation;
    this.launch = undefined;
    return this.router.begin();
  }

  /** The play loading in `navigation` since its chart was picked, if one is; taken once. */
  private takeLaunch(navigation: PlayerNavigation): Launch['loading'] {
    const { launch } = this;
    this.launch = undefined;
    return launch?.navigation === navigation ? launch.loading : undefined;
  }

  /**
   * Mounts the decide-screen splash and routes the user into gameplay when it dismisses (auto-advance OR Enter / Space
   * / Escape input). Without a decide skin, falls straight through to `playChart` so themes that don't ship a Decide
   * directory still play the chart immediately. Every family's splash is `createDecideScene`'s: on the beatoraja family
   * the theme's decide entry, on the LR2 family the theme's decide skin, on the default family the Be-Music Skin's own
   * decide screen, shown only when the skin declares one.
   *
   * The select screen's decide jingle, started as the chart was picked, plays on through the splash, which visually
   * masks the chart-load + gameplay-mount window that comes next. The beatoraja splash plays its theme's decide sound
   * itself.
   *
   * `navigation` is the start's: the select screen's pick, a course's, or the next chart of beatoraja's F10. It covers
   * everything from here into the play: the downloads, the play loading behind the splash, the splash and the play.
   */
  public async showDecide(
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    overrides: { autoPlay?: boolean; practice?: boolean } = {},
    then?: DecideContinuation,
  ): Promise<void> {
    if (this.library.needsRegistryChart(chartEntry)) {
      const failure = await this.library.loadRegistryChart(chartEntry);
      if (!navigation.current) return;
      if (failure !== undefined) {
        then?.cancel?.();
        await this.showSelect(navigation);
        if (failure === 'cancelled') return;
        // A course is started anew from its own bar.
        this.showChartLoadFailure(
          failure,
          then === undefined ? () => void this.showDecide(this.router.begin(), chartEntry, overrides) : undefined,
        );
        return;
      }
    }
    const start = then?.start ?? (() => this.playChart(navigation, chartEntry, overrides));
    // Family dispatch for the decide splash. Note this is decoupled from the gameplay family pick: a user can be
    // playing in LR2 mode and have a beatoraja-only decide skin, or vice versa. The decide splash is a one-shot
    // overlay so each scene transition consults the family helper afresh.
    const decideFamily = pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'decide', chartEntry);
    const playsOnBeatoraja = this.familyKits.playsOnBeatoraja(chartEntry);
    const practice =
      this.practiceSkipped?.(chartEntry) !== true && (overrides.practice ?? this.playOptions.current.practice);
    const replay = then?.playedReplay;
    /** What the screen shows of the play about to start. */
    const shownPlay = withoutUndefined<DecideShownPlay>({
      chart: chartEntry,
      playOptions: {
        ...(then?.definition === undefined
          ? this.playOptions.current
          : resolveLR2GradeCoursePlaySettings(then.definition, this.playOptions.current)),
        autoPlay: overrides.autoPlay ?? this.guiState.autoPlay,
        practice,
      },
      savesScore: this.sceneSettings.savesScore({ practice, ...(replay !== undefined ? { replay } : {}) }),
      judgeRuleset: this.guiState.judgeRuleset,
      chartFacts: this.chartFacts(chartEntry),
      playerName: this.scoreboard.playerName,
      course: then?.course,
      replay: then?.replay,
    });
    // A beatoraja skin loads with the play at hand, as beatoraja's does: its script may make a text of the chart's level.
    // The branches are drawn before it then, so that the skin, the screen and the play have the same.
    const drawn =
      decideFamily === 'beatoraja' ? resolvePlayChart(chartEntry.chart, { conditionalBranches: true }) : undefined;
    const kit = await this.familyKits.decideKitFor(
      decideFamily,
      chartEntry,
      playsOnBeatoraja,
      drawn !== undefined
        ? createBeatorajaDecideLoadState({
            ...shownPlay,
            playChart: drawn.chart,
            volumes: this.sceneSettings.volumes.read(),
          })
        : undefined,
    );
    const launch = this.takeLaunch(navigation);
    if (!navigation.current) return;
    if (kit === undefined) {
      // No decide splash: a Be-Music Skin without one, an LR2-only setup that didn't ship a decide skin, or a beatoraja
      // theme without a decide skin (or one that failed to load). The select screen's decide jingle still plays.
      await start(navigation);
      then?.shown?.();
      return;
    }
    this.selectRoute.lastSelectNavigation = this.selectView?.snapshot();
    // The select screen goes off the stage (kept), and any decide splash or play left over goes.
    // A play loading since the launch stays for the screen to show.
    if (!(await navigation.leave(launch !== undefined ? { keepHeldPlay: true } : {}))) return;
    // Build the gameplay view eagerly and kick off its heavy load (chart parse, audio decode, BGA preload) IN PARALLEL
    // with the Decide animation, off stage (`prepare` attaches nothing until the play is shown). The Decide splash
    // typically runs ~3 s; chart asset decoding is mostly done by the time the splash auto-advances, so the hand-off to
    // gameplay becomes instant instead of dropping a frozen frame.
    // A course starts its own play once the splash is done, so nothing is preloaded for it. The play is preloaded once the
    // decide screen is made, whichever family draws either, so it plays the `#RANDOM` branches the screen drew
    // (`DecideScene.resolved`).
    let preload: DecidePreload<PlayScene, DecidePlayOverrides> | undefined;
    let advanced = false;
    const advance = (then: () => void): void => {
      // Idempotent — the auto-advance timer, key input, and pointer click can all race; whichever lands first wins and
      // re-entries no-op.
      if (advanced) return;
      advanced = true;
      then();
    };
    const callbacks = {
      onContinue: () =>
        advance(() => {
          // A course's play takes the stage from the splash as it starts.
          if (preload === undefined) {
            void start(navigation);
            return;
          }
          void this.startGameplayAfterDecide(navigation, chartEntry, preload);
        }),
      onCancel: () =>
        advance(() => {
          // User backed out of the splash: the select screen comes back, and the play prepared behind the splash goes.
          then?.cancel?.();
          void this.showSelect(this.router.begin({ continuesRun: true }));
        }),
    };
    const resolved = launch?.resolved ?? drawn;
    const options = withoutUndefined<Omit<DecideSceneOptions, keyof DecideShownPlay>>({
      // The scene's own: the window's keys, the page's clock and the pads.
      keyTarget: undefined,
      now: undefined,
      gamepad: undefined,
      shouldSkipGamepad: undefined,
      controls: this.controls(),
      volumes: this.sceneSettings.volumes,
      source: resolveChartSource(this.library.collection, chartEntry),
      // The LR2 / built-in select screen plays the theme's decide jingle as the chart is picked, and lets it ring on
      // into the play, so those screens play none of their own. The beatoraja screen plays its theme's decide sound.
      sounds: kit.family === 'beatoraja' ? systemSoundSetFromBeatoraja({ bgm: this.beatoraja.beatorajaThemeBGM }) : {},
      audio: this.audio,
      on: { continue: callbacks.onContinue, cancel: callbacks.onCancel },
      resolved,
      // The branches drawn here, or `Math.random`.
      random: undefined,
      // The screen shows how much of its auto advance has gone by.
      progress: undefined,
    });
    const decide = createDecideScene(kit, { ...shownPlay, ...options });
    if (launch !== undefined) {
      preload = launch.preload;
    } else if (then === undefined) {
      const options = { ...overrides, preResolved: decide.resolved };
      const play = this.preloadGameplay(navigation, chartEntry, options);
      // The handoff handles the error once Decide advances. Catch it now in case the play fails during the splash.
      play.catch(() => undefined);
      preload = { options, play };
    }
    const shown = await navigation.show(decide, { role: 'decide' });
    if (shown) {
      this.showChartDiagnostics(decide.resolved.chart, chartEntry.chartPath);
      then?.shown?.();
    }
    if (shown && kit.family === 'beatoraja') this.setStatus(`Decide (beatoraja): ${chartEntry.title}`);
  }

  /**
   * Makes the play scene (`createPlayScene`) with the current play-options snapshot and has the router load it off
   * stage (`prepare`) for `navigation`. The returned promise resolves to that play once chart audio is decoded
   * (`undefined` when a newer navigation replaced it) — the host awaits it inside the Decide `onContinue` handler and
   * shows that play.
   *
   * Wired up here (rather than inline in `showDecide`) because the same option-marshalling + callback wiring is needed
   * whether we're going through Decide or the no-decide fast-path. `playChart` shares this construction shape.
   */
  private async preloadGameplay(
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    overrides: { autoPlay?: boolean; practice?: boolean; preResolved?: ResolvedPlayChart },
  ): Promise<PlayScene | undefined> {
    this.setRecordingFilenameBase(sanitizeFilenameStem(chartEntry.title) || `gameplay-${Date.now()}`);
    // The same kit as `playChart` picks, so the decide → gameplay preload path stays consistent with the no-decide
    // fast-path.
    const kit = await this.familyKits.resolvePlayKit(
      chartEntry,
      overrides.preResolved ? { preResolved: overrides.preResolved } : {},
    );
    if (kit === undefined) throw new Error(`no play skin for ${chartEntry.title}`);
    const chartHashes = await this.records.resolveChartHashes(chartEntry);
    if (!navigation.current) return undefined;
    const view = this.buildPlayScene(chartEntry, kit, { ...overrides, chartHashes });
    return (await navigation.prepare(view)) ? view : undefined;
  }

  /**
   * Tears the Decide splash down and hands the stage over to the play prepared behind it (`preload`), that play and no
   * other. Awaits the preload: when the user dismisses Decide before chart audio has finished decoding, the splash's
   * last frame stays on screen until prepare resolves — visually a brief hold rather than the previous frozen-frame
   * freeze. A preload that failed makes the play again without one, with the splash's draws (`preResolved`).
   */
  private async startGameplayAfterDecide(
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    preload: DecidePreload<PlayScene, DecidePlayOverrides>,
  ): Promise<void> {
    const handOff = await settleDecidePreload(preload, () => navigation.current);
    if (handOff.kind === 'stale') return;
    if (handOff.kind === 'reload') {
      // The play that failed to load is gone already; the splash goes as the play made again takes the stage.
      gamereplay.warn('preload failed; falling back to no-decide path', handOff.error);
      await this.playChart(navigation, chartEntry, handOff.options);
      return;
    }
    const view = handOff.play;
    this.elements.shell.classList.add('playing');
    this.selectRoute.lastSelectNavigation = this.selectView?.snapshot();
    // The splash hands the stage over: it exits as the prepared play enters, then goes.
    if (!(await navigation.show(view, { role: 'play' }))) return;
    // Only now does the play put what it was made with in force: a splash backed out of leaves it all as it was.
    this.latchPlay(view);
    const lastPlay = this.lastPlay();
    const replay = lastPlay !== undefined && replayOf(lastPlay.play) !== undefined;
    this.setPlayStatus(
      describePlayingStatus(chartEntry.title, {
        ...playingFamily(view),
        tempoPercent: tempoPercentFromTempo(view.getTempo()),
        replay,
      }),
    );
    const practice = lastPlay?.play.kind === 'practice';
    this.lockReplayOptionsForPlay(liveTempoOf(this.guiState, { replay, practice, tempo: view.getTempo() }));
    startAutomaticRecording(this.recordingDeps());
    view.start();
    this.beatorajaSkinOptions.refreshBeatorajaPlaySkinOptions();
  }
}
