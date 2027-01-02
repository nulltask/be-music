import { localOnly } from '../local-only.ts';
import { reviewCourse } from '../ui/course-start-dialog.ts';
import { parseRegistryChartRowId, registryChartRowId } from '../services/registry-catalog-charts.ts';
import { createLibraryAddPanel } from '../ui/library-add-panel.ts';
import { createFolderReconnectPanel } from '../ui/folder-reconnect-panel.ts';
import { createRegistryCoursePanel } from '../ui/registry-course-panel.ts';
import { pickedTableOf, resolveChartHostFacts } from '../services/chart-host-facts.ts';
import { ChartSummaries } from '../services/chart-summaries.ts';
import { ScoreboardCaches } from '../services/scoreboard-caches.ts';
import { ScoreboardSorts } from '../services/scoreboard-sorts.ts';
import { libraryAddOffer } from '../services/registry-chart-add.ts';
import { revalidateOnReturn } from '../services/registry-revalidation.ts';
import { pageRegistryOrigin } from '../services/registry-offer.ts';
import { createChartDiagnosticsPanel } from '../ui/chart-diagnostics.ts';
import { openLibraryAddDialog } from '../library-add-dialog.ts';
import { createReplayLinkDialog } from '../replay-link-dialog.ts';
import { registryOrigin } from '../service-links.ts';
import { hasPlayLink, parsePlayLink, withoutPlayLink, type PlayLink } from '../play-link.ts';
import { createReleaseLinkDialog, showLoadFailure } from '../release-link-dialog.ts';
import type { ReleaseLoadFailure } from '../services/release-load-failure.ts';
import {
  CourseReplayLink,
  fetchCourseRunReplay,
  fetchScoreReplay,
  findRegistryChartRelease,
  parseCourseReplayLink,
  parseReplayLink,
  ReplayLink,
  withoutReplayLink,
  type CourseReplayLinkState,
  type ReplayLinkDeps,
  type ReplayLinkState,
} from '../services/replay-link.ts';
import { parseLibraryAddURL, type LibraryAddRequest } from '../services/registry-library.ts';
import { courseTableList } from '../course-table-import.ts';
import { setAuxiliaryDockScreen } from '../ui/auxiliary-dock.ts';
import { promptRandomMixConditions } from '../ui/random-mix-dialog.ts';
import { promptRandomMixSave } from '../ui/random-mix-save-dialog.ts';
import { onPlayerLangChange, playerText } from '../player-copy.ts';
import { readStoredSelectPosition, storeSelectPosition } from '../select-position-storage.ts';
import { BGACameraService } from '../services/bga-camera.ts';
import { requestPlayerWindowClose } from '../ui/close-window.ts';
import { DialogPauseController } from '../ui/dialog-pause.ts';
// Imports are split across `@be-music/player-browser`'s entries (`./host`, `./skin`, `./collection`, `./audio`,
// `./recording`) so the dependency surface of this player is explicit at the file top. The main `@be-music/player-browser`
// entry is reserved for symbols that don't belong to any single entry (`logger`, `Rectangle`).
import {
  PixiSceneHost,
  resolveControlActions,
  resolveControlScheme,
  type PlayScene,
  type SelectScene,
} from '@be-music/player-browser/host';
import type { BrowseSnapshot, LibraryChart, PlayOptions } from '@be-music/player-scene-model';
import { createAudioService, setMasterVolume, type AudioService } from '@be-music/player-browser/audio';
import { downloadBlob } from '@be-music/player-browser/recording';
import {
  resolveChartSource,
  resolveSceneChartFacts,
  type HostChartFacts,
  type SceneChartFacts,
} from '@be-music/player-browser/collection';
import { logger } from '@be-music/player-browser';
import { BeatorajaSkinOptionsPanel, type BeatorajaSkinOptionsPanelDeps } from '../ui/beatoraja-skin-options.ts';
import { ScoreboardPanel } from '../scoreboard-ui.ts';
import { fetchScoreboardRankingPage, fetchScoreboardRivalOrder, fetchScoreboardTopReplay } from '../scoreboard.ts';
import { GhostReplayFile } from '../services/ghost.ts';
import { playerFullscreenElement, toggleFullscreen } from '../fullscreen.ts';
import { bindPlayerHeader, runPlayerHeaderAction, setPlayerHeaderSettingsOpen } from '../player-header.ts';
import { PlaySettlement } from './play-settlement.ts';
import { SceneRouter } from './scene-router.ts';
import { DropTarget } from './drop-target.ts';
import { CourseRoute } from './routes/course.ts';
import { NonstopRoute } from './routes/nonstop.ts';
import { SelectRoute } from './routes/select.ts';
import { DecideRoute } from './routes/decide.ts';
import { PlayRoute } from './routes/play.ts';
import { ResultRoute } from './routes/result.ts';
import { ReplayRoute } from './routes/replay.ts';
import { PlayerShell } from './shell.ts';
import { SkinFamilySwitch } from './skin-family-switch.ts';
import { InlineSearch } from '../inline-search.ts';
import { OptionsDialog, type OptionsDialogDeps } from '../ui/options/index.ts';
import { confirmSkinDrop, promptSkinDrop } from '../ui/skin-drop-prompt.ts';
import { showPlayOptionMismatch } from '../ui/play-option-mismatch.ts';
import { showMissingReplayCharts } from '../ui/replay-missing.ts';
import { showMissingCourseStages } from '../ui/course-missing.ts';
import { openTableChartDialog } from '../ui/table-chart-dialog.ts';
import { usesBeatorajaIds } from '../family-dispatch.ts';
import { TableLevels } from '../services/table-levels.ts';
import { readDeviceSignals, type DeviceProfile } from '../device-profile.ts';
import { captureScreenshot, finalizeRecordingIfActive } from '../recording-controller.ts';
import type { PlayerGUIState, PlayerScene, PlayAppElements } from '../types.ts';
import { createPlayerGUIState, readCompressorRequest } from '../services/settings.ts';
import { BE_MUSIC_SKINS } from '../services/built-in-skins.ts';
import { SilentModeSetting } from '../services/silent-mode.ts';
import { createSceneSettings, type SceneSettings } from '../services/scene-settings.ts';
import { playOptionsFromGUI, PlayOptionsService } from '../services/play-options.ts';
import { REPLAY_RECORDER, ReplayAutoSave } from '../services/replays.ts';
import { ReplaySlotStore } from '../services/replay-slots.ts';
import { createIndexedDBReplaySlotBackend } from '../services/replay-slot-database.ts';
import { ReplaySlotService } from '../services/replay-slot-service.ts';
import { ReplaySlotsPanel } from '../replay-slots-panel.ts';
import { RecordingService } from '../services/recording.ts';
import { StatusLine } from '../services/status.ts';
import { CourseMakerService } from '../services/course-maker.ts';
import { LibraryService } from '../services/library.ts';
import { listFolderInWorker } from '../services/folder-listing.ts';
import { createIndexedDBFolderSnapshotStore } from '../services/folder-snapshots.ts';
import { RecordsService } from '../services/records.ts';
import { CourseRunService } from '../services/courses.ts';
import { BeatorajaThemeService } from '../services/themes/beatoraja.ts';
import { BuiltInThemeService } from '../services/themes/built-in.ts';
import type { LR2SkinConfig } from '@be-music/skin-lr2';
import { LR2ThemeService } from '../services/themes/lr2.ts';
import { FamilyKits } from './family-kits.ts';
import { isAutoPlay, replayOf } from './play-kind.ts';
import { controlSettingsOf } from '../control-keys.ts';
import { showExitMenu } from '../ui/exit-menu.ts';
import { PracticeBarsDialog } from '../ui/practice-bars.ts';
import type { OptionSettings } from '../option-settings.ts';
import { SkinSettingsStore } from '../skin-settings.ts';
import { PracticeBarsMemory } from '../ui/practice-bars-model.ts';
import { createFpsOverlay } from '../ui/fps-overlay.ts';
import { openHelpModal, setHelpKeyboardSource, watchHelpExpanded } from '../help-modal.ts';
import type { TestHookRecorder } from '../test-hook.ts';
import { nameResultJingle, type LiveTestHookDeps } from '../services/test-hook.ts';

const gamereplay = logger('gameplay');
const ghostLog = (message: string): void => gamereplay.info(message);

/** What the app is made with: the page's elements, the device it runs on, and the test hook's recorder when enabled. */
export interface PlayAppOptions {
  readonly elements: PlayAppElements;
  /** Phone or tablet, from the device's signals (`resolveDeviceProfile`). */
  readonly deviceProfile: DeviceProfile;
  /** The stored settings, read once the owner is known (`readPageOptionSettings`). */
  readonly settings: Partial<OptionSettings>;
  /** `window.__beMusicTest`'s recorder (`?e2e=1` or a development build; `test-hook.ts`), or none. */
  readonly testHook: TestHookRecorder | undefined;
}

/**
 * The player's composition root: it makes the services, the scene router and the routes, and wires them to each other,
 * the Options dialog and the Scoreboard. `main.ts` makes it, installs the test hook over it and starts it.
 */
export class PlayApp {
  /** The LR2 theme: every theme the drops brought, the one mounted, and its skins, BGM and system sounds. */
  private readonly lr2: LR2ThemeService;
  /** The beatoraja theme: its bundle, BGM and system sounds, and its entries loaded as scene kits. */
  private readonly beatoraja: BeatorajaThemeService;
  /** The Be-Music Skin the built-in family draws with, the player's values for its settings, and the skins added. */
  private readonly builtIn: BuiltInThemeService;
  /** The family each screen is drawn by, and the kit it is drawn with, from the theme services and "Skin system". */
  private readonly familyKits: FamilyKits;
  /**
   * Single PixiJS host shared by every scene (select / gameplay / result). Scenes are attached and detached through
   * `PixiSceneHost` instead of constructing a separate Pixi `Application` per view.
   */
  private readonly sceneHost = new PixiSceneHost();
  /** The frame rate readout the frame rate key switches (`ui/fps-overlay.ts`). */
  private readonly fpsOverlay = createFpsOverlay(
    document.querySelector<HTMLElement>('#fps-overlay') ?? document.createElement('div'),
  );
  private readonly chartDiagnostics = createChartDiagnosticsPanel();
  /** The select screen's offer to read again the saved folders the browser asks permission for. */
  private readonly folderReconnectPanel = createFolderReconnectPanel();
  /** The select screen's offer to add a Registry chart outside the library (`ui/library-add-panel.ts`). */
  private readonly libraryAddPanel = createLibraryAddPanel((ref) =>
    this.openLibraryAdd({ type: 'chart', id: ref.chartId }),
  );
  /** The select screen's panel for a saved Registry Course: a newer revision to take, and removing it. */
  private readonly registryCoursePanel = createRegistryCoursePanel({
    update: async ({ issuer, courseId }) => {
      await this.library.registryCourses.update(issuer, courseId);
    },
    remove: ({ issuer, courseId }) => this.library.registryCourses.remove(issuer, courseId),
  });
  /** Mounting {@link sceneHost} on the page, started as the first scene shows (`mountStage`). */
  private stageMount: Promise<void> | undefined;
  /**
   * The scene router (ADR 0006) hands the stage to the next scene (the one showing exits as it enters) and disposes
   * the scene that left once its recording finishes, unless it is
   * the select scene, which it keeps across a decide, play and result. Transitions run one at a time, and a scene made
   * for a navigation a newer one replaced is disposed instead of shown.
   */
  private readonly router = new SceneRouter<PlayerScene, PlayScene, SelectScene>({
    host: {
      setScene: async (scene, role) => {
        if (role === 'decide' || role === 'play') this.library.pauseBackgroundRefresh();
        await this.mountStage();
        this.chartDiagnostics.show();
        this.libraryAddPanel.show();
        this.registryCoursePanel.show();
        // The dock shows only the panels that belong to the screen coming in (`ui/auxiliary-dock.ts`).
        this.scoreboard.setFirstResult(false);
        setAuxiliaryDockScreen(role ?? 'start');
        await this.sceneHost.setScene(scene);
        // The quick options belong to choosing a chart and playing it.
        this.optionsDialog?.setQuickOptionsShown(role === 'select' || role === 'play');
        // The BGA camera opens for a play on the stage and closes on every other screen.
        this.bgaCamera.follow(role === 'play' ? (scene as PlayScene | undefined) : undefined);
        // The replay slots' card belongs to the screen that shows it: the select screen shows it again for its bar, the
        // result route for its run.
        this.replaySlotsPanel.hide();
      },
    },
    recorder: {
      finalize: () => finalizeRecordingIfActive(this.recording.deps()),
      prepareResult: (play) => this.recording.prepareResult(play.recording),
    },
    // A navigation the scenes did not ask for (a drop, a skin or theme change, files or a replay loaded) ends the
    // course run, so the next single play is not taken for its next stage.
    onInterrupt: () => {
      // The select screen comes back where the course was started, unless that navigation has put it somewhere already.
      const courseReturn = this.courses.endRun();
      if (courseReturn !== undefined) this.lastSelectNavigation ??= courseReturn;
    },
  });
  /** The charts and courses the select screen lists, and the drops, file picks and URL loads that add to them. */
  private readonly library: LibraryService;
  /** Files dragged onto the page or picked in the Options dialog, read and handed to {@link library}. */
  private readonly dropTarget: DropTarget;
  /** The course run in progress: the EXPERT / GRADE course between its stages, its AUTO and where it started from. */
  private readonly courses = new CourseRunService();
  /** A course from its course bar to its course result (`app/routes/course.ts`). */
  private readonly courseRoute: CourseRoute;
  /** A NONSTOP course from its start, or a restitch, to its result (`app/routes/nonstop.ts`). */
  private readonly nonstopRoute: NonstopRoute;
  /** The player's own courses and the course being made (LR2's course maker), kept in IndexedDB, and its card. */
  private readonly courseMaker = new CourseMakerService({
    resolveChartHashes: (chartEntry) => this.records.resolveChartHashes(chartEntry),
    collection: () => this.library.collection,
    refreshMadeCourses: () => this.library.refreshMadeCourses(),
    selectView: () => this.selectView,
    setStatus: (text) => this.status.set(text),
  });
  /** The select screen (`createSelectScene`), whichever family draws it, kept by the router across the other screens. */
  private get selectView(): SelectScene | undefined {
    return this.router.select;
  }
  /** The play (`createPlayScene`), whichever family draws it: loading behind a decide screen, or on the stage. */
  private get gameplayView(): PlayScene | undefined {
    return this.router.play;
  }
  /**
   * The search field: typed into in place over the skin's search box (built-in and LR2 skins), or at the foot of the
   * screen where the skin has none (beatoraja). It filters whichever select scene is on screen.
   */
  private readonly search = new InlineSearch({
    input: document.querySelector<HTMLInputElement>('#search')!,
    error: document.querySelector<HTMLElement>('#search-error') ?? undefined,
    shell: document.querySelector<HTMLElement>('.shell')!,
    canvas: () => this.sceneHost?.app.canvas,
    fieldRect: () => this.selectView?.searchFieldRect(),
    nativeSearch: () =>
      this.selectView?.ownsSearchInput
        ? {
            focus: () => {
              this.selectView?.focusSearch();
            },
          }
        : undefined,
    setQuery: (query) => this.selectView?.setSearch(query),
    searchError: () => this.selectView?.searchError(),
    setEditing: (editing) => this.selectView?.setSearchEditing(editing),
    touch: () => document.documentElement.classList.contains('touch-first'),
  });
  /**
   * The player's audio service (ADR 0007): one system AudioContext for the sounds of the screens built on it, the
   * built-in decide and result screens so far. The other screens still play on contexts of their own.
   */
  private readonly audio: AudioService = createAudioService();
  /** The bars each chart was last practised on (PRACTICE), which its plays loop. */
  private readonly practiceBars = new PracticeBarsMemory();
  /** The PRACTICE bar picker, made on its first use. */
  private practiceBarsDialog: PracticeBarsDialog | undefined;
  /** The select screen, from its first showing to every return, and the starts made on it (`app/routes/select.ts`). */
  private readonly selectRoute: SelectRoute;
  /** A start's decide screen, and the play it hands the stage to (`app/routes/decide.ts`). */
  private readonly decideRoute: DecideRoute;
  /** A play, from its start to where it leads (`app/routes/play.ts`). */
  private readonly playRoute: PlayRoute;
  private readonly skinFamily: SkinFamilySwitch;
  /** What a play that is over leaves: its records, saved replay and Scoreboard entry (`app/play-settlement.ts`). */
  private readonly settlement: PlaySettlement;
  /** A play's, a course's or a NONSTOP run's result screen, and where it leads (`app/routes/result.ts`). */
  private readonly resultRoute: ResultRoute;
  /** A replay played back from a file (`app/routes/replay.ts`). */
  private readonly replayRoute: ReplayRoute;
  /** The replay a `?replay=` or `?course-replay=` link asked for, until it plays or the player turns it down. */
  private replayLink: ReplayLink | CourseReplayLink | undefined;
  /** Where the select screen was, for its next showing to come back to (the select route's). */
  private get lastSelectNavigation(): BrowseSnapshot | undefined {
    return this.selectRoute.lastSelectNavigation;
  }
  private set lastSelectNavigation(navigation: BrowseSnapshot | undefined) {
    this.selectRoute.lastSelectNavigation = navigation;
  }
  /** The status line: the Options dialog's Status row, and whether it describes a play or result. */
  private readonly status: StatusLine;
  /** The skin system the "Drop a skin" prompt asked for, until a drop answers it or it is cancelled. */
  private pendingSkinSystem: 'lr2' | 'beatoraja' | undefined;
  /**
   * Compressor architecture for `audioCompressorMode` on every gameplay mount. Defaults to `'split'` (the new 3-stage
   * bus — see `audio-bus.ts` for the design rationale); the player accepts a `?compressor=legacy` URL flag for A/B
   * comparison against the old single-compressor topology, and `?compressor=off` to spawn gameplay with the bypass path
   * active out of the gate (the checkbox can also reach `off` mid-session).
   */
  private compressorMode: 'split' | 'legacy' = 'split';
  /**
   * GUI state object the Tweakpane controllers read / write. Held on the instance so the GUI build code and the runtime
   * handlers share a single source of truth — programmatic updates go through `state.foo = …`
   * + `controller.updateDisplay()`.
   */
  private readonly guiState: PlayerGUIState;
  /** The Scoreboard's Options dialog folder, account chip and play submission. */
  private readonly scoreboard = new ScoreboardPanel({
    // Read on use: `guiState` is initialized after this field.
    settings: () => this.guiState,
    saveSettings: () => this.optionsDialog.scheduleSettingsSave(),
    setStatus: (text) => this.status.set(text),
    warn: (message, error) => gamereplay.warn(message, error),
    recorder: REPLAY_RECORDER,
    chartRanking: (chartEntry) => this.chartSummaries.ranking(chartEntry),
    accountRead: (account) => this.scoreboardCaches.setPlayer(account?.handle),
    submitted: () => this.scoreboardCaches.submitted(),
  });
  /** Everything kept of the Scoreboard's answers, here and in {@link library}. */
  private readonly scoreboardCaches = new ScoreboardCaches();
  /** What the Scoreboard knows of the charts around the select screen's cursor. */
  private readonly chartSummaries = new ChartSummaries({
    caches: this.scoreboardCaches,
    ruleset: () => this.guiState.judgeRuleset,
    opponentIn: (path) => this.library.rivals.opponentIn(path),
    redraw: () => this.selectView?.setLibrary(this.library.collection),
    warn: (message, error) => gamereplay.warn(message, error),
  });
  /** The built-in select screen's orders by the Scoreboard's records. */
  private readonly scoreboardSorts = new ScoreboardSorts({
    caches: this.scoreboardCaches,
    ruleset: () => this.guiState.judgeRuleset,
    ownEXScore: (chart) => this.records.peekChartBestRecord(chart)?.exScore,
    order: (order) => this.selectView?.setFolderOrder(order),
    say: (text) => this.status.set(text),
    warn: (message, error) => gamereplay.warn(message, error),
  });
  /**
   * The play options in force, the full set: fed by the select screen (`on.playOptions`) and the Options dialog
   * ({@link setPlayOptions}); every select screen starts from them, and a decide screen and a play take them.
   */
  private readonly playOptions: PlayOptionsService;
  /** The player's settings a skin's own controls show and change. */
  private readonly sceneSettings: SceneSettings;
  /** The best records and the chart-file hashes they are keyed by, and the record keys of the play in flight. */
  private readonly records = new RecordsService({
    collection: () => this.library.collection,
    judgeRuleset: () => this.guiState.judgeRuleset,
  });
  /**
   * Replay auto-save, by `guiState.autoSaveReplay` as it was when the current play STARTED: the result-screen
   * auto-save of a play, and of a course after its last stage, reads this latch, not the live checkbox (the checkbox is
   * disabled during gameplay anyway — the latch is the enforcement for any path that slips through).
   */
  private readonly replayAutoSave = new ReplayAutoSave({
    download: downloadBlob,
    warn: (message, error) => gamereplay.warn(message, error),
  });
  /**
   * The replay slots: four replays per chart and per course kept in IndexedDB, saved into from a result and played from
   * the select screen.
   */
  private readonly replaySlots = new ReplaySlotService({
    store: new ReplaySlotStore({ backend: createIndexedDBReplaySlotBackend() }),
    // Read on use: `guiState` is initialized after this field.
    nonstopPlacement: () => this.guiState.nonstopPlacement,
  });
  /** The level of a chart in each difficulty table, for the skins that name them. */
  private readonly tableLevels = new TableLevels({
    tables: () => this.library.tableCharts.installed(courseTableList.current()),
    wanted: () => usesBeatorajaIds(this.familyKits.familyDispatchState()),
    fetchText: (signal) => this.library.tableFetchText(undefined, signal),
    run: (work) => this.library.runBackgroundRefresh(work),
    warn: (message, error) => gamereplay.warn(message, error),
  });
  /** The replay file picked as a ghost (Options dialog → Replay / ghost → "Ghost replay file…"), for this visit. */
  private readonly ghostReplayFile = new GhostReplayFile();
  /** The replay slots' card, on the skins without a replay-slot UI of their own (`replay-slots-panel.ts`). */
  private readonly replaySlotsPanel = new ReplaySlotsPanel({
    service: this.replaySlots,
    replay: (slot) => this.selectView?.replay(slot),
    replayHistory: (record) => void this.replayRoute.startReplayFromHistory(record),
    setStatus: (text) => this.status.set(text),
  });
  /**
   * The camera a play can show in its BGA frame (Options → Camera). It opens only while a play is on the
   * stage with the setting on.
   */
  private readonly bgaCamera = new BGACameraService({
    mediaDevices: navigator.mediaDevices,
    permissions: navigator.permissions,
    setStatus: (text) => this.status.set(text),
  });
  /** The Capture folder's video recording and screenshots: the record armed, the next file name, the format. */
  private readonly recording: RecordingService;
  /** "Play in silent mode": the setting, its checkboxes and its hint. */
  private readonly silentMode: SilentModeSetting;
  /** The Options dialog (`ui/options/`), made once the settings and services it works with are. */
  private readonly optionsDialog: OptionsDialog;
  /** The skin-options panel for the beatoraja screen showing (`ui/beatoraja-skin-options.ts`). */
  private readonly beatorajaSkinOptions: BeatorajaSkinOptionsPanel;
  /** `window.__beMusicTest` for the end-to-end suite (`?e2e=1` or a development build; `test-hook.ts`). */
  private readonly testHook: TestHookRecorder | undefined;
  /** The page around the stage: its gameplay state, fullscreen and touch controls (`app/shell.ts`). */
  private readonly shell: PlayerShell;
  private readonly elements: PlayAppElements;
  private readonly startSettings: Partial<OptionSettings>;
  public constructor({ elements, deviceProfile, settings, testHook }: PlayAppOptions) {
    this.elements = elements;
    this.startSettings = settings;
    this.testHook = testHook;
    this.guiState = createPlayerGUIState({
      settings,
      signals: readDeviceSignals(),
      devicePixelRatio: window.devicePixelRatio || 1,
      builtInSkinId: (stored) => BE_MUSIC_SKINS.resolve(stored).id,
      actions: {
        openFolder: () => void this.dropTarget.openFolder(),
        openFiles: () => this.elements.filesInput.click(),
        screenshot: () => void captureScreenshot(this.recording.deps()),
      },
    });
    this.status = new StatusLine({
      settings: this.guiState,
      refresh: () => this.optionsDialog.refreshStatus(),
      record: (text) => this.testHook?.recordStatus(text),
    });
    this.recording = new RecordingService({
      sceneHost: this.sceneHost,
      activeGameplay: () => this.gameplayView?.recording,
      settings: this.guiState,
      setStatus: (text) => this.status.set(text),
      setRecordingSettingsLocked: (locked) => this.optionsDialog.setRecordingSettingsLocked(locked),
    });
    // Every sound plays through the master volume; start from the remembered level and mute state.
    setMasterVolume(this.guiState.muted ? 0 : this.guiState.masterVolume / 100);
    this.playOptions = new PlayOptionsService(playOptionsFromGUI(this.guiState), this.guiState);
    this.sceneSettings = createSceneSettings({
      settings: this.guiState,
      gameplayView: () => this.gameplayView,
      refreshOption: (option) => this.optionsDialog.refreshSceneSetting(option),
      scheduleSettingsSave: () => this.optionsDialog.scheduleSettingsSave(),
    });
    this.silentMode = new SilentModeSetting({
      settings: this.guiState,
      touchFirst: deviceProfile.touchFirst,
      onRemember: () => this.optionsDialog.scheduleSettingsSave(),
    });
    this.silentMode.install();
    // `?compressor=split|legacy|off` wins for this visit. With no flag, the remembered checkbox stays.
    const compressor = readCompressorRequest(window.location.href);
    if (compressor) {
      this.compressorMode = compressor.mode;
      this.guiState.compressor = compressor.enabled;
    }
    this.lr2 = new LR2ThemeService({
      elements,
      setStatus: (text) => this.status.set(text),
      rebuildSkinFamilyPicker: () => this.optionsDialog.rebuildSkinFamilyPicker(),
      rebuildLR2ThemePicker: () => this.optionsDialog.rebuildLR2ThemePicker(),
    });
    this.beatoraja = new BeatorajaThemeService({
      skinPaths: () => this.guiState.beatorajaSkinPaths,
      elements,
      audio: this.audio,
      setStatus: (text) => this.status.set(text),
      selectView: () => this.selectView,
      gameplayView: () => this.gameplayView,
      rebuildBeatorajaSkinPickers: () => this.optionsDialog.rebuildBeatorajaSkinPickers(),
      rebuildSkinFamilyPicker: () => this.optionsDialog.rebuildSkinFamilyPicker(),
      refreshBeatorajaPlaySkinOptions: () => this.beatorajaSkinOptions.refreshBeatorajaPlaySkinOptions(),
      refreshBeatorajaSelectSkinOptions: () => this.beatorajaSkinOptions.refreshBeatorajaSelectSkinOptions(),
    });
    this.builtIn = new BuiltInThemeService({
      guiState: this.guiState,
      skinSettings: new SkinSettingsStore(settings.skinSettings),
      setStatus: (text) => this.status.set(text),
      handleBuiltInSkinChange: (id) => this.handleBuiltInSkinChange(id),
    });
    this.familyKits = new FamilyKits({
      lr2: this.lr2,
      beatoraja: this.beatoraja,
      builtIn: this.builtIn,
      guiState: this.guiState,
    });
    this.library = new LibraryService(this.libraryDeps(elements));
    this.library.onCourseTablesChange(() => void this.tableLevels.refresh());
    this.dropTarget = new DropTarget({
      elements,
      leaveSelect: () => this.leaveSelect(),
      processIncomingFiles: (files, origin, signal) => this.library.processIncomingFiles(files, origin, signal),
      runBackgroundRefresh: (work) => this.library.runBackgroundRefresh(work),
      refreshCharts: () => this.library.refreshCharts(),
      folders: {
        // A remembered folder is walked off the page's thread.
        list: (folder, onProgress, signal) =>
          listFolderInWorker(
            () => new Worker(new URL('../folder-listing-worker.ts', import.meta.url), { type: 'module' }),
            folder,
            onProgress,
            signal,
          ),
        snapshots: createIndexedDBFolderSnapshotStore(),
      },
      resumeSelect: () => (this.router.current ? Promise.resolve() : this.openSelect()),
      setStatus: (text) => this.status.set(text),
      loadPickedFiles: (files) => this.library.loadPickedFiles(files),
      recordLoad: () => this.testHook?.recordLoad(),
      trackStartupLoad: (load) => this.library.startupSkins.track(load),
      offerReconnect: (folders, reconnect) => this.folderReconnectPanel.show(folders, reconnect),
    });
    this.settlement = new PlaySettlement(this.settlementDeps());
    this.nonstopRoute = new NonstopRoute({
      courses: this.courses,
      library: this.library,
      records: this.records,
      guiState: this.guiState,
      settlement: this.settlement,
      replayRecorder: REPLAY_RECORDER,
      testHook: this.testHook,
      setStatus: (text) => this.status.set(text),
      showChartLoadFailure: (failure, retry) => this.showChartLoadFailure(failure, { retry }),
      router: this.router,
      showSelect: (navigation) => this.selectRoute.showSelect(navigation),
      showDecide: (navigation, chartEntry, overrides, then) =>
        this.decideRoute.showDecide(navigation, chartEntry, overrides, then),
      playChart: (navigation, chartEntry, start) => this.playRoute.playChart(navigation, chartEntry, start),
      showResult: (navigation, shown) => this.resultRoute.showResult(navigation, shown),
      showPlayResult: (navigation, play, data, resolved) =>
        this.resultRoute.showPlayResult(navigation, play, data, resolved),
      onRunResult: (course) => this.courseRoute.noteNonstopResult(course),
    });
    this.courseRoute = new CourseRoute({
      courses: this.courses,
      library: this.library,
      records: this.records,
      courseMaker: this.courseMaker,
      promptRandomMix: (request) => promptRandomMixConditions(request),
      promptRandomMixSave: (request) => promptRandomMixSave(request),
      settlement: this.settlement,
      replayRecorder: REPLAY_RECORDER,
      selectNavigation: () => this.selectView?.snapshot() ?? this.lastSelectNavigation,
      setStatus: (text) => this.status.set(text),
      showMissingCourseStages: (course) =>
        showMissingCourseStages(course, (missing) => this.library.findMissingCourseStages(missing)),
      reviewCourse: (course) =>
        this.router.current?.identity.family === 'built-in'
          ? reviewCourse(course, this.library.collection.sources)
          : true,
      showCourseLoadFailure: (failure, retry) => this.showCourseLoadFailure(failure, retry),
      startNonstopCourse: (navigation, course, options) =>
        this.nonstopRoute.startNonstopCourse(navigation, course, options),
      router: this.router,
      showSelect: (navigation) => this.selectRoute.showSelect(navigation),
      showDecide: (navigation, chartEntry, overrides, then) =>
        this.decideRoute.showDecide(navigation, chartEntry, overrides, then),
      playChart: (navigation, chartEntry, start) => this.playRoute.playChart(navigation, chartEntry, start),
      showResult: (navigation, shown) => this.resultRoute.showResult(navigation, shown),
    });
    this.optionsDialog = new OptionsDialog(this.optionsDialogDeps());
    this.fpsOverlay.setShown(this.guiState.showFPS);
    this.beatorajaSkinOptions = new BeatorajaSkinOptionsPanel(this.beatorajaSkinOptionsDeps());
    this.selectRoute = new SelectRoute(this.selectRouteDeps(elements));
    this.decideRoute = new DecideRoute(this.decideRouteDeps(elements));
    this.resultRoute = new ResultRoute(this.resultRouteDeps());
    this.playRoute = new PlayRoute(this.playRouteDeps(elements, deviceProfile));
    this.skinFamily = new SkinFamilySwitch({
      router: this.router,
      selectRoute: this.selectRoute,
      guiState: this.guiState,
      activatePendingTheme: {
        lr2: () => this.lr2.activatePendingTheme(),
        beatoraja: () => this.beatoraja.activatePendingTheme(),
      },
      showSkinSystem: (family) => this.optionsDialog.showSkinSystem(family),
      switchPlayFamily: (play) => this.switchPlayFamily(play),
    });
    this.replayRoute = new ReplayRoute({
      library: this.library,
      records: this.records,
      setStatus: (text) => this.status.set(text),
      setPlayStatus: (text) => this.status.setPlay(text),
      router: this.router,
      playChart: (navigation, chartEntry, start) => this.playRoute.playChart(navigation, chartEntry, start),
      showSelect: (navigation) => this.selectRoute.showSelect(navigation),
      startCourseReplay: (navigation, course, courseLog) =>
        this.courseRoute.startCourseReplay(navigation, course, courseLog),
      startNonstopCourse: (navigation, course, options) =>
        this.nonstopRoute.startNonstopCourse(navigation, course, options),
      showMissingReplayCharts,
      replaySlots: this.replaySlots,
    });
    this.shell = new PlayerShell({
      sceneHost: this.sceneHost,
      elements,
      search: this.search,
      deviceProfile,
      gameplayView: () => this.gameplayView,
      showing: () => this.router.current?.identity.kind,
      launching: () => this.selectView?.launching() === true,
    });
  }

  /** The library service's reach into the app: records, the select screen, the themes and the skin-drop prompts. */
  private libraryDeps(elements: PlayAppElements): ConstructorParameters<typeof LibraryService>[0] {
    return {
      elements,
      resolveChartHashes: (chartEntry) => this.records.resolveChartHashes(chartEntry),
      scoreboardCaches: this.scoreboardCaches,
      judgeRuleset: () => this.guiState.judgeRuleset,
      bestRecord: (chartEntry) => this.records.peekChartBestRecord(chartEntry),
      bemuseReplayGain: () => this.guiState.bemuseReplayGain,
      courseMaker: this.courseMaker.maker,
      selectView: () => this.selectView,
      showing: () => this.router.current?.identity.kind,
      setStatus: (text) => this.status.set(text),
      showSelect: () => this.openSelect(),
      leaveSelect: () => this.leaveSelect(),
      browseTo: (navigation) => {
        this.lastSelectNavigation = navigation;
      },
      startReplayReplayFromFile: (file) => this.replayRoute.startReplayReplayFromFile(this.router.begin(), file),
      loadTheme: (files) => this.lr2.loadTheme(files, false, this.guiState.lr2ThemeName),
      loadBeatorajaTheme: (files) => this.beatoraja.loadBeatorajaTheme(files, false),
      playSkins: () => this.lr2.playSkins,
      selectSkin: () => this.lr2.selectSkin,
      resultSkin: () => this.lr2.resultSkin,
      beatorajaTheme: () => this.beatoraja.beatorajaTheme,
      skinFamily: () => this.guiState.skinFamilyOverride,
      restoreSkin: (families) => this.skinFamily.restore(families),
      confirmSkinDrop: (families) => {
        const preferred = this.pendingSkinSystem;
        this.pendingSkinSystem = undefined;
        const policy = this.guiState.confirmDroppedSkin
          ? 'ask'
          : this.guiState.skipDroppedSkin
            ? 'keep-current'
            : 'apply';
        return confirmSkinDrop(families, preferred, policy, (apply) => {
          this.guiState.confirmDroppedSkin = false;
          this.guiState.skipDroppedSkin = !apply;
          this.optionsDialog.confirmDroppedSkinController?.refresh();
          this.optionsDialog.scheduleSettingsSave();
        });
      },
      applyDroppedSkin: async (family) => {
        await this.skinFamily.drop(family);
        if (family === 'lr2' && this.guiState.skinFamilyOverride === family) {
          this.guiState.lr2ThemeName = this.lr2.activeLR2ThemeName ?? '';
        }
        this.optionsDialog.scheduleSettingsSave();
      },
    };
  }

  /** What the select route works with: the services, the panels, and the actions that start a chart, a replay or a course. */
  private selectRouteDeps(elements: PlayAppElements): ConstructorParameters<typeof SelectRoute>[0] {
    return {
      controls: () => controlSettingsOf(this.guiState),
      sceneSettings: this.sceneSettings,
      showExitMenu,
      closeWindow: () => requestPlayerWindowClose(window, () => this.status.set(playerText().shell.windowCloseBlocked)),
      router: this.router,
      elements,
      library: this.library,
      chartSummaries: this.chartSummaries,
      hostFacts: (chart) => this.hostChartFacts(chart),
      scoreboardSorts: this.scoreboardSorts,
      scoreboard: this.scoreboard,
      records: this.records,
      courses: this.courses,
      courseRoute: this.courseRoute,
      courseMaker: this.courseMaker,
      familyKits: this.familyKits,
      lr2: this.lr2,
      beatoraja: this.beatoraja,
      builtIn: this.builtIn,
      playOptions: this.playOptions,
      guiState: this.guiState,
      audio: this.audio,
      search: this.search,
      optionsDialog: this.optionsDialog,
      beatorajaSkinOptions: this.beatorajaSkinOptions,
      playStatusShown: () => this.status.playShown,
      setStatus: (text) => this.status.set(text),
      showChartLoadFailure: (failure) => this.showChartLoadFailure(failure),
      showChartDiagnostics: (chart, path) => this.chartDiagnostics.show(chart, path),
      unlockReplayOptions: () => this.unlockReplayOptions(),
      rememberHiSpeed: (value, source) => this.playRoute.rememberHiSpeed(value, source),
      showDecide: (navigation, chartEntry, overrides) => this.decideRoute.showDecide(navigation, chartEntry, overrides),
      beginStart: (chartEntry, overrides) => this.decideRoute.beginStart(chartEntry, overrides),
      preloadOnLaunch: (chartEntry, overrides) => this.decideRoute.preloadOnLaunch(chartEntry, overrides),
      pickPracticeBars: async (chartEntry) => {
        if (!(await this.loadChartOrTell(chartEntry))) return false;
        this.practiceBarsDialog ??= new PracticeBarsDialog({
          audio: this.audio,
          memory: this.practiceBars,
          playOptions: () => this.playOptions.current,
          ruleset: () => this.guiState.judgeRuleset,
          showAllOptions: () => this.guiState.showAllOptions,
          // As a select screen's edit: kept, mirrored into the Options dialog and saved.
          setPlayOptions: (changes) => {
            this.setPlayOptions(changes);
            this.optionsDialog.refreshRulesetChoices();
            this.optionsDialog.refreshPlayOptionControllers();
          },
          tempo: () => ({
            enabled: this.guiState.tempoEnabled,
            percent: this.guiState.tempoPercent,
            pitchMode: this.guiState.tempoPitchMode,
            stretchAlgorithm: this.guiState.tempoStretchAlgorithm,
          }),
          // As the Options dialog's Tempo page, its Enabled switch included; kept and saved.
          setTempo: ({ enabled, percent, pitchMode }) => {
            if (enabled !== undefined) this.guiState.tempoEnabled = enabled;
            if (percent !== undefined) this.guiState.tempoPercent = percent;
            if (pitchMode !== undefined) this.guiState.tempoPitchMode = pitchMode;
            this.optionsDialog.scheduleSettingsSave();
            this.optionsDialog.refreshPlayOptionControllers();
          },
        });
        // The select screen's preview of the chart gives way to the bars' auditions.
        this.audio.preview.stop();
        return this.practiceBarsDialog.open(chartEntry, resolveChartSource(this.library.collection, chartEntry));
      },
      replaySlots: this.replaySlots,
      replaySlotsPanel: this.replaySlotsPanel,
      openTableChart: (choice, pick) => openTableChartDialog(choice, pick),
      offerLibraryAdd: (chart) => {
        const offer = chart && libraryAddOffer(chart, this.library, pageRegistryOrigin());
        if (!offer) {
          const ref = chart && parseRegistryChartRowId(chart.id);
          const { membership, explore } = this.library;
          return this.libraryAddPanel.show(
            chart && ref && membership.canExclude(chart.id)
              ? { id: chart.id, ref, title: chart.title, explore, membership }
              : undefined,
          );
        }
        const { issuer, releaseId, chartId } = offer.ref;
        const id = registryChartRowId(issuer, releaseId, chartId);
        this.libraryAddPanel.show({ ...offer, ...this.releasePickOf(chart), id, explore: this.library.explore });
      },
      offerRegistryCourse: (course) =>
        this.registryCoursePanel.show(course && this.library.registryCourses.offerOf(course)),
      startReplayFromSlot: (entry, slot) => this.replayRoute.startReplayFromSlot(entry, slot),
      selectShown: () => {
        this.library.selectShown();
        void this.tableLevels.refresh();
        void this.replayLink?.recheck();
        // A RANDOM MIX run that just ended offers to save its course over the select screen.
        void this.courseRoute.offerRandomMixSave();
      },
    };
  }

  /** What the player and the library have on a chart, for its decide, play and result screens. */
  private sceneChartFacts(chart: LibraryChart): SceneChartFacts {
    // A decide skin loads while the select screen still shows, before its place is kept.
    const place = this.selectView?.snapshot() ?? this.lastSelectNavigation;
    // A course names no table for its stages.
    const path = this.courses.active === undefined ? (place?.folderPath ?? []) : [];
    const table = pickedTableOf(chart, path, this.library.collection.categories?.tables);
    const host = this.hostChartFacts(chart);
    return resolveSceneChartFacts(this.library.collection, chart, {
      recordOf: (each) => this.records.peekChartBestRecord(each),
      replayExists: this.replaySlots.exists({ kind: 'chart', chart }).includes(true),
      host: { ...host, tableLevels: this.tableLevels.of(host.hashes), ...(table !== undefined ? { table } : {}) },
    });
  }

  /** What the app keeps of a chart, or of the player alone on another bar, beside the library. */
  private hostChartFacts(chart: LibraryChart | undefined): HostChartFacts {
    const { records, chartSummaries } = this;
    return resolveChartHostFacts(chart, { records, chartSummaries, version: REPLAY_RECORDER.version });
  }

  /** What the decide route works with: the services, recording, and the play route it hands the stage to. */
  private decideRouteDeps(elements: PlayAppElements): ConstructorParameters<typeof DecideRoute>[0] {
    return {
      chartFacts: (chartEntry) => this.sceneChartFacts(chartEntry),
      practiceSkipped: (chartEntry) => this.practiceBars.skipsPractice(chartEntry.id),
      scoreboard: this.scoreboard,
      controls: () => controlSettingsOf(this.guiState),
      sceneSettings: this.sceneSettings,
      router: this.router,
      selectRoute: this.selectRoute,
      elements,
      library: this.library,
      records: this.records,
      familyKits: this.familyKits,
      beatoraja: this.beatoraja,
      playOptions: this.playOptions,
      guiState: this.guiState,
      audio: this.audio,
      beatorajaSkinOptions: this.beatorajaSkinOptions,
      lastPlay: () => this.playRoute.lastPlay,
      recordingDeps: () => this.recording.deps(),
      setRecordingFilenameBase: (base) => this.recording.setFilenameBase(base),
      setStatus: (text) => this.status.set(text),
      showChartDiagnostics: (chart, path) => this.chartDiagnostics.show(chart, path),
      setPlayStatus: (text) => this.status.setPlay(text),
      lockReplayOptionsForPlay: (liveTempo) => this.lockReplayOptionsForPlay(liveTempo),
      showChartLoadFailure: (failure, retry) => this.showChartLoadFailure(failure, { retry }),
      showSelect: (navigation) => this.selectRoute.showSelect(navigation),
      playChart: (navigation, chartEntry, start) => this.playRoute.playChart(navigation, chartEntry, start),
      buildPlayScene: (chartEntry, kit, overrides) => this.playRoute.buildPlayScene(chartEntry, kit, overrides),
      latchPlay: (view) => this.playRoute.latchPlay(view),
    };
  }

  /** What a play that is over is settled with: the records, the replay slots and the auto-saves, and the Scoreboard. */
  private settlementDeps(): ConstructorParameters<typeof PlaySettlement>[0] {
    return {
      records: this.records,
      replaySlots: {
        store: this.replaySlots.store,
        rules: () => [
          this.guiState.replaySlotAutoSave1,
          this.guiState.replaySlotAutoSave2,
          this.guiState.replaySlotAutoSave3,
          this.guiState.replaySlotAutoSave4,
        ],
      },
      setStatus: (text) => this.status.set(text),
      replayAutoSave: this.replayAutoSave,
      scoreboard: this.scoreboard,
      chartFacts: (chartEntry) => this.sceneChartFacts(chartEntry),
      playOptions: this.playOptions,
      testHook: this.testHook,
    };
  }

  /** What the result route works with: what a play leaves, the course run, the themes and where a result leads. */
  private resultRouteDeps(): ConstructorParameters<typeof ResultRoute>[0] {
    return {
      controls: () => controlSettingsOf(this.guiState),
      sceneSettings: this.sceneSettings,
      router: this.router,
      library: this.library,
      settlement: this.settlement,
      replaySlotsPanel: this.replaySlotsPanel,
      courses: this.courses,
      courseRoute: this.courseRoute,
      familyKits: this.familyKits,
      lr2: this.lr2,
      beatoraja: this.beatoraja,
      builtIn: this.builtIn,
      scoreboard: this.scoreboard,
      audio: this.audio,
      testHook: this.testHook,
      lastPlay: () => this.playRoute.lastPlay,
      nameResultJingle: (bytes) => nameResultJingle(bytes, { lr2: this.lr2, beatoraja: this.beatoraja }),
      setPlayStatus: (text) => this.status.setPlay(text),
      goOn: (navigation) => this.selectRoute.goOn(navigation),
      playChart: (navigation, chartEntry, start) => this.playRoute.playChart(navigation, chartEntry, start),
      unlockReplayOptions: () => this.unlockReplayOptions(),
    };
  }

  /** What the play route works with: the services, the ghost and ranking sources, recording and the Options dialog. */
  private playRouteDeps(
    elements: PlayAppElements,
    deviceProfile: DeviceProfile,
  ): ConstructorParameters<typeof PlayRoute>[0] {
    return {
      chartFacts: (chartEntry) => this.sceneChartFacts(chartEntry),
      router: this.router,
      sceneSettings: this.sceneSettings,
      selectRoute: this.selectRoute,
      elements,
      library: this.library,
      records: this.records,
      settlement: this.settlement,
      scoreboard: this.scoreboard,
      familyKits: this.familyKits,
      beatoraja: this.beatoraja,
      courses: this.courses,
      courseRoute: this.courseRoute,
      nonstopRoute: this.nonstopRoute,
      results: this.resultRoute,
      playOptions: this.playOptions,
      guiState: this.guiState,
      ghostSources: {
        replays: this.replaySlots.store,
        replayFile: this.ghostReplayFile,
        // The top run under the ruleset the play is judged by.
        fetchScoreboardTopReplay: (chartFingerprint) =>
          fetchScoreboardTopReplay(chartFingerprint, this.guiState.judgeRuleset, { log: ghostLog }),
        fetchRivalTopReplay: (chartFingerprint) =>
          fetchScoreboardTopReplay(chartFingerprint, this.guiState.judgeRuleset, { rivals: true, log: ghostLog }),
      },
      // The ranking under the ruleset the play is judged by, as the ghost's top run is.
      fetchRankingPage: (chartFingerprint, offset, limit, board) =>
        fetchScoreboardRankingPage(chartFingerprint, this.guiState.judgeRuleset, offset, limit, {
          rivals: board === 'rivals',
        }),
      fetchRivalOrder: () => fetchScoreboardRivalOrder(),
      optionsDialog: this.optionsDialog,
      compressorMode: this.compressorMode,
      deviceProfile,
      audio: this.audio,
      sceneHost: this.sceneHost,
      replayRecorder: REPLAY_RECORDER,
      testHook: this.testHook,
      recordingDeps: () => this.recording.deps(),
      setRecordingFilenameBase: (base) => this.recording.setFilenameBase(base),
      setStatus: (text) => this.status.set(text),
      setPlayStatus: (text) => this.status.setPlay(text),
      lockReplayOptionsForPlay: (liveTempo) => this.lockReplayOptionsForPlay(liveTempo),
      unlockReplayOptions: () => this.unlockReplayOptions(),
      showChartLoadFailure: (failure, retry) => this.showChartLoadFailure(failure, { retry }),
      showSelect: (navigation) => this.selectRoute.showSelect(navigation),
      practiceRange: (chartEntry) => this.practiceBars.rangeFor(chartEntry.id),
      practiceSkipped: (chartEntry) => this.practiceBars.skipsPractice(chartEntry.id),
      practiceNoteShare: (chartEntry) => this.practiceBars.noteShareFor(chartEntry.id),
      showPlayOptionMismatch,
      setPlayOptions: (changes) => this.setPlayOptions(changes),
      playShown: () => this.beatorajaSkinOptions.showPlay(),
    };
  }

  /** What the Options dialog reaches of the app: the settings and services, readers of the app's state, and its actions. */
  private optionsDialogDeps(): OptionsDialogDeps {
    return {
      settings: this.guiState,
      ghostReplayFile: this.ghostReplayFile,
      sceneHost: this.sceneHost,
      showFPSOverlay: (shown) => this.fpsOverlay.setShown(shown),
      silentMode: this.silentMode,
      audioContext: () => this.audio.getContext(),
      bgaCamera: this.bgaCamera,
      scoreboard: this.scoreboard,
      library: this.library,
      records: this.records,
      courseMaker: this.courseMaker,
      startSettings: this.startSettings,
      skinSettings: this.builtIn.skinSettings,
      beatorajaSkinOverridesByType: this.beatoraja.beatorajaSkinOverridesByType,
      compressorMode: this.compressorMode,
      shell: this.elements.shell,
      gameplayView: () => this.gameplayView,
      selectView: () => this.selectView,
      familyDispatchState: () => this.familyKits.familyDispatchState(),
      hasPendingSkin: (family) => (family === 'lr2' ? this.lr2.hasPendingTheme() : this.beatoraja.hasPendingTheme()),
      beatorajaTheme: () => this.beatoraja.beatorajaTheme,
      availableLR2Themes: () => this.lr2.availableLR2Themes,
      activeLR2ThemeName: () => this.lr2.activeLR2ThemeName,
      beMusicSkin: () => this.builtIn.beMusicSkin,
      activeBeatorajaPlay: () => this.beatoraja.activeBeatorajaPlay,
      beatorajaSkinConfig: (entryPath, header) => this.beatoraja.beatorajaSkinConfig(entryPath, header),
      setStatus: (text) => this.status.set(text),
      openLibraryAdd: (request) => this.openLibraryAdd(request),
      reusePreviousArrangement: () => this.playOptions.reusePreviousArrangement(this.guiState.judgeRuleset),
      clearArrangement: () => this.playOptions.clearArrangement(),
      setPlayOptions: (changes) => this.setPlayOptions(changes),
      rememberHiSpeed: (value, source) => this.playRoute.rememberHiSpeed(value, source),
      refreshSelectRecords: () => this.refreshSelectRecords(),
      handleSkinFamilyOverrideChange: (value) => void this.skinFamily.pick(value),
      handleBuiltInSkinChange: (id) => this.handleBuiltInSkinChange(id),
      addBeMusicSkin: (skin) => this.builtIn.addBeMusicSkin(skin),
      addBeMusicSkinFromURL: (url) => this.builtIn.addBeMusicSkinFromURL(url),
      applyBeMusicSkinSettings: () => this.applyBeMusicSkinSettings(),
      applyLR2ThemeByName: (name) => this.applyLR2ThemeByName(name),
      promptSkinDrop: (family) =>
        promptSkinDrop(family, (pending) => {
          this.pendingSkinSystem = pending;
        }),
      applyBeatorajaSelectSkinConfig: (entryPath, config) =>
        this.beatoraja.applyBeatorajaSelectSkinConfig(entryPath, config),
      applyBeatorajaPlaySkinConfig: (entryPath, config) =>
        this.beatoraja.applyBeatorajaPlaySkinConfig(entryPath, config),
    };
  }

  /** What the beatoraja skin-options panel reaches of the app: the screens showing, their entries' options, applying. */
  private beatorajaSkinOptionsDeps(): BeatorajaSkinOptionsPanelDeps {
    const surface = playerFullscreenElement(document);
    return {
      container: surface instanceof HTMLElement ? surface : this.elements.shell,
      beatorajaKitCaches: this.beatoraja.beatorajaKitCaches,
      gameplayView: () => this.gameplayView,
      activeBeatorajaPlay: () => this.beatoraja.activeBeatorajaPlay,
      beatorajaSelectKit: () => this.beatoraja.beatorajaSelectKit,
      beatorajaSkinConfig: (entryPath, header) => this.beatoraja.beatorajaSkinConfig(entryPath, header),
      collectBeatorajaFileCandidates: (entryPath, header) =>
        this.beatoraja.collectBeatorajaFileCandidates(entryPath, header),
      applyBeatorajaPlaySkinConfig: (entryPath, config) =>
        this.beatoraja.applyBeatorajaPlaySkinConfig(entryPath, config),
      applyBeatorajaSelectSkinConfig: (entryPath, config) =>
        this.beatoraja.applyBeatorajaSelectSkinConfig(entryPath, config),
      lr2Skins: () => this.lr2,
      lr2PlaySkin: () => this.playRoute.lr2PlaySkin,
      applyLR2SkinConfig: (entryPath, config) => this.applyLR2SkinConfig(entryPath, config),
    };
  }

  /** Keeps the player's picks for an LR2 skin file, and draws the screen showing it with them. */
  private async applyLR2SkinConfig(entryPath: string, config: LR2SkinConfig): Promise<void> {
    this.lr2.setSkinConfig(entryPath, config);
    const { selectSkin } = this.lr2;
    const select = this.selectView;
    if (select?.identity.family === 'lr2' && selectSkin?.origin?.entryPath === entryPath) {
      select.updateKit({ family: 'lr2', skin: selectSkin });
    }
    const play = this.gameplayView;
    if (play?.identity.family === 'lr2' && this.playRoute.lr2PlaySkin?.origin?.entryPath === entryPath) {
      await this.playRoute.switchPlayFamily(play);
    }
  }

  /** What the test hook reads at each `state()` call: the scenes the router holds, and the services' state. */
  public testHookDeps(): LiveTestHookDeps {
    return {
      router: this.router,
      elements: this.elements,
      guiState: this.guiState,
      library: this.library,
      records: this.records,
      courses: this.courses,
      courseMaker: this.courseMaker,
      lastPlay: () => {
        const { lastPlay } = this.playRoute;
        if (lastPlay === undefined) return undefined;
        const { chart, play } = lastPlay;
        return { chart, autoPlay: isAutoPlay(play), replay: replayOf(play) !== undefined };
      },
    };
  }

  public start(): void {
    const modalPause = new DialogPauseController(() => {
      const play = this.gameplayView;
      return play !== undefined && this.router.current === play ? play : undefined;
    });
    watchHelpExpanded((open) => modalPause.setOpen('help', open));
    this.optionsDialog.watchExpanded((open) => {
      setPlayerHeaderSettingsOpen(open);
      if (open) this.optionsDialog.refreshSortChoices();
      modalPause.setOpen('settings', open);
    });
    document.querySelector('#fullscreen-exit')?.addEventListener('click', () => runPlayerHeaderAction('fullscreen'));
    this.optionsDialog.buildGUI();
    bindPlayerHeader({
      toggleOptions: () => this.optionsDialog.toggle(),
      openSignIn: () => this.scoreboard.openSignIn(),
      signOut: () => this.scoreboard.signOut(),
    });
    this.courseMaker.start();
    // The replay slots load once; the select screen draws them again whenever they change.
    void this.replaySlots.store.load();
    this.replaySlots.store.subscribe(() => this.selectView?.refreshRecords());
    // A built-in skin draws its words in the player's language: the scenes on screen take it from their next frame.
    onPlayerLangChange(() => this.applyBeMusicSkinSettings());
    // Prepare the renderer and the saved index together. The first selection waits for no disk walk or fetch but the
    // picked LR2 or beatoraja skin's.
    void this.mountStage().catch(() => undefined);
    let startRefresh!: () => void;
    const refreshAfter = new Promise<void>((resolve) => {
      startRefresh = resolve;
    });
    const initialSelectReady = Promise.allSettled([
      localOnly ? Promise.resolve() : this.library.restoreStartupCache(),
      this.dropTarget.restoreFolder(refreshAfter),
    ]).then(async () => {
      await this.library
        .finishStartupCache()
        .catch((error: unknown) => console.warn('Library cache setup failed', error));
      // The first screen opens where the last visit left, over the library the caches listed.
      this.lastSelectNavigation ??= readStoredSelectPosition();
      // A play link opens the first screen itself, once the skin in use is loaded.
      const link = parsePlayLink(window.location.href, registryOrigin(window.location.hostname));
      if (!localOnly && link !== undefined && this.library.startupSkins.pending) return startRefresh();
      // Files dropped during the wait for the skin may have opened a screen already.
      await this.library.startupSkins.openFirstSelect(this.elements, startRefresh, () =>
        this.router.current ? Promise.resolve() : this.openSelect(),
      );
    });
    // A page put away (closed, or into the back/forward cache) keeps no decoded samples for a retry.
    window.addEventListener('pagehide', () => this.audio.chartSamples.release());
    // The select screen's position, for the next visit: kept as the page is put away or hidden (a mobile browser may
    // discard a hidden page without a pagehide). A place a drop or a play set for the next showing wins over the screen's.
    const keepSelectPosition = () => storeSelectPosition(this.lastSelectNavigation ?? this.selectView?.snapshot());
    window.addEventListener('pagehide', keepSelectPosition);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') keepSelectPosition();
    });

    // A play in another tab: the records, dan ranks and totals shown here are its as well.
    window.addEventListener('storage', () => this.records.takeOtherTabs());

    // The Options dialog's file pickers, and files dragged onto the page.
    this.dropTarget.wire();

    // Global `/` shortcut focuses the search input. Standard editor convention — same as GitHub / Slack / Discord. We
    // suppress the actual `/` character so it doesn't end up in the input field.
    window.addEventListener('keydown', (event) => {
      if (event.key !== '/') return;
      const target = event.target as HTMLElement | null;
      // Don't hijack `/` when the user is already typing into some other input.
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      event.preventDefault();
      this.search.open();
    });

    // Help's Keyboard tab draws the player's keys, on the key map of the screen shown.
    setHelpKeyboardSource(() => ({
      settings: controlSettingsOf(this.guiState),
      scheme: resolveControlScheme(
        this.router.current?.identity.family ?? 'built-in',
        this.guiState.builtInControlScheme,
      ),
    }));

    // The keys every screen takes, as LR2 and beatoraja do: F4 switches full screen and F6 takes a screenshot (the
    // player's own keys for them when set, `global.*` in the key config).
    window.addEventListener('keydown', (event) => {
      if (event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      // A 24 / 48 KEY chart can play F-keys: a lane's key is the lane's.
      if (this.router.current?.identity.kind === 'play' && this.router.play?.takesKey(event) === true) return;
      // The skin's family's keys (F1 is beatoraja's frame rate and LR2's help).
      const family = this.router.current?.identity.family ?? 'built-in';
      const scheme = resolveControlScheme(family, this.guiState.builtInControlScheme);
      const actions = resolveControlActions(scheme, this.guiState.actionKeys);
      if (actions.is('global.help', event)) {
        event.preventDefault();
        openHelpModal();
      } else if (actions.is('global.fps', event)) {
        event.preventDefault();
        this.guiState.showFPS = !this.guiState.showFPS;
        this.fpsOverlay.setShown(this.guiState.showFPS);
        this.optionsDialog.fpsOverlayController?.refresh();
        this.optionsDialog.scheduleSettingsSave();
      } else if (actions.is('global.fullscreen', event)) {
        event.preventDefault();
        void toggleFullscreen(playerFullscreenElement(document));
      } else if (actions.is('global.screenshot', event)) {
        event.preventDefault();
        void captureScreenshot(this.recording.deps());
      }
    });

    if (localOnly) {
      this.library.setOffline(true);
      return;
    }
    window.addEventListener('offline', () => this.library.setOffline(true));
    window.addEventListener('online', () => this.library.setOffline(false));
    if (navigator.onLine === false) this.library.setOffline(true);
    // Restore the remote library once the select screen is up. Local folders load independently.
    const libraryLoaded = this.library.autoLoad(
      window.location.href,
      initialSelectReady,
      this.readPlayLink(initialSelectReady),
    );
    void libraryLoaded.then(() =>
      revalidateOnReturn(
        document,
        () => this.library.refreshRegistryLibrary(),
        (error) => console.warn('Library refresh failed', error),
      ),
    );
    // An add link from a Registry page (`/library/add?type=…&id=…`) asks once the select screen is up.
    const libraryAdd = parseLibraryAddURL(window.location.href);
    if (libraryAdd !== undefined) void initialSelectReady.then(() => this.openLibraryAdd(libraryAdd));
    // A replay link from a Scoreboard score page (`?replay=<score ID>`) or course run page (`?course-replay=<run ID>`).
    const linkedScore = parseReplayLink(window.location.href);
    const linkedRun = parseCourseReplayLink(window.location.href);
    if (linkedScore !== undefined || linkedRun !== undefined) {
      void initialSelectReady.then(() => {
        if (linkedScore !== undefined) this.openReplayLink(linkedScore);
        else if (linkedRun !== undefined) this.openCourseReplayLink(linkedRun);
      });
      // The sources read in the background relist without showing the select screen again.
      void libraryLoaded.then(() => this.replayLink?.recheck());
    }
  }

  /**
   * The play link (`?release=<release ID | manifest URL>&chart=…&from=…`, `?course=<course ID | course URL>`) the
   * library opens once it is listed. It leaves the address once read, so a reload does not load it again; a release or
   * course that did not open says why. What it opens outside the library stays in Recent, where the select screen offers
   * to add a chart (`ui/library-add-panel.ts`).
   */
  private readPlayLink(ready: Promise<void>): Parameters<LibraryService['autoLoad']>[2] {
    const leaveLink = () => history.replaceState(history.state, '', withoutPlayLink(window.location.href));
    const link = parsePlayLink(window.location.href, registryOrigin(window.location.hostname));
    if (link === undefined) {
      if (hasPlayLink(window.location.href)) {
        const course = !new URL(window.location.href).searchParams.has('release');
        leaveLink();
        void ready.then(() => this.showReleaseLinkFailure({ kind: 'invalid-link' }, undefined, course));
      }
      return undefined;
    }
    return {
      link,
      read: (failure) => {
        leaveLink();
        if (failure !== undefined) this.showReleaseLinkFailure(failure, link);
      },
    };
  }

  /** Tells why a play link's release or course did not open, and opens it again on Try again. */
  private showReleaseLinkFailure(
    failure: ReleaseLoadFailure,
    link?: PlayLink,
    course = link !== undefined && 'courseId' in link,
  ): void {
    const dialog = createReleaseLinkDialog({
      retry: () => {
        if (link === undefined) return;
        // Out of the way of the loading overlay, which shows the progress and can cancel the load.
        dialog.hide();
        void this.library.openPlayLink(link).then((again) => {
          if (again !== undefined) dialog.show(again);
        });
      },
      closed: () => undefined,
      text: () => (course ? playerText().courseLink : playerText().releaseLink),
    });
    dialog.show(failure);
  }

  /** Picking another release for a difficulty table's chart several releases deliver, when `chart` is one picked. */
  private releasePickOf(chart: LibraryChart): { pickRelease?: () => void } {
    const { tableCharts } = this.library;
    const choice = tableCharts.choiceOf(chart);
    if (choice === undefined) return {};
    return { pickRelease: () => openTableChartDialog(choice, (entry) => void tableCharts.choose(choice.song, entry)) };
  }

  /** Tells why a course's stage did not load from the Registry, and starts the course again on Try again. */
  private showCourseLoadFailure(failure: ReleaseLoadFailure, retry: () => void): void {
    showLoadFailure(failure, { retry, text: () => playerText().courseStageLoad });
  }

  /** Tells why a Registry chart started on a screen did not load. */
  private showChartLoadFailure(
    failure: ReleaseLoadFailure,
    actions: { retry?: (() => void) | undefined; closed?: () => void } = {},
  ): void {
    showLoadFailure(failure, { ...actions, text: () => playerText().chartLoad });
  }

  /** Loads a Registry chart not read yet, as often as the player tries again. Returns whether it is there to play. */
  private async loadChartOrTell(chart: LibraryChart): Promise<boolean> {
    while (this.library.needsRegistryChart(chart)) {
      const failure = await this.library.loadRegistryChart(chart);
      if (failure === undefined) return true;
      if (failure === 'cancelled') return false;
      const again = await new Promise<boolean>((resolve) => {
        this.showChartLoadFailure(failure, { retry: () => resolve(true), closed: () => resolve(false) });
      });
      if (!again) return false;
    }
    return true;
  }

  /** Offers the replay of a Scoreboard play, on its chart from the library or the Registry. */
  private openReplayLink(scoreId: string): void {
    this.openLinkedReplay<ReplayLinkState>(
      (shared) =>
        new ReplayLink({
          ...shared,
          fetchReplay: () => fetchScoreReplay(scoreId),
          findChart: (replay, sha256) => this.replayRoute.findRecordedChart(replay, sha256),
        }),
      ({ replay, chart }) => this.replayRoute.startReplayOnChart(this.router.begin(), replay, chart),
    );
  }

  /** Offers the replay of a Scoreboard course run, once every stage's chart is in the library or on the Registry. */
  private openCourseReplayLink(runId: string): void {
    this.openLinkedReplay<CourseReplayLinkState>(
      (shared) =>
        new CourseReplayLink({
          ...shared,
          fetchReplay: () => fetchCourseRunReplay(runId),
          findStageCharts: (replay, released) => this.replayRoute.findRecordedStageCharts(replay, released),
        }),
      ({ replay, charts }) => this.replayRoute.startCourseReplayOnCharts(this.router.begin(), replay, charts),
    );
  }

  private openLinkedReplay<TState extends ReplayLinkState | CourseReplayLinkState>(
    create: (
      shared: Pick<ReplayLinkDeps, 'findRelease' | 'loadRelease'> & { onChange: (state: TState) => void },
    ) => NonNullable<PlayApp['replayLink']> & { readonly state: TState },
    watch: (state: Extract<TState, { kind: 'ready' }>) => Promise<void>,
  ): void {
    const leaveLink = () => {
      link.cancel();
      this.replayLink = undefined;
      history.replaceState(history.state, '', withoutReplayLink(window.location.href));
    };
    const link = create({
      findRelease: (chart) => findRegistryChartRelease(chart, registryOrigin(window.location.hostname)),
      loadRelease: async (manifestURL) => {
        await this.library.loadRegistryRelease(manifestURL);
      },
      onChange: (state) => {
        if (this.replayLink === link) dialog.show(state);
      },
    });
    const dialog = createReplayLinkDialog<TState>(link.state, {
      watch: (state) => {
        leaveLink();
        void watch(state);
      },
      closed: (state) => {
        // A link whose chart is missing waits for the player to load it; any other closed dialog turns the link down.
        if (state.kind !== 'missing') leaveLink();
      },
    });
    this.replayLink = link;
    dialog.show(link.state);
    void link.load();
  }

  /**
   * Asks whether to add a Registry target to the library: an add link, a Registry URL entered in Options,
   * or the select screen's offer for a chart.
   */
  private openLibraryAdd(request: LibraryAddRequest): void {
    const courses = this.library.registryCourses;
    const issuer = registryOrigin(location.hostname);
    openLibraryAddDialog(request, {
      membership: this.library.membership,
      subscriptionsChanged: () => void this.library.refreshRegistryLibrary(),
      addCourse: (course) => courses.add(issuer, course),
      hasCourse: (course) =>
        courses
          .list()
          .some(
            (saved) =>
              saved.issuer === issuer &&
              saved.courseId === course.courseId &&
              saved.courseFingerprint === course.courseFingerprint,
          ),
      addTable: async (url) => (await this.library.importCourseTables([url], true)).length > 0,
      hasTable: (url) => courseTableList.current().includes(url),
    });
  }

  /**
   * Mounts the scene host on the page once, as the first scene shows (the router's stage); every later call waits on
   * that one mount, so no scene enters before the renderer exists.
   */
  private mountStage(): Promise<void> {
    this.stageMount ??= (async () => {
      await this.sceneHost.mount(this.elements.stage, {
        resolution: this.guiState.renderResolution,
        renderer: this.guiState.renderer,
      });
      this.shell.wireCanvasFullscreen();
      this.shell.wireTouchControls();
      this.sceneHost.app.ticker.add(this.shell.syncGameplayShellState);
    })();
    return this.stageMount;
  }

  /**
   * Takes the select scene off the stage when it is the one showing, leaving no scene up; any other scene stays. The
   * select scene goes off this way while files load (the router keeps it: its BGM, preview and drawing pause until it
   * shows again).
   */
  private leaveSelect(): Promise<boolean> {
    const select = this.router.select;
    return select !== undefined && this.router.current === select
      ? this.router.begin().leave()
      : Promise.resolve(false);
  }

  /** Redraws the select screen in place with the records of the current judge ruleset, after it changed. */
  private refreshSelectRecords(): void {
    this.scoreboardCaches.rulesetChanged();
    this.selectView?.setLibrary(this.library.collection);
  }

  /**
   * Apply a user-picked LR2 theme. Disposes the persistent select view so it gets reconstructed against the new
   * skin on the next `showSelect`, mounts the theme into the slot fields, and returns to song-select.
   */
  private async applyLR2ThemeByName(name: string): Promise<void> {
    const theme = this.lr2.availableLR2Themes.find((entry) => entry.name === name);
    if (theme === undefined) return;
    const navigation = this.router.begin();
    await this.selectRoute.dropSelect();
    await this.lr2.mountLR2Theme(theme.files, theme.name);
    this.guiState.lr2ThemeName = name;
    this.optionsDialog.scheduleSettingsSave();
    await this.selectRoute.showSelect(navigation);
  }

  /**
   * Apply an Options dialog built-in skin change: persist it and rebuild the persistent select scene (the same dispose-and-
   * rebuild the skin-family override uses). Gameplay / result pick the skin up on their next mount.
   */
  private handleBuiltInSkinChange(id: string): void {
    this.guiState.builtInSkin = BE_MUSIC_SKINS.resolve(id).id;
    this.optionsDialog.scheduleSettingsSave();
    this.optionsDialog.rebuildSkinSettingsFolder();
    void this.skinFamily.pick(this.guiState.skinFamilyOverride);
  }

  /**
   * Hands the active Be-Music Skin's settings and the player's language to the scenes on screen (and to the select scene
   * and a play loading off it), which draw with them from their next frame.
   */
  private applyBeMusicSkinSettings(): void {
    for (const scene of new Set([this.router.select, this.router.play, this.router.current])) {
      if (scene?.identity.family === 'built-in') scene.updateKit(this.builtIn.builtInKit);
    }
  }

  /** Swaps the play on the stage to the family just picked, and shows that family's skin options when it has them. */
  private async switchPlayFamily(play: PlayScene): Promise<void> {
    await this.playRoute.switchPlayFamily(play);
    if (play.disposed || this.router.current !== play) return;
    this.beatorajaSkinOptions.showPlay();
  }

  /** Shows the select screen from outside the scenes: at start-up, and once files or a source have loaded. */
  private openSelect(): Promise<void> {
    return this.selectRoute.showSelect(this.router.begin());
  }

  /**
   * Latches the replay-related GUI options for the play that is about to start and disables their controllers.
   * Replay options are per-play: the value in effect at song start governs the whole play, and mid-song changes
   * are rejected by keeping the controls disabled until {@link unlockReplayOptions} runs (result mounted or back
   * at select). The Options dialog disables its skin controls with them (`OptionsDialog.lockForPlay`).
   */
  private lockReplayOptionsForPlay(liveTempo = false): void {
    this.library.pauseBackgroundRefresh();
    this.replayAutoSave.latch(this.guiState.autoSaveReplay);
    this.scoreboard.lockForPlay();
    this.optionsDialog.lockForPlay(liveTempo);
  }

  /** Re-enables the replay option controllers, and the skin controls, once no play is in flight. */
  private unlockReplayOptions(): void {
    this.scoreboard.unlock();
    this.optionsDialog.unlockAfterPlay();
  }

  /**
   * A play option set from the Options dialog (or a hi-speed from the play): kept for every screen and play
   * ({@link playOptions}), and pushed to the select screen, on the stage or off it.
   */
  private setPlayOptions(changes: Partial<PlayOptions>): void {
    this.playOptions.update(changes);
    this.selectView?.setPlayOptions(changes);
  }
}
