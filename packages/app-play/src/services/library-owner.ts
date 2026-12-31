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
  return typeof id === 'string' && id ? 'account-' + encodeURIComponent(id) : undefined;
}

export async function readLibraryOwner(doFetch: typeof fetch = fetch): Promise<string | undefined> {
  try {
    const response = await doFetch('/api/auth/get-session', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    return response.ok ? libraryOwner(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

export const LOCAL_OWNER = 'local-only';
export const UNVERIFIED_OWNER = 'unverified';
let owner: string | undefined;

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
