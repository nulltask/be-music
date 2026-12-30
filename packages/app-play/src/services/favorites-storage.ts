import { libraryKey, currentLibraryOwner, UNVERIFIED_OWNER } from './library-owner.ts';
// The player's favourites, kept across visits: the charts and the music they marked on the select screen, by chart id
// (`BrowseFavorites`). A favourite is a mark of the player's own, not a reason a chart is in the library.
import type { BrowseFavorites } from '@be-music/player-scene-model';

/** `localStorage` key of the favourites. */
export const FAVORITES_STORAGE_KEY = 'be-music.favorites';

const NO_FAVORITES: BrowseFavorites = { music: [], charts: [] };

let sessionFavorites = NO_FAVORITES;

/** Stored favourites, or none when the value is missing or not favourites. */
export function parseStoredFavorites(raw: string | null | undefined): BrowseFavorites {
  if (raw === null || raw === undefined || raw === '') return NO_FAVORITES;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return NO_FAVORITES;
    const ids = (list: unknown): string[] =>
      Array.isArray(list) ? [...new Set(list.filter((id): id is string => typeof id === 'string' && id !== ''))] : [];
    const { music, charts, courses } = value as Record<string, unknown>;
    return { ...(Array.isArray(courses) ? { courses: ids(courses) } : {}), music: ids(music), charts: ids(charts) };
  } catch {
    return NO_FAVORITES;
  }
}

/** The lists of stored favourites that this version does not know, which {@link parseStoredFavorites} leaves out. */
export function unknownFavorites(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const { music: _music, charts: _charts, courses: _courses, ...unknown } = value as Record<string, unknown>;
  return unknown;
}

/** The favourites kept, or none when storage is blocked. */
export function readStoredFavorites(storage: Pick<Storage, 'getItem'> | undefined = defaultStorage()): BrowseFavorites {
  if (currentLibraryOwner() === UNVERIFIED_OWNER) return sessionFavorites;
  try {
    return parseStoredFavorites(storage?.getItem(libraryKey(FAVORITES_STORAGE_KEY)));
  } catch {
    return NO_FAVORITES;
  }
}

/** Keeps `favorites` for the next visit; blocked storage keeps them for this visit only. */
export function storeFavorites(
  favorites: BrowseFavorites,
  storage: Pick<Storage, 'setItem'> | undefined = defaultStorage(),
): void {
  if (currentLibraryOwner() === UNVERIFIED_OWNER) {
    sessionFavorites = favorites;
    return;
  }
  try {
    storage?.setItem(
      libraryKey(FAVORITES_STORAGE_KEY),
      JSON.stringify({ music: favorites.music, charts: favorites.charts, courses: favorites.courses }),
    );
  } catch {
    // Private mode or a full quota.
  }
}

function defaultStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** Apply only marks changed on this device, preserving independent edits and removals. */
export function mergeFavoriteEdits(
  base: BrowseFavorites,
  edited: BrowseFavorites,
  latest: BrowseFavorites,
): BrowseFavorites {
  const merge = (key: keyof BrowseFavorites) => {
    const before = new Set(base[key]);
    const after = new Set(edited[key]);
    const result = new Set(latest[key]);
    for (const id of before) if (!after.has(id)) result.delete(id);
    for (const id of after) if (!before.has(id)) result.add(id);
    return [...result];
  };
  return {
    music: merge('music'),
    charts: merge('charts'),
    ...(base.courses || edited.courses || latest.courses ? { courses: merge('courses') } : {}),
  };
}
