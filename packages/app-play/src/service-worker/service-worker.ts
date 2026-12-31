// The player's service worker, served as `/sw.js` (docs/player-browser.md, "Installing the player"). The build bundles this
// file on its own and writes the precache manifest into it (`scripts/service-worker-plugin.ts`); the rules it applies
// are `routes.ts`.
//
// Install precaches the shell of this deploy into a cache of its own, and alongside it the ffmpeg core and the UI fonts,
// so an installed player decodes legacy BGA video and shows its fonts offline from the start; those two are kept on a
// best-effort basis and never fail the install. The new worker then waits, as browsers do by
// default, until every tab of the player has closed, and takes over at the next start, when activation drops the
// caches of earlier deploys. Page loads go to the network first, so an online start always gets the latest deploy even
// before its worker takes over; only an offline (or very slow) start falls back to the cached shell.
//
// It imports only types from outside this directory: the bundle has to be a single classic script.

import {
  FONT_CACHE_NAME,
  NAVIGATION_TIMEOUT_MS,
  SHELL_URL,
  SOUND_FONT_CACHE_NAME,
  ffmpegCoreCacheName,
  ffmpegCoreURLs,
  isCacheableResponse,
  routeRequest,
  shellCacheName,
  staleCacheNames,
  staleFontURLs,
  staleSoundFontURLs,
  type PrecacheManifest,
} from './routes.ts';
import type { CacheName, PlayerCaches } from '../player-storage.ts';

/** Written by the build (`scripts/service-worker-plugin.ts`). */
declare const __BE_MUSIC_SW_MANIFEST__: PrecacheManifest;

// The worker scope's events, declared here: the player's TypeScript program uses the DOM library, not `webworker`.
interface ExtendableEventLike extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEventLike extends ExtendableEventLike {
  readonly request: Request;
  respondWith(response: Response | Promise<Response>): void;
}
interface ServiceWorkerScopeLike {
  readonly location: Location;
  readonly clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEventLike) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEventLike) => void): void;
}

const scope = self as unknown as ServiceWorkerScopeLike;
const playerCaches: PlayerCaches = caches;
const manifest = __BE_MUSIC_SW_MANIFEST__;
const shellCache = shellCacheName(manifest.version);
const precached = new Set(manifest.urls);
const origin = scope.location.origin;

scope.addEventListener('install', (event) => {
  // `reload` skips the HTTP cache, so the shell is this deploy's bytes, not a copy the browser kept.
  const shell = playerCaches
    .open(shellCache)
    .then((cache) => cache.addAll(manifest.urls.map((url) => new Request(url, { cache: 'reload' }))));
  event.waitUntil(
    Promise.all([shell, precacheFFmpegCore().catch(() => undefined), precacheFonts().catch(() => undefined)]),
  );
});

/** Caches the ffmpeg core of this build's version, unless an earlier install already did. */
async function precacheFFmpegCore(): Promise<void> {
  const cache = await playerCaches.open(ffmpegCoreCacheName(manifest.ffmpegCoreVersion));
  const missing: string[] = [];
  for (const url of ffmpegCoreURLs(manifest.ffmpegCoreVersion)) {
    if ((await cache.match(url)) === undefined) missing.push(url);
  }
  if (missing.length > 0) await cache.addAll(missing);
}

/** Caches the UI fonts' files that an earlier install has not cached already, a few at a time. */
async function precacheFonts(): Promise<void> {
  const cache = await playerCaches.open(FONT_CACHE_NAME);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < manifest.fontFiles.length) {
      const url = manifest.fontFiles[next++]!;
      if ((await cache.match(url)) !== undefined) continue;
      const file = await fetch(url).catch(() => undefined);
      if (file !== undefined && isCacheableResponse(file)) await cache.put(url, file);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

/** Drops the font files of earlier builds that this one no longer names. */
async function dropStaleFonts(): Promise<void> {
  const cache = await playerCaches.open(FONT_CACHE_NAME);
  const cached = (await cache.keys()).map((request) => request.url);
  await Promise.all(staleFontURLs(cached, manifest.fontFiles).map((url) => cache.delete(url)));
}

scope.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(staleCacheNames(names, manifest).map((name) => caches.delete(name))))
      .then(() => dropStaleFonts().catch(() => undefined))
      // The first install takes over the page that registered it, so the rest of that visit fills the caches too.
      .then(() => scope.clients.claim()),
  );
});

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const route = routeRequest(
    {
      url: request.url,
      method: request.method,
      mode: request.mode,
      destination: request.destination,
      hasRange: request.headers.has('range'),
    },
    origin,
    precached,
  );
  switch (route) {
    case 'network':
      return;
    case 'shell-navigation':
      event.respondWith(loadPage(request));
      return;
    case 'font-file':
      event.respondWith(cacheFirst(request, FONT_CACHE_NAME));
      return;
    case 'ffmpeg-core':
      event.respondWith(cacheFirst(request, ffmpegCoreCacheName(manifest.ffmpegCoreVersion)));
      return;
    case 'soundfont':
      event.respondWith(cacheFirst(request, SOUND_FONT_CACHE_NAME));
      event.waitUntil(dropStaleSoundFonts(request.url).catch(() => undefined));
      return;
    case 'precached':
    case 'hashed-asset':
      event.respondWith(cacheFirst(request, shellCache));
      return;
  }
});

/** Keeps the SoundFont cache to the font asked for: an earlier build's font goes once a newer one is used. */
async function dropStaleSoundFonts(current: string): Promise<void> {
  const cache = await playerCaches.open(SOUND_FONT_CACHE_NAME);
  const cached = (await cache.keys()).map((request) => request.url);
  await Promise.all(staleSoundFontURLs(cached, current).map((url) => cache.delete(url)));
}

/** Network first; the cached shell when the network fails, or when it has not answered in time and a shell is cached. */
async function loadPage(request: Request): Promise<Response> {
  const network = fetch(request);
  const cached = await playerCaches.open(shellCache).then((cache) => cache.match(SHELL_URL));
  if (cached === undefined) return network;
  // A network failure after the timeout already served the shell is expected, not an error to report.
  network.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Response>((resolve) => {
    timer = setTimeout(() => resolve(cached), NAVIGATION_TIMEOUT_MS);
  });
  try {
    return await Promise.race([network, timeout]);
  } catch {
    return cached;
  } finally {
    clearTimeout(timer);
  }
}

async function cacheFirst(request: Request, name: CacheName): Promise<Response> {
  const cache = await playerCaches.open(name);
  const cached = await cache.match(request);
  if (cached !== undefined) return cached;
  const response = await fetch(request);
  if (isCacheableResponse(response)) await cache.put(request, response.clone());
  return response;
}
