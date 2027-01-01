/**
 * The select session owns browsing, options, search, the README dialog, playback and sound.
 * Each skin family supplies its select policy (select-policy.ts).
 *
 * The sound goes through the audio service: the select BGM (ducked under the chart preview) and the preview of the
 * chart under the cursor belong to the session and stop when the screen leaves the stage; the cues and the decide
 * jingle have no owner and play out, so the jingle rings on through the decide screen into the play, as LR2's does.
 *
 * Keys come in as plain data (`select-keys.ts`), the view's pointer input as intents; each tick the session answers with
 * a frame, and with what happened since the last one, for the view's slides and timers.
 */

import type { CourseChartRecord } from '@be-music/player-engine/course';
import {
  browseCursor,
  browseWantsMore,
  canStartChart,
  browseEntries,
  browseHiddenOfflineCount,
  browseFolder,
  browseSearchError,
  browseSystemSound,
  buildLibraryCategories,
  buildLibrarySearchSections,
  captureBrowse,
  chartFolderLabel,
  clampFloatingHiSpeed,
  DEFAULT_PLAY_OPTIONS,
  firstReplaySlot,
  focusedChart,
  focusedEntry,
  isListPlayOption,
  isScoreboardSort,
  libraryEntryKey,
  libraryFolderKey,
  nextChoice,
  reduceBrowse,
  replacesThemeSystemSound,
  resolveChartSystemSoundPaths,
  resolvePlayOptions,
  resolvePlayOptionValue,
  sameBrowseListOptions,
  SCOREBOARD_SORT_LIMIT,
  snapClassicHiSpeed,
  SORT_CYCLE,
  startSystemSound,
  stepReplaySlot,
  type BrowseCommand,
  type BrowseFavorites,
  type BrowseEvent,
  type BrowseSnapshot,
  type BrowseSort,
  type BrowseState,
  type Library,
  type LibraryChart,
  type LibraryCourse,
  type LibraryEntry,
  type LibraryFolder,
  type LibraryFolderOrder,
  type PlayOptions,
  type SystemSoundSet,
  type SystemSoundSlot,
} from '@be-music/player-scene-model';
import { resolveChartSource } from '../../collection/collection.ts';
import { createCourseChartRecord } from '../../collection/course.ts';
import type { BrowserChartCollection } from '../../collection/types.ts';
import type { AudioService } from '../../runtime/audio-service.ts';
import type { CourseMaker } from '../../collection/course-maker.ts';
import type {
  SelectCourseMakerAction,
  SelectCourseMakerState,
  SelectFrame,
  SelectReadText,
  SelectIntent,
  SelectRecords,
  SelectViewEvent,
} from '../../view/types.ts';
import type { SceneSession, SessionKeyEvent } from '../session-scene.ts';
import { AROUND_ROWS, chartsAround } from './charts-around.ts';
import { pressHeldKey, RANKING_HOLD_MS, REPLAY_HOLD_MS, type HeldSelectKey } from './held-key.ts';
import { resolveSelectKeyAction, toggleACBattle } from './select-keys.ts';
import { listOptionsOf, steppedListOption, steppedPlayOption, withListFilters } from './select-play-options.ts';
import {
  readSelectSettings,
  runSettingIntent,
  type SelectSettingEvents,
  type SelectSettings,
} from './select-settings.ts';
import { nextDifficultyIndex } from './select-difficulty.ts';
import { DEFAULT_CONTROL_ACTIONS, type ControlActionMap } from '../controls/control-actions.ts';
import { controlButtonsOfKey, DEFAULT_CONTROL_BUTTONS } from '../controls/control-buttons.ts';
import { createControlButtonTracker, isStartAndSelectDown } from '../controls/button-tracker.ts';
import type { ScoreboardSortSource } from './select-scoreboard-sort.ts';
export type { ScoreboardSortSource, ScoreboardSortRequest } from './select-scoreboard-sort.ts';
import { KeyPositions, openLibrary, restoreSelectBrowse, SELECT_POLICIES, type SelectPolicy } from './select-policy.ts';
import { findReadtextsForChart } from '../../collection/readtext.ts';

/** A bar the player starts: a chart or a course. */
export type SelectStartEntry = Exclude<LibraryEntry, { kind: 'folder' }>;

/** Where the select screen leads, and what it tells the host. */
export { RANKING_HOLD_MS, REPLAY_HOLD_MS } from './held-key.ts';

/** How long the panel key is held for the panel to show only while it is (LR2's), rather than stay open. */
export const PANEL_HOLD_MS = 300;

export { AROUND_ROWS, chartsAround } from './charts-around.ts';

export interface SelectSessionEvents extends SelectSettingEvents {
  /**
   * The player started a chart or a course (in AUTO with `autoPlay`). A course with a stage missing is handed over too,
   * so the host can say why it does not start. Return `false` when the entry starts no play (the course being made
   * takes the chart, the course cannot start): the screen then plays no decide sound.
   */
  start(entry: SelectStartEntry, options: { readonly autoPlay: boolean; readonly replaySlot?: number }): boolean | void;
  /**
   * A chart was picked and the skin's launch outro begins; `start` follows once it has played. The host can start
   * loading what comes next (the play) from here instead of waiting out the outro. Not called for a start without an
   * outro, which goes to `start` at once.
   */
  launch?(entry: SelectStartEntry, options: { readonly autoPlay: boolean; readonly replaySlot?: number }): void;
  /**
   * The bar under the cursor changed, or the screen came on the stage (`undefined` on an empty list): the host's own
   * surfaces for it (the replay slots' card) follow it. Reported from the frame.
   */
  focus?(entry: LibraryEntry | undefined): void;
  /**
   * The cursor nears the end of a folder read in parts (`browseWantsMore`): the host reads its next part (`id`, the
   * folder's `moreId`) and gives the screen the library again. Reported from the frame, again whenever the cursor or
   * the list changes while it still wants more, so a host that could not read the part is asked once more as the player
   * moves on.
   */
  more?(id: string): void;
  /**
   * The charts around the cursor, the nearest first, in the folders of `path`: the rows on screen and about a screen
   * either way. Reported from the frame whenever the cursor or the list changes, for a host that fetches what it shows
   * of them (`SelectRecords.scoreboard` and `hostFacts`).
   */
  around?(charts: readonly LibraryChart[], path: readonly LibraryFolder[]): void;
  practice?(chart: LibraryChart): void;
  /** The player marked or unmarked a favourite: the favourites as they are now, for the host to keep. */
  favorites?(favorites: BrowseFavorites): void;
  /** The player changed the play options on the screen; the host's own `setPlayOptions` is not reported. */
  playOptions?(options: PlayOptions): void;
  /** The player asked to type a search: the host lays its text field over the skin's search box. */
  search?(): void;
  /**
   * The text searched for changed on the built-in screen, whose search lists results beyond the library: the host
   * searches the Be-Music Registry for it and gives the screen the library again with what it found
   * (`LibraryCategorySources.registrySearch`). `''` when the search was cleared.
   */
  searched?(text: string): void;
  /**
   * Shows a chart's text file in the host's own way. Without it, the view shows its README dialog over the screen.
   */
  readtext?(chart: LibraryChart): void;
  /** The course maker: name the course being made, or delete the player's own course under the cursor. */
  courseMaker?(action: 'name' | 'delete', course: LibraryCourse | undefined): void;
  /** The player left the screen (a back-out at the root, under a policy that leaves). */
  exit?(): void;
  /**
   * The player backed out at the root: the host asks whether to leave (That-Which-Must-Not-Be-Named PC's exit menu).
   * With it, a back-out at the root does only this, whatever the policy says.
   */
  exitMenu?(): void;
  /** The player asked to read the library's folders again (LR2's F8, beatoraja's F2). Without it the key does nothing. */
  reload?(): void;
  /** LR2's F2: the host shows the LR2 mania options. Absent when the host has no place for them. */
  maniaOptions?(): void;
  /** The player held LR2's key 4 on a chart: show its ranking (LR2's IR). */
  ranking?(chart: LibraryChart): void;
  /**
   * The player stepped a chart's difficulty (`#DIFFICULTY`) or level (`#PLAYLEVEL`) with LR2's F3 + the arrows: the
   * host keeps the edit and gives the screen the library again.
   */
  levelEdit?(chart: LibraryChart, part: 'difficulty' | 'level', step: 1 | -1): void;
  /** The player asked for the focused chart's MD5 or SHA-256 (beatoraja's Ctrl+F3 / Ctrl+Shift+F3): the host copies it. */
  copyChartHash?(chart: LibraryChart, hash: 'md5' | 'sha256'): void;
  /**
   * The player asked to play the charts of the focused folder in AUTO one after the other (beatoraja's F10): the host
   * plays them in this order. Without it the key does nothing.
   */
  autoplayFolder?(charts: readonly LibraryChart[]): void;
}

/** The part of the audio service the select screen uses. */
export type SelectAudio = Pick<
  AudioService,
  'playBGM' | 'stopBGM' | 'playCue' | 'playJingle' | 'stopOwned' | 'resume' | 'preview' | 'analyzer'
>;

export interface SelectSessionOptions extends Omit<SelectSettings, 'on'> {
  /** The library to browse, with its charts' files (the preview's samples, the text files). */
  readonly library: BrowserChartCollection;
  /** Where to open it: a saved browse position. Without one, a library of one chart folder opens it. */
  readonly browse?: BrowseSnapshot;
  /** The play options to start from, over `DEFAULT_PLAY_OPTIONS`; their sort and filters shape the list. */
  readonly playOptions?: Partial<PlayOptions>;
  /** The player's best records, for the bars and panels. */
  readonly records?: SelectRecords;
  /** The player's favourites, kept by the host (`on.favorites`). */
  readonly favorites?: BrowseFavorites;
  /** The theme's sounds: the select BGM, the cues and the decide jingle (`decideBGM`). */
  readonly sounds: SystemSoundSet;
  readonly audio: SelectAudio;
  /** What the browse model leaves to the screen. Defaults to LR2's (the built-in and LR2 families). */
  readonly policy?: SelectPolicy;
  /** The player's keys for the screen's operations, on the policy's key map. Defaults to the map's default keys. */
  readonly actions?: ControlActionMap;
  /** How long the skin's launch outro plays before a started chart is handed on (`SelectView.launchOutroMs`). */
  readonly launchOutroMs?: () => number;
  /** The clock events are stamped with when no key timestamp is at hand. Defaults to `performance.now()`. */
  readonly now?: () => number;
  /** The random draw in [0, 1) a random select takes (beatoraja's R key). Defaults to `Math.random`. */
  readonly random?: () => number;
  /**
   * The player's own courses and the course being made (LR2's course maker): its finish, cancel and connection buttons
   * run on it, and its state shows in the frame.
   */
  readonly courseMaker?: SelectCourseMaker;
  /** The sorts by the Be-Music Scoreboard's records, on the built-in screen; without it, it has none. */
  readonly scoreboardSorts?: ScoreboardSortSource;
  /** The signed-in player's name now, as a skin shows it. */
  readonly playerName?: () => string | undefined;
  readonly on: SelectSessionEvents;
}

/** The part of the course maker the select screen drives. */
export type SelectCourseMaker = Pick<
  CourseMaker,
  | 'draft'
  | 'defaultConnection'
  | 'owns'
  | 'finish'
  | 'cancel'
  | 'stepDefaultConnection'
  | 'stepConnection'
  | 'releaseCourse'
> &
  /** The RANDOM MIX settings and their buttons, for a host that lists RANDOM MIX bars. */
  Partial<Pick<CourseMaker, 'randomMixSettings' | 'stepRandomMixSetting'>>;

/** The select BGM's level: about -6 dB, under the cues and the preview, as the select scenes always played it. */
const SELECT_BGM_VOLUME = 0.5;

/** A launch waiting for the skin's outro to finish. */
interface PendingLaunch {
  readonly atMs: number;
  readonly entry: SelectStartEntry;
  readonly autoPlay: boolean;
  readonly replaySlot?: number;
}

/** The select screen's session. See the module comment. */
export class SelectSession implements SceneSession<SelectFrame, SelectIntent> {
  public readonly kind = 'select' as const;
  private readonly options: SelectSessionOptions;
  private readonly policy: SelectPolicy;
  private readonly now: () => number;
  private readonly random: () => number;
  private library: BrowserChartCollection;
  /**
   * The library as the browse model reads it: the collection, with the reader a chart filter search (`?…`) sees each
   * chart through. Made again when the library or the records change, so a search lists by the records as they are.
   */
  private browseLibrary: Library;
  /** Each chart's filter record, resolved once for its parsed chart: only its `score` row is read again, from the records in force. */
  private readonly filterRecords = new WeakMap<
    LibraryChart,
    { parsed: LibraryChart['chart']; record: CourseChartRecord }
  >();
  private browse: BrowseState;
  private readonly keyPositions: KeyPositions;
  private playOptions: PlayOptions;
  private records: SelectRecords;
  private sounds: SystemSoundSet;
  private panel: number | undefined;
  /** The control buttons held, for beatoraja's START + SELECT. */
  private readonly buttonsHeld = createControlButtonTracker();
  /** LR2's key 4 or 6 held. */
  private heldKey: HeldSelectKey | undefined;
  /** Whether LR2's F3 is held, which turns the arrows to the level edit. */
  private levelEditHeld = false;
  /** When the panel key that opened the panel went down, while it is still held. */
  private panelPressedAtMs: number | undefined;
  private searchEditing = false;
  private readText: SelectReadText | undefined;
  /** Bumped by each README lookup, so a lookup that lands after a newer one (or a close) is dropped. */
  private readTextLookup = 0;
  private launch: PendingLaunch | undefined;
  private entered = false;
  private disposed = false;
  private enteredAtMs = 0;
  private nowMs = 0;
  private revision = 0;
  private events: SelectViewEvent[] = [];
  /**
   * The chart (and its source) the preview was last pointed at, kept while the screen is off the stage. Coming back with
   * the cursor on the same chart does not start its preview again, as the select scene always did; moving onto another
   * chart does.
   */
  private previewKey: string | undefined;
  /** The replay slot picked for the bar it was picked on (beatoraja's `selectedreplay`), reset when the bar changes. */
  private replayPick: { readonly entry: SelectStartEntry; readonly slot: number } | undefined;
  /** The bar last reported through `on.focus`; `null` before the first report of an entry. */
  private reportedFocus: LibraryEntry | undefined | null = null;
  /** The order the host read for a folder, under a Scoreboard sort. */
  private folderOrder: LibraryFolderOrder | undefined;
  /** The folder and sort the host was last asked an order for, as `sort:folder`; none away from such a folder. */
  private reportedSort: string | undefined;
  /** The list and the cursor last reported through `on.around`. */
  private reportedAround: { entries: readonly LibraryEntry[]; cursor: number } | undefined;
  /** The part last asked for through `on.more`, with the list and the cursor it was asked from. */
  private reportedMore: { id: string; entries: readonly LibraryEntry[]; cursor: number } | undefined;

  public constructor(options: SelectSessionOptions) {
    this.options = options;
    this.policy = options.policy ?? SELECT_POLICIES.lr2;
    this.now = options.now ?? (() => performance.now());
    this.random = options.random ?? Math.random;
    this.keyPositions = new KeyPositions(
      this.policy.layout === 'categories' ? options.browse?.keyPositions : undefined,
      this.policy.layout === 'categories' ? options.browse?.folderSorts : undefined,
      this.policy.layout === 'categories' ? options.browse?.folderPositions : undefined,
    );
    this.library = options.library;
    this.records = options.records ?? { chart: () => undefined, course: () => undefined };
    this.browseLibrary = this.createBrowseLibrary();
    this.sounds = options.sounds;
    this.playOptions = this.withOwnSort(resolvePlayOptions({ ...DEFAULT_PLAY_OPTIONS, ...options.playOptions }));
    // Under a policy that keeps the sort and the filters in the browse position (beatoraja's MODE and SORT), the play
    // options' do not shape the list.
    const base = openLibrary(this.browseLibrary, this.policy, {
      ...(this.policy.listOptions === 'play-options' ? { list: listOptionsOf(this.playOptions) } : {}),
      ...(options.favorites !== undefined ? { favorites: options.favorites } : {}),
    });
    this.browse =
      options.browse === undefined
        ? base
        : restoreSelectBrowse(this.browseLibrary, options.browse, base, this.policy).state;
    this.takeListFilters();
    this.applyFolderSort(false);
  }

  /** Takes the filters a link's position cleared (`restoreSelectBrowse`) into the play options, and tells the host. */
  private takeListFilters(): void {
    const options = withListFilters(this.playOptions, this.browse.list);
    if (this.policy.listOptions !== 'play-options' || options === this.playOptions) return;
    this.playOptions = options;
    this.options.on.playOptions?.({ ...options });
  }

  private applyFolderSort(notify = true, opening = false): void {
    const sort = this.keyPositions.folderSort(this.browse, this.browseLibrary);
    if (!sort || sort === this.playOptions.sort || !this.sortChoices().includes(sort)) return;
    this.playOptions = { ...this.playOptions, sort };
    if (opening) this.browse = { ...this.browse, list: { ...this.browse.list, sort }, retainedOrder: undefined };
    else this.updateList();
    if (notify) this.options.on.playOptions?.({ ...this.playOptions });
  }

  /** The browse position as plain data (`captureBrowse`), to open the screen on again later. */
  public snapshot(): BrowseSnapshot {
    return { ...captureBrowse(this.browseLibrary, this.browse), ...this.keyPositions.snapshot() };
  }

  /** The bar under the cursor, or `undefined` when the list is empty. */
  public focused(): LibraryEntry | undefined {
    return focusedEntry(this.browseLibrary, this.browse);
  }

  /** Whether a chart was picked and the skin's launch outro is playing: the screen is about to hand it on. */
  public launching(): boolean {
    return this.launch !== undefined;
  }

  /** The play options in force. */
  public getPlayOptions(): PlayOptions {
    return { ...this.playOptions };
  }

  /**
   * Takes play options from the host (a settings menu): merged onto the ones in force and checked
   * (`resolvePlayOptions`). A sort or a filter reshapes the list, keeping the cursor on its bar, under a policy that
   * keeps them in the play options. Not reported back through `on.playOptions`, and no cue plays.
   */
  public setPlayOptions(partial: Partial<PlayOptions>): void {
    this.playOptions = this.withOwnSort(resolvePlayOptions({ ...this.playOptions, ...partial }));
    this.syncListOptions();
    this.changed();
  }

  /** `options` without a sort only the built-in screen has, on another family's. */
  private withOwnSort(options: PlayOptions): PlayOptions {
    return this.policy.layout !== 'categories' && isScoreboardSort(options.sort)
      ? { ...options, sort: 'OFF' }
      : options;
  }

  /**
   * The sorts the player can pick where they are: LR2's, and on the built-in screen the Scoreboard's, unless the folder
   * shown holds more charts than can be asked about at once (`SCOREBOARD_SORT_LIMIT`).
   */
  public sortChoices(): readonly BrowseSort[] {
    const available = this.policy.layout === 'categories' ? (this.options.scoreboardSorts?.available() ?? []) : [];
    const large = (browseFolder(this.browse)?.charts.length ?? 0) > SCOREBOARD_SORT_LIMIT;
    return available.length === 0 || large ? SORT_CYCLE : [...SORT_CYCLE, ...available];
  }

  /**
   * Takes the order of a folder's charts under a Scoreboard sort, or forgets it (`undefined`) so the host is asked
   * again. The cursor stays on its bar, or on the first row when it is there.
   */
  public setFolderOrder(order: LibraryFolderOrder | undefined): void {
    const before = focusedEntry(this.browseLibrary, this.browse);
    const cursor = browseCursor(this.browse);
    this.folderOrder = order;
    if (order === undefined) this.reportedSort = undefined;
    const { folderOrder: _previous, ...library } = this.browseLibrary;
    this.browseLibrary = order === undefined ? library : { ...library, folderOrder: order };
    if (cursor > 0 && before !== undefined) {
      const key = libraryEntryKey(before);
      const index = browseEntries(this.browseLibrary, this.browse).findIndex((entry) => libraryEntryKey(entry) === key);
      if (index >= 0 && index !== cursor) {
        this.browse = reduceBrowse(this.browseLibrary, this.browse, { type: 'jump', index }).state;
      }
    }
    this.changed();
  }

  /**
   * Takes a library. The same one again only redraws (the course being made, the records). A new one keeps the
   * player's place over it, restored by folder label and bar key. The first library with something to play opens as a
   * screen's first does (one chart folder opens it), unless the player has moved meanwhile.
   */
  public setLibrary(library: BrowserChartCollection): void {
    if (library === this.library) {
      this.changed();
      return;
    }
    const previous = this.library;
    const previousBrowseLibrary = this.browseLibrary;
    const place = captureBrowse(this.browseLibrary, this.browse);
    const unmoved = this.atOpeningPlace();
    this.library = library;
    this.browseLibrary = this.createBrowseLibrary();
    // A library with nothing to play yet (difficulty tables list only charts it has) keeps the player's place while it
    // stays so: the tables and the Registry's offer arriving in parts relist it.
    const isEmpty = (collection: BrowserChartCollection) =>
      collection.charts.length === 0 && (collection.bemuseServerFolders?.length ?? 0) === 0;
    const first = isEmpty(previous) && !isEmpty(library);
    this.browse =
      first && unmoved
        ? openLibrary(this.browseLibrary, this.policy, this.browse)
        : restoreSelectBrowse(this.browseLibrary, place, this.browse, this.policy, previousBrowseLibrary).state;
    this.browse = this.pastSearchHeading(this.browse);
    this.readText = undefined;
    this.changed();
  }

  /** Whether the cursor is where the library opens, or on the root's first bar: the player has not moved it. */
  private atOpeningPlace(): boolean {
    const { path, cursors } = this.browse;
    if (path.length === 0) return (cursors[0] ?? 0) === 0;
    const opening = openLibrary(this.browseLibrary, this.policy, { list: this.browse.list });
    return (
      path.length === opening.path.length &&
      path.every((folder, index) => folder.label === opening.path[index]?.label) &&
      browseCursor(this.browse) === browseCursor(opening)
    );
  }

  /**
   * `state` with the cursor moved off a heading of the search results onto the first bar after it, when there is one:
   * the Registry's results arrive after the search put the cursor on the top of the list.
   */
  private pastSearchHeading(state: BrowseState): BrowseState {
    const entries = browseEntries(this.browseLibrary, state);
    const at = browseCursor(state);
    const isHeading = (entry: LibraryEntry | undefined) => entry?.kind === 'folder' && entry.folder.kind === 'section';
    if (!isHeading(entries[at])) return state;
    const next = entries.findIndex((entry, index) => index > at && !isHeading(entry) && entry.kind !== 'folder');
    return next < 0 ? state : reduceBrowse(this.browseLibrary, state, { type: 'jump', index: next }).state;
  }

  /** Puts the player back where a snapshot says, over the library as it is now (`restoreSelectBrowse`). */
  public restore(snapshot: BrowseSnapshot): void {
    this.browse = this.pastSearchHeading(
      restoreSelectBrowse(this.browseLibrary, snapshot, this.browse, this.policy).state,
    );
    this.takeListFilters();
    this.applyFolderSort();
    this.changed();
  }

  /** The records changed: the bars and panels draw them again. */
  public refreshRecords(records?: SelectRecords): void {
    if (records !== undefined) this.records = records;
    const place = captureBrowse(this.browseLibrary, this.browse);
    this.browseLibrary = this.createBrowseLibrary();
    this.restore(place);
  }

  /** The error of the chart filter expression searched for, when it does not parse (`browseSearchError`). */
  public searchError(): string | undefined {
    return browseSearchError(this.browse.searchText);
  }

  /** {@link browseLibrary} for the library and the records in force. */
  private createBrowseLibrary(): Library {
    const { charts, courseFolders, bemuseServerFolders } = this.library;
    return {
      charts,
      ...(bemuseServerFolders !== undefined ? { bemuseServerFolders } : {}),
      ...(courseFolders !== undefined ? { courseFolders } : {}),
      ...(this.policy.layout === 'categories'
        ? {
            rootFolders: this.categoryFolders(),
            searchWholeLibrary: true as const,
            searchSections: buildLibrarySearchSections({ ...this.library.categories, charts }),
            ...(this.folderOrder !== undefined ? { folderOrder: this.folderOrder } : {}),
          }
        : {}),
      chartFilterRecord: (chart) => {
        const kept = this.filterRecords.get(chart);
        let record = kept?.parsed === chart.chart ? kept.record : undefined;
        if (record === undefined) {
          record = createCourseChartRecord(chart, {}, () => this.records.chart(chart));
          this.filterRecords.set(chart, { parsed: chart.chart, record });
        }
        return record;
      },
    };
  }

  /** The built-in screen's categories over the library, the favourites and the records in force. */
  private categoryFolders(): readonly LibraryFolder[] {
    // Built before the browse state exists, as the screen opens: the favourites are the ones it opens with then.
    const browse = this.browse as BrowseState | undefined;
    return buildLibraryCategories({
      ...this.library.categories,
      charts: this.library.charts,
      favorites: browse?.favorites ?? this.options.favorites ?? { music: [], charts: [] },
      recordOf: (chart) => this.records.chart(chart),
    });
  }

  /** Searches for `text` (`reduceBrowse`'s `search`): a changed query puts the cursor on the top of the new list. */
  public setSearch(text: string): void {
    this.applyBrowse({ type: 'search', text }, this.now());
  }

  /** The host's text field is over the search box (`true`) or has left it: skins leave the box's text to it. */
  public setSearchEditing(editing: boolean): void {
    if (this.searchEditing === editing) return;
    this.searchEditing = editing;
    this.changed();
  }

  /** Takes the theme's new sounds; a BGM playing changes to the new one. */
  public setSounds(sounds: SystemSoundSet): void {
    this.sounds = sounds;
    if (this.entered) this.playBGM();
  }

  // The scene session

  public enter(nowMs: number): void {
    if (this.disposed) return;
    this.entered = true;
    this.enteredAtMs = nowMs;
    this.nowMs = nowMs;
    this.events = [];
    this.changed();
    this.playBGM();
    this.refreshPreview();
  }

  /** Stops the BGM and the preview (the cues and the decide jingle play out); the state is kept for the next entry. */
  public exit(): void {
    if (!this.entered) return;
    this.entered = false;
    this.launch = undefined;
    this.reportedFocus = null;
    this.reportedMore = undefined;
    this.reportedAround = undefined;
    this.releaseKeys();
    this.options.audio.stopOwned(this);
  }

  /** Lets the held keys go without acting on them (the window lost focus, the screen left). */
  public releaseKeys(): void {
    this.heldKey = undefined;
    this.levelEditHeld = false;
    this.buttonsHeld.reset();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.exit();
    this.disposed = true;
    this.readTextLookup += 1;
  }

  public handleKey(event: SessionKeyEvent): boolean {
    if (!this.entered) return false;
    this.buttonsHeld.handle({
      ...event,
      buttons: event.buttons ?? controlButtonsOfKey(event, DEFAULT_CONTROL_BUTTONS),
    });
    if (event.type === 'up') return this.releaseHeldKey(event) || this.releasePanelKey(event);
    // LR2's F3 held: the arrows edit the chart's difficulty (↑ / ↓) and level (← / →).
    if (this.levelEditHeld && event.code.startsWith('Arrow')) return this.editLevel(event.code);
    // A key is a gesture: the browser lets the BGM start once one came.
    this.options.audio.resume();
    // The chart is chosen while a launch outro plays.
    if (this.launch !== undefined) return false;
    const action = resolveSelectKeyAction(
      event,
      {
        panel: this.panel,
        readTextOpen: this.readText !== undefined,
        browse: this.browse,
        categories: this.policy.layout === 'categories',
        doublePlayFilter: this.playOptions.keysFilter === 'KEYS_10' || this.playOptions.keysFilter === 'KEYS_14',
      },
      this.policy.keys,
      this.options.actions ?? DEFAULT_CONTROL_ACTIONS[this.policy.keys],
    );
    if (action === undefined) return false;
    const atMs = event.timeStamp;
    switch (action.type) {
      case 'step':
        this.stepCursor(action.direction, atMs);
        return true;
      case 'browse':
        this.applyBrowse(action.command, atMs);
        return true;
      case 'random':
        this.applyBrowse({ type: 'random', value: this.random() }, atMs);
        return true;
      case 'activate':
        this.activate(atMs);
        return true;
      case 'replay-slot':
        return this.stepReplayPick(action.step);
      case 'replay':
        this.replay(undefined, atMs);
        return true;
      case 'back':
        // Backing out of nothing leaves the key to the page.
        return this.back(atMs, action.inFolder === true);
      case 'panel': {
        if (event.repeat) return true;
        // beatoraja's START and SELECT held together open its panel 3.
        const panel = this.policy.keys === 'beatoraja' && isStartAndSelectDown(this.buttonsHeld) ? 3 : action.panel;
        this.panelPressedAtMs = this.panel === undefined || this.panel !== panel ? atMs : undefined;
        this.togglePanel(panel, atMs);
        return true;
      }
      case 'open-folder':
        // LR2's → opens a folder, and on a chart changes the difficulty.
        if (this.focused()?.kind === 'folder') {
          this.activate(atMs);
          return true;
        }
        return this.policy.keys === 'lr2' && this.switchDifficulty(atMs);
      case 'difficulty':
        return this.switchDifficulty(atMs);
      case 'auto':
        if (this.focused()?.kind === 'folder') this.activate(atMs);
        // LR2's key 6 waits for its release: let go, it starts in AUTO; held for REPLAY_HOLD_MS, the saved replay.
        else if (this.policy.keys === 'lr2') this.heldKey = pressHeldKey(this.heldKey, 'auto', event);
        else this.start(true, atMs);
        return true;
      case 'ranking':
        // LR2's key 4: held, the chart's ranking opens (in `frame`); a tap backs out on its release.
        this.heldKey = pressHeldKey(this.heldKey, 'ranking', event);
        return true;
      case 'level-edit':
        this.levelEditHeld = true;
        return true;
      case 'list':
        this.stepList(action.option);
        return true;
      case 'ln-mode':
        this.stepPlayOption('longNoteMode', 1);
        return true;
      case 'battle':
        this.setPlayOption('battleMode', toggleACBattle(this.playOptions.battleMode));
        return true;
      case 'm-ran': {
        const key = action.side === '1P' ? 'mRan1P' : 'mRan2P';
        this.setPlayOption(key, !this.playOptions[key]);
        return true;
      }
      case 'search':
        this.options.on.search?.();
        return true;
      case 'reload':
        if (this.options.on.reload === undefined) return false;
        this.options.on.reload();
        return true;
      case 'mania-options':
        if (this.options.on.maniaOptions === undefined) return false;
        this.options.on.maniaOptions();
        return true;
      case 'category': {
        const saved = this.keyPositions.category(this.browseLibrary, this.browse, action.step);
        if (saved) {
          this.restorePosition(saved, true);
          this.applyFolderSort();
          this.changed();
        }
        return true;
      }
      case 'toggle-courses': {
        if (this.policy.layout !== 'categories' || this.browse.searchText) return false;
        const position = this.keyPositions.toggle(this.browseLibrary, this.browse);
        if (!position) return false;
        this.restorePosition(position, true);
        this.changed();
        return true;
      }
      case 'favorite': {
        const course =
          this.policy.layout === 'categories' && action.list === 'charts' && this.focused()?.kind === 'course';
        this.applyBrowse({ type: 'favorite', list: course ? 'courses' : action.list }, atMs);
        return true;
      }
      case 'copy-hash': {
        const chart = focusedChart(this.browseLibrary, this.browse);
        if (chart === undefined || this.options.on.copyChartHash === undefined) return false;
        this.options.on.copyChartHash(chart, action.hash);
        return true;
      }
      case 'autoplay-folder':
        return this.autoplayFolder();
      case 'same-folder':
        this.openChartFolder();
        return true;
      case 'readme':
        this.toggleReadText();
        return true;
      case 'play-option':
        this.stepPanelOption(action.key, action.step);
        return true;
      case 'readtext-scroll':
        this.events.push({ kind: 'readtext-scroll', delta: action.delta });
        return true;
      case 'readtext-close':
        this.closeReadText(true);
        return true;
      case 'readtext-tab':
        if (this.readText !== undefined) this.selectReadText(this.readText.selected + action.step);
        return true;
      case 'swallow':
        return false;
    }
  }

  public dispatch(intent: SelectIntent): void {
    if (!this.entered) return;
    this.options.audio.resume();
    if (intent.type === 'gesture') return;
    if (this.launch !== undefined) return;
    const atMs = this.now();
    switch (intent.type) {
      case 'browse':
        // A one-bar move is a step (a wheel notch, a swipe across a row): it slides even a list of one bar.
        if (intent.command.type === 'move' && Math.abs(intent.command.delta) === 1) {
          this.stepCursor(intent.command.delta > 0 ? 1 : -1, atMs);
        } else {
          this.applyBrowse(intent.command, atMs);
        }
        return;
      case 'activate':
        this.activate(atMs);
        return;
      case 'start':
        this.start(intent.autoPlay === true, atMs);
        return;
      case 'practice': {
        const entry = this.focused();
        if (entry?.kind === 'chart') this.options.on.practice?.(entry.chart);
        return;
      }
      case 'replay':
        this.replay(intent.slot, atMs);
        return;
      case 'replay-slot':
        this.stepReplayPick(intent.step);
        return;
      case 'play-option':
        this.stepPlayOption(intent.key, intent.step, intent.offered);
        return;
      case 'set-play-option':
        const value =
          intent.key === 'hiSpeed' && this.playOptions.floatingHiSpeed && typeof intent.value === 'number'
            ? clampFloatingHiSpeed(intent.value)
            : resolvePlayOptionValue(intent.key, intent.value);
        // One the screen does not offer here is ignored, as any value outside an option's choices.
        if (intent.key === 'sort' && isScoreboardSort(value) && !this.sortChoices().includes(value)) return;
        this.setPlayOption(intent.key, value);
        return;
      case 'panel':
        this.togglePanel(intent.panel ?? this.panel, atMs);
        return;
      case 'search':
        this.options.on.search?.();
        return;
      case 'readtext':
        this.toggleReadText();
        return;
      case 'readtext-tab':
        this.selectReadText(intent.index);
        return;
      case 'skin-text':
        this.showReadText({ files: [intent.file], selected: 0 }, 'optionChange');
        return;
      case 'course-maker':
        this.runCourseMaker(intent.action);
        return;
      case 'scroll-to': {
        const { length } = browseEntries(this.browseLibrary, this.browse);
        const index = Math.floor(length * intent.ratio);
        if (index >= 0 && index < length) this.applyBrowse({ type: 'jump', index }, atMs, false);
        return;
      }
      case 'skin-config':
      case 'key-config':
      case 'replay-auto-save':
      case 'set-volume':
      case 'judge-ruleset':
        if (runSettingIntent(intent, this.options)) this.playCue('optionChange');
        return;
      case 'exit':
        this.options.on.exit?.();
        return;
    }
  }

  /** Asks the host for the next part of the folder shown when the cursor nears its end (`on.more`). */
  private reportMore(entries: readonly LibraryEntry[]): void {
    const id = browseWantsMore(this.browseLibrary, this.browse);
    const cursor = browseCursor(this.browse);
    // Away from such a folder the report is forgotten: opening one again asks again for a part that could not be read.
    if (id === undefined) this.reportedMore = undefined;
    const reported = this.reportedMore;
    if (id === undefined || (reported?.id === id && reported.entries === entries && reported.cursor === cursor)) return;
    this.reportedMore = { id, entries, cursor };
    this.options.on.more?.(id);
  }

  /** Asks the host for the order of the folder shown, once each time it is opened or put in a Scoreboard sort. */
  private reportSort(): void {
    const { sort } = this.browse.list;
    const folder = browseFolder(this.browse);
    const sorted =
      isScoreboardSort(sort) &&
      folder !== undefined &&
      folder.ordered !== true &&
      folder.charts.length > 0 &&
      folder.charts.length <= SCOREBOARD_SORT_LIMIT;
    if (!sorted) {
      this.reportedSort = undefined;
      return;
    }
    const key = libraryFolderKey(this.browse.path);
    if (this.reportedSort === `${sort}:${key}`) return;
    this.reportedSort = `${sort}:${key}`;
    this.options.scoreboardSorts?.wanted({ sort, folder: key, charts: folder.charts });
  }

  /** Tells the host which charts are around the cursor when it or the list changed (`on.around`). */
  private reportAround(entries: readonly LibraryEntry[]): void {
    if (this.options.on.around === undefined) return;
    const cursor = browseCursor(this.browse);
    if (this.reportedAround?.entries === entries && this.reportedAround.cursor === cursor) return;
    this.reportedAround = { entries, cursor };
    this.options.on.around(chartsAround(entries, cursor, AROUND_ROWS), this.browse.path);
  }

  public frame(nowMs: number): SelectFrame {
    const analyzer = this.options.audio.analyzer;
    if (this.entered) {
      this.nowMs = Math.max(this.nowMs, nowMs);
      this.settleLaunch();
      this.settleHeldKey();
      this.refreshPreview();
    }
    // Before the list is derived: an order the host has already is in force from the first frame.
    if (this.entered) this.reportSort();
    const events = this.events;
    this.events = [];
    const entries = browseEntries(this.browseLibrary, this.browse);
    const searchError = this.searchError();
    const focused = entries[browseCursor(this.browse)];
    if (this.entered && focused !== this.reportedFocus) {
      this.reportedFocus = focused;
      this.options.on.focus?.(focused);
    }
    if (this.entered) {
      this.reportMore(entries);
      this.reportAround(entries);
    }
    const replaySlots = this.replaySlotsOf(focused);
    return {
      clock: { nowMs, enteredAtMs: this.enteredAtMs },
      library: this.library,
      browse: this.browse,
      hiddenOfflineCount: browseHiddenOfflineCount(this.browseLibrary, this.browse),
      entries,
      cursor: browseCursor(this.browse),
      revision: this.revision,
      events,
      playOptions: this.playOptions,
      sortChoices: this.sortChoices(),
      ...(this.panel !== undefined ? { panel: this.panel } : {}),
      records: this.records,
      playerName: this.options.playerName?.(),
      searchEditing: this.searchEditing,
      ...(searchError !== undefined ? { searchError } : {}),
      ...(this.launch !== undefined ? { startedAtMs: this.launch.atMs } : {}),
      ...(this.readText !== undefined ? { readText: this.readText } : {}),
      ...(this.options.courseMaker !== undefined
        ? { courseMaker: this.courseMakerState(this.options.courseMaker) }
        : {}),
      ...(replaySlots !== undefined ? { replaySlots } : {}),
      ...readSelectSettings(this.options),
      // Analysed only when a view reads it (an audio-reactive skin with its effects on).
      get audio() {
        return analyzer.sample(nowMs);
      },
    };
  }

  // Browsing

  /** Something the frame shows changed. */
  private changed(): void {
    this.revision += 1;
  }

  private applyBrowse(command: BrowseCommand, atMs: number, cursorCue = true): BrowseEvent {
    const { state, event } = reduceBrowse(this.browseLibrary, this.browse, command);
    if (event.kind === 'at-root') {
      if (this.options.on.exitMenu !== undefined) {
        this.options.on.exitMenu();
      } else if (this.policy.atRoot === 'exit') {
        this.playCue('cancel');
        this.options.on.exit?.();
      }
      return event;
    }
    if (event.kind === 'none' && state === this.browse) return event;
    const categories = this.policy.layout === 'categories';
    if (categories && event.kind === 'folder-closed') this.keyPositions.leave(this.browseLibrary, this.browse);
    const searched = state.searchText !== this.browse.searchText;
    this.browse = state;
    if (searched || event.kind === 'folder-opened' || event.kind === 'folder-closed')
      this.applyFolderSort(true, event.kind === 'folder-opened');
    if (categories && event.kind === 'folder-opened')
      this.browse = this.keyPositions.enter(this.browseLibrary, this.browse);
    if (searched && this.policy.layout === 'categories') this.options.on.searched?.(state.searchText);
    this.changed();
    if (event.kind === 'none') return event;
    if (event.kind === 'favorite') this.favoritesChanged();
    this.events.push({ kind: 'browse', event, atMs });
    if (event.kind === 'cursor' || event.kind === 'folder-opened' || event.kind === 'folder-closed') {
      // The README shown belongs to the bar left; it closes without a cue, as the cursor cue plays.
      this.readText = undefined;
      this.readTextLookup += 1;
      // On LR2 the cursor cue plays with every slide of the list, a folder opened or closed included; beatoraja plays
      // the folder's cue alone.
      if (event.kind === 'cursor' ? cursorCue : this.policy.folderCursorCue) this.playCue('cursor');
    }
    const slot = browseSystemSound(command, event);
    if (slot !== undefined && slot !== 'cursor') this.playCue(slot);
    return event;
  }

  /**
   * The favourites changed: the host keeps them, and the built-in screen lists its Favorites category again, the
   * cursor kept on its bar.
   */
  private favoritesChanged(): void {
    this.options.on.favorites?.(this.browse.favorites);
    if (this.policy.layout !== 'categories') return;
    const place = captureBrowse(this.browseLibrary, this.browse);
    this.browseLibrary = this.createBrowseLibrary();
    this.browse = restoreSelectBrowse(this.browseLibrary, place, this.browse, this.policy).state;
  }

  /**
   * Moves the cursor one bar, wrapping past either end, as the arrow keys and a wheel notch do. On a list of one bar the
   * cursor stays but the list still slides and cues, as LR2's rail scrolls.
   */
  private stepCursor(direction: 1 | -1, atMs: number): void {
    const count = browseEntries(this.browseLibrary, this.browse).length;
    if (count === 0) return;
    if (count > 1) {
      this.applyBrowse({ type: 'move', delta: direction }, atMs);
      return;
    }
    const cursor = browseCursor(this.browse);
    this.events.push({ kind: 'browse', event: { kind: 'cursor', from: cursor, to: cursor, delta: direction }, atMs });
    this.readText = undefined;
    this.playCue('cursor');
    this.changed();
  }

  /** Enter: opens the folder under the cursor, or starts its chart or course. */
  private activate(atMs: number): void {
    const entry = this.focused();
    if (entry === undefined) return;
    if (entry.kind === 'folder') this.applyBrowse({ type: 'open' }, atMs);
    else this.launchEntry(entry, false, atMs);
  }

  /** PLAY / AUTO: starts the chart or course under the cursor; a folder bar does nothing. */
  private start(autoPlay: boolean, atMs: number): void {
    const entry = this.focused();
    if (entry === undefined || entry.kind === 'folder') return;
    this.launchEntry(entry, autoPlay, atMs);
  }

  // Replay slots

  /**
   * The replay slots of `entry` and the one picked, when the host keeps replay slots and `entry` is a chart or a course.
   * The pick starts on the first slot holding a replay whenever the bar changes (beatoraja's `RESET_REPLAY`), and again
   * when the slot picked no longer holds one (the slots load after the screen shows, or a replay was removed).
   */
  private replaySlotsOf(entry: LibraryEntry | undefined): { exists: readonly boolean[]; selected: number } | undefined {
    const records = this.records;
    if (records.replaySlots === undefined || entry === undefined || entry.kind === 'folder') return undefined;
    const exists = records.replaySlots(entry);
    const pick = this.replayPick;
    if (pick === undefined || pick.entry !== entry || pick.slot < 0 || exists[pick.slot] !== true) {
      this.replayPick = { entry, slot: firstReplaySlot(exists) };
    }
    return { exists, selected: this.replayPick!.slot };
  }

  /** Picks the next or previous replay slot holding a replay of the bar under the cursor. Returns whether it could. */
  private stepReplayPick(step: 1 | -1): boolean {
    const entry = this.focused();
    const slots = this.replaySlotsOf(entry);
    if (slots === undefined || entry === undefined || entry.kind === 'folder') return false;
    const slot = stepReplaySlot(slots.exists, slots.selected, step);
    if (slot !== slots.selected) {
      this.replayPick = { entry, slot };
      this.changed();
    }
    return true;
  }

  /**
   * Replays the chart or course under the cursor from `slot`, or from the slot picked when none is named. The REPLAY key
   * plays the bar as PLAY does when no slot holds a replay, as beatoraja's does; a button naming an empty slot starts
   * nothing.
   */
  private replay(slot: number | undefined, atMs: number): void {
    const entry = this.focused();
    if (entry === undefined || entry.kind === 'folder') return;
    const slots = this.replaySlotsOf(entry);
    const target = slot ?? slots?.selected ?? -1;
    if (target >= 0 && slots?.exists[target] === true) {
      this.launchEntry(entry, false, atMs, target);
      return;
    }
    if (slot === undefined) this.launchEntry(entry, false, atMs);
  }

  /**
   * Escape, Backspace, ←: backs out of the folder shown, or at the root does what the policy says, unless `inFolder`
   * limits the key to a folder. Returns whether it did something.
   */
  private back(atMs: number, inFolder: boolean): boolean {
    if (inFolder && this.browse.path.length === 0) return false;
    const event = this.applyBrowse({ type: 'close' }, atMs);
    return (
      event.kind === 'folder-closed' ||
      (event.kind === 'at-root' && (this.options.on.exitMenu !== undefined || this.policy.atRoot === 'exit'))
    );
  }

  // Starting

  /**
   * Starts `entry`: a chart waits for the skin's launch outro, if any (input waits too); a course is handed on at once,
   * as it has no outro.
   */
  private launchEntry(entry: SelectStartEntry, autoPlay: boolean, atMs: number, replaySlot?: number): void {
    if (this.launch !== undefined) return;
    // Only a chart that starts a play has an outro: a difficulty table's chart to pick or not found goes to the host.
    const outroMs = entry.kind === 'chart' && canStartChart(entry.chart) ? (this.options.launchOutroMs?.() ?? 0) : 0;
    if (outroMs <= 0) {
      this.handOn(entry, autoPlay, replaySlot);
      return;
    }
    this.launch = { atMs, entry, autoPlay, ...(replaySlot !== undefined ? { replaySlot } : {}) };
    this.changed();
    this.options.on.launch?.(entry, { autoPlay, ...(replaySlot !== undefined ? { replaySlot } : {}) });
  }

  /** Hands a launch whose outro has played on to the host. */
  private settleLaunch(): void {
    const launch = this.launch;
    if (launch === undefined) return;
    if (this.nowMs - launch.atMs < (this.options.launchOutroMs?.() ?? 0)) return;
    this.launch = undefined;
    this.changed();
    this.handOn(launch.entry, launch.autoPlay, launch.replaySlot);
  }

  /**
   * Tells the host the entry started, then plays the start cue (`startSystemSound`): a course that cannot start plays
   * the cancel cue; one that starts a play plays the decide cue and the decide jingle. Neither has an owner, so they
   * play out while the screen leaves: the jingle rings on through the decide screen into the play.
   */
  private handOn(entry: SelectStartEntry, autoPlay: boolean, replaySlot?: number): void {
    const started =
      this.options.on.start(entry, { autoPlay, ...(replaySlot !== undefined ? { replaySlot } : {}) }) !== false;
    const cue = startSystemSound(entry);
    if (cue === 'cancel') {
      this.playCue('cancel');
      return;
    }
    if (!started) return;
    if (cue !== undefined) this.playCue(cue);
    // A chart's own decide sound (KaleidBeat's `#DECIDEFILE`) plays on the decide screen in place of this one.
    if (
      entry.kind === 'chart' &&
      replacesThemeSystemSound(resolveChartSystemSoundPaths(entry.chart.chart.bms), 'decide')
    )
      return;
    const jingle = this.sounds.decideBGM;
    if (jingle !== undefined) void this.options.audio.playJingle(jingle);
  }

  // Play options and panels

  /** Opens `panel` (closing the one open), or closes it when it is the one open; `undefined` changes nothing. */
  /** A held key's release (LR2's keys 4 and 6, and F3): what it does depends on how long it was held. */
  private releaseHeldKey(event: SessionKeyEvent): boolean {
    if (this.levelEditHeld && event.code === this.levelEditCode(event)) {
      this.levelEditHeld = false;
      return true;
    }
    const held = this.heldKey;
    if (held === undefined || held.code !== event.code) return false;
    this.heldKey = undefined;
    const heldMs = event.timeStamp - held.atMs;
    if (held.kind === 'auto') {
      if (heldMs >= REPLAY_HOLD_MS && (this.replaySlotsOf(this.focused())?.exists.some(Boolean) ?? false)) {
        this.replay(undefined, event.timeStamp);
      } else {
        this.start(true, event.timeStamp);
      }
    } else if (held.fired !== true) {
      this.back(event.timeStamp, false);
    }
    return true;
  }

  /** The F3 key that started the level edit, for its release (any key the operation takes). */
  private levelEditCode(event: SessionKeyEvent): string | undefined {
    const actions = this.options.actions ?? DEFAULT_CONTROL_ACTIONS[this.policy.keys];
    const buttons = event.buttons ?? controlButtonsOfKey(event, DEFAULT_CONTROL_BUTTONS);
    return actions.is('select.level-edit', { ...event, buttons }) ? event.code : undefined;
  }

  /** LR2's key 4 held for RANKING_HOLD_MS opens the focused chart's ranking, once. */
  private settleHeldKey(): void {
    const held = this.heldKey;
    if (held?.kind !== 'ranking' || held.fired === true || this.nowMs - held.atMs < RANKING_HOLD_MS) return;
    held.fired = true;
    const chart = this.focused();
    if (chart?.kind === 'chart') this.options.on.ranking?.(chart.chart);
  }

  /**
   * beatoraja's F10: the charts of the focused folder, or of the list shown when the cursor is on a chart, played in AUTO
   * one after the other by the host.
   */
  private autoplayFolder(): boolean {
    if (this.options.on.autoplayFolder === undefined) return false;
    const entry = this.focused();
    const charts =
      entry?.kind === 'folder'
        ? entry.folder.charts
        : browseEntries(this.browseLibrary, this.browse).flatMap((bar) => (bar.kind === 'chart' ? [bar.chart] : []));
    if (charts.length === 0) return true;
    this.options.on.autoplayFolder(charts);
    return true;
  }

  /**
   * beatoraja's 8: opens the root folder the focused chart is in, with the cursor on it, out of a search or a list the
   * chart was found in. Already there, nothing happens.
   */
  private openChartFolder(): void {
    const entry = this.focused();
    if (entry?.kind !== 'chart') return;
    const label = chartFolderLabel(entry.chart);
    const path = this.browse.path;
    if (path.length === 1 && path[0]?.label === label && this.browse.searchText === '') return;
    this.restore({
      ...captureBrowse(this.browseLibrary, this.browse),
      folderPath: [label],
      cursors: [0, 0],
      focusKey: libraryEntryKey(entry),
      searchText: '',
    });
    this.playCue('folderOpen');
  }

  /** Asks the host to step the focused chart's difficulty (↑ / ↓) or level (← / →). */
  private editLevel(arrow: string): boolean {
    const chart = this.focused();
    if (chart?.kind !== 'chart' || this.options.on.levelEdit === undefined) return true;
    const step = arrow === 'ArrowUp' || arrow === 'ArrowRight' ? 1 : -1;
    const part = arrow === 'ArrowUp' || arrow === 'ArrowDown' ? 'difficulty' : 'level';
    this.options.on.levelEdit(chart.chart, part, step);
    this.playCue('optionChange');
    return true;
  }

  /**
   * The panel key coming up: a panel it opened and held for {@link PANEL_HOLD_MS} or longer closes (it showed while
   * held, as LR2's does), and one tapped open stays open until the next press (That-Which-Must-Not-Be-Named PC's).
   */
  private releasePanelKey(event: SessionKeyEvent): boolean {
    const pressedAtMs = this.panelPressedAtMs;
    if (pressedAtMs === undefined || this.panel === undefined) return false;
    const actions = this.options.actions ?? DEFAULT_CONTROL_ACTIONS[this.policy.keys];
    const buttons = event.buttons ?? controlButtonsOfKey(event, DEFAULT_CONTROL_BUTTONS);
    const keyEvent = { ...event, buttons };
    const panelKey = (['select.option-panel', 'select.option-panel-2', 'select.option-panel-3'] as const).some((id) =>
      actions.is(id, keyEvent),
    );
    if (!panelKey) return false;
    this.panelPressedAtMs = undefined;
    if (event.timeStamp - pressedAtMs >= PANEL_HOLD_MS) this.togglePanel(this.panel, event.timeStamp);
    return true;
  }

  /** Moves the cursor to the next chart of the focused chart's track (`select-difficulty.ts`); whether there was one. */
  private switchDifficulty(atMs: number): boolean {
    const index = nextDifficultyIndex(browseEntries(this.browseLibrary, this.browse), browseCursor(this.browse));
    if (index === undefined) return false;
    this.applyBrowse({ type: 'jump', index }, atMs);
    return true;
  }

  /** Steps the sort or the key mode filter, in the play options or the browse position as the policy keeps them. */
  private stepList(option: 'sort' | 'keysFilter'): void {
    if (this.policy.listOptions === 'play-options') {
      this.stepPlayOption(option, 1);
      return;
    }
    const options = steppedListOption(this.policy, this.browse.list, option);
    this.applyBrowse({ type: 'list', options }, this.now());
  }

  private togglePanel(panel: number | undefined, atMs: number): void {
    if (panel === undefined || panel < 1 || panel > 9) return;
    const previous = this.panel;
    if (previous !== undefined) this.events.push({ kind: 'panel', panel: previous, open: false, atMs });
    if (previous === panel) {
      this.panel = undefined;
      this.playCue('optionClose');
    } else {
      this.panel = panel;
      this.events.push({ kind: 'panel', panel, open: true, atMs });
      // Swapping to another panel plays the open cue only: the other's close is implied.
      this.playCue('optionOpen');
    }
    this.changed();
  }

  /** Steps a play option from an option panel's key, in the family's own choices where it has them. */
  private stepPanelOption(key: keyof PlayOptions, step: 1 | -1): void {
    const chart = focusedChart(this.browseLibrary, this.browse);
    const changed = this.policy.stepPanelOption?.(key, this.playOptions, step, chart);
    if (changed === undefined) return this.stepPlayOption(key, step);
    for (const name of Object.keys(changed) as (keyof PlayOptions)[]) this.setPlayOption(name, changed[name]);
  }

  /** Steps a play option through its choices (only those the host offers, when `offered`), or the hi-speed by its step. */
  private stepPlayOption(key: keyof PlayOptions, step: number, offered = false): void {
    if (key === 'sort') return this.setPlayOption('sort', nextChoice(this.sortChoices(), this.playOptions.sort, step));
    if (key === 'keysFilter' && this.policy.layout === 'categories') {
      const filter = this.keyPositions.nextFilter(this.browseLibrary, this.playOptions.keysFilter, step);
      this.setPlayOption('keysFilter', filter);
      return;
    }
    const choices = offered ? this.options.playOptionChoices?.() : undefined;
    this.setPlayOption(key, steppedPlayOption(this.playOptions, key, step, choices));
  }

  /** The player's change of a play option: reported to the host, with the option-change cue. */
  private setPlayOption<K extends keyof PlayOptions>(key: K, value: PlayOptions[K] | undefined): void {
    if (value === undefined || this.playOptions[key] === value) return;
    this.playOptions = { ...this.playOptions, [key]: value };
    if (this.playOptions.classicHiSpeed) {
      this.playOptions.hiSpeed = snapClassicHiSpeed(this.playOptions.hiSpeed)!;
      this.playOptions.hsFix = 'OFF';
    }
    if (isListPlayOption(key)) this.syncListOptions(false);
    this.options.on.playOptions?.({ ...this.playOptions });
    this.playCue('optionChange');
    this.changed();
  }

  /** Apply list options while keeping the focused entry or its nearest surviving row. */
  private syncListOptions(notify = true): void {
    if (this.policy.listOptions !== 'play-options') return;
    const previous = this.browse.list;
    const keys = this.playOptions.keysFilter;
    if (this.policy.layout === 'categories' && previous.keysFilter === keys && previous.sort !== this.playOptions.sort)
      this.keyPositions.rememberSort(this.browse, this.playOptions.sort, this.browseLibrary);
    if (this.policy.layout === 'categories' && previous.keysFilter !== keys && !this.browse.searchText) {
      const saved = this.keyPositions.switchTo(keys, this.browseLibrary, this.browse);
      if (saved) {
        this.restorePosition(saved, notify);
        return;
      }
    }
    this.updateList();
  }

  private restorePosition(saved: BrowseSnapshot, notify: boolean): void {
    const sort = saved.list?.sort;
    const restoreSort =
      sort !== undefined &&
      this.browse.list.sort === this.playOptions.sort &&
      sort !== this.browse.list.sort &&
      this.sortChoices().includes(sort);
    if (restoreSort) this.playOptions = { ...this.playOptions, sort };
    const base = { ...this.browse, list: listOptionsOf(this.playOptions) };
    this.browse = restoreSelectBrowse(this.browseLibrary, saved, base, this.policy).state;
    if (restoreSort && notify) this.options.on.playOptions?.({ ...this.playOptions });
  }

  private updateList(): void {
    const list = listOptionsOf(this.playOptions);
    if (sameBrowseListOptions(list, this.browse.list)) return;
    const { state, event } = reduceBrowse(this.browseLibrary, this.browse, { type: 'list', options: list });
    this.browse = state;
    if (event.kind !== 'none') this.events.push({ kind: 'browse', event, atMs: this.now() });
  }

  // The course maker

  private courseMakerState(maker: SelectCourseMaker): SelectCourseMakerState {
    const draft = maker.draft;
    const randomMixSettings = maker.randomMixSettings;
    return {
      ...(draft !== undefined ? { draft } : {}),
      defaultConnection: maker.defaultConnection,
      ...(randomMixSettings !== undefined ? { randomMixSettings } : {}),
    };
  }

  /**
   * Runs a course-maker action: finishing or cancelling the course being made, stepping the default connection and a
   * RANDOM MIX setting run
   * on the course maker; deleting a course, flagging it for IR, or stepping one of its connections, only on a course of
   * the player's own under the cursor; naming the course being made (or the player's course under the cursor) is the host's.
   */
  private runCourseMaker(action: SelectCourseMakerAction): void {
    const maker = this.options.courseMaker;
    const entry = this.focused();
    const course = entry?.kind === 'course' ? entry.course : undefined;
    const own = course?.editable === true && maker?.owns(course.definition) === true ? course : undefined;
    switch (action.kind) {
      case 'name':
        if (maker?.draft !== undefined || course?.editable === true) this.options.on.courseMaker?.('name', course);
        return;
      case 'delete':
        // LR2 asks before it deletes: the host confirms.
        if (own !== undefined) this.options.on.courseMaker?.('delete', own);
        return;
      case 'ir':
        // LR2's button 253 turns the flag on and plays `option_change`; on a flagged course it does nothing (OpenLR2
        // L11141-L11153).
        if (own === undefined || maker?.releaseCourse(own.definition) === undefined) return;
        this.playCue('optionChange');
        break;
      case 'finish':
        maker?.finish();
        break;
      case 'cancel':
        maker?.cancel();
        break;
      case 'default-connection':
        maker?.stepDefaultConnection(action.step);
        break;
      case 'random-mix':
        // LR2's buttons 260-266 play `option_change` as they step (OpenLR2 L11155-L11222).
        if (maker?.stepRandomMixSetting === undefined) return;
        maker.stepRandomMixSetting(action.setting, action.step);
        this.playCue('optionChange');
        break;
      case 'connection':
        if (own !== undefined) maker?.stepConnection(own.definition, action.slot, action.step);
        break;
    }
    this.changed();
  }

  // The README dialog

  /** Shows the text file of the chart under the cursor, or closes the one shown. */
  private toggleReadText(): void {
    if (this.readText !== undefined) {
      this.closeReadText(true);
      return;
    }
    const chart = focusedChart(this.browseLibrary, this.browse);
    if (chart === undefined) return;
    if (this.options.on.readtext !== undefined) {
      this.options.on.readtext(chart);
      return;
    }
    const lookup = ++this.readTextLookup;
    const library = this.library;
    void findReadtextsForChart(library, chart).then((files) => {
      if (lookup !== this.readTextLookup || this.disposed) return;
      if (files.length === 0) {
        // No text file: a short cue says the click registered.
        this.playCue('optionChange');
        return;
      }
      // The likeliest README comes first.
      this.showReadText({ chart, files, selected: 0 }, 'optionOpen');
    });
  }

  private showReadText(readText: SelectReadText, cue: SystemSoundSlot): void {
    this.readTextLookup += 1;
    this.readText = readText;
    this.playCue(cue);
    this.changed();
  }

  /** Shows the README dialog's text file at `index`, wrapping around either end. */
  private selectReadText(index: number): void {
    const readText = this.readText;
    if (readText === undefined || readText.files.length < 2 || !Number.isInteger(index)) return;
    const count = readText.files.length;
    const selected = ((index % count) + count) % count;
    if (selected === readText.selected) return;
    this.readText = { ...readText, selected };
    this.playCue('optionChange');
    this.changed();
  }

  private closeReadText(cue: boolean): void {
    this.readTextLookup += 1;
    if (this.readText === undefined) return;
    this.readText = undefined;
    if (cue) this.playCue('optionClose');
    this.changed();
  }

  // Sound

  /** Plays a cue of the theme's sounds, without an owner: it plays out when the screen leaves. */
  private playCue(slot: SystemSoundSlot): void {
    const sound = this.sounds[slot];
    if (sound !== undefined) void this.options.audio.playCue(sound);
  }

  /** Starts the theme's select BGM, as the session's own, or stops the one playing when the theme has none. */
  private playBGM(): void {
    const bgm = this.sounds.selectBGM;
    if (bgm === undefined) {
      this.options.audio.stopBGM(this);
      return;
    }
    void this.options.audio.playBGM(bgm, { owner: this, volume: SELECT_BGM_VOLUME });
  }

  /** Points the chart preview at the chart under the cursor, when that changed since it was last pointed. */
  private refreshPreview(): void {
    const chart = focusedChart(this.browseLibrary, this.browse);
    const source = chart === undefined ? undefined : resolveChartSource(this.library, chart);
    const key = chart === undefined || source === undefined ? undefined : `${source.id}\n${chart.id}`;
    if (key === this.previewKey) return;
    this.previewKey = key;
    if (chart === undefined || source === undefined) this.options.audio.preview.focus(undefined);
    else this.options.audio.preview.focus({ chart: chart, source }, this);
  }
}
