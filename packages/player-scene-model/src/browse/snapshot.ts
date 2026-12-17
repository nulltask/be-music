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
  /** Labels of the open folders, root first. */
  readonly folderPath: readonly string[];
  /** The cursor at each depth, root first: `folderPath.length + 1` long, the last one the cursor in the list shown. */
  readonly cursors: readonly number[];
  /**
   * The key of the bar under the cursor (`libraryEntryKey`). A restore puts the cursor back on that bar when it is still
   * listed, wherever the list moved it, before falling back to the saved cursor.
   */
  readonly focusKey?: string;
  readonly searchText?: string;
  /**
   * Look for the bar ({@link focusKey}) wherever the library lists it when it is not where {@link folderPath} leads, as
   * on a link to a chart. Without it, the bar is looked for elsewhere only when the folders are not found.
   */
  readonly locate?: true;
  readonly list?: Partial<BrowseListOptions>;
  readonly favorites?: Partial<BrowseFavorites>;
}

/** The snapshot of `state` over `library` ({@link restoreBrowse} takes it back). */
export function captureBrowse(library: Library, state: BrowseState): BrowseSnapshot {
  const focused = focusedEntry(library, state);
  return {
    folderPath: state.path.map((folder) => folder.label),
    cursors: [...state.cursors],
    ...(focused !== undefined ? { focusKey: libraryEntryKey(focused) } : {}),
    searchText: state.searchText,
    list: { ...state.list },
    favorites: { music: [...state.favorites.music], charts: [...state.favorites.charts] },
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
 * stops early, the bar is looked for where the library lists it first ({@link locateLibraryEntry}), as after the skin
 * family changed the tree; when it is not found there either, the cursor is the one saved for the depth the walk
 * stopped at, clamped: near where the player was.
 */
export function restoreBrowse(library: Library, snapshot: BrowseSnapshot): BrowseRestore {
  const restored = restoreBrowseAt(library, snapshot);
  const { focusKey } = snapshot;
  const result = (found: typeof restored): BrowseRestore => ({
    state: found.state,
    restoredDepth: found.restoredDepth,
  });
  if (focusKey === undefined || restored.focused) return result(restored);
  if (restored.restoredDepth === snapshot.folderPath.length && snapshot.locate !== true) return result(restored);
  // The folders are not there (another skin family's tree, a link's guess): the bar where the library lists it first.
  const folderPath = locateLibraryEntry(library, focusKey);
  if (folderPath === undefined) return result(restored);
  const located = restoreBrowseAt(library, {
    ...snapshot,
    folderPath,
    cursors: Array.from({ length: folderPath.length + 1 }, () => 0),
  });
  return result(located.focused ? located : restored);
}

/**
 * The labels of the folders to open, root first, to reach the first bar keyed `key` (`libraryEntryKey`) in a walk of
 * the library's folders in list order, or `undefined` when it lists no such bar.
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
  return walk(libraryRootFolders(library), []);
}

function restoreBrowseAt(library: Library, snapshot: BrowseSnapshot): BrowseRestore & { readonly focused: boolean } {
  let state = createBrowseState({
    ...(snapshot.searchText !== undefined ? { searchText: snapshot.searchText } : {}),
    ...(snapshot.list !== undefined ? { list: snapshot.list } : {}),
    ...(snapshot.favorites !== undefined ? { favorites: snapshot.favorites } : {}),
  });
  let folders: readonly LibraryFolder[] = libraryRootFolders(library);
  for (const label of snapshot.folderPath) {
    const folder = folders.find((candidate) => candidate.label === label);
    if (folder === undefined || folder.disabled) break;
    const index = browseEntries(library, state).findIndex(
      (entry) => entry.kind === 'folder' && entry.folder.label === label,
    );
    const cursors = [...state.cursors];
    cursors[cursors.length - 1] = Math.max(0, index);
    state = { ...state, path: [...state.path, folder], cursors: [...cursors, 0] };
    // Inside a chart or course folder there is no folder to walk into.
    folders = folder.folders ?? [];
  }
  const restoredDepth = state.path.length;
  const entries = browseEntries(library, state);
  const full = restoredDepth === snapshot.folderPath.length;
  const kept =
    full && snapshot.focusKey !== undefined
      ? entries.findIndex((entry) => libraryEntryKey(entry) === snapshot.focusKey)
      : -1;
  const cursor = kept >= 0 ? kept : clampIndex(snapshot.cursors[restoredDepth] ?? 0, entries.length);
  if (cursor !== browseCursor(state)) {
    const cursors = [...state.cursors];
    cursors[cursors.length - 1] = cursor;
    state = { ...state, cursors };
  }
  return { state, restoredDepth, focused: kept >= 0 };
}
