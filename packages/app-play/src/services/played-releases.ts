/**
 * Registry releases played from a link without adding them to the library (`notePlayedRelease`: the Registry's play
 * dialog left "Add to library" unchecked). The player keeps the latest ones in this browser, so Options → Library can
 * still add them later.
 */

/** A release played without adding it. */
export interface PlayedRelease {
  manifestURL: string;
  trackId: string;
  title: string;
  artist: string;
}

/** How many it keeps, newest first. */
export const MAX_PLAYED_RELEASES = 20;

export const PLAYED_RELEASES_STORAGE_KEY = 'be-music:played-releases';

/** Fired on `window` when the list changes, so an open Options panel redraws. */
export const PLAYED_RELEASES_EVENT = 'be-music:played-releases-change';

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** Stored entries, keeping well-formed ones with distinct tracks, at most {@link MAX_PLAYED_RELEASES}. */
export function parsePlayedReleases(value: unknown): PlayedRelease[] {
  if (!Array.isArray(value)) return [];
  const releases: PlayedRelease[] = [];
  for (const item of value) {
    const { manifestURL, trackId, title, artist } = (item ?? {}) as Partial<Record<keyof PlayedRelease, unknown>>;
    if (!isText(manifestURL) || !isText(trackId) || !isText(title) || typeof artist !== 'string') continue;
    if (releases.some((release) => release.trackId === trackId)) continue;
    releases.push({ manifestURL, trackId, title, artist });
    if (releases.length === MAX_PLAYED_RELEASES) break;
  }
  return releases;
}

/** `releases` with `played` first, replacing an earlier entry of its track. */
export function withPlayedRelease(releases: readonly PlayedRelease[], played: PlayedRelease): PlayedRelease[] {
  return [played, ...releases.filter((release) => release.trackId !== played.trackId)].slice(0, MAX_PLAYED_RELEASES);
}

/** `releases` without the entry of `trackId`. */
export const withoutPlayedRelease = (releases: readonly PlayedRelease[], trackId: string): PlayedRelease[] =>
  releases.filter((release) => release.trackId !== trackId);

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const storage = (): Store | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export function readPlayedReleases(store: Store | undefined = storage()): PlayedRelease[] {
  try {
    return parsePlayedReleases(JSON.parse(store?.getItem(PLAYED_RELEASES_STORAGE_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

function store(releases: PlayedRelease[], target: Store | undefined): void {
  try {
    target?.setItem(PLAYED_RELEASES_STORAGE_KEY, JSON.stringify(releases));
  } catch {
    // Full or blocked storage: the list is a convenience, the play goes on.
  }
  globalThis.dispatchEvent?.(new Event(PLAYED_RELEASES_EVENT));
}

export function rememberPlayedRelease(played: PlayedRelease, target: Store | undefined = storage()): void {
  store(withPlayedRelease(readPlayedReleases(target), played), target);
}

export function forgetPlayedRelease(trackId: string, target: Store | undefined = storage()): void {
  const releases = readPlayedReleases(target);
  if (releases.some((release) => release.trackId === trackId)) store(withoutPlayedRelease(releases, trackId), target);
}
