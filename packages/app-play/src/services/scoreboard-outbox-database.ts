// Where the plays on their way to the Scoreboard are kept (`scoreboard-outbox.ts`): one record per play in IndexedDB,
// since a replay with its chart documents is too large for `localStorage`.
import type { OutboxStore } from '../scoreboard-outbox.ts';

export const OUTBOX_DB_NAME = 'be-music-scoreboard-outbox';
const OUTBOX_DB_VERSION = 1;
const PLAYS_STORE = 'plays';

function openOutboxDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(PLAYS_STORE)) open.result.createObjectStore(PLAYS_STORE);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('indexedDB open failed'));
    open.onblocked = () => reject(new Error('indexedDB open blocked'));
  });
}

/** Runs one request in a transaction of its own; answers once the transaction is complete. */
async function run<T>(mode: IDBTransactionMode, action: (plays: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openOutboxDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(PLAYS_STORE, mode);
      const request = action(transaction.objectStore(PLAYS_STORE));
      transaction.oncomplete = () => resolve(request.result);
      // A quota error aborts the transaction.
      transaction.onabort = () => reject(transaction.error ?? new Error('indexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

/** The outbox kept in its IndexedDB database. Every call rejects where IndexedDB is missing or blocked. */
export function createIndexedDBOutboxStore(): OutboxStore {
  return {
    ids: async () =>
      (await run('readonly', (plays) => plays.getAllKeys())).filter((key): key is string => typeof key === 'string'),
    read: (id) => run<unknown>('readonly', (plays) => plays.get(id)),
    write: async (id, entry) => {
      await run('readwrite', (plays) => plays.put(entry, id));
    },
    remove: (id) => run('readwrite', (plays) => plays.delete(id)),
  };
}
