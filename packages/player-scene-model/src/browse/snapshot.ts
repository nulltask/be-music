import { isClearLamp, DX_RANK_LABELS } from '@be-music/player-engine/ruleset';
import type { Library, LibraryFolder } from '../library/entries.ts';
import { libraryEntryKey } from '../library/entries.ts';
import { libraryRootFolders } from '../library/folders.ts';
import type { BrowseListOptions } from './list-options.ts';
import {
  browseCursor,
  browseEntries,
  clampIndex,
  createBrowseState,
  focusedEntry,
  type BrowseFavorites,
  type BrowseState,
} from './state.ts';

/**
 * A browse state as plain data, to keep across the scenes a play goes through (select → decide → play → result →
 * select) and across library rebuilds: folders by label rather than by object, the cursor at every depth, and the bar
 * under the cursor by its key. JSON-safe.
 */
export interface BrowseSnapshot {
  /** Recent built-in folder and category locations on this device, keyed by mode and destination. */
  readonly folderPositions?: readonly (readonly [
    string,
    Pick<BrowseSnapshot, 'folderPath' | 'cursors' | 'focusKey'>,
  ])[];
  /** Built-in sort choices keyed by key mode and folder path. */
  readonly folderSorts?: readonly (readonly [string, BrowseListOptions['sort']])[];
  readonly folderFilter?: NonNullable<BrowseState['folderFilter']>;
  /** Labels of the open folders, root first. */
  readonly folderPath: readonly string[];
  /** The cursor at each depth, root first: `folderPath.length + 1` long, the last one the cursor in the list shown. */
  readonly cursors: readonly number[];
  /**
   * The key of the bar under the cursor (`libraryEntryKey`). A restore puts the cursor back on that bar when it is still
   * listed, wherever the list moved it, before falling back to the saved cursor.
   */
  readonly focusKey?: string;
  /**
   * The key the same bar may be listed by instead, tried when no bar has {@link focusKey}: a linked Registry chart is
   * listed as loaded on one screen and as the Registry's row on another. {@link captureBrowse} does not keep it.
   */
  readonly otherFocusKey?: string;
  readonly searchText?: string;
  /**
   * Look for the bar ({@link focusKey}) wherever the library lists it when it is not where {@link folderPath} leads, as
   * on a link to a chart. Without it, the bar is looked for elsewhere only when the folders are not found.
   */
  readonly locate?: true;
  readonly list?: Partial<BrowseListOptions>;
  readonly favorites?: Partial<BrowseFavorites>;
  /** Positions on the built-in screen for other key filters. Favourites and searches stay shared. */
  readonly keyPositions?: readonly (Pick<
    BrowseSnapshot,
    'folderPath' | 'cursors' | 'focusKey' | 'list' | 'folderFilter'
  > & {
    readonly courseView?: true;
  })[];
}

/** The snapshot of `state` over `library` ({@link restoreBrowse} takes it back). */
export function captureBrowse(library: Library, state: BrowseState): BrowseSnapshot {
  const focused = focusedEntry(library, state);
  return {
    folderPath: state.path.map((folder) => folder.label),
    cursors: [...state.cursors],
    ...(focused !== undefined ? { focusKey: libraryEntryKey(focused) } : {}),
    ...(state.folderFilter ? { folderFilter: state.folderFilter } : {}),
    searchText: state.searchText,
    list: { ...state.list },
    favorites: {
      ...(state.favorites.courses ? { courses: [...state.favorites.courses] } : {}),
      music: [...state.favorites.music],
      charts: [...state.favorites.charts],
    },
  };
}

/** A {@link restoreBrowse} result: the state and how many of the saved folders were found again. */
export interface BrowseRestore {
  readonly state: BrowseState;
  /** How many labels of `folderPath` matched a folder, from the root: all of them for a full restore. */
  readonly restoredDepth: number;
}

/**
 * Takes a snapshot back over `library`, which may have been rebuilt since (another drop, a NONSTOP run's stitched
 * chart): the search, list options and favourites as saved, then the folder path walked by label as far as it matches
 * (chart folders, then course folders, at the root; then the folders of a folder of folders). Each parent cursor is put on
 * the bar of the folder opened from it, so backing out lands there. The cursor in the list shown goes to the saved bar
 * ({@link BrowseSnapshot.focusKey}) when it is still listed, else to the saved index clamped to the list. When the walk
 * stops early, the same folder is looked for where the tree lists it now ({@link locateLibraryFolder}), and the bar
 * where the library lists it first ({@link locateLibraryEntry}), as after the skin family changed the tree; when neither
 * is found, the cursor is the one saved for the depth the walk stopped at, clamped: near where the player was.
 */
export function restoreBrowse(library: Library, snapshot: BrowseSnapshot): BrowseRestore {
  const { otherFocusKey, ...first } = snapshot;
  if (otherFocusKey === undefined) return restoreBrowseBy(library, first);
  const restored = restoreBrowseBy(library, first);
  const focused = focusedEntry(library, restored.state);
  if (focused !== undefined && libraryEntryKey(focused) === first.focusKey) return restored;
  return restoreBrowseBy(library, { ...first, focusKey: otherFocusKey });
}

/** {@link restoreBrowse} by {@link BrowseSnapshot.focusKey} alone. */
function restoreBrowseBy(library: Library, snapshot: BrowseSnapshot): BrowseRestore {
  const result = (found: BrowseRestore): BrowseRestore => ({ state: found.state, restoredDepth: found.restoredDepth });
  let restored = restoreBrowseAt(library, snapshot);
  if (restored.focused) return result(restored);
  // A new result can move a chart to another lamp while the old folder still has the same cursor index.
  // Prefer that chart within the same package (or within the global lamp folders) over the next chart.
  if (restored.state.path[0]?.kind === 'records' && snapshot.focusKey?.startsWith('chart:') && !snapshot.searchText) {
    const depth = restored.state.path[1]?.kind === 'package' ? 3 : 1;
    const parent = restored.state.path[depth - 1];
    if (parent?.folders) {
      const roots = depth === 1 ? parent.folders.filter((folder) => folder.kind !== 'package') : parent.folders;
      const found = locateLibraryEntry({ ...library, rootFolders: roots }, snapshot.focusKey);
      if (found) {
        const moved = restoreBrowseAt(library, {
          ...snapshot,
          folderPath: [...snapshot.folderPath.slice(0, depth), ...found],
        });
        if (moved.focused) return result(moved);
      }
    }
  }
  const walked = restored.restoredDepth === snapshot.folderPath.length;
  if (!walked) {
    // The folders are not there (another skin family's tree): the same folder where the tree lists it now.
    const folderPath = locateLibraryFolder(library, snapshot.folderPath);
    if (folderPath !== undefined) {
      const cursors = Array.from({ length: folderPath.length + 1 }, () => 0);
      cursors[folderPath.length] = snapshot.cursors[snapshot.folderPath.length] ?? 0;
      const moved = restoreBrowseAt(library, { ...snapshot, folderPath, cursors });
      if (moved.focused || snapshot.focusKey === undefined) return result(moved);
      restored = moved;
    }
  }
  const { focusKey } = snapshot;
  if (focusKey === undefined) return result(restored);
  // A saved chart directly under Library predates the All tracks folder.
  const oldLibrary =
    snapshot.folderPath.length === 1 && restored.state.path[0]?.kind === 'library' && focusKey.startsWith('chart:');
  if (walked && !oldLibrary && snapshot.locate !== true) return result(restored);
  // The bar is not where the folders lead (another tree, a link's guess): where the library lists it first.
  const folderPath = locateLibraryEntry(library, focusKey);
  if (folderPath === undefined) return result(restored);
  // The chart moved outside its original folder. Its old source filter can hide it here.
  const { folderFilter: _filter, ...position } = snapshot;
  const located = restoreBrowseAt(library, {
    ...position,
    folderPath,
    cursors: Array.from({ length: folderPath.length + 1 }, () => 0),
  });
  return result(located.focused ? located : restored);
}

/**
 * The root folders in the order a bar or folder is looked for: as listed, but the Registry's last. It is listed first,
 * and a chart the player has, or played lately, is theirs before it is an offer.
 */
function foldersToSearch(library: Library): readonly LibraryFolder[] {
  const roots = libraryRootFolders(library);
  const offers = roots.filter(({ kind }) => kind === 'explore');
  return offers.length === 0 ? roots : [...roots.filter(({ kind }) => kind !== 'explore'), ...offers];
}

/**
 * Where the library's tree lists the folder `folderPath` leads to, as labels from the root: the first folder, in list
 * order, with the same label whose path and `folderPath` end alike (one is the other with folders before it), as the
 * built-in screen's `Added from › Folders and servers › Local › Pack` for the LR2 screen's `Pack` and back. `undefined` when there is none.
 */
export function locateLibraryFolder(library: Library, folderPath: readonly string[]): readonly string[] | undefined {
  const target = folderPath.at(-1);
  if (target === undefined) return undefined;
  const endsAlike = (path: readonly string[]) => {
    const length = Math.min(path.length, folderPath.length);
    for (let index = 1; index <= length; index += 1) {
      if (path[path.length - index] !== folderPath[folderPath.length - index]) return false;
    }
    return true;
  };
  const walk = (folders: readonly LibraryFolder[], path: readonly string[]): readonly string[] | undefined => {
    for (const folder of folders) {
      if (folder.disabled) continue;
      const inside = [...path, folder.label];
      if (folder.label === target && endsAlike(inside)) return inside;
      if (folder.folders !== undefined) {
        const found = walk(folder.folders, inside);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  return walk(foldersToSearch(library), []);
}

/**
 * The labels of the folders to open, root first, to reach the first bar keyed `key` (`libraryEntryKey`) in a walk of
 * the library's folders ({@link foldersToSearch}), or `undefined` when it lists no such bar.
 */
export function locateLibraryEntry(library: Library, key: string): readonly string[] | undefined {
  const walk = (folders: readonly LibraryFolder[], path: readonly string[]): readonly string[] | undefined => {
    for (const folder of folders) {
      if (folder.disabled) continue;
      const inside = [...path, folder.label];
      if (folder.folders !== undefined) {
        const found = walk(folder.folders, inside);
        if (found !== undefined) return found;
        continue;
      }
      const listed =
        folder.courses !== undefined
          ? folder.courses.some((course) => libraryEntryKey({ kind: 'course', course }) === key)
          : folder.charts.some((chart) => libraryEntryKey({ kind: 'chart', chart }) === key);
      if (listed) return inside;
    }
    return undefined;
  };
  return walk(foldersToSearch(library), []);
}

function restoreBrowseAt(library: Library, snapshot: BrowseSnapshot): BrowseRestore & { readonly focused: boolean } {
  const state = createBrowseState({
    ...(snapshot.searchText !== undefined ? { searchText: snapshot.searchText } : {}),
    ...(snapshot.list !== undefined ? { list: snapshot.list } : {}),
    ...(snapshot.favorites !== undefined ? { favorites: snapshot.favorites } : {}),
  });
  return walkSavedPath(library, snapshot, state, libraryRootFolders(library));
}

type WalkResult = BrowseRestore & { readonly focused: boolean };

function walkSavedPath(
  library: Library,
  snapshot: BrowseSnapshot,
  state: BrowseState,
  folders: readonly LibraryFolder[],
): WalkResult {
  const depth = state.path.length;
  const label = snapshot.folderPath[depth];
  if (label !== undefined) {
    const matches = folders.filter((folder) => !folder.disabled && folder.label === label);
    if (matches.length) {
      const entries = browseEntries(library, state);
      // Try the saved row first for ties. A reordered sibling may now hold the saved chart or course.
      const rows = new Map<LibraryFolder, number>();
      for (const [row, entry] of entries.entries()) {
        if (entry.kind === 'folder' && entry.folder.label === label) rows.set(entry.folder, row);
      }
      const saved = entries[snapshot.cursors[depth] ?? 0];
      if (matches.length > 1 && saved?.kind === 'folder' && matches.includes(saved.folder)) {
        matches.splice(matches.indexOf(saved.folder), 1);
        matches.unshift(saved.folder);
      }
      let best: WalkResult | undefined;
      for (const folder of matches) {
        const index = rows.get(folder) ?? 0;
        const next = {
          ...state,
          path: [...state.path, folder],
          cursors: [...state.cursors.slice(0, depth), index, 0],
        };
        const found = walkSavedPath(library, snapshot, next, folder.folders ?? []);
        if (found.focused) return found;
        if (!best || found.restoredDepth > best.restoredDepth) best = found;
      }
      if (best) return best;
    }
  }
  const restoredDepth = state.path.length;
  const filter = snapshot.folderFilter;
  const folder = state.path.at(-1);
  if (
    filter &&
    typeof filter.text === 'string' &&
    typeof filter.source === 'string' &&
    typeof filter.playableOnly === 'boolean' &&
    (filter.lamp === undefined || isClearLamp(filter.lamp)) &&
    (filter.djLevel === undefined || DX_RANK_LABELS.includes(filter.djLevel)) &&
    [filter.minLevel, filter.maxLevel, filter.minBPM, filter.maxBPM, filter.minNotes, filter.maxNotes].every(
      (value) => value === undefined || (Number.isFinite(value) && value >= 0),
    ) &&
    folder &&
    !folder.folders &&
    !folder.courses &&
    restoredDepth === snapshot.folderPath.length &&
    !state.searchText
  )
    state = { ...state, folderFilter: filter };
  const entries = browseEntries(library, state);
  const full = restoredDepth === snapshot.folderPath.length;
  const savedIndex = snapshot.cursors[restoredDepth] ?? 0;
  const saved = entries[savedIndex];
  const kept =
    !full || snapshot.focusKey === undefined
      ? -1
      : saved && libraryEntryKey(saved) === snapshot.focusKey
        ? savedIndex
        : entries.findIndex((entry) => libraryEntryKey(entry) === snapshot.focusKey);
  const cursor = kept >= 0 ? kept : clampIndex(savedIndex, entries.length);
  if (cursor !== browseCursor(state)) {
    const cursors = [...state.cursors];
    cursors[cursors.length - 1] = cursor;
    state = { ...state, cursors };
  }
  return { state, restoredDepth, focused: kept >= 0 };
}
