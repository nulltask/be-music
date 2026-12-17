// The charts played or opened lately, newest first, by chart id: what the built-in select screen's Recent category
// lists. A chart tried without being added to the library is listed there too, so the player finds it again.

/** `localStorage` key of the recent charts. */
export const RECENT_CHARTS_STORAGE_KEY = 'be-music.recent-charts';

/** How many charts are kept. */
export const RECENT_CHARTS_LIMIT = 200;

/** Stored recent charts, or none when the value is missing or not a list of ids. */
export function parseRecentChartIds(raw: string | null | undefined): string[] {
  if (raw === null || raw === undefined || raw === '') return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((id): id is string => typeof id === 'string' && id !== '').slice(0, RECENT_CHARTS_LIMIT);
  } catch {
    return [];
  }
}

/** `ids` with `id` first, once, kept to {@link RECENT_CHARTS_LIMIT}. */
export function withRecentChart(ids: readonly string[], id: string): string[] {
  return [id, ...ids.filter((other) => other !== id)].slice(0, RECENT_CHARTS_LIMIT);
}

/** The recent charts kept, or none when storage is blocked. */
export function readRecentChartIds(storage: Pick<Storage, 'getItem'> | undefined = defaultStorage()): string[] {
  try {
    return parseRecentChartIds(storage?.getItem(RECENT_CHARTS_STORAGE_KEY));
  } catch {
    return [];
  }
}

/** Keeps `ids` for the next visit; blocked storage keeps nothing. */
export function storeRecentChartIds(
  ids: readonly string[],
  storage: Pick<Storage, 'setItem'> | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(RECENT_CHARTS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Private mode or a full quota: the list lasts for this visit.
  }
}

function defaultStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
