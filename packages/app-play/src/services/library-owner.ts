// One owner per page. A change of session requires a fresh selection tree and fresh in-memory stores. The registry of
// `player-storage.ts` says which stored values each owner has of their own; only this module puts the owner in a name.
import {
  DATABASES,
  LOCAL_STORAGE,
  type DatabaseName,
  type PlayerStorage,
  type StorageKey,
  type StorageName,
  type StoragePrefix,
  type StoredKey,
} from '../player-storage.ts';

const GUEST = 'guest';

export function libraryOwner(session: unknown): string | undefined {
  if (session === null) return GUEST;
  const id = (session as { user?: { id?: unknown } } | undefined)?.user?.id;
  return typeof id === 'string' && id ? accountOwner(id) : undefined;
}

/** The owner of what the account or guest `subject` keeps. */
export function accountOwner(subject: string): string {
  return 'account-' + encodeURIComponent(subject);
}

/** Whose page it is, as the service answers. */
export interface PageOwner {
  readonly owner: string;
  /** The guests Accounts has merged into the account, by subject: a signed claim, which the browser cannot make up. */
  readonly linkedGuests: readonly string[];
}

export async function readLibraryOwner(doFetch: typeof fetch = fetch): Promise<PageOwner | undefined> {
  try {
    const response = await doFetch('/api/auth/get-session', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    const session: unknown = response.ok ? await response.json() : undefined;
    const owner = libraryOwner(session);
    if (owner === undefined) return undefined;
    const linked = (session as { user?: { linkedGuests?: unknown } } | null)?.user?.linkedGuests;
    return {
      owner,
      linkedGuests: Array.isArray(linked)
        ? linked.filter((id): id is string => typeof id === 'string' && id !== '')
        : [],
    };
  } catch {
    return undefined;
  }
}

export const LOCAL_OWNER = 'local-only';
export const UNVERIFIED_OWNER = 'unverified';
let owner: string | undefined;

/** A database each owner has of their own. */
export type AccountDatabase = {
  [Name in DatabaseName]: (typeof DATABASES)[Name] extends { scope: 'account' } ? Name : never;
}[DatabaseName];

export function setLibraryOwner(value: string | undefined): void {
  owner = value;
}

export function currentLibraryOwner(): string | undefined {
  return owner;
}

/** The name of a database in this browser: an account's has the owner behind it, and none while that is unknown. */
export function databaseName(name: DatabaseName): string | undefined {
  if (DATABASES[name].scope === 'device') return name;
  return owner === undefined || owner === UNVERIFIED_OWNER ? undefined : name + ':' + owner;
}

/** Opens a database of the player at the version the registry gives. Throws for an account's while its owner is unknown. */
export function openPlayerDatabase(name: DatabaseName, factory: IDBFactory = indexedDB): IDBOpenDBRequest {
  const stored = databaseName(name);
  if (stored === undefined) throw new Error(`No verified owner for ${name}.`);
  return factory.open(stored, DATABASES[name].version);
}

/** Opens an account's database as `of` left it; nothing when `of` has none, which is not made. */
export function openDatabaseOf(name: AccountDatabase, of: string): Promise<IDBDatabase | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name + ':' + of);
    let missing = false;
    request.onupgradeneeded = () => {
      missing = true;
      request.transaction!.abort();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      missing ? resolve(undefined) : reject(request.error ?? new Error('indexedDB open failed'));
  });
}

/** Deletes an account's database of `of`, as soon as no tab has it open. */
export function deleteDatabaseOf(name: AccountDatabase, of: string): void {
  indexedDB.deleteDatabase(name + ':' + of);
}

const OWNER_PREFIX = 'be-music.owner:';

function ownerPrefix(): string {
  return owner ? OWNER_PREFIX + owner + ':' : '';
}

/** The key `name` is stored under for the page's owner. A prefix takes what the key is for as `detail`. */
export function storageKey(name: Exclude<StorageName, StoragePrefix>): StorageKey;
export function storageKey(name: StoragePrefix, detail: string): StorageKey;
export function storageKey(name: StorageName, detail = ''): StorageKey {
  return ((LOCAL_STORAGE[name].scope === 'account' ? ownerPrefix() : '') + name + detail) as StorageKey;
}

/**
 * The key every owner shared before each had their own, for an account's `name`. A browser's first owner takes over what
 * it holds ({@link mayImportDeviceSources}).
 */
export function formerSharedKey(name: Exclude<StorageName, StoragePrefix>): StorageKey {
  return name as string as StorageKey;
}

/** A value of another owner: its name, what a prefix is for, and the key it is stored under. */
export interface OwnedValue {
  readonly name: StorageName;
  readonly detail: string;
  readonly key: StorageKey;
}

/** The values of `of` in `storage` that the registry names. One it does not name is a newer player's. */
export function valuesOf(of: string, storage: Pick<PlayerStorage, 'key' | 'length'>): OwnedValue[] {
  const prefix = OWNER_PREFIX + of + ':';
  const values: OwnedValue[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const text = key.slice(prefix.length);
    const name = Object.hasOwn(LOCAL_STORAGE, text) ? text : text.slice(0, text.indexOf(':') + 1);
    if (Object.hasOwn(LOCAL_STORAGE, name))
      values.push({ name: name as StorageName, detail: text.slice(name.length), key: key as StorageKey });
  }
  return values;
}

export function visibleLibraryKey(key: string): boolean {
  return !key.startsWith(OWNER_PREFIX) || (owner !== undefined && key.startsWith(ownerPrefix()));
}

/** What the registry says of `key`, a key as the page's owner stores it; nothing for another owner's or app's. */
export function registeredKey(key: string): StoredKey | undefined {
  const prefix = ownerPrefix();
  const name = key.startsWith(prefix) ? key.slice(prefix.length) : key;
  const keys: Readonly<Record<string, StoredKey>> = LOCAL_STORAGE;
  return keys[name] ?? keys[name.slice(0, name.indexOf(':') + 1)];
}

export const OPTION_SETTINGS_STORAGE_KEY = 'be-music.option-settings';

/**
 * Whether the keys every owner shares may be read into the current owner's document. Older clients mirrored the last
 * profile's settings and source URLs into them, so once any owner has a document they may be another profile's: only the
 * first owner of this browser takes them. Inspects key names only, not other players' documents.
 */
export function mayImportDeviceSources(
  storage: Pick<PlayerStorage, 'getItem'> & Partial<Pick<PlayerStorage, 'key' | 'length'>>,
): boolean {
  if (owner === UNVERIFIED_OWNER) return false;
  for (let index = 0; index < (storage.length ?? 0); index++) {
    const name = storage.key?.(index);
    if (name?.startsWith(OWNER_PREFIX) && name.endsWith(':' + OPTION_SETTINGS_STORAGE_KEY)) return false;
  }
  return true;
}

export function readSourceSetting(
  storage: (Pick<PlayerStorage, 'getItem'> & Partial<Pick<PlayerStorage, 'key' | 'length'>>) | undefined,
  name: Exclude<StorageName, StoragePrefix>,
  field: 'externalSources' | 'bemuseServerURLs' | 'courseTableURLs' | 'removedDefaultCourseTableURLs',
): string | null {
  if (!storage || owner === UNVERIFIED_OWNER) return null;
  const raw = storage.getItem(storageKey(name));
  if (raw !== null || !owner) return raw;
  let saved = storage.getItem(storageKey(OPTION_SETTINGS_STORAGE_KEY));
  if (saved === null) {
    if (!mayImportDeviceSources(storage)) return null;
    const legacy = storage.getItem(formerSharedKey(name));
    if (legacy !== null) return legacy;
    saved = storage.getItem(formerSharedKey(OPTION_SETTINGS_STORAGE_KEY));
    if (saved === null) return null;
  }
  try {
    const document = JSON.parse(saved) as { version?: unknown; settings?: Record<string, unknown> };
    const list =
      document?.version === LOCAL_STORAGE[OPTION_SETTINGS_STORAGE_KEY].document.version
        ? document.settings?.[field]
        : undefined;
    return Array.isArray(list) ? JSON.stringify(list) : null;
  } catch {
    return null;
  }
}
