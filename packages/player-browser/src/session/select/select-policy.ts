import { resolveGenericBmsonKeyCount } from '@be-music/chart-model';
/**
 * What the select screen's browsing leaves to its session, per skin family. The browse model of
 * `@be-music/player-scene-model` (`reduceBrowse`, `browseEntries`, `restoreBrowse`) decides how the list is built and how the
 * cursor moves; where the families differ on what the screen does around it, the session asks its policy:
 *
 * - **Back out at the root.** LR2 does nothing when Escape is pressed with no folder open; beatoraja plays its cancel
 *   cue and leaves the screen.
 * - **A library with one chart folder.** The built-in and LR2 screens open it, as there is nothing else to pick;
 *   beatoraja shows the root.
 * - **The sort and the filters.** LR2 keeps them in the play options (its option panel), so a browse position restored
 *   after a play keeps the ones in force; beatoraja's MODE and SORT buttons are part of the browse position.
 * - **The keys.** LR2's key map, or beatoraja's (`select-keys.ts`).
 * - **The cursor cue on a folder.** LR2's list slides as a folder opens or closes, and its scratch cue plays with every
 *   slide, the folder's cue with it; beatoraja plays the folder's cue alone.
 * - **The tree.** The LR2 and beatoraja screens keep their own folders (`libraryRootFolders`); the built-in screen lists
 *   the library by category (`buildLibraryCategories`), searching the whole library from any folder. With nothing in
 *   the library yet, it opens on the Registry's offer, its Packages under the cursor.
 */

import {
  browseCursor,
  browseEntries,
  BUILT_IN_KEYS_FILTER_CYCLE,
  SUPPORTED_KEYS_FILTERS,
  nextChoice,
  focusedChart,
  type LibraryFolder,
  isScoreboardSort,
  libraryEntryKey,
  captureBrowse,
  createBrowseState,
  libraryRootFolders,
  restoreBrowse,
  type BrowseFavorites,
  type BrowseListOptions,
  type BrowseRestore,
  type BrowseSnapshot,
  type BrowseSort,
  type BrowseState,
  type KeysFilter,
  type Library,
  type LibraryChart,
  type PlayOptions,
} from '@be-music/player-scene-model';
import type { SceneFamily } from '../../host/family-kit.ts';
import type { SelectKeyMap } from './select-keys.ts';

/** How a skin family's select screen treats what the browse model leaves open. See the module comment. */
export interface SelectPolicy {
  /** A back-out with no folder open: stay on the screen without a sound (LR2), or leave it with the cancel cue. */
  readonly atRoot: 'stay' | 'exit';
  /**
   * Open the library's one chart folder (course folders aside) when the screen has no browse position to restore, so
   * the charts show at once.
   */
  readonly openSingleFolder: boolean;
  /**
   * Where the sort and the filters live: the play options (LR2's option panel), which a restored browse position
   * keeps, or the browse position itself (beatoraja's MODE and SORT buttons), which a restore brings back.
   */
  readonly listOptions: 'play-options' | 'browse';
  /** The key map the screen reads its keys by (`select-keys.ts`). */
  readonly keys: SelectKeyMap;
  /** Whether opening or closing a folder plays the cursor cue as well as the folder's. */
  readonly folderCursorCue: boolean;
  /** The folders at the root: the chart and course folders, or the built-in screen's categories. */
  readonly layout: 'folders' | 'categories';
  /**
   * The order the sort and the key mode filter keys step through, where the browse position keeps them
   * (`listOptions: 'browse'`): the skin's own (beatoraja's MODE and SORT). Defaults to LR2's.
   */
  readonly listCycles?: { readonly sort: readonly BrowseSort[]; readonly keysFilter: readonly KeysFilter[] };
  /**
   * The play options an option panel's key for `key` sets where the family steps it in choices of its own (beatoraja's,
   * as the skin's buttons do), with the chart under the cursor. `undefined`, or without it: Be-Music's choices.
   */
  readonly stepPanelOption?: (
    key: keyof PlayOptions,
    options: PlayOptions,
    step: 1 | -1,
    chart: LibraryChart | undefined,
  ) => Partial<PlayOptions> | undefined;
}

const LR2_SELECT_POLICY: SelectPolicy = {
  atRoot: 'stay',
  openSingleFolder: true,
  listOptions: 'play-options',
  keys: 'lr2',
  folderCursorCue: true,
  layout: 'folders',
};

/**
 * Each skin family's select policy: the built-in screens follow LR2 but list the library by category, opening on
 * them rather than in a folder.
 */
export const SELECT_POLICIES: Readonly<Record<SceneFamily, SelectPolicy>> = {
  'built-in': { ...LR2_SELECT_POLICY, openSingleFolder: false, layout: 'categories' },
  lr2: LR2_SELECT_POLICY,
  beatoraja: {
    atRoot: 'exit',
    openSingleFolder: false,
    listOptions: 'browse',
    keys: 'beatoraja',
    folderCursorCue: false,
    layout: 'folders',
  },
};

/**
 * The browse state a select screen opens `library` on when it has no position to restore: at the top of the root list
 * with the search and list options given, or inside the library's one chart folder when the policy opens it.
 */
export function openLibrary(
  library: Library,
  policy: SelectPolicy,
  init: {
    readonly searchText?: string;
    readonly list?: Partial<BrowseListOptions>;
    readonly favorites?: Partial<BrowseFavorites>;
  } = {},
): BrowseState {
  const state = createBrowseState(init);
  if (policy.layout === 'categories') return openOffer(library, state);
  if (!policy.openSingleFolder) return state;
  const roots = libraryRootFolders(library);
  const chartFolders = roots.filter((folder) => folder.courses === undefined);
  if (chartFolders.length !== 1) return state;
  const folder = chartFolders[0]!;
  if (folder.disabled) return state;
  return { ...state, path: [folder], cursors: [roots.indexOf(folder), 0] };
}

/**
 * The categories' browse state over a library with nothing to play (no chart, and no Bemuse server whose charts are
 * on their way; difficulty tables list only charts the library has): inside the Registry's offer (`explore`), on its
 * first part, its Packages when there are any, so a new player has something to play. Listed while it is read, it is
 * there from the first screen, and the cursor does not jump when it arrives.
 */
function openOffer(library: Library, state: BrowseState): BrowseState {
  if (library.charts.length > 0 || (library.bemuseServerFolders?.length ?? 0) > 0) return state;
  const roots = libraryRootFolders(library);
  const offer = roots.findIndex((folder) => folder.kind === 'explore');
  if (offer < 0) return state;
  return { ...state, path: [roots[offer]!], cursors: [offer, 0] };
}

/**
 * {@link restoreBrowse}, for a link's position (`locate`) on the chart or Course it names whatever the player searched
 * for or filtered by before: what hides it is cleared, the search first and then as few of the filters as do. A bar
 * nothing hides (the library does not list it) leaves them as they are.
 */
function restoreInSight(library: Library, snapshot: BrowseSnapshot): BrowseRestore {
  const restored = restoreBrowse(library, snapshot);
  const { focusKey, otherFocusKey, list } = snapshot;
  if (snapshot.locate !== true || focusKey === undefined) return restored;
  const inSight = ({ state }: BrowseRestore): boolean => {
    const entry = browseEntries(library, state)[browseCursor(state)];
    const key = entry && libraryEntryKey(entry);
    return key !== undefined && (key === focusKey || key === otherFocusKey);
  };
  if (inSight(restored)) return restored;
  const cleared: readonly Partial<BrowseListOptions>[] = [
    {},
    { difficultyFilter: 'ALL' },
    { keysFilter: 'ALL' },
    { keysFilter: 'ALL', difficultyFilter: 'ALL' },
  ];
  for (const filters of cleared) {
    const shown = restoreBrowse(library, { ...snapshot, searchText: '', list: { ...list, ...filters } });
    if (inSight(shown)) return shown;
  }
  return restored;
}

/**
 * Takes a saved browse position back over `library` (`restoreBrowse`). What the snapshot does not say is taken from
 * `current`, the state in force: the search and the favourites, and the list options. Under a policy that keeps the
 * list options in the play options, those in force win over the snapshot's. A link's position clears the search and the
 * filters that hide its bar ({@link restoreInSight}); the caller takes the filters of the state returned.
 */
export function restoreSelectBrowse(
  library: Library,
  snapshot: BrowseSnapshot,
  current: BrowseState,
  policy: SelectPolicy,
  previous?: Library,
): BrowseRestore {
  const list = policy.listOptions === 'play-options' ? current.list : (snapshot.list ?? current.list);
  const restored = restoreInSight(library, {
    searchText: current.searchText,
    favorites: current.favorites,
    ...snapshot,
    list,
  });
  // Only a live catalog replacement keeps the current order. Explicit navigation uses the fresh list.
  const { state } = restored;
  const root = state.path[0]?.kind;
  // What a view read whole still reads belongs anywhere in it, not after what it lists.
  if (state.path.at(-1)?.readWhole || current.path.at(-1)?.readWhole) return restored;
  if (
    !previous ||
    policy.layout !== 'categories' ||
    state.searchText ||
    current.searchText ||
    isScoreboardSort(list.sort) ||
    !(root === 'explore' || root === 'library' || root === 'level' || root === 'origins') ||
    current.path.length !== state.path.length ||
    current.path.some((folder, i) => folder.label !== state.path[i]?.label)
  )
    return restored;
  const retainedOrder = browseEntries(previous, current).map(libraryEntryKey);
  const next = { ...state, retainedOrder };
  const index = browseEntries(library, next).findIndex((entry) => libraryEntryKey(entry) === snapshot.focusKey);
  const cursors = [...state.cursors];
  if (index >= 0) cursors[state.path.length] = index;
  return { ...restored, state: { ...next, cursors } };
}

/** Follow a resolved stage in the active key mode. A title or artist alone cannot identify a chart. */
function relatedCourse(
  library: Library,
  current: BrowseState,
  target: LibraryFolder,
  index: number,
  saved?: BrowseSnapshot,
): BrowseSnapshot | undefined {
  const kind = current.path.at(-1)?.kind;
  if (kind !== 'package' && kind !== 'artist' && kind !== 'team') return undefined;
  const focused = focusedChart(library, current);
  if (!focused) return undefined;
  const focusedId = focused.id;
  const visible = new Set(
    browseEntries(library, current).flatMap((entry) => (entry.kind === 'chart' ? [entry.chart.id] : [])),
  );
  let best: BrowseSnapshot | undefined;
  let priority = 0;
  function visit(path: readonly LibraryFolder[], cursors: readonly number[]): void {
    const entries = browseEntries(library, {
      ...current,
      path,
      cursors: [...cursors, 0],
      folderFilter: undefined,
      retainedOrder: undefined,
    });
    for (const [row, entry] of entries.entries()) {
      if (entry.kind === 'folder' && !entry.folder.disabled) {
        visit([...path, entry.folder], [...cursors, row]);
        continue;
      }
      if (entry.kind !== 'course' || entry.course.random || entry.course.randomMix || entry.course.newCourse) continue;
      const ids = entry.course.stages.flatMap((stage) => (stage.chart ? [stage.chart.id] : []));
      if (!ids.some((id) => visible.has(id))) continue;
      const focusKey = libraryEntryKey(entry);
      // The saved course breaks ties within each group.
      const score = (ids.includes(focusedId) ? 3 : 1) + (saved?.focusKey === focusKey ? 1 : 0);
      if (score <= priority) continue;
      priority = score;
      best = {
        folderPath: path.map((folder) => folder.label),
        cursors: [...cursors, row],
        focusKey,
        ...(saved?.list ? { list: saved.list } : {}),
      };
    }
  }
  visit([target], [index]);
  return best;
}

/** Keep only positions. Restoring a key filter must not roll back favourites or restart a search. */
export class KeyPositions {
  private lastLibrary: Library | undefined;
  private filters: readonly KeysFilter[] = BUILT_IN_KEYS_FILTER_CYCLE;

  /** Keep the classic steps and append only generic key counts present in this library. */
  public nextFilter(library: Library, current: KeysFilter, step: number): KeysFilter {
    if (library !== this.lastLibrary) {
      const modes = new Set<KeysFilter>(BUILT_IN_KEYS_FILTER_CYCLE);
      const sections = library.searchSections;
      for (const rows of [library.charts, sections?.external, sections?.recent, sections?.registry?.charts]) {
        for (const row of rows ?? []) {
          const count = row.chart.bms.keyMode ?? resolveGenericBmsonKeyCount(row.chart.bmson.info?.modeHint);
          if (count !== undefined) modes.add(`KEYS_${count}`);
        }
      }
      this.filters = SUPPORTED_KEYS_FILTERS.filter((key) => modes.has(key));
      this.lastLibrary = library;
    }
    return nextChoice(this.filters, current, step);
  }

  private readonly places = new Map<string, NonNullable<BrowseSnapshot['keyPositions']>[number]>();

  private readonly sorts: Map<string, BrowseSort>;

  public constructor(
    saved?: BrowseSnapshot['keyPositions'],
    sorts?: BrowseSnapshot['folderSorts'],
    positions?: BrowseSnapshot['folderPositions'],
  ) {
    this.sorts = new Map(sorts);
    this.locations = new Map(positions?.slice(-128));
    for (const place of saved ?? []) {
      if (place.list?.keysFilter) this.places.set(this.key(place.list.keysFilter, !!place.courseView), place);
    }
  }

  public snapshot(): Pick<BrowseSnapshot, 'keyPositions' | 'folderSorts' | 'folderPositions'> {
    return {
      ...(this.locations.size ? { folderPositions: [...this.locations] } : {}),
      ...(this.places.size ? { keyPositions: [...this.places.values()] } : {}),
      ...(this.sorts.size ? { folderSorts: [...this.sorts] } : {}),
    };
  }

  private readonly locations: Map<string, NonNullable<BrowseSnapshot['folderPositions']>[number][1]>;

  private remember(key: string, library: Library, state: BrowseState): void {
    if (state.searchText) return;
    const { folderPath, cursors, focusKey } = captureBrowse(library, state);
    if (!focusKey) return;
    this.locations.delete(key);
    this.locations.set(key, { folderPath, cursors, focusKey });
    if (this.locations.size > 128) this.locations.delete(this.locations.keys().next().value!);
  }

  public leave(library: Library, state: BrowseState): void {
    this.remember(this.sortKey(state, library), library, state);
  }

  public enter(library: Library, state: BrowseState): BrowseState {
    if (state.searchText) return state;
    const saved = this.locations.get(this.sortKey(state, library));
    if (!saved) return state;
    const entries = browseEntries(library, state);
    if (!entries.length) return state;
    const previousIndex = saved.cursors.at(-1) ?? 0;
    const previous = entries[previousIndex];
    const found =
      previous && libraryEntryKey(previous) === saved.focusKey
        ? previousIndex
        : entries.findIndex((entry) => libraryEntryKey(entry) === saved.focusKey);
    const index = found < 0 ? Math.min(previousIndex, entries.length - 1) : found;
    return { ...state, cursors: [...state.cursors.slice(0, -1), index] };
  }

  private sortKey(state: BrowseState, library?: Library): string {
    return state.path.length
      ? JSON.stringify([
          state.list.keysFilter,
          ...state.path.map((folder, depth) => {
            const siblings = depth ? state.path[depth - 1]?.folders : library && libraryRootFolders(library);
            if (!siblings?.some((other) => other !== folder && other.label === folder.label)) return folder.label;
            // A shared first chart is common in overlapping packages. Use the sibling occurrence only
            // when a provider, kind and content anchor still cannot distinguish two rows.
            const anchor = (item: LibraryFolder) => {
              if (item.moreId) return item.moreId;
              const rows = item.courses ?? item.descendantCharts ?? item.charts;
              return JSON.stringify([rows[0]?.id, rows.at(-1)?.id]);
            };
            const id = anchor(folder);
            let occurrence = 0;
            for (const sibling of siblings) {
              if (sibling === folder) break;
              if (sibling.label === folder.label && sibling.kind === folder.kind && anchor(sibling) === id)
                occurrence++;
            }
            return [folder.label, folder.kind, id, occurrence];
          }),
        ])
      : state.list.keysFilter;
  }

  public rememberSort(state: BrowseState, sort: BrowseSort, library?: Library): void {
    const root = state.list.keysFilter;
    if (!this.sorts.has(root)) this.sorts.set(root, state.list.sort);
    if (state.searchText || state.path.at(-1)?.ordered) return;
    const key = this.sortKey(state, library);
    this.sorts.delete(key);
    this.sorts.set(key, sort);
    // Keep root defaults when evicting old folder preferences.
    for (const name of this.sorts.keys()) {
      if (this.sorts.size <= 128) break;
      if (name.startsWith('[')) this.sorts.delete(name);
    }
  }

  public folderSort(state: BrowseState, library?: Library): BrowseSort | undefined {
    if (state.searchText) return undefined;
    return this.sorts.get(this.sortKey(state, library)) ?? this.sorts.get(state.list.keysFilter);
  }

  private key(keys: KeysFilter, courses: boolean): string {
    return (courses ? 'courses:' : 'music:') + keys;
  }

  public category(library: Library, current: BrowseState, step: 1 | -1): BrowseSnapshot | undefined {
    const roots = libraryRootFolders(library);
    const here = current.path[0];
    const key = (folder: LibraryFolder) =>
      'category:' + JSON.stringify([current.list.keysFilter, folder.kind, folder.label]);
    if (here) this.remember(key(here), library, current);
    const start = here ? roots.indexOf(here) : (current.cursors[0] ?? 0);
    for (let i = 1; i <= roots.length; i++) {
      const index = (start + step * i + roots.length) % roots.length;
      const target = roots[index]!;
      if (!target.disabled)
        return this.locations.get(key(target)) ?? { folderPath: [target.label], cursors: [index, 0] };
    }
    return undefined;
  }

  public toggle(library: Library, current: BrowseState): BrowseSnapshot | undefined {
    const courses = current.path[0]?.kind !== 'courses';
    const roots = libraryRootFolders(library);
    const index = roots.findIndex((folder) => folder.kind === (courses ? 'courses' : 'library'));
    if (index < 0) return undefined;
    const saved = this.switchTo(current.list.keysFilter, library, current, courses);
    const target = roots[index]!;
    if (courses) {
      const related = relatedCourse(library, current, target, index, saved);
      if (related) return related;
    }
    const table = current.path[1];
    if (courses && table?.kind === 'difficulty-table') {
      const related =
        target.folders?.findIndex((folder) => folder.kind === 'difficulty-table' && folder.label === table.label) ?? -1;
      if (related >= 0 && saved?.folderPath[1] !== table.label) {
        return {
          folderPath: [target.label, table.label],
          cursors: [index, related, 0],
          ...(saved?.list ? { list: saved.list } : {}),
        };
      }
    }
    return saved ?? { folderPath: [target.label], cursors: [index, 0] };
  }

  public switchTo(
    keys: KeysFilter,
    library: Library,
    current: BrowseState,
    courses: boolean = current.path[0]?.kind === 'courses',
  ): BrowseSnapshot | undefined {
    const courseView = current.path[0]?.kind === 'courses';
    const { folderPath, cursors, focusKey } = captureBrowse(library, current);
    this.places.set(this.key(current.list.keysFilter, courseView), {
      ...(courseView ? { courseView: true } : {}),
      ...(courses !== courseView && current.folderFilter ? { folderFilter: current.folderFilter } : {}),
      folderPath,
      cursors,
      ...(focusKey === undefined ? {} : { focusKey }),
      list: current.list,
    });
    const target = this.key(keys, courses);
    const saved = this.places.get(target);
    this.places.delete(target);
    return saved;
  }
}
