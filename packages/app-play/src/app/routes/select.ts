import type { BeMusicJSON } from '@be-music/chart-source';
// The select route: the select screen (`createSelectScene`), whichever family draws it. The scene router keeps it across
// a decide screen, a play and its result; on a return it shows again with the latest theme's skin and sounds, the
// library and the cursor where it was, and it is made afresh when another family takes it over. A chart started on it
// goes to the decide route (`decide.ts`), or joins the course being made; a course bar goes to the course route
// (`course.ts`).

import type { AudioService } from '@be-music/player-browser/audio';
import { describeChartCollection, type HostChartFacts } from '@be-music/player-browser/collection';
import { applyChartLevelEdits, chartLevelKey, stepChartLevel } from '../../chart-level-edits.ts';
import { chartRankingURL } from '../../scoreboard.ts';
import type { ScoreboardPanel } from '../../scoreboard-ui.ts';
import {
  createSelectScene,
  type SelectScene,
  type SelectSceneEvents,
  type SelectSceneKit,
  type SelectSceneOptions,
  type SelectStartEntry,
  type ControlSettings,
  type ScoreboardSortSource,
} from '@be-music/player-browser/host';
import { resolveBeMusicSkinFeatures } from '@be-music/player-browser/skin';
import {
  canStartChart,
  canStartCourse,
  isScoreboardSort,
  resolveLibraryChartPlayVariant,
  type BrowseSnapshot,
  type LibraryChart,
  type LibraryCourse,
  type LibraryEntry,
} from '@be-music/player-scene-model';
import { describeChartUnavailability } from '@be-music/player-skin-sdk';
import { withoutUndefined } from '@be-music/shared-utils/core';
import { lookupCourseBestRecord } from '../../course-result.ts';
import { optionDefault } from '../../option-defaults.ts';
import { optionSettingsSync } from '../../option-settings-sync.ts';
import { mergeFavoriteEdits, storedFavorites } from '../../services/favorites-storage.ts';
import { afterListsStored } from '../../services/stored-list.ts';
import { playerLang, playerText } from '../../player-copy.ts';
import type { OfferedEntry } from '../../services/registry-offer.ts';
import type { TableChartChoice } from '../../services/table-charts.ts';
import { pickActiveFamilyForScene } from '../../family-dispatch.ts';
import type { InlineSearch } from '../../inline-search.ts';
import type { CourseMakerService } from '../../services/course-maker.ts';
import type { CourseRunService } from '../../services/courses.ts';
import type { LibraryService } from '../../services/library.ts';
import { chartLoadFailureOf, type ReleaseLoadFailure } from '../../services/release-load-failure.ts';
import type { GUIPlayOptions, PlayOptionsService } from '../../services/play-options.ts';
import type { RecordsService } from '../../services/records.ts';
import type { ChartSummaries } from '../../services/chart-summaries.ts';
import type { ReplaySlotService } from '../../services/replay-slot-service.ts';
import { setAuxiliaryDockBelowStage } from '../../ui/auxiliary-dock.ts';
import type { ReplaySlotsPanel } from '../../replay-slots-panel.ts';
import type { BeatorajaThemeService } from '../../services/themes/beatoraja.ts';
import type { BuiltInThemeService } from '../../services/themes/built-in.ts';
import type { LR2ThemeService } from '../../services/themes/lr2.ts';
import type { PlayerGUIState, PlayerNavigation, PlayerRouter, PlayAppElements } from '../../types.ts';
import type { BeatorajaSkinOptionsPanel } from '../../ui/beatoraja-skin-options.ts';
import type { OptionsDialog } from '../../ui/options/index.ts';
import {
  offeredPlayOptionChoices,
  rulesetItems,
  type OfferedOptionsState,
} from '../../ui/options/play-option-items.ts';
import type { SceneSettings } from '../../services/scene-settings.ts';
import type { FamilyKits } from '../family-kits.ts';
import type { CourseRoute } from './course.ts';

export interface SelectRouteDeps {
  /** The player's keys the screen reads its control buttons by (`ControlSettings`), as it opens. */
  readonly controls: () => ControlSettings;
  /** The player's settings a skin's own controls show and change. */
  readonly sceneSettings: SceneSettings;
  /** Asks whether to leave the select screen (the exit menu, `ui/exit-menu.ts`), then calls back with the answer. */
  readonly closeWindow: () => void;
  readonly showExitMenu: (onChoice: (choice: 'leave' | 'cancel') => void) => void;
  /** The scene router: the select scene it keeps, shown again on a return, or dropped when another family draws it. */
  readonly router: Pick<PlayerRouter, 'current' | 'select' | 'begin' | 'dropSelect'>;
  /** The page: the shell's `playing` and `empty` classes. */
  readonly elements: Pick<PlayAppElements, 'shell'>;
  /** The library the screen lists. */
  readonly library: Pick<
    LibraryService,
    | 'collection'
    | 'acrossScreens'
    | 'reloadCharts'
    | 'titleMissingCourseStages'
    | 'noteRecentChart'
    | 'explore'
    | 'kept'
    | 'levelEdits'
    | 'tableCharts'
    | 'registrySearch'
    | 'rivals'
    | 'unachieved'
  >;
  /** The best records the screen shows on its bars. */
  readonly records: Pick<
    RecordsService,
    'lookupChartBestRecord' | 'currentRulesetRecords' | 'currentDanRanks' | 'resolveChartHashes'
  >;
  /** The run the select screen ends as it shows, and the folder beatoraja's F10 plays through. */
  readonly courses: Pick<CourseRunService, 'endRun' | 'startFolder' | 'takeFolderChart'>;
  /** Starts a course bar's run. */
  readonly courseRoute: Pick<CourseRoute, 'startCourse'>;
  /** The course being made, which a chart started on the screen joins, and its card. */
  readonly courseMaker: Pick<CourseMakerService, 'maker' | 'panel' | 'addChartToCourseBeingMade'>;
  /** The family that draws the screen, and its sounds. */
  readonly familyKits: Pick<FamilyKits, 'familyDispatchState' | 'selectSoundSet' | 'prepareDecideVideos'>;
  /** The LR2 theme's select skin. */
  readonly lr2: Pick<LR2ThemeService, 'selectSkin' | 'startingSkin'>;
  /** The beatoraja theme's select entry (loaded once, and handed again while it stays the same) and its options. */
  readonly beatoraja: Pick<
    BeatorajaThemeService,
    'loadBeatorajaSelectKit' | 'beatorajaSelectKit' | 'beatorajaKitCaches' | 'applyBeatorajaSelectSkinConfig'
  >;
  /** The Be-Music Skin the built-in family draws with. */
  readonly builtIn: Pick<BuiltInThemeService, 'builtInKit'>;
  /** The play options in force: every select screen starts from them, and its own edits go back to them. */
  readonly playOptions: Pick<PlayOptionsService, 'current' | 'update'>;
  /** The Options dialog's state: its play options, which mirror the screen's, and the NONSTOP placement. */
  readonly guiState: GUIPlayOptions & OfferedOptionsState & Pick<PlayerGUIState, 'nonstopPlacement'>;
  readonly audio: AudioService;
  /** The search field, which a skin's search box opens. */
  readonly search: Pick<InlineSearch, 'openFromPointer'>;
  /** The Options dialog: its play option controllers, and the render-resolution check on the first select screen. */
  readonly optionsDialog: OptionsDialog;
  /** The skin-options panel of the beatoraja screen showing. */
  readonly beatorajaSkinOptions: Pick<
    BeatorajaSkinOptionsPanel,
    'refreshBeatorajaSelectSkinOptions' | 'refreshLR2SelectSkinOptions' | 'open' | 'clear'
  >;
  /** Whether the status line describes a play or result, which the select screen replaces with the library's. */
  readonly playStatusShown: () => boolean;
  readonly setStatus: (text: string) => void;
  /** Tells why a Registry chart cannot be played. */
  readonly showChartLoadFailure: (failure: ReleaseLoadFailure) => void;
  readonly showChartDiagnostics: (chart?: BeMusicJSON, chartPath?: string) => void;
  /** Offers to add the chart under the cursor to the library, when it is a Registry chart outside it; none to hide. */
  readonly offerLibraryAdd: (chart?: LibraryChart) => void;
  /** Shows what can be done with the course under the cursor, when it is a saved Registry Course; none to hide. */
  readonly offerRegistryCourse: (course?: LibraryCourse) => void;
  /** Opens what a difficulty table's chart the library does not hold offers: its candidates, else its pages. */
  readonly openTableChart: (choice: TableChartChoice, pick: (entry: OfferedEntry) => void) => void;
  /** Re-enables the options a play latched. */
  readonly unlockReplayOptions: () => void;
  /** Remembers a hi-speed set on the screen for the next play, and mirrors it onto the Options dialog. */
  readonly rememberHiSpeed: (value: number, source: 'select') => void;
  /** Shows the decide screen for a chart started on the screen (`DecideRoute`). */
  readonly showDecide: (
    navigation: PlayerNavigation,
    chartEntry: LibraryChart,
    overrides: { autoPlay?: boolean; practice?: boolean },
  ) => Promise<void>;
  /**
   * The navigation of a start of the chart (`DecideRoute.beginStart`): the one begun as it was picked, whose play is
   * loading by now, or a new one.
   */
  readonly beginStart: (
    chartEntry: LibraryChart,
    overrides: { autoPlay?: boolean; practice?: boolean },
  ) => PlayerNavigation;
  /**
   * Starts loading the play of a chart picked on the screen as it is picked, through the skin's launch outro
   * (`DecideRoute.preloadOnLaunch`); `showDecide` follows once the outro has played.
   */
  readonly preloadOnLaunch?: (chartEntry: LibraryChart, overrides: { autoPlay?: boolean }) => void;
  /**
   * With PRACTICE on, opens the chart's score to pick the bars to loop (`PracticeBarsDialog`); resolves whether the
   * player started (`true`) or backed out.
   */
  readonly pickPracticeBars?: (chartEntry: LibraryChart) => Promise<boolean>;
  /**
   * The replay slots: which slots a bar has, and the card that lists them on the skins without a replay-slot UI of
   * their own (every family but beatoraja).
   */
  readonly chartSummaries: Pick<ChartSummaries, 'around' | 'lookup'>;
  /** What the app keeps of a chart and of the player beside the library, for the classic skins. */
  readonly hostFacts?: (chartEntry: LibraryChart | undefined) => HostChartFacts;
  /** The built-in screen's orders by the Scoreboard's records. */
  readonly scoreboardSorts: ScoreboardSortSource;
  /** The signed-in player's name, which a classic skin shows. */
  readonly scoreboard: Pick<ScoreboardPanel, 'playerName'>;
  readonly replaySlots: Pick<ReplaySlotService, 'exists' | 'targetOf'>;
  readonly replaySlotsPanel: Pick<ReplaySlotsPanel, 'showSelect'>;
  /** Plays a bar's replay slot (`ReplayRoute.startReplayFromSlot`); returns whether a play starts. */
  readonly startReplayFromSlot: (entry: Exclude<LibraryEntry, { kind: 'folder' }>, slot: number) => boolean;
  /** Told each time the select screen has taken the stage: what waited for it goes on. */
  readonly selectShown: () => void;
}

/** The select screen, from its first showing to every return, and the starts made on it. */
export class SelectRoute {
  /**
   * Where the next showing of the select screen puts the cursor: where it was when a play or a decide screen started, the
   * course bar a course was started from, or what a drop brought. Taken once the screen shows; from then on the screen's
   * own cursor is the place, so a screen made again later for another family opens where the player has browsed since.
   */
  public lastSelectNavigation: BrowseSnapshot | undefined;
  private readonly router: SelectRouteDeps['router'];
  private readonly controls: SelectRouteDeps['controls'];
  private readonly sceneSettings: SelectRouteDeps['sceneSettings'];
  private readonly showExitMenu: SelectRouteDeps['showExitMenu'];
  private readonly closeWindow: SelectRouteDeps['closeWindow'];
  private readonly elements: SelectRouteDeps['elements'];
  private readonly library: SelectRouteDeps['library'];
  private readonly records: SelectRouteDeps['records'];
  private readonly courses: SelectRouteDeps['courses'];
  private readonly courseRoute: SelectRouteDeps['courseRoute'];
  private readonly courseMaker: SelectRouteDeps['courseMaker'];
  private readonly familyKits: SelectRouteDeps['familyKits'];
  private readonly lr2: SelectRouteDeps['lr2'];
  private readonly beatoraja: SelectRouteDeps['beatoraja'];
  private readonly builtIn: SelectRouteDeps['builtIn'];
  private readonly playOptions: SelectRouteDeps['playOptions'];
  private readonly guiState: SelectRouteDeps['guiState'];
  private readonly audio: SelectRouteDeps['audio'];
  private readonly search: SelectRouteDeps['search'];
  private readonly optionsDialog: SelectRouteDeps['optionsDialog'];
  private readonly beatorajaSkinOptions: SelectRouteDeps['beatorajaSkinOptions'];
  private readonly playStatusShown: SelectRouteDeps['playStatusShown'];
  private readonly setStatus: SelectRouteDeps['setStatus'];
  private readonly showChartLoadFailure: SelectRouteDeps['showChartLoadFailure'];
  private readonly showChartDiagnostics: SelectRouteDeps['showChartDiagnostics'];
  private readonly offerLibraryAdd: SelectRouteDeps['offerLibraryAdd'];
  private readonly offerRegistryCourse: SelectRouteDeps['offerRegistryCourse'];
  private readonly openTableChart: SelectRouteDeps['openTableChart'];
  private readonly unlockReplayOptions: SelectRouteDeps['unlockReplayOptions'];
  /** The record consequence last read from the options, so the status line says it only when it changes. */
  private recordConsequenceShown: string | undefined;
  private readonly rememberHiSpeed: SelectRouteDeps['rememberHiSpeed'];
  private readonly showDecide: SelectRouteDeps['showDecide'];
  private readonly beginStart: SelectRouteDeps['beginStart'];
  private readonly selectShown: SelectRouteDeps['selectShown'];
  private readonly preloadOnLaunch: SelectRouteDeps['preloadOnLaunch'];
  private readonly pickPracticeBars: SelectRouteDeps['pickPracticeBars'];
  private readonly chartSummaries: SelectRouteDeps['chartSummaries'];
  private readonly hostFacts: SelectRouteDeps['hostFacts'];
  private readonly scoreboardSorts: SelectRouteDeps['scoreboardSorts'];
  private readonly scoreboard: SelectRouteDeps['scoreboard'];
  private readonly replaySlots: SelectRouteDeps['replaySlots'];
  private readonly replaySlotsPanel: SelectRouteDeps['replaySlotsPanel'];
  private readonly startReplayFromSlot: SelectRouteDeps['startReplayFromSlot'];

  public constructor(deps: SelectRouteDeps) {
    this.chartSummaries = deps.chartSummaries;
    this.hostFacts = deps.hostFacts;
    this.scoreboardSorts = deps.scoreboardSorts;
    this.scoreboard = deps.scoreboard;
    this.replaySlots = deps.replaySlots;
    this.replaySlotsPanel = deps.replaySlotsPanel;
    this.startReplayFromSlot = deps.startReplayFromSlot;
    this.router = deps.router;
    this.controls = deps.controls;
    this.sceneSettings = deps.sceneSettings;
    this.showExitMenu = deps.showExitMenu;
    this.closeWindow = deps.closeWindow;
    this.elements = deps.elements;
    this.library = deps.library;
    this.records = deps.records;
    this.courses = deps.courses;
    this.courseRoute = deps.courseRoute;
    this.courseMaker = deps.courseMaker;
    this.familyKits = deps.familyKits;
    this.lr2 = deps.lr2;
    this.beatoraja = deps.beatoraja;
    this.builtIn = deps.builtIn;
    this.playOptions = deps.playOptions;
    this.guiState = deps.guiState;
    this.audio = deps.audio;
    this.search = deps.search;
    this.optionsDialog = deps.optionsDialog;
    this.beatorajaSkinOptions = deps.beatorajaSkinOptions;
    this.playStatusShown = deps.playStatusShown;
    this.setStatus = deps.setStatus;
    this.showChartLoadFailure = deps.showChartLoadFailure;
    this.showChartDiagnostics = deps.showChartDiagnostics;
    this.offerLibraryAdd = deps.offerLibraryAdd;
    this.offerRegistryCourse = deps.offerRegistryCourse;
    this.openTableChart = deps.openTableChart;
    this.unlockReplayOptions = deps.unlockReplayOptions;
    this.rememberHiSpeed = deps.rememberHiSpeed;
    this.showDecide = deps.showDecide;
    this.beginStart = deps.beginStart;
    this.selectShown = deps.selectShown;
    this.preloadOnLaunch = deps.preloadOnLaunch;
    this.pickPracticeBars = deps.pickPracticeBars;
  }

  /** The select screen (`createSelectScene`), whichever family draws it, kept by the router across the other screens. */
  private get selectView(): SelectScene | undefined {
    return this.router.select;
  }

  /**
   * Where a play that is over leads when no course goes on: the next chart of the folder beatoraja's F10 plays through,
   * its decide screen straight after the last one's result, or the select screen.
   */
  public async goOn(navigation: PlayerNavigation): Promise<void> {
    if (!navigation.current) return;
    const next = this.courses.takeFolderChart();
    if (next !== undefined) await this.showDecide(navigation, next, { autoPlay: true });
    else await this.showSelect(navigation);
  }

  /** What the screen's own controls offer, by the Options dialog's rules for what a list leaves out. */
  private offeredOptions(): Required<Pick<SelectSceneOptions, 'playOptionChoices' | 'judgeRuleset'>> {
    const { guiState } = this;
    return {
      playOptionChoices: () => offeredPlayOptionChoices(guiState),
      judgeRuleset: {
        read: () => ({
          selected: guiState.judgeRuleset,
          choices: rulesetItems(guiState.judgeRuleset, guiState.showAllOptions).map((item) => item.value),
          default: optionDefault('judgeRuleset'),
        }),
        set: (ruleset) => {
          this.optionsDialog.setJudgeRuleset(ruleset);
          this.showRecordConsequence();
        },
      },
    };
  }

  /** Says on the status line what a play now would do to the record, when an option just changed it. */
  private showRecordConsequence(): void {
    const record = this.optionsDialog.refreshRecordConsequence();
    if (record === this.recordConsequenceShown) return;
    this.setStatus(record);
    this.recordConsequenceShown = record;
  }

  /** Sends the favourites just marked, and says so when they stay on this browser. */
  private async syncFavorites(): Promise<void> {
    if (!optionSettingsSync.favoritesPending) return;
    await optionSettingsSync.flush();
    if (optionSettingsSync.tooLarge) this.setStatus(playerText().shell.settingsTooLarge);
    else if (optionSettingsSync.favoritesPending)
      this.setStatus(
        playerLang() === 'ja' ? 'お気に入りの変更は未同期です。' : 'Favorite changes are waiting to sync.',
      );
  }

  /**
   * Shows the select screen: the one the router keeps, brought up to date, or a new one when none is kept or another
   * family draws it now. The cursor comes back where it was, or to the course bar a course was started from. The run
   * that led here is over (`CourseRunService.endRun`). The decoded samples of the play stay while the cursor is on a
   * chart of its track, so another chart of it plays without decoding them again; a focus on any other chart releases
   * them (`AudioServicePreview.focus`).
   */
  public async showSelect(navigation: PlayerNavigation): Promise<void> {
    if (!navigation.current) return;
    // Back from a play or a result: the status line describes the library again instead of the play just left.
    if (this.playStatusShown()) this.setStatus(describeChartCollection(this.library.collection));
    // Back from a course: the cursor returns to the course bar it was started from.
    const courseReturn = this.courses.endRun();
    if (courseReturn !== undefined) this.lastSelectNavigation = courseReturn;
    this.elements.shell.classList.remove('playing');
    this.unlockReplayOptions();
    this.elements.shell.classList.toggle('no-chart', this.library.collection.charts.length === 0);
    // Family dispatch. The Options dialog's "Skin family" pick overrides the auto chain (beatoraja → LR2 → default). The
    // beatoraja family draws the theme's select entry when the library has charts (an empty library shows the built-in
    // screen's drop hint); the LR2 family draws the loaded LR2 select skin when it has a bar list; otherwise the built-in
    // family draws the Be-Music Skin.
    const activeFamily = pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'select');
    const beatorajaKit =
      activeFamily === 'beatoraja' && this.library.collection.charts.length > 0
        ? await this.beatoraja.loadBeatorajaSelectKit(
            this.selectView !== undefined && this.router.current === this.selectView,
          )
        : undefined;
    if (!navigation.current) return;
    const lr2SelectSkin =
      activeFamily === 'lr2' && this.lr2.selectSkin !== undefined && this.lr2.selectSkin.barLayout.slots.length > 0
        ? this.lr2.startingSkin(this.lr2.selectSkin)
        : undefined;
    const kit: SelectSceneKit =
      beatorajaKit ?? (lr2SelectSkin !== undefined ? { family: 'lr2', skin: lr2SelectSkin } : this.builtIn.builtInKit);
    this.elements.shell.classList.toggle('built-in-select', kit.family === 'built-in');
    setAuxiliaryDockBelowStage(
      kit.family === 'built-in' && resolveBeMusicSkinFeatures(kit.skin).selectControlsAtBottom,
    );
    // The panels that act on the bar under the cursor: its replay slots, adding a Registry chart to the library, and
    // updating or removing a Registry course.
    const showReplaySlots = (entry: LibraryEntry | undefined): void => {
      this.replaySlotsPanel.showSelect(entry, kit.family !== 'beatoraja');
      this.offerLibraryAdd(entry?.kind === 'chart' ? entry.chart : undefined);
      this.offerRegistryCourse(entry?.kind === 'course' ? entry.course : undefined);
    };
    if (this.selectView !== undefined && this.selectView.identity.family !== kit.family) {
      // The family changed (an LR2 or a beatoraja theme dropped while the built-in screen is up, or the other way
      // round): only that family's view draws it, so the screen is made again below, carrying the cursor across (the
      // play options are the service's).
      await this.dropSelect();
      if (!navigation.current) return;
    }
    // The decide screen is too short to wait for its video's transcode.
    this.familyKits.prepareDecideVideos();
    const sounds = this.familyKits.selectSoundSet(kit.family);
    // Whatever shows (a play, a result, a decide splash, Escape from it included) exits as the select screen enters and
    // then goes, and so does a play loading behind a decide splash; the router keeps the select scene.
    const kept = this.selectView;
    if (kept) {
      // The latest theme's skin and sounds go onto the scene BEFORE it shows again: off the stage it only takes them, and
      // its BGM starts as it enters. The other way round, the previous theme's BGM would start for a moment.
      if (kit.family !== 'built-in') kept.updateKit(kit);
      kept.setSounds(sounds);
      kept.setLibrary(this.library.collection);
      if (!(await navigation.show(kept, { role: 'select' }))) return;
      const returnTo = this.lastSelectNavigation;
      this.lastSelectNavigation = undefined;
      if (returnTo) kept.restore(returnTo);
      showReplaySlots(kept.focused());
      this.showSkinOptions(kit.family);
      this.selectShown();
      return;
    }
    // The screen starts from the play options in force (two-way sync: the screen's own edits come back through
    // `on.playOptions` below; the Options dialog's edits push through `setPlayOptions`).
    if (kit.family !== 'built-in' && isScoreboardSort(this.playOptions.current.sort)) {
      // Only the built-in screen has these orders: the others list the library's, and the Options dialog says so.
      this.playOptions.update({ sort: 'OFF' });
      this.guiState.sort = 'OFF';
      this.optionsDialog.refreshPlayOptionControllers();
    }
    const playOptions = this.playOptions.current;
    this.recordConsequenceShown = this.optionsDialog.refreshRecordConsequence();
    // The select session plays through the audio service; its decide jingle plays out through the decide screen into
    // the play.
    let displayedFavorites = storedFavorites.current();
    const options = withoutUndefined<SelectSceneOptions>({
      // The scene's own: the window's keys, the page's clock and the pads.
      keyTarget: undefined,
      now: undefined,
      gamepad: undefined,
      shouldSkipGamepad: undefined,
      controls: this.controls(),
      library: this.library.collection,
      browse: this.lastSelectNavigation,
      playOptions,
      records: this.shownRecords(),
      favorites: displayedFavorites,
      sounds,
      audio: this.audio,
      courseMaker: this.courseMaker.maker,
      scoreboardSorts: this.scoreboardSorts,
      playerName: () => this.scoreboard.playerName,
      volumes: this.sceneSettings.volumes,
      replayAutoSave: this.sceneSettings.replayAutoSave,
      savesScore: () => this.sceneSettings.savesScore(),
      ...this.offeredOptions(),
      on: withoutUndefined<SelectSceneEvents>({
        // A beatoraja skin's KEY CONFIG button: the Options dialog where the lane keys are set.
        keyConfig: () => this.optionsDialog.openKeyConfig(),
        // The favourites go with the settings, synced to the account; the Registry charts among them stay listed.
        favorites: (favorites) => {
          const before = displayedFavorites;
          displayedFavorites = favorites;
          const merged = storedFavorites.change((latest) => mergeFavoriteEdits(before, favorites, latest));
          this.library.kept.noteFavorites(merged);
          this.optionsDialog.scheduleSettingsSave();
          afterListsStored(() => void this.syncFavorites());
        },
        start: (entry, { autoPlay, replaySlot }) =>
          replaySlot !== undefined
            ? this.startReplayFromSlot(entry, replaySlot)
            : this.startFromSelect(entry, autoPlay),
        practice: (chart) => {
          if (this.courseMaker.maker.draft !== undefined || this.pickPracticeBars === undefined) return;
          void this.pickPracticeBars(chart).then((start) => {
            const overrides = { practice: true, autoPlay: false };
            if (start) void this.showDecide(this.beginStart(chart, overrides), chart, overrides);
          });
        },
        // A chart that will go to its decide screen starts loading its play as it is picked, not after the outro.
        launch: (entry, { autoPlay, replaySlot }) => {
          if (replaySlot !== undefined || entry.kind !== 'chart') return;
          // A chart added to a course being made, or one whose practice bars are picked first, plays nothing yet.
          if (this.courseMaker.maker.draft !== undefined) return;
          if (this.playOptions.current.practice && this.pickPracticeBars !== undefined) return;
          this.preloadOnLaunch?.(entry.chart, autoPlay ? { autoPlay: true } : {});
        },
        // The built-in screen's search also lists what the Registry finds for the text.
        searched: (text) => this.library.registrySearch.search(text),
        // A difficulty table's folder is opened: its song list; a Registry Package's: its charts. The cursor nears the
        // end of the Registry's Packages or newest releases, or of a Scoreboard list: their next page.
        more: (id) => {
          if (id.startsWith('registry-search:')) return this.library.registrySearch.more(id);
          const { tableCharts, rivals, unachieved, explore } = this.library;
          if (!tableCharts.more(id) && !rivals.more(id) && !unachieved.more(id)) explore.more(id);
        },
        // The classic skins show a signed-in player's ranking and rival alone.
        around: (charts, path) => this.chartSummaries.around(charts, path, kit.family !== 'built-in'),
        // Every skin can open history. Beatoraja draws its own slot controls.
        focus: (entry) => {
          // A Scoreboard list read a while ago is read again once its folder is opened.
          this.library.rivals.focused(entry);
          this.library.unachieved.focused(entry);
          showReplaySlots(entry);
          // A difficulty table's course that cannot start: its song list titles the stages it is missing.
          if (entry?.kind === 'course') void this.library.titleMissingCourseStages(entry.course);
          // A difficulty table's chart the library does not hold: the Registry is asked for its level's charts.
          if (entry?.kind === 'chart' && entry.chart.availability === 'looking') {
            void this.library.tableCharts.lookUp(entry.chart);
          }
          // A Registry chart kept for Recent or Favorites: whether the Registry still delivers it.
          this.library.kept.check(entry?.kind === 'chart' ? entry.chart : undefined);
          // "Ghost status" says whether a play of the bar would show the picked ghost.
          const chart = entry?.kind === 'chart' ? entry : undefined;
          this.showChartDiagnostics(chart?.chart.chart, chart?.chart.chartPath);
          const playFamily = pickActiveFamilyForScene(this.familyKits.familyDispatchState(), 'gameplay', chart?.chart);
          const target = chart !== undefined ? this.replaySlots.targetOf(chart) : undefined;
          // No bar, or a folder: nothing to say.
          this.optionsDialog.setGhostAvailability(
            entry === undefined || entry.kind === 'folder'
              ? undefined
              : {
                  family: playFamily === 'default' ? 'built-in' : playFamily,
                  ...(chart !== undefined ? { playVariant: resolveLibraryChartPlayVariant(chart.chart) } : {}),
                  course: entry.kind === 'course',
                  battle: this.playOptions.current.battleMode !== 'OFF',
                  ...(target !== undefined ? { target } : {}),
                  slotsKept: chart !== undefined ? this.replaySlots.exists(chart) : [],
                },
          );
        },
        playOptions: (options) => {
          // Keep the screen's play option edits (an LR2 panel, a skin's buttons), which the Options dialog's state follows,
          // then repaint the Options dialog's controls.
          this.playOptions.update(options);
          if (options.hiSpeed !== this.guiState.hiSpeed) this.rememberHiSpeed(options.hiSpeed, 'select');
          this.optionsDialog.refreshPlayOptionControllers();
          // An option that changes what a play keeps of its record says so on the status line, before the play.
          this.showRecordConsequence();
        },
        search: () => this.search.openFromPointer(),
        // An LR2 skin's course name (text 170) and delete button (233): the panel names the course or confirms first.
        courseMaker: (action, course) => {
          if (action === 'name') this.courseMaker.panel?.focusName();
          else if (course !== undefined) this.courseMaker.panel?.confirmDelete(course.definition);
        },
        // A skin's own button for its options.
        skinConfig: () => this.beatorajaSkinOptions.open(),
        // A beatoraja skin's JUDGE TIMING button: the options are kept for the entry and the skin loaded again with
        // them, which also brings the skin-options panel's readout up to date.
        skinConfigChange: (config) => {
          const entryPath = this.beatoraja.beatorajaSelectKit?.entryPath;
          if (entryPath === undefined) return;
          this.beatoraja.beatorajaKitCaches.skinConfigs.set(entryPath, config);
          void this.beatoraja.applyBeatorajaSelectSkinConfig(entryPath, config);
        },
        // LR2's F8 and beatoraja's F2: the library's folders are read again, and the screen shows what they hold now.
        reload: () => {
          void this.library.reloadCharts();
        },
        // LR2's F2: the Options dialog on its LR2 mania options section, where LR2 prints its own panel.
        maniaOptions: () => this.optionsDialog.openLR2ManiaOptions(),
        // LR2's key 4 held: the chart's ranking on the Scoreboard (LR2's IR).
        ranking: (chart) => {
          const url = chartRankingURL(chart, location.hostname);
          if (url !== undefined) window.open(url, '_blank', 'noopener');
        },
        // LR2's F3 + the arrows: the player's own difficulty or level for the chart, kept for the next visit.
        levelEdit: (chart, part, step) => this.editChartLevel(chart, part, step),
        // beatoraja's Ctrl+F3 / Ctrl+Shift+F3: the chart's MD5 or SHA-256 on the clipboard.
        copyChartHash: (chart, hash) => {
          void this.copyChartHash(chart, hash);
        },
        // beatoraja's F10: every chart of the folder in AUTO, the first one now.
        autoplayFolder: (charts) => {
          const navigation = this.router.begin();
          this.lastSelectNavigation = this.selectView?.snapshot();
          this.courses.startFolder(charts);
          void this.goOn(navigation);
        },
        // Escape at the root confirms closing the window. Cancel keeps the current library and cursor.
        exitMenu: () => {
          this.showExitMenu((choice) => {
            if (choice === 'leave') this.closeWindow();
          });
        },
        // `exitMenu` answers every back-out at the root.
        exit: undefined,
        // The view's own dialog shows a chart's text files.
        readtext: undefined,
      }),
    });
    const scene = createSelectScene(kit, options);
    if (!(await navigation.show(scene, { role: 'select' }))) return;
    showReplaySlots(scene.focused());
    this.lastSelectNavigation = undefined;
    this.showSkinOptions(kit.family);
    this.optionsDialog.scheduleFirstRunResolutionDetect();
    this.selectShown();
  }

  /** What the screen shows of the player's records, read as it draws. */
  private shownRecords(): NonNullable<SelectSceneOptions['records']> {
    return withoutUndefined<NonNullable<SelectSceneOptions['records']>>({
      chart: (chartEntry) => this.records.lookupChartBestRecord(chartEntry),
      course: (course) =>
        lookupCourseBestRecord(course, this.records.currentRulesetRecords(), this.guiState.nonstopPlacement),
      scoreboard: (chartEntry) => this.chartSummaries.lookup(chartEntry),
      danRanks: () => this.records.currentDanRanks(),
      replaySlots: (entry) => this.replaySlots.exists(entry),
      hostFacts: this.hostFacts,
    });
  }

  /** The skin-options panel of the select screen showing: none for the built-in one, which has its Options tab. */
  private showSkinOptions(family: SelectSceneKit['family']): void {
    if (family === 'beatoraja') this.beatorajaSkinOptions.refreshBeatorajaSelectSkinOptions();
    else if (family === 'lr2') this.beatorajaSkinOptions.refreshLR2SelectSkinOptions();
    else this.beatorajaSkinOptions.clear();
  }

  /**
   * Drops the select screen so that the next {@link showSelect} makes it again (another family draws it, or another LR2
   * theme was picked), keeping its cursor for that screen unless a drop or a course has put it somewhere already.
   */
  public async dropSelect(): Promise<void> {
    if (this.selectView !== undefined)
      this.lastSelectNavigation ??= this.library.acrossScreens(this.selectView.snapshot());
    await this.router.dropSelect();
  }

  /** One step of LR2's F3 on a chart's difficulty or level: kept for the next visit and shown at once. */
  private editChartLevel(chart: LibraryChart, part: 'difficulty' | 'level', step: 1 | -1): void {
    const edit = stepChartLevel(chart, part, step);
    const { levelEdits } = this.library;
    levelEdits.change((edits) => edits.set(chartLevelKey(chart), edit));
    applyChartLevelEdits([chart], levelEdits.current);
    this.library.collection = { ...this.library.collection, charts: [...this.library.collection.charts] };
    this.selectView?.setLibrary(this.library.collection);
  }

  /** Puts a chart's MD5 or SHA-256 on the clipboard, or says why it cannot. */
  private async copyChartHash(chart: LibraryChart, hash: 'md5' | 'sha256'): Promise<void> {
    const value = (await this.records.resolveChartHashes(chart))?.[hash];
    if (value === undefined) {
      this.setStatus(`${chart.title}: no ${hash === 'md5' ? 'MD5' : 'SHA-256'} to copy`);
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      this.setStatus(`Copied the ${hash === 'md5' ? 'MD5' : 'SHA-256'} of ${chart.title}`);
    } catch {
      this.setStatus(`${chart.title}: the clipboard is not available`);
    }
  }

  /**
   * A chart or a course started on the select screen. While a course is being made, a chart joins it instead of playing
   * (as LR2 does); a course starts its run, or says why it cannot. Returns whether a play starts, so the screen plays
   * the decide jingle only then.
   */
  private startFromSelect(entry: SelectStartEntry, autoPlay: boolean): boolean {
    if (entry.kind === 'chart' && entry.chart.unavailableReason === 'unreachable') {
      // Out of reach the last time: it is tried again, and fails with its reason if the server still does not answer.
      if (!this.library.kept.retry(entry.chart)) return false;
    }
    const obstacle = entry.kind === 'chart' ? describeChartUnavailability(entry.chart, playerLang()) : undefined;
    if (entry.kind === 'chart' && obstacle !== undefined) {
      this.setStatus(`${entry.chart.title}: ${obstacle}`);
      // The load begun as the chart was picked may have failed by now, which leaves the row like this.
      const failure = chartLoadFailureOf(entry.chart);
      if (failure !== undefined) this.showChartLoadFailure(failure);
      return false;
    }
    if (entry.kind === 'chart' && !canStartChart(entry.chart)) {
      // A difficulty table's chart to pick a release for, or found nowhere: the candidates, else the table's pages.
      const { tableCharts } = this.library;
      const choice = tableCharts.choiceOf(entry.chart);
      if (choice !== undefined && entry.chart.availability !== 'looking') {
        this.openTableChart(choice, (picked) => void tableCharts.choose(choice.song, picked));
      }
      return false;
    }
    if (entry.kind === 'chart') {
      if (this.courseMaker.addChartToCourseBeingMade(entry.chart)) return false;
      this.library.noteRecentChart(entry.chart);
      // The skin's AUTOPLAY forces auto play for this play only; the Options dialog's checkbox keeps its state.
      const overrides = autoPlay ? { autoPlay: true } : {};
      // PRACTICE first opens the chart's score to pick the bars to loop; the decide screen follows the start.
      if (this.playOptions.current.practice && this.pickPracticeBars !== undefined) {
        const chart = entry.chart;
        void this.pickPracticeBars(chart).then((start) => {
          if (start) void this.showDecide(this.beginStart(chart, overrides), chart, overrides);
        });
        return false;
      }
      void this.showDecide(this.beginStart(entry.chart, overrides), entry.chart, overrides);
      return true;
    }
    void this.courseRoute.startCourse(this.router.begin(), entry.course, autoPlay ? { autoPlay: true } : {});
    return canStartCourse(entry.course);
  }
}
