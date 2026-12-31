// Loudness measurements kept across page loads in IndexedDB (`be-music-loudness`), so a chart's mix is analyzed once
// for loudness normalization. Each record is keyed by a hash of what the mix is made of (`LoudnessMeasurementStore`);
// a record the player can no longer use is measured again and overwritten, so nothing here needs clearing by build.

import type { LoudnessCacheRecord, LoudnessMeasurementStore } from '@be-music/player-browser/audio';
import { openPlayerDatabase } from './library-owner.ts';

/** The loudness measurements' database. */
export const LOUDNESS_DB_NAME = 'be-music-loudness';
const MEASUREMENTS_STORE = 'measurements';

function request<T>(target: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    target.onsuccess = () => resolve(target.result);
    target.onerror = () => reject(target.error ?? new Error('indexedDB request failed'));
  });
}

function openLoudnessDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = openPlayerDatabase(LOUDNESS_DB_NAME, factory);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(MEASUREMENTS_STORE)) open.result.createObjectStore(MEASUREMENTS_STORE);
    };
    open.onsuccess = () => {
      // Another tab upgrading the database must not wait on this one.
      open.result.onversionchange = () => open.result.close();
      resolve(open.result);
    };
    open.onerror = () => reject(open.error ?? new Error('indexedDB open failed'));
    open.onblocked = () => reject(new Error('indexedDB open blocked'));
  });
}

/**
 * The loudness measurements in IndexedDB, or `undefined` where there is none. The database opens on the first lookup
 * and stays open for the page; if it cannot be opened, every lookup misses and nothing is kept, so a chart is measured
 * on each visit instead.
 */
export function createIndexedDBLoudnessStore(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): LoudnessMeasurementStore | undefined {
  if (factory === undefined) return undefined;
  let opened: Promise<IDBDatabase | undefined> | undefined;
  const database = (): Promise<IDBDatabase | undefined> =>
    (opened ??= openLoudnessDatabase(factory).catch(() => undefined));
  return {
    async get(key) {
      const db = await database();
      if (db === undefined) return undefined;
      return request(db.transaction(MEASUREMENTS_STORE, 'readonly').objectStore(MEASUREMENTS_STORE).get(key));
    },
    async set(key: string, record: LoudnessCacheRecord) {
      const db = await database();
      if (db === undefined) return;
      const transaction = db.transaction(MEASUREMENTS_STORE, 'readwrite');
      // A quota error only aborts this one record.
      transaction.objectStore(MEASUREMENTS_STORE).put(record, key);
      transaction.onabort = () => undefined;
      transaction.onerror = (event) => event.preventDefault();
    },
  };
}
