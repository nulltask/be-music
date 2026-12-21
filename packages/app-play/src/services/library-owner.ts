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
