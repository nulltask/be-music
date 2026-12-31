// The player's service worker rules (docs/player-browser.md, "Installing the player"): which request it answers and how,
// and the caches it keeps. Pure, so the rules are tested in Node; `service-worker.ts` applies them.
//
// The worker only touches what makes the app shell start offline (with the ffmpeg core and the UI fonts). Everything dynamic goes straight to the network and
// is never cached: the Worker's own routes (`/api/*` with sign-in, accounts, player settings and the Scoreboard API,
// `/__url-load-proxy`), the embed page (`/embed/`), the archives a `?music=` / `?skin=` link loads (through the proxy or
// cross-origin), every request that is not a GET, range requests, and every cross-origin request.

import type { CacheName } from '../player-storage.ts';

/** What the build hands the service worker (`scripts/service-worker-plugin.ts`). */
export interface PrecacheManifest {
  /** Changes whenever a precached file's bytes change; names the shell cache, so each deploy gets its own. */
  version: string;
  /** Same-origin paths cached on install: the shell's HTML (`/`), its hashed assets, the icons and the manifest. */
  urls: readonly string[];
  /** The `@ffmpeg/core` version the build serves under `/ffmpeg-core/<version>/`; names the ffmpeg core's cache. */
  ffmpegCoreVersion: string;
  /** Same-origin paths of the UI fonts' files, cached on install apart from the shell. */
  fontFiles: readonly string[];
}

/** How the service worker answers a request. */
export type RequestRoute =
  /** A page load: network first, the cached shell when the network fails or is too slow. */
  | 'shell-navigation'
  /** A precached file whose name has no hash (icons, the manifest): the cache, else the network. */
  | 'precached'
  /** A content-hashed build asset under `/assets/`: the cache, else the network, kept for later. */
  | 'hashed-asset'
  /** The ffmpeg.wasm core: cached on install (or on first use if that failed), by the core's version. */
  | 'ffmpeg-core'
  /** The default SoundFont of KaleidBeat `.bmd` charts: cached when a chart first needs it, by its file name. */
  | 'soundfont'
  /** A UI font file (content-hashed, under `/assets/`): the fonts' own cache, else the network, kept for later. */
  | 'font-file'
  /** Not handled: the browser fetches it as if there were no service worker. */
  | 'network';

/** The parts of a request the rules read. */
export interface RequestFacts {
  url: string;
  method: string;
  /** `Request.mode` (`navigate` for a page load). */
  mode: string;
  /** `Request.destination` (`document` for a top-level page). */
  destination: string;
  /** Whether the request carries a `Range` header (media streaming), which the Cache API cannot answer. */
  hasRange: boolean;
}

/** Every cache this worker creates starts with this, so activation can drop the ones a deploy no longer uses. */
export const CACHE_PREFIX = 'be-music-play-';
/**
 * The UI fonts' cache. The files are content-hashed and seldom change, and there are a few hundred of them, so they have
 * a cache that outlives deploys instead of a place in each deploy's shell; activation drops the files a new build no
 * longer names ({@link staleFontURLs}).
 */
export const FONT_CACHE_NAME = 'be-music-play-fonts-v0' satisfies CacheName;
/** The cache key of the app shell's HTML. */
export const SHELL_URL = '/';
/**
 * The cache of the default SoundFont (`DEFAULT_SOUND_FONT.servedPath` in `@be-music/audio-synth`). The file's name
 * carries what it was built from, so the cache outlives deploys and holds the one font fetched last
 * ({@link staleSoundFontURLs}).
 */
export const SOUND_FONT_CACHE_NAME = 'be-music-play-soundfont-v0' satisfies CacheName;
/** How long a page load waits for the network before it serves the cached shell. */
export const NAVIGATION_TIMEOUT_MS = 5000;

/** Same-origin paths that are dynamic: the Worker's routes and the embed page, which stays outside the app. */
const NETWORK_ONLY_PREFIXES = ['/api/', '/__url-load-proxy', '/embed/'];
const NETWORK_ONLY_PATHS = new Set(['/api', '/embed', '/sw.js', '/session-renewed']);

/** The cache of one deploy's shell. */
export function shellCacheName(version: string): CacheName {
  return `be-music-play-shell-${version}`;
}

/** The ffmpeg.wasm core the player loads (`FFMPEG_CORE_URL` / `FFMPEG_WASM_URL` in player-browser), cached on install. */
export function ffmpegCoreURLs(ffmpegCoreVersion: string): string[] {
  return ['ffmpeg-core.js', 'ffmpeg-core.wasm'].map((name) => `/ffmpeg-core/${ffmpegCoreVersion}/${name}`);
}

/**
 * The cache of one `@ffmpeg/core` version. Named `ffmpeg-core-` rather than the earlier `ffmpeg-`, so activation drops
 * the caches that hold the core under its earlier URLs, which had no version.
 */
export function ffmpegCoreCacheName(ffmpegCoreVersion: string): CacheName {
  return `be-music-play-ffmpeg-core-${ffmpegCoreVersion}`;
}

/** The caches a worker built from `manifest` keeps; activation deletes every other cache of this worker. */
export function currentCacheNames(manifest: PrecacheManifest): CacheName[] {
  return [
    shellCacheName(manifest.version),
    ffmpegCoreCacheName(manifest.ffmpegCoreVersion),
    FONT_CACHE_NAME,
    SOUND_FONT_CACHE_NAME,
  ];
}

/** The caches to delete on activation: this worker's caches from earlier deploys. Other caches on the origin stay. */
export function staleCacheNames(existing: readonly string[], manifest: PrecacheManifest): string[] {
  const keep = new Set<string>(currentCacheNames(manifest));
  return existing.filter((name) => name.startsWith(CACHE_PREFIX) && !keep.has(name));
}

function isNetworkOnlyPath(pathname: string): boolean {
  return NETWORK_ONLY_PATHS.has(pathname) || NETWORK_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/** A path that names a file (`/favicon.svg`) rather than a page of the app (`/`, `/anything`). */
function looksLikeFile(pathname: string): boolean {
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  return last.includes('.') && !last.endsWith('.html');
}

/**
 * How the service worker answers `request` on the page origin `origin`, given the paths it precached.
 *
 * A page load of the app (any path the Worker answers with the shell, query string and all, so `/?music=…` too) is
 * `shell-navigation`; build assets, precached files, the ffmpeg core and the UI fonts are cached; the rest is `network`.
 */
export function routeRequest(request: RequestFacts, origin: string, precached: ReadonlySet<string>): RequestRoute {
  if (request.method !== 'GET' || request.hasRange) return 'network';
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return 'network';
  }
  if (url.origin !== origin) return 'network';
  const { pathname } = url;
  if (isNetworkOnlyPath(pathname)) return 'network';
  if (request.mode === 'navigate') {
    return request.destination === 'document' && !looksLikeFile(pathname) ? 'shell-navigation' : 'network';
  }
  if (pathname.startsWith('/assets/')) return pathname.endsWith('.woff2') ? 'font-file' : 'hashed-asset';
  if (pathname.startsWith('/ffmpeg-core/')) return url.search === '' ? 'ffmpeg-core' : 'network';
  if (pathname.startsWith('/soundfont/')) return url.search === '' ? 'soundfont' : 'network';
  if (precached.has(pathname + url.search)) return 'precached';
  return 'network';
}

/** The SoundFonts to drop from the cache once `current` is asked for: every other one, as a newer build names its own. */
export function staleSoundFontURLs(cached: readonly string[], current: string): string[] {
  return cached.filter((url) => url !== current);
}

/** The cached font files to drop on activation: those the build's `fontFiles` no longer name. */
export function staleFontURLs(cached: readonly string[], fontFiles: readonly string[]): string[] {
  const current = new Set(fontFiles);
  return cached.filter((url) => !current.has(new URL(url).pathname));
}

/** Whether a network response may be stored: a complete, successful answer whose body can be read back. */
export function isCacheableResponse(response: { status: number; type: string }): boolean {
  return (
    response.status === 200 && (response.type === 'basic' || response.type === 'cors' || response.type === 'default')
  );
}
