// The Registry Courses the player added, kept on this device in IndexedDB (select-library spec §7): each by its
// issuer, Course ID and revision, with the definition the Registry published, apart from the player's own courses
// (`course-maker-store.ts`), so a reload lists it under the Registry's course folders again (ADR 0062).

import { DATABASES } from '../player-storage.ts';
import { openPlayerDatabase } from './library-owner.ts';
import { registryCourseDefinition, type RegistryCourse } from './registry-library.ts';

/**
 * The stored record's revision. `0` while the shape is still being defined: it may change incompatibly without the
 * number moving. Any other stamp is unreadable.
 */
const STORE_VERSION = DATABASES['be-music-registry-courses'].records;
const STORE_NAME = 'courses';

/** A Registry Course the player added: the revision kept, the Registry that issued it and when it was added. */
export interface SavedRegistryCourse extends RegistryCourse {
  /** The issuing Registry's origin (`issuer` in its catalogs). */
  readonly issuer: string;
  /** When the player added it, or last took a newer revision (epoch milliseconds). */
  readonly addedAt: number;
}

interface StoredRegistryCourse {
  version: number;
  issuer: string;
  courseId: string;
  revision: number;
  courseFingerprint: string;
  name: string;
  definition: unknown;
  addedAt: number;
}

/** The key a saved course is kept under: one record per Course of each Registry. */
export const registryCourseKey = (issuer: string, courseId: string): string => `${issuer} ${courseId}`;

/** The stored record of `saved`: the Registry's definition as published, not the course read from it. */
export function serializeRegistryCourse(saved: SavedRegistryCourse): StoredRegistryCourse {
  const { issuer, courseId, revision, courseFingerprint, name, definition, addedAt } = saved;
  return { version: STORE_VERSION, issuer, courseId, revision, courseFingerprint, name, definition, addedAt };
}

/** Reads a stored record back, reading its course from the definition again; `undefined` for anything unreadable. */
export function parseRegistryCourse(value: unknown): SavedRegistryCourse | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const stored = value as Partial<StoredRegistryCourse>;
  const { issuer, courseId, revision, courseFingerprint, name, definition, addedAt } = stored;
  if (
    stored.version !== STORE_VERSION ||
    typeof issuer !== 'string' ||
    typeof courseId !== 'string' ||
    typeof revision !== 'number' ||
    typeof courseFingerprint !== 'string' ||
    typeof name !== 'string' ||
    typeof addedAt !== 'number'
  ) {
    return undefined;
  }
  const course = registryCourseDefinition({ name, currentRevision: { definition } });
  if (course === undefined) return undefined;
  return { issuer, courseId, revision, courseFingerprint, name, definition, addedAt, course };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = openPlayerDatabase('be-music-registry-courses');
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
  });
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, mode);
        const request = action(transaction.objectStore(STORE_NAME));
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

/** Where the added Registry Courses are kept: IndexedDB in a page, an in-memory stand-in in tests. */
export interface RegistryCourseStore {
  readAll(): Promise<SavedRegistryCourse[]>;
  put(saved: SavedRegistryCourse): Promise<void>;
  delete(issuer: string, courseId: string): Promise<void>;
}

/** The store in this page's IndexedDB; a page without it (a private window, blocked storage) keeps none. */
export const indexedDBRegistryCourseStore: RegistryCourseStore = {
  async readAll() {
    if (typeof indexedDB === 'undefined') return [];
    const values = await run<unknown[]>('readonly', (store) => store.getAll());
    return values.flatMap((value) => parseRegistryCourse(value) ?? []);
  },
  async put(saved) {
    if (typeof indexedDB === 'undefined') return;
    await run('readwrite', (store) =>
      store.put(serializeRegistryCourse(saved), registryCourseKey(saved.issuer, saved.courseId)),
    );
  },
  async delete(issuer, courseId) {
    if (typeof indexedDB === 'undefined') return;
    await run('readwrite', (store) => store.delete(registryCourseKey(issuer, courseId)));
  },
};
