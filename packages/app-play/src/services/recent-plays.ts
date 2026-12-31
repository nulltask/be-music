// The charts played or opened lately, newest first, kept on this device in IndexedDB (the select list spec, §6.4): what
// the built-in select screen's Recent category lists. Each keeps what the row showed (title, artist, key mode, level),
// so Recent still says what was played once the chart can no longer be reached: its dropped folder is gone, or its
// Registry release is no longer delivered.

import { DATABASES } from '../player-storage.ts';
import { databaseName, deleteDatabaseOf, openDatabaseOf, openPlayerDatabase } from './library-owner.ts';
import type { ChartPlayVariant } from '@be-music/chart-model';
import { createEmptyJSON } from '@be-music/chart-source';
import {
  resolveLibraryChartPlayVariant,
  seedLibraryChartPlayVariant,
  type LibraryChart,
} from '@be-music/player-scene-model';

/** How many charts are kept. */
export const RECENT_PLAYS_LIMIT = 200;

const STORE_VERSION = DATABASES['be-music-recent-plays'].records;

/** The charts, and the courses (`recent-courses.ts`). */
const STORE_NAMES = ['plays', 'courses'] as const;

const PLAY_VARIANTS: ReadonlySet<string> = new Set(['5', '7', '9', '10', '14', '24', '48']);

/** A chart played or opened lately, with what its row showed. */
export interface RecentPlay {
  /** The chart's row id: a Registry chart's (`registry:…`) or the library's. */
  readonly id: string;
  /** When it was played or opened (epoch milliseconds). */
  readonly playedAt: number;
  readonly title: string;
  readonly subtitle?: string;
  readonly artist?: string;
  readonly playLevel?: number | string;
  /** Its key mode, as the key-mode filter lists it. */
  readonly variant?: ChartPlayVariant;
  /** The folder it was listed in. */
  readonly directoryLabel?: string;
}

/** What is kept of `chart`, played or opened at `playedAt` and noted as `id`. */
export function recentPlayOf(id: string, chart: LibraryChart, playedAt: number): RecentPlay {
  let variant: ChartPlayVariant | undefined;
  try {
    variant = resolveLibraryChartPlayVariant(chart);
  } catch {
    variant = undefined;
  }
  return {
    id,
    playedAt,
    title: chart.title,
    ...(chart.subtitle !== undefined && chart.subtitle !== '' ? { subtitle: chart.subtitle } : {}),
    ...(chart.artist !== undefined && chart.artist !== '' ? { artist: chart.artist } : {}),
    ...(chart.playLevel !== undefined && chart.playLevel !== '' ? { playLevel: chart.playLevel } : {}),
    ...(variant !== undefined && PLAY_VARIANTS.has(variant) ? { variant } : {}),
    ...(chart.directoryLabel !== '' ? { directoryLabel: chart.directoryLabel } : {}),
  };
}

/** `plays` with `play` first, once, kept to {@link RECENT_PLAYS_LIMIT}; `dropped` names the plays it let go. */
export function withRecentPlay(
  plays: readonly RecentPlay[],
  play: RecentPlay,
): { plays: RecentPlay[]; dropped: string[] } {
  const next = [play, ...plays.filter(({ id }) => id !== play.id)];
  return { plays: next.slice(0, RECENT_PLAYS_LIMIT), dropped: next.slice(RECENT_PLAYS_LIMIT).map(({ id }) => id) };
}

/** Plays read back, newest first, once per chart, kept to {@link RECENT_PLAYS_LIMIT}; anything malformed is left out. */
export function parseRecentPlays(values: readonly unknown[]): RecentPlay[] {
  const plays = new Map<string, RecentPlay>();
  for (const value of values) {
    const play = parseRecentPlay(value);
    const known = play === undefined ? undefined : plays.get(play.id);
    if (play !== undefined && (known === undefined || known.playedAt < play.playedAt)) plays.set(play.id, play);
  }
  return [...plays.values()].sort((a, b) => b.playedAt - a.playedAt).slice(0, RECENT_PLAYS_LIMIT);
}

function parseRecentPlay(value: unknown): RecentPlay | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const stored = value as Record<string, unknown>;
  const { id, playedAt, title, subtitle, artist, playLevel, variant, directoryLabel } = stored;
  if (stored.version !== STORE_VERSION || typeof id !== 'string' || id === '') return undefined;
  if (typeof playedAt !== 'number' || !Number.isFinite(playedAt) || typeof title !== 'string') return undefined;
  return {
    id,
    playedAt,
    title,
    ...(typeof subtitle === 'string' ? { subtitle } : {}),
    ...(typeof artist === 'string' ? { artist } : {}),
    ...((typeof playLevel === 'number' && Number.isFinite(playLevel)) || typeof playLevel === 'string'
      ? { playLevel }
      : {}),
    ...(typeof variant === 'string' && PLAY_VARIANTS.has(variant) ? { variant: variant as ChartPlayVariant } : {}),
    ...(typeof directoryLabel === 'string' ? { directoryLabel } : {}),
  };
}

/** The record `play` is stored as. */
export function serializeRecentPlay(play: RecentPlay): Record<string, unknown> {
  return { version: STORE_VERSION, ...play };
}

/**
 * The row Recent lists for a chart played lately that the player can no longer reach: what was kept of it, marked
 * `unavailable`, which does not start a play.
 */
export function recentPlayRow(play: RecentPlay): LibraryChart {
  const chart = createEmptyJSON('bms');
  Object.assign(chart.metadata, { title: play.title, artist: play.artist });
  const label = play.directoryLabel ?? play.title;
  const row: LibraryChart = {
    id: play.id,
    sourceId: play.id,
    sourceLabel: label,
    sourceKind: 'files',
    chartPath: play.id,
    directoryLabel: label,
    fileLabel: play.title,
    title: play.title,
    ...(play.subtitle !== undefined ? { subtitle: play.subtitle } : {}),
    ...(play.artist !== undefined ? { artist: play.artist } : {}),
    ...(play.playLevel !== undefined ? { playLevel: play.playLevel } : {}),
    totalNotes: 0,
    catalogStats: {},
    availability: 'unavailable',
    unavailableReason: 'not-loaded',
    chart,
  };
  if (play.variant !== undefined) seedLibraryChartPlayVariant(row, play.variant);
  return row;
}

export interface RecentPlayStore {
  readAll(): Promise<RecentPlay[]>;
  /** Stores `play` and lets the plays named in `dropped` go. */
  save(play: RecentPlay, dropped: readonly string[]): Promise<void>;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = openPlayerDatabase('be-music-recent-plays');
    request.onupgradeneeded = () => {
      for (const name of STORE_NAMES) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
  });
}

/** Runs `action` on one of the database's stores, settling once its transaction does. */
export function runRecentPlays<T>(
  name: (typeof STORE_NAMES)[number],
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(name, mode);
        const request = action(transaction.objectStore(name));
        transaction.oncomplete = () => {
          resolve(request.result);
          db.close();
        };
        transaction.onabort = () => {
          reject(transaction.error ?? request.error ?? new Error('indexedDB request failed'));
          db.close();
        };
      }),
  );
}

/** The records of a store of the database, with their keys. */
type StoredPlays = readonly (readonly [key: IDBValidKey, value: { readonly playedAt?: unknown }])[];

/**
 * Adds the charts and courses `guest` played lately to those of the page's owner, and deletes the guest's once they are
 * stored. Of a chart both played the later play stays, and of all of them the newest {@link RECENT_PLAYS_LIMIT}. The
 * records are taken as they are, a newer version's too.
 */
export async function takeOverRecentPlays(guest: string): Promise<void> {
  const from = await openDatabaseOf('be-music-recent-plays', guest);
  if (from === undefined) return;
  const names = STORE_NAMES.filter((name) => from.objectStoreNames.contains(name));
  let stored: (readonly [(typeof STORE_NAMES)[number], StoredPlays])[];
  try {
    stored = await Promise.all(names.map(async (name) => [name, await readStoredPlays(from, name)] as const));
  } finally {
    from.close();
  }
  for (const [name, plays] of stored) await addStoredPlays(name, plays);
  deleteDatabaseOf('be-music-recent-plays', guest);
}

function readStoredPlays(db: IDBDatabase, name: string): Promise<StoredPlays> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(name, 'readonly');
    const store = transaction.objectStore(name);
    const [keys, values] = [store.getAllKeys(), store.getAll()];
    transaction.oncomplete = () => resolve(keys.result.map((key, index) => [key, values.result[index]] as const));
    transaction.onabort = () => reject(transaction.error ?? new Error('indexedDB request failed'));
  });
}

const playedAtOf = (value: { readonly playedAt?: unknown } | undefined): number =>
  typeof value?.playedAt === 'number' ? value.playedAt : 0;

async function addStoredPlays(name: (typeof STORE_NAMES)[number], plays: StoredPlays): Promise<void> {
  if (plays.length === 0) return;
  await runRecentPlays(name, 'readwrite', (store) => {
    const [keys, values] = [store.getAllKeys(), store.getAll()];
    values.onsuccess = () => {
      const times = new Map(keys.result.map((key, index) => [key, playedAtOf(values.result[index])]));
      for (const [key, value] of plays) {
        if ((times.get(key) ?? -1) >= playedAtOf(value)) continue;
        store.put(value, key);
        times.set(key, playedAtOf(value));
      }
      const oldest = [...times].sort(([, a], [, b]) => b - a).slice(RECENT_PLAYS_LIMIT);
      for (const [key] of oldest) store.delete(key);
    };
    return values;
  });
}

export const indexedDBRecentPlayStore: RecentPlayStore = {
  async readAll() {
    if (typeof indexedDB === 'undefined' || !databaseName('be-music-recent-plays')) return [];
    return parseRecentPlays(await runRecentPlays<unknown[]>('plays', 'readonly', (store) => store.getAll()));
  },
  async save(play, dropped) {
    if (typeof indexedDB === 'undefined' || !databaseName('be-music-recent-plays')) return;
    await runRecentPlays('plays', 'readwrite', (store) => {
      for (const id of dropped) store.delete(id);
      return store.put(serializeRecentPlay(play), play.id);
    });
  },
};
