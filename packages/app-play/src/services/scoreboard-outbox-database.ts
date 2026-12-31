// Where the plays on their way to the Scoreboard, and the bests it has taken, are kept (`scoreboard-outbox.ts`): in
// IndexedDB, since a replay with its chart documents is too large for `localStorage`.
import type { OutboxStore } from '../scoreboard-outbox.ts';
import { openPlayerDatabase } from './library-owner.ts';

export const OUTBOX_DB_NAME = 'be-music-scoreboard-outbox';
const PLAYS_STORE = 'plays';
const BESTS_STORE = 'bests';
const PLACE_INDEX = 'place';
/** `OutboxPlace` of a stored play. */
const PLACE_KEY_PATH = ['owner', 'standing.ruleset', 'standing.board', 'standing.chartFingerprint'];

function openOutboxDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = openPlayerDatabase(OUTBOX_DB_NAME);
    open.onupgradeneeded = () => {
      const stores = open.result.objectStoreNames;
      const plays = stores.contains(PLAYS_STORE)
        ? open.transaction!.objectStore(PLAYS_STORE)
        : open.result.createObjectStore(PLAYS_STORE);
      if (!plays.indexNames.contains(PLACE_INDEX)) plays.createIndex(PLACE_INDEX, PLACE_KEY_PATH);
      if (!stores.contains(BESTS_STORE)) open.result.createObjectStore(BESTS_STORE);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('indexedDB open failed'));
    open.onblocked = () => reject(new Error('indexedDB open blocked'));
  });
}

/** Runs one action in a transaction of its own; answers its request's result once the transaction is complete. */
async function run<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openOutboxDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = action(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      // A quota error aborts the transaction.
      transaction.onabort = () => reject(transaction.error ?? new Error('indexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

/**
 * Makes the plays and bests of the guest `from` those of the account `to`, which the Scoreboard has given what the guest
 * sent it. All at once or not at all, so a play waits under one of them only, and is sent once.
 */
export async function moveOutbox(from: string, to: string): Promise<void> {
  const db = await openOutboxDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([PLAYS_STORE, BESTS_STORE], 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('indexedDB transaction aborted'));
      const plays = transaction.objectStore(PLAYS_STORE).openCursor();
      plays.onsuccess = () => {
        const cursor = plays.result;
        if (cursor === null) return;
        const entry = cursor.value as { owner?: unknown } | null;
        if (entry?.owner === from) cursor.update({ ...entry, owner: to });
        cursor.continue();
      };
      const bests = transaction.objectStore(BESTS_STORE);
      // An array sorts after every shorter one it starts with, and after every text.
      const theirs = bests.openCursor(IDBKeyRange.bound([from], [from, []]));
      theirs.onsuccess = () => {
        const cursor = theirs.result;
        if (cursor === null) return;
        const exScore: unknown = cursor.value;
        const place = [to, ...(cursor.key as string[]).slice(1)];
        const read = bests.get(place);
        read.onsuccess = () => {
          if (typeof exScore === 'number' && !(typeof read.result === 'number' && read.result >= exScore))
            bests.put(exScore, place);
        };
        cursor.delete();
        cursor.continue();
      };
    });
  } finally {
    db.close();
  }
}

/** The outbox kept in its IndexedDB database. Every call rejects where IndexedDB is missing or blocked. */
export function createIndexedDBOutboxStore(): OutboxStore {
  return {
    ids: async () =>
      (await run(PLAYS_STORE, 'readonly', (plays) => plays.getAllKeys())).filter(
        (key): key is string => typeof key === 'string',
      ),
    read: (id) => run<unknown>(PLAYS_STORE, 'readonly', (plays) => plays.get(id)),
    write: async (id, entry) => {
      await run(PLAYS_STORE, 'readwrite', (plays) => plays.put(entry, id));
    },
    remove: (id) => run(PLAYS_STORE, 'readwrite', (plays) => plays.delete(id)),
    waitingAt: (place) =>
      run<unknown[]>(PLAYS_STORE, 'readonly', (plays) => plays.index(PLACE_INDEX).getAll([...place])),
    best: (place) => run<unknown>(BESTS_STORE, 'readonly', (bests) => bests.get([...place])),
    raiseBest: async (place, exScore) => {
      await run<unknown>(BESTS_STORE, 'readwrite', (bests) => {
        // Read and written in one transaction: two tabs cannot lower it.
        const read = bests.get([...place]);
        read.onsuccess = () => {
          if (typeof read.result !== 'number' || read.result < exScore) bests.put(exScore, [...place]);
        };
        return read;
      });
    },
  };
}
