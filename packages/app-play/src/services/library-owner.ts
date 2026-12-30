// One owner per page. A change of session requires a fresh selection tree and fresh in-memory stores.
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

export const LOCAL_ONLY_KEY = 'be-music.local-only';
export const LOCAL_OWNER = 'local-only';
export const UNVERIFIED_OWNER = 'unverified';
let owner: string | undefined;

export function setLibraryOwner(value: string | undefined): void {
  owner = value;
}

export function currentLibraryOwner(): string | undefined {
  return owner;
}

export const RECENT_DATABASE = 'be-music-recent-plays';

export function recentDatabase(): string | undefined {
  return owner === undefined || owner === UNVERIFIED_OWNER ? undefined : RECENT_DATABASE + ':' + owner;
}

const OWNER_PREFIX = 'be-music.owner:';
export function libraryKey(key: string): string {
  return owner ? OWNER_PREFIX + owner + ':' + key : key;
}

export function visibleLibraryKey(key: string): boolean {
  return !key.startsWith(OWNER_PREFIX) || (owner !== undefined && key.startsWith(libraryKey('')));
}

/** `key` without the current owner's prefix: the inverse of {@link libraryKey}. */
export function unscopedLibraryKey(key: string): string {
  const prefix = libraryKey('');
  return key.startsWith(prefix) ? key.slice(prefix.length) : key;
}

export const OPTION_SETTINGS_STORAGE_KEY = 'be-music.option-settings';

/**
 * Whether the keys every owner shares may be read into the current owner's document. Older clients mirrored the last
 * profile's settings and source URLs into them, so once any owner has a document they may be another profile's: only the
 * first owner of this browser takes them. Inspects key names only, not other players' documents.
 */
export function mayImportDeviceSources(
  storage: Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'key' | 'length'>>,
): boolean {
  if (owner === UNVERIFIED_OWNER) return false;
  for (let index = 0; index < (storage.length ?? 0); index++) {
    const name = storage.key?.(index);
    if (name?.startsWith(OWNER_PREFIX) && name.endsWith(':' + OPTION_SETTINGS_STORAGE_KEY)) return false;
  }
  return true;
}

export function readSourceSetting(
  storage: (Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'key' | 'length'>>) | undefined,
  key: string,
  field: 'externalSources' | 'bemuseServerURLs' | 'courseTableURLs' | 'removedDefaultCourseTableURLs',
): string | null {
  if (!storage || owner === UNVERIFIED_OWNER) return null;
  const raw = storage.getItem(libraryKey(key));
  if (raw !== null || !owner) return raw;
  let saved = storage.getItem(libraryKey(OPTION_SETTINGS_STORAGE_KEY));
  if (saved === null) {
    if (!mayImportDeviceSources(storage)) return null;
    const legacy = storage.getItem(key);
    if (legacy !== null) return legacy;
    saved = storage.getItem(OPTION_SETTINGS_STORAGE_KEY);
    if (saved === null) return null;
  }
  try {
    const document = JSON.parse(saved) as { version?: unknown; settings?: Record<string, unknown> };
    const list = document?.version === 0 ? document.settings?.[field] : undefined;
    return Array.isArray(list) ? JSON.stringify(list) : null;
  } catch {
    return null;
  }
}
