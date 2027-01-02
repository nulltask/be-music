import { browseBPM, browseLevel, browseNotes } from './metadata.ts';
import { beatorajaClearType } from '@be-music/player-engine/course';
import { resolveDXRankLabel, type ClearLamp, type DXRankLabel } from '@be-music/player-engine/ruleset';
import type {
  Library,
  LibraryChart,
  LibraryCourse,
  LibraryEntry,
  LibraryFolder,
  LibrarySearchSections,
} from '../library/entries.ts';
import { courseMark } from '../library/course-mark.ts';
import { canStartChart, libraryEntryKey } from '../library/entries.ts';
import { libraryRootFolders } from '../library/folders.ts';
import { entryMatchesListFilters } from './filter.ts';
import {
  DEFAULT_BROWSE_LIST_OPTIONS,
  isScoreboardSort,
  sameBrowseListOptions,
  type BrowseListOptions,
} from './list-options.ts';
import {
  filterEntriesByChartQuery,
  libraryChartFilterRecord,
  matchesSearchQuery,
  textSearchMatcher,
  normalizeSearchQuery,
  parseBrowseSearch,
} from './search.ts';
import { sortEntriesByKeys, sortLibraryEntries } from './sort.ts';

/**
 * The player's favourite charts, by chart id, in the two lists beatoraja keeps: `music` (beatoraja's song favourites,
 * meant for every chart of a piece of music) and `charts` (one chart). The library has no music grouping yet, so both
 * are keyed by the chart the player marked.
 */
export interface BrowseFavorites {
  readonly courses?: readonly string[];
  readonly music: readonly string[];
  readonly charts: readonly string[];
}

export interface FolderFilter {
  readonly text: string;
  readonly source: string;
  readonly playableOnly: boolean;
  readonly lamp?: ClearLamp;
  readonly djLevel?: DXRankLabel | undefined;
  readonly minLevel?: number;
  readonly maxLevel?: number;
  readonly minBPM?: number;
  readonly maxBPM?: number;
  readonly minNotes?: number;
  readonly maxNotes?: number;
}

/**
 * Where the player is in the library and how the list is shaped: the folders open, the cursor at each depth, the
 * search and the list options, and the favourites. Immutable: every {@link reduceBrowse} returns a new state and keeps
 * the parts that did not change, so a list derived from them ({@link browseEntries}) is reused.
 */
export interface BrowseState {
  /** A local filter never forms part of a Registry search. */
  readonly folderFilter?: FolderFilter | undefined;
  /** Visible keys before a catalog refresh. Only applies to this open folder until the next list change. */
  readonly retainedOrder?: readonly string[] | undefined;
  /** The open folders, root first; empty at the root. */
  readonly path: readonly LibraryFolder[];
  /**
   * The cursor at each depth, `path.length + 1` long: `cursors[0]` is the root list's, the last one the cursor in the
   * list shown. A parent's cursor is the folder bar it was opened from, so backing out lands on it again.
   */
  readonly cursors: readonly number[];
  /** The search as typed (shown back as typed); the list filters by its {@link normalizeSearchQuery} form. */
  readonly searchText: string;
  readonly list: BrowseListOptions;
  readonly favorites: BrowseFavorites;
}

const ROOT_PATH: readonly LibraryFolder[] = [];
const ROOT_CURSORS: readonly number[] = [0];
const NO_FAVORITES: BrowseFavorites = { music: [], charts: [] };

/** A browse state at the top of the root list, with the given search, list options and favourites. */
export function createBrowseState(
  init: {
    searchText?: string;
    list?: Partial<BrowseListOptions>;
    favorites?: Partial<BrowseFavorites>;
  } = {},
): BrowseState {
  return {
    path: ROOT_PATH,
    cursors: ROOT_CURSORS,
    searchText: init.searchText ?? '',
    list: init.list === undefined ? DEFAULT_BROWSE_LIST_OPTIONS : { ...DEFAULT_BROWSE_LIST_OPTIONS, ...init.list },
    favorites:
      init.favorites === undefined
        ? NO_FAVORITES
        : {
            ...(init.favorites.courses ? { courses: [...init.favorites.courses] } : {}),
            music: [...(init.favorites.music ?? [])],
            charts: [...(init.favorites.charts ?? [])],
          },
  };
}

/** The cursor in the list shown. */
export function browseCursor(state: BrowseState): number {
  return state.cursors[state.cursors.length - 1] ?? 0;
}

/** The folder whose bars are shown, or `undefined` at the root. */
export function browseFolder(state: BrowseState): LibraryFolder | undefined {
  return state.path[state.path.length - 1];
}

interface EntriesMemo {
  hiddenOfflineCount: number;
  charts: Library['charts'];
  courseFolders: Library['courseFolders'];
  rootFolders: Library['rootFolders'];
  chartFilterRecord: Library['chartFilterRecord'];
  searchSections: Library['searchSections'];
  folderFilter: BrowseState['folderFilter'];
  retainedOrder: BrowseState['retainedOrder'];
  folderOrder: Library['folderOrder'];
  query: string;
  list: BrowseListOptions;
  entries: readonly LibraryEntry[];
}

/** The last list derived per open path (the root's is shared by every state at the root). */
const ENTRIES_MEMO = new WeakMap<readonly LibraryFolder[], EntriesMemo>();

/**
 * The bars of the list shown, as {@link listEntriesAt} derives them for the state's path, search and list options. Kept
 * per path while the library, the search and the list options stay the same, so a select screen can read it every frame.
 */
export function browseEntries(library: Library, state: BrowseState): readonly LibraryEntry[] {
  return browseListing(library, state).entries;
}

/** Charts excluded only by Playable only because their files require a connection. */
export function browseHiddenOfflineCount(library: Library, state: BrowseState): number {
  return state.folderFilter?.playableOnly ? browseListing(library, state).hiddenOfflineCount : 0;
}

function browseListing(library: Library, state: BrowseState): EntriesMemo {
  const query = normalizeSearchQuery(state.searchText);
  const memo = ENTRIES_MEMO.get(state.path);
  if (
    memo !== undefined &&
    memo.charts === library.charts &&
    memo.courseFolders === library.courseFolders &&
    memo.rootFolders === library.rootFolders &&
    memo.chartFilterRecord === library.chartFilterRecord &&
    memo.searchSections === library.searchSections &&
    memo.folderOrder === library.folderOrder &&
    memo.folderFilter === state.folderFilter &&
    memo.retainedOrder === state.retainedOrder &&
    memo.query === query &&
    (memo.list === state.list || sameBrowseListOptions(memo.list, state.list))
  ) {
    return memo;
  }
  const listed = listEntriesAt(library, state.path, query, state.list);
  const filtered =
    !query && state.folderFilter ? filterFolder(listed, state.folderFilter, library.chartFilterRecord) : undefined;
  const fresh = filtered?.entries ?? listed;
  const entries = state.retainedOrder && !query ? retainOrder(fresh, state.retainedOrder) : fresh;
  const result = {
    hiddenOfflineCount: filtered?.hiddenOfflineCount ?? 0,
    charts: library.charts,
    courseFolders: library.courseFolders,
    rootFolders: library.rootFolders,
    chartFilterRecord: library.chartFilterRecord,
    searchSections: library.searchSections,
    folderFilter: state.folderFilter,
    retainedOrder: state.retainedOrder,
    folderOrder: library.folderOrder,
    query,
    list: state.list,
    entries,
  };
  ENTRIES_MEMO.set(state.path, result);
  return result;
}

function filterFolder(
  entries: readonly LibraryEntry[],
  filter: FolderFilter,
  recordOf: Library['chartFilterRecord'],
): Pick<EntriesMemo, 'entries' | 'hiddenOfflineCount'> {
  const text = filter.text.trim().toLowerCase();
  const source = filter.source.trim().toLowerCase();
  const within = (value: number | undefined, min?: number, max?: number) =>
    (min === undefined && max === undefined) ||
    (value !== undefined &&
      Number.isFinite(value) &&
      (min === undefined || value >= min) &&
      (max === undefined || value <= max));
  let hiddenOfflineCount = 0;
  const visible = entries.filter((entry) => {
    if (entry.kind !== 'chart') return entry.kind === 'folder' && entry.folder.kind === 'loading';
    const { chart } = entry;
    if (filter.lamp || filter.djLevel) {
      const score = recordOf?.(chart).score;
      if (!score || (filter.lamp && score.clear !== beatorajaClearType(filter.lamp))) return false;
      if (filter.djLevel) {
        const notes = chart.catalogStats?.noteCount ?? score.notes ?? chart.totalNotes;
        if (score.exscore === undefined || notes <= 0 || resolveDXRankLabel(score.exscore, notes) !== filter.djLevel)
          return false;
      }
    }
    const matches =
      within(browseLevel(chart), filter.minLevel, filter.maxLevel) &&
      within(browseBPM(chart), filter.minBPM, filter.maxBPM) &&
      within(browseNotes(chart), filter.minNotes, filter.maxNotes) &&
      (!source ||
        chart.sourceLabel.toLowerCase().includes(source) ||
        chart.directoryLabel.toLowerCase().includes(source)) &&
      (!text || matchesSearchQuery(entry, text));
    if (!matches) return false;
    if (!filter.playableOnly || canStartChart(chart)) return true;
    if (chart.availability === 'unavailable' && chart.unavailableReason === 'offline') hiddenOfflineCount++;
    return false;
  });
  return { entries: visible, hiddenOfflineCount };
}

function retainOrder(entries: readonly LibraryEntry[], keys: readonly string[]): readonly LibraryEntry[] {
  if (keys.length === entries.length && entries.every((entry, i) => libraryEntryKey(entry) === keys[i])) return entries;
  const pending = new Map<string, LibraryEntry>();
  for (const entry of entries) pending.set(libraryEntryKey(entry), entry);
  // Ambiguous keys must never collapse distinct rows.
  if (pending.size !== entries.length) return entries;
  const ordered: LibraryEntry[] = [];
  for (const key of keys) {
    const entry = pending.get(key);
    if (entry && !(entry.kind === 'folder' && entry.folder.disabled)) {
      ordered.push(entry);
      pending.delete(key);
    }
  }
  for (const entry of pending.values()) ordered.push(entry);
  return ordered;
}

/**
 * The bars listed with `path` open, for a search `query` ({@link normalizeSearchQuery}) and the list options:
 *
 * - At the root, the folder bars (chart folders, then course folders, or `library.rootFolders` in their own order);
 *   while searching, every chart of the library instead, so typing a title rewrites the list at once. With
 *   `library.searchWholeLibrary`, a search lists the whole library at every depth too.
 * - Inside a chart folder its charts, inside a course folder its courses, inside a folder of folders its folder bars.
 * - Then the filters ({@link entryMatchesListFilters}), the search at every depth, and the sort
 *   ({@link sortLibraryEntries}). A text search keeps the bars that match it ({@link textSearchMatcher}); a chart
 *   filter expression (`?…`, {@link parseBrowseSearch}) the charts it selects, read through
 *   `library.chartFilterRecord`, and with an `ORDER BY` of its own it keeps its order instead of the sort. An invalid
 *   expression filters nothing.
 * - Under a {@link ScoreboardSort}, the folder the host's order is for (`library.folderOrder`) lists its charts by its
 *   keys; any other keeps the library's order.
 * - A folder that keeps its own order ({@link LibraryFolder.ordered}) is not sorted, and one still being read
 *   ({@link LibraryFolder.loading}) lists its loading bar last. One with an {@link LibraryFolder.emptyLabel} and
 *   nothing to list shows it on a disabled bar.
 * - With `library.searchSections`, a text search lists the library's charts, then under a bar of kind `section` the
 *   charts outside the library played lately, newest first, then the Registry's results in its order, or a disabled bar
 *   saying its search runs, failed or found nothing ({@link searchSectionEntries}).
 */
export function listEntriesAt(
  library: Library,
  path: readonly LibraryFolder[],
  query: string,
  list: BrowseListOptions,
): readonly LibraryEntry[] {
  const search = parseBrowseSearch(query);
  const searching = search.kind === 'text' || search.kind === 'filter';
  const top = searching && library.searchWholeLibrary ? undefined : path[path.length - 1];
  const sections = search.kind === 'text' && top === undefined ? library.searchSections : undefined;
  const base: LibraryEntry[] = top
    ? top.folders !== undefined
      ? top.folders.map((folder): LibraryEntry => ({ kind: 'folder', folder }))
      : top.courses !== undefined
        ? top.courses.map((course): LibraryEntry => ({ kind: 'course', course }))
        : top.charts.map((chart): LibraryEntry => chartEntryOf(top, chart))
    : searching
      ? library.charts.flatMap((chart): LibraryEntry[] =>
          sections?.outside.has(chart.id) === true ? [] : [{ kind: 'chart', chart }],
        )
      : libraryRootFolders(library).map((folder): LibraryEntry => ({ kind: 'folder', folder }));
  let entries = base;
  if (list.keysFilter !== 'ALL' || list.difficultyFilter !== 'ALL') {
    entries = entries.filter((entry) => entryMatchesListFilters(entry, list));
  }
  let matchesText: ((entry: LibraryEntry) => boolean) | undefined;
  if (search.kind === 'text') {
    // One way of matching for the library and the sections after it.
    const outside = [...(sections?.external ?? []), ...(sections?.recent ?? [])]
      .map((chart): LibraryEntry => ({ kind: 'chart', chart }))
      .filter((entry) => entryMatchesListFilters(entry, list));
    matchesText = textSearchMatcher(search.query, entries, outside);
    entries = entries.filter(matchesText);
  } else if (search.kind === 'filter') {
    entries = filterEntriesByChartQuery(entries, search.query, library.chartFilterRecord ?? libraryChartFilterRecord);
    if (search.query.orderBy.length > 0) return entries;
  }
  // The categories keep their own order, and so does a folder read in parts.
  const fixed = top === undefined ? !searching && library.rootFolders !== undefined : top.ordered === true;
  const order =
    top !== undefined &&
    library.folderOrder?.sort === list.sort &&
    library.folderOrder.folder === libraryFolderKey(path)
      ? library.folderOrder
      : undefined;
  const sorted =
    list.sort === 'OFF' || fixed
      ? entries
      : order !== undefined
        ? sortEntriesByKeys(entries, order.keys)
        : sortLibraryEntries(entries, list.sort);
  if (sections !== undefined && matchesText !== undefined) {
    return [...sorted, ...searchSectionEntries(sections, sorted, query, matchesText, list)];
  }
  const shown = !query && !fixed && !isScoreboardSort(list.sort) ? prioritizeOfflineCharts(path, sorted) : sorted;
  if (top?.loading !== undefined) return [...shown, loadingEntryOf(top, top.loading.label)];
  if (top?.emptyLabel !== undefined && shown.length === 0 && !searching) return [sectionBar(top.emptyLabel, 'section')];
  return shown;
}

/** Keep the selected sort within each group. History, tables and provider-defined lists keep their own order. */
function prioritizeOfflineCharts(
  path: readonly LibraryFolder[],
  entries: readonly LibraryEntry[],
): readonly LibraryEntry[] {
  const root = path[0]?.kind;
  if (root !== 'library' && root !== 'level' && root !== 'origins' && root !== 'favorites' && root !== 'records')
    return entries;
  if (
    path.some((folder) => folder.kind === 'difficulty-table') ||
    !entries.some(
      (entry) =>
        entry.kind === 'chart' &&
        entry.chart.availability === 'unavailable' &&
        entry.chart.unavailableReason === 'offline',
    )
  )
    return entries;
  const local: LibraryEntry[] = [];
  const rest: LibraryEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === 'chart' && entry.chart.availability === undefined) local.push(entry);
    else rest.push(entry);
  }
  return local.length ? local.concat(rest) : entries;
}

/** A key naming the folder `path` leads to, by the labels on the way: the same folder across rebuilds of the library. */
export function libraryFolderKey(path: readonly LibraryFolder[]): string {
  return path.map(({ label }) => label).join('\u0000');
}

/** A chart's bar in `folder`, with what the folder says of it. */
function chartEntryOf(folder: LibraryFolder, chart: LibraryChart): LibraryEntry {
  const note = folder.chartNotes?.get(chart.id);
  return note === undefined ? { kind: 'chart', chart } : { kind: 'chart', chart, note };
}

/**
 * The bar heading a part of the search results, or saying what the Registry's search came to: a loading bar while it
 * runs, a bar of kind `section` once it failed or found nothing.
 */
function sectionBar(label: string, kind: 'section' | 'loading'): LibraryEntry {
  return { kind: 'folder', folder: { label, kind, disabled: true, charts: [] } };
}

/**
 * The parts of a text search's results after the library's: the charts outside the library played lately that match,
 * then the Registry's results for the same query (the Registry matched them itself), each chart listed once. The
 * Registry's part is listed while its search runs, or failed, too, with a bar saying so.
 */
function searchSectionEntries(
  sections: LibrarySearchSections,
  library: readonly LibraryEntry[],
  query: string,
  matchesText: (entry: LibraryEntry) => boolean,
  list: BrowseListOptions,
): LibraryEntry[] {
  const seen = new Set(library.flatMap((entry) => (entry.kind === 'chart' ? [entry.chart.id] : [])));
  const take = (charts: readonly LibraryChart[], match: boolean): LibraryEntry[] =>
    charts.flatMap((chart): LibraryEntry[] => {
      if (seen.has(chart.id)) return [];
      const entry: LibraryEntry = { kind: 'chart', chart };
      if (!entryMatchesListFilters(entry, list) || (match && !matchesText(entry))) return [];
      seen.add(chart.id);
      return [entry];
    });
  const out: LibraryEntry[] = [];
  const external = take(sections.external ?? [], true);
  if (external.length)
    out.push(sectionBar(sections.labels.external ?? 'Other sources and tables', 'section'), ...external);
  const recent = take(sections.recent, true);
  if (recent.length > 0) out.push(sectionBar(sections.labels.recent, 'section'), ...recent);
  const registry = sections.registry;
  if (registry === undefined || normalizeSearchQuery(registry.query) !== query) return out;
  const found = take(registry.charts, false);
  out.push(sectionBar(sections.labels.registry, 'section'), ...found);
  if (registry.state === 'searching') out.push(sectionBar(sections.labels.registrySearching, 'loading'));
  else if (registry.state === 'failed') out.push(sectionBar(sections.labels.registryFailed, 'section'));
  else if (found.length === 0 && !registry.moreId) out.push(sectionBar(sections.labels.registryNone, 'section'));
  return out;
}

/** The loading bar of each folder, kept so that its key and the list around it stay the same while it is read. */
const LOADING_ENTRIES = new WeakMap<LibraryFolder, LibraryEntry>();

function loadingEntryOf(folder: LibraryFolder, label: string): LibraryEntry {
  let entry = LOADING_ENTRIES.get(folder);
  if (entry === undefined) {
    entry = { kind: 'folder', folder: { label, kind: 'loading', disabled: true, charts: [] } };
    LOADING_ENTRIES.set(folder, entry);
  }
  return entry;
}

/** How near the end of a folder read in parts the cursor asks for the next part: about a screen of bars. */
export const BROWSE_MORE_THRESHOLD = 10;

/**
 * The key of the next part to read ({@link LibraryFolder.moreId}) when the cursor is within `threshold` bars of the end
 * of the open folder's list, as an auto-pager reads on: also when the cursor wraps from the first bar to the last. Not
 * while that folder is being read. A folder read whole ({@link LibraryFolder.readWhole}) asks wherever the cursor is. A
 * whole-library search requests only its own pages.
 */
export function browseWantsMore(
  library: Library,
  state: BrowseState,
  threshold: number = BROWSE_MORE_THRESHOLD,
): string | undefined {
  // A sparse local match must not drain every remaining page.
  if (state.folderFilter) return undefined;
  const registry = library.searchSections?.registry;
  if (
    registry?.moreId &&
    registry.state === 'done' &&
    library.searchWholeLibrary &&
    normalizeSearchQuery(registry.query) === normalizeSearchQuery(state.searchText) &&
    parseBrowseSearch(normalizeSearchQuery(state.searchText)).kind === 'text'
  ) {
    return browseEntries(library, state).length - 1 - browseCursor(state) < threshold ? registry.moreId : undefined;
  }
  const folder = browseFolder(state);
  if (folder?.moreId === undefined || folder.loading !== undefined) return undefined;
  const search = parseBrowseSearch(normalizeSearchQuery(state.searchText)).kind;
  if (library.searchWholeLibrary && (search === 'text' || search === 'filter')) return undefined;
  if (folder.readWhole) return folder.moreId;
  const count = browseEntries(library, state).length;
  return count - 1 - browseCursor(state) < threshold ? folder.moreId : undefined;
}

/** The bar under the cursor, or `undefined` when the list is empty. */
export function focusedEntry(library: Library, state: BrowseState): LibraryEntry | undefined {
  return browseEntries(library, state)[browseCursor(state)];
}

/** The chart under the cursor; `undefined` on a folder or course bar, as beatoraja reads no chart there. */
export function focusedChart(library: Library, state: BrowseState): LibraryChart | undefined {
  const entry = focusedEntry(library, state);
  return entry?.kind === 'chart' ? entry.chart : undefined;
}

/** The course under the cursor, or `undefined` on any other bar. */
export function focusedCourse(library: Library, state: BrowseState): LibraryCourse | undefined {
  const entry = focusedEntry(library, state);
  return entry?.kind === 'course' ? entry.course : undefined;
}

/** Whether the player marked `chartId` as a favourite in `list`. */
export function isFavorite(state: BrowseState, chartId: string, list: keyof BrowseFavorites = 'charts'): boolean {
  return state.favorites[list]?.includes(chartId) ?? false;
}

/**
 * Maps a raw `(new - old)` cursor delta to the shortest visible step around a list of `count` bars, so a wrap-around
 * move (the first bar ↑ to the last) animates as one step back rather than a slide across the whole list. A move that
 * already fits in half the list keeps its direction, so on a list of two or three bars a step down always slides down.
 *
 * With 10 bars: +1 → +1, -1 → -1, +9 → -1, -9 → +1.
 */
export function wrappedCursorDelta(rawDelta: number, count: number): number {
  if (count <= 0) return 0;
  const half = count / 2;
  if (Math.abs(rawDelta) <= half) {
    return rawDelta;
  }
  return ((((rawDelta + half) % count) + count) % count) - half;
}

/** What the player asked of the list. */
export type BrowseCommand =
  /** Move the cursor `delta` bars, wrapping past either end (the bar list is a ring, as in LR2 and beatoraja). */
  | { type: 'move'; delta: number }
  /** Put the cursor on bar `index`, clamped to the list (Home / End, a click on a bar). */
  | { type: 'jump'; index: number }
  /**
   * Put the cursor on a random bar other than the focused one (beatoraja's random select). `value` is the random draw,
   * in [0, 1): the model draws no random number itself.
   */
  | { type: 'random'; value: number }
  /** Open the focused folder bar. */
  | { type: 'open' }
  /** Back out of the folder shown. */
  | { type: 'close' }
  /** Search for `text`; the cursor goes to the top when the query changes. */
  | { type: 'search'; text: string }
  | { type: 'folder-filter'; filter: FolderFilter | undefined }
  /** Change the list options; the cursor stays on the focused bar while it is still listed. */
  | { type: 'list'; options: Partial<BrowseListOptions> }
  /** Mark or unmark the focused chart as a favourite. */
  | { type: 'favorite'; list: keyof BrowseFavorites };

/** What a {@link BrowseCommand} did, for the screen's sounds and animations. */
export type BrowseEvent =
  /** Nothing changed. */
  | { kind: 'none' }
  /**
   * The cursor moved from bar `from` to bar `to`. `delta` is how far to animate, in bars: the step asked for on a move
   * (so a wrap still slides the way the key points), else the shortest step ({@link wrappedCursorDelta}).
   */
  | { kind: 'cursor'; from: number; to: number; delta: number }
  | { kind: 'folder-opened'; folder: LibraryFolder }
  | { kind: 'folder-closed'; folder: LibraryFolder }
  /** A close at the root: there is no folder to back out of, so the screen may leave instead. */
  | { kind: 'at-root' }
  /** The search or the list options changed the list. */
  | { kind: 'list-changed' }
  | { kind: 'favorite'; courseId: string; list: 'courses'; favorite: boolean }
  | { kind: 'favorite'; chartId: string; list: 'music' | 'charts'; favorite: boolean };

/** A {@link reduceBrowse} result: the new state and what happened. */
export interface BrowseTransition {
  readonly state: BrowseState;
  readonly event: BrowseEvent;
}

const UNCHANGED: BrowseEvent = { kind: 'none' };

/**
 * Applies one command to the browse state. Pure: the same library, state and command give the same result, and the
 * state given is never changed.
 */
export function reduceBrowse(library: Library, state: BrowseState, command: BrowseCommand): BrowseTransition {
  switch (command.type) {
    case 'move':
      return moveCursor(library, state, command.delta);
    case 'jump': {
      const count = browseEntries(library, state).length;
      if (count === 0) return { state, event: UNCHANGED };
      return setCursor(state, clampIndex(command.index, count), count);
    }
    case 'random': {
      const count = browseEntries(library, state).length;
      if (count <= 1) return { state, event: UNCHANGED };
      const current = browseCursor(state);
      let next = Math.min(count - 1, Math.max(0, Math.floor(command.value * count)));
      if (next === current) next = (next + 1) % count;
      return setCursor(state, next, count);
    }
    case 'open':
      return openFolder(library, state);
    case 'close':
      return closeFolder(library, state);
    case 'folder-filter': {
      const folder = browseFolder(state);
      if (!folder || folder.folders || folder.courses || state.searchText) return { state, event: UNCHANGED };
      const filter = command.filter;
      const folderFilter =
        filter &&
        (filter.text ||
          filter.source ||
          filter.playableOnly ||
          filter.lamp ||
          filter.djLevel ||
          filter.minLevel !== undefined ||
          filter.maxLevel !== undefined ||
          filter.minBPM !== undefined ||
          filter.maxBPM !== undefined ||
          filter.minNotes !== undefined ||
          filter.maxNotes !== undefined)
          ? filter
          : undefined;
      const next = { ...state, folderFilter };
      const previous = focusedChart(library, state);
      const entries = browseEntries(library, next);
      const index = previous
        ? entries.findIndex((entry) => entry.kind === 'chart' && entry.chart.id === previous.id)
        : -1;
      return { state: withCursor(next, index >= 0 ? index : 0), event: { kind: 'list-changed' } };
    }
    case 'search':
      return search(library, state, command.text);
    case 'list':
      return changeList(library, state, command.options);
    case 'favorite':
      return toggleFavorite(library, state, command.list);
  }
}

function withCursor(state: BrowseState, cursor: number): BrowseState {
  const cursors = [...state.cursors];
  cursors[cursors.length - 1] = cursor;
  return { ...state, cursors };
}

function moveCursor(library: Library, state: BrowseState, delta: number): BrowseTransition {
  const count = browseEntries(library, state).length;
  const from = browseCursor(state);
  if (count === 0 || !Number.isFinite(delta)) return { state, event: UNCHANGED };
  const steps = Math.trunc(delta);
  const to = (((from + steps) % count) + count) % count;
  if (to === from) return { state, event: UNCHANGED };
  return { state: withCursor(state, to), event: { kind: 'cursor', from, to, delta: steps } };
}

function setCursor(state: BrowseState, to: number, count: number): BrowseTransition {
  const from = browseCursor(state);
  if (to === from) return { state, event: UNCHANGED };
  return {
    state: withCursor(state, to),
    event: { kind: 'cursor', from, to, delta: wrappedCursorDelta(to - from, count) },
  };
}

function openFolder(library: Library, state: BrowseState): BrowseTransition {
  const entry = focusedEntry(library, state);
  if (entry?.kind !== 'folder' || entry.folder.disabled) return { state, event: UNCHANGED };
  return {
    state: {
      ...state,
      folderFilter: undefined,
      retainedOrder: undefined,
      path: [...state.path, entry.folder],
      cursors: [...state.cursors, 0],
    },
    event: { kind: 'folder-opened', folder: entry.folder },
  };
}

function closeFolder(library: Library, state: BrowseState): BrowseTransition {
  const folder = browseFolder(state);
  if (folder === undefined) return { state, event: { kind: 'at-root' } };
  const path = state.path.length === 1 ? ROOT_PATH : state.path.slice(0, -1);
  const parent: BrowseState = {
    ...state,
    folderFilter: undefined,
    retainedOrder: undefined,
    path,
    cursors: state.cursors.slice(0, -1),
  };
  // The parent list may have changed while the folder was open (a sort moved the folder bar, a search typed inside it
  // left only charts): land on the folder's bar wherever it is now, else keep the cursor on the list.
  const entries = browseEntries(library, parent);
  const key = libraryEntryKey({ kind: 'folder', folder });
  const opened = entries.findIndex((entry) => libraryEntryKey(entry) === key);
  const cursor = opened >= 0 ? opened : clampIndex(browseCursor(parent), entries.length);
  return {
    state: cursor === browseCursor(parent) ? parent : withCursor(parent, cursor),
    event: { kind: 'folder-closed', folder },
  };
}

function search(library: Library, state: BrowseState, text: string): BrowseTransition {
  if (text === state.searchText) return { state, event: UNCHANGED };
  const queryChanged = normalizeSearchQuery(text) !== normalizeSearchQuery(state.searchText);
  const next: BrowseState = { ...state, folderFilter: undefined, retainedOrder: undefined, searchText: text };
  if (!queryChanged) return { state: next, event: UNCHANGED };
  // The bar under the cursor may no longer be listed, and the one at its index is unrelated: start from the top, past a
  // heading of the search results.
  const top = Math.max(
    0,
    browseEntries(library, next).findIndex((entry) => entry.kind !== 'folder' || entry.folder.kind !== 'section'),
  );
  return { state: browseCursor(next) === top ? next : withCursor(next, top), event: { kind: 'list-changed' } };
}

function changeList(library: Library, state: BrowseState, options: Partial<BrowseListOptions>): BrowseTransition {
  const list: BrowseListOptions = { ...state.list, ...options };
  if (sameBrowseListOptions(list, state.list)) return { state, event: UNCHANGED };
  const focused = focusedEntry(library, state);
  const next: BrowseState = { ...state, retainedOrder: undefined, list };
  const entries = browseEntries(library, next);
  // Keep the player on the bar they were on when it is still listed; else on the same row, clamped to the new list.
  const key = focused === undefined ? undefined : libraryEntryKey(focused);
  const kept = key === undefined ? -1 : entries.findIndex((entry) => libraryEntryKey(entry) === key);
  const cursor = kept >= 0 ? kept : clampIndex(browseCursor(state), entries.length);
  return { state: cursor === browseCursor(next) ? next : withCursor(next, cursor), event: { kind: 'list-changed' } };
}

function toggleFavorite(library: Library, state: BrowseState, list: keyof BrowseFavorites): BrowseTransition {
  const course = focusedCourse(library, state);
  const key = list === 'courses' ? course && courseMark(course) : focusedChart(library, state)?.id;
  if (key === undefined) return { state, event: UNCHANGED };
  const ids = state.favorites[list] ?? [];
  const favorite = !ids.includes(key);
  const nextIds = favorite ? [...ids, key] : ids.filter((id) => id !== key);
  return {
    state: { ...state, favorites: { ...state.favorites, [list]: nextIds } },
    event:
      list === 'courses'
        ? { kind: 'favorite', courseId: course!.id, list, favorite }
        : { kind: 'favorite', chartId: key, list, favorite },
  };
}

/** `value` truncated and clamped to a list of `length` bars (0 for an empty list or a non-finite value). */
export function clampIndex(value: number, length: number): number {
  if (length <= 0 || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(length - 1, Math.trunc(value)));
}
