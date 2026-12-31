// The select screen's position kept across visits: the open folders, the cursor and the bar under it, so the next visit
// opens where the player left. Other key filters and views keep their sort. Searches and favourites stay out of the position.
import { storageKey, currentLibraryOwner, UNVERIFIED_OWNER } from './services/library-owner.ts';
import type { PlayerStorage } from './player-storage.ts';
import {
  SUPPORTED_KEYS_FILTERS,
  SORT_CYCLE,
  isScoreboardSort,
  type BrowseSnapshot,
} from '@be-music/player-scene-model';

/** `localStorage` key of the select screen's position on the last visit. */
export const SELECT_POSITION_STORAGE_KEY = 'be-music.select-position';

/**
 * The position part of `snapshot`, or `undefined` when no bar was under the cursor (an empty library): keeping that
 * would replace a position the next visit can still find with the top of an empty list.
 */
export function selectPositionOf(snapshot: BrowseSnapshot | undefined): BrowseSnapshot | undefined {
  if (snapshot?.focusKey === undefined) return undefined;
  return {
    folderPath: [...snapshot.folderPath],
    cursors: [...snapshot.cursors],
    focusKey: snapshot.focusKey,
    ...otherPositions(snapshot.keyPositions),
    ...savedSorts(snapshot.folderSorts),
    ...savedFolders(snapshot.folderPositions),
  };
}

/** A stored position, or `undefined` when it is missing or not one. */
export function parseStoredSelectPosition(raw: string | null | undefined): BrowseSnapshot | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const place = parsePosition(value);
  if (!place) return undefined;
  return {
    ...place,
    ...otherPositions((value as Record<string, unknown>).keyPositions),
    ...savedSorts((value as Record<string, unknown>).folderSorts),
    ...savedFolders((value as Record<string, unknown>).folderPositions),
  };
}

function savedFolders(value: unknown): Pick<BrowseSnapshot, 'folderPositions'> {
  if (!Array.isArray(value)) return {};
  const folderPositions = value.slice(-128).flatMap((pair: unknown) => {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !pair[0]) return [];
    const location = parsePosition(pair[1]);
    return location?.folderPath.length ? [[pair[0], location] as const] : [];
  });
  return folderPositions.length ? { folderPositions } : {};
}

function savedSorts(value: unknown): Pick<BrowseSnapshot, 'folderSorts'> {
  if (!Array.isArray(value)) return {};
  const folderSorts = value.slice(-128).flatMap((pair: unknown) => {
    if (!Array.isArray(pair) || pair.length !== 2) return [];
    const [key, sort] = pair;
    if (typeof key !== 'string' || (!SORT_CYCLE.includes(sort) && !isScoreboardSort(sort))) return [];
    return [[key, sort] as const];
  });
  return folderSorts.length ? { folderSorts } : {};
}

function otherPositions(saved: unknown): Pick<BrowseSnapshot, 'keyPositions'> {
  if (!Array.isArray(saved)) return {};
  const keyPositions = saved.slice(0, 2 * SUPPORTED_KEYS_FILTERS.length).flatMap((item: unknown) => {
    const place = parsePosition(item);
    const list = (item as BrowseSnapshot | null)?.list;
    const keysFilter = list?.keysFilter;
    const sort = list?.sort;
    if (
      !place ||
      !keysFilter ||
      !SUPPORTED_KEYS_FILTERS.includes(keysFilter) ||
      !sort ||
      (!SORT_CYCLE.includes(sort) && !isScoreboardSort(sort))
    )
      return [];
    const courseView = (item as { courseView?: unknown }).courseView === true;
    return [{ ...place, ...(courseView ? { courseView: true as const } : {}), list: { keysFilter, sort } }];
  });
  return keyPositions.length ? { keyPositions } : {};
}

function parsePosition(value: unknown): BrowseSnapshot | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { folderPath, cursors, focusKey } = value as Record<string, unknown>;
  if (!Array.isArray(folderPath) || !folderPath.every((label) => typeof label === 'string')) return undefined;
  if (
    !Array.isArray(cursors) ||
    cursors.length !== folderPath.length + 1 ||
    !cursors.every((cursor) => Number.isSafeInteger(cursor) && cursor >= 0)
  ) {
    return undefined;
  }
  if (typeof focusKey !== 'string' || focusKey === '') return undefined;
  return { folderPath, cursors, focusKey };
}

/** The position kept from the last visit, or `undefined` when none is kept or storage is blocked. */
export function readStoredSelectPosition(
  storage: Pick<PlayerStorage, 'getItem'> | undefined = defaultStorage(),
): BrowseSnapshot | undefined {
  try {
    if (currentLibraryOwner() === UNVERIFIED_OWNER) return undefined;
    return parseStoredSelectPosition(storage?.getItem(storageKey(SELECT_POSITION_STORAGE_KEY)));
  } catch {
    return undefined;
  }
}

/** Keeps the position of `snapshot` for the next visit; a snapshot with no bar under the cursor keeps the last one. */
export function storeSelectPosition(
  snapshot: BrowseSnapshot | undefined,
  storage: Pick<PlayerStorage, 'setItem'> | undefined = defaultStorage(),
): void {
  if (currentLibraryOwner() === UNVERIFIED_OWNER) return;
  const position = selectPositionOf(snapshot);
  if (position === undefined) return;
  try {
    storage?.setItem(storageKey(SELECT_POSITION_STORAGE_KEY), JSON.stringify(position));
  } catch {
    // Private windows / blocked storage: the next visit opens at the top.
  }
}

function defaultStorage(): PlayerStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
