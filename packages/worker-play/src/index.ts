/// <reference types="@cloudflare/workers-types" />

// The Player Worker (`play` on `play.be-music.app`, docs/services.md), serving the web player that
// `@be-music/app-play` builds.
//
// `/api/*` goes to the Scoreboard Worker through the `SCOREBOARD` Service Binding, so the player's API requests and
// host-only OIDC session stays on its own origin; the upstream receives only a resource-bound access token.
//
// Almost everything is served straight from Workers Static Assets (`env.ASSETS`; vite.config.ts copies the
// player's `dist`). The exceptions are the ffmpeg.wasm core under `/ffmpeg-core/`, the default SoundFont under
// `/soundfont/` and URL auto-load archives under `/__url-load-proxy`. The core lives in R2 because `ffmpeg-core.wasm`
// is ~31 MB, which blows past the 25 MiB per-file limit for Static Assets; the SoundFont (`bucket-files.ts`) is kept
// out of the repository and the build, and the deploy workflow puts it there. The URL proxy lets shared player links load cross-origin archive URLs even when the host does
// not send browser CORS headers. `assets.runWorkerFirst` (cloudflare.config.ts) routes both paths here before asset
// matching.
//
// The deploy workflow uploads the core of the pinned `@ffmpeg/core` version when the bucket lacks it (`cf:r2:sync`).

import { handleAuth, readLinkedGuests, readSession, type OIDCEnv } from '@be-music/service-auth-client';
import { playAppShortName, playAppTitle, retitleManifest } from '@be-music/app-play/app-title';
import { playEnvironment } from './app-environment.ts';
import { PLAY_AVATAR_PATH } from '@be-music/app-play/service-origins';
import { serveAvatar } from './avatars.ts';
import {
  FFMPEG_CORE_PREFIX,
  ffmpegCoreBucketKey,
  serveBucketFile,
  soundFontBucketKey,
  SOUND_FONT_PREFIX,
} from './bucket-files.ts';
import { linkPreviewMetaHTML } from './link-preview.ts';
import { serviceOriginsMetaHTML } from './service-origins.ts';
import { withCrossOriginIsolation } from './cross-origin-isolation.ts';
import { isScoreboardPath, librarySessionError } from './scoreboard-paths.ts';
import {
  handleLinkedGuests,
  handlePlayerSettings,
  PLAYER_SETTINGS_PATH,
  LIBRARY_PREFERENCES_PATH,
  LINKED_GUESTS_PATH,
} from './player-settings.ts';
import { withPWAAssetHeaders } from './pwa-assets.ts';
import { withSearchIndexing } from './search-indexing.ts';
import { serveStaticFile } from './static-files.ts';
import { serveURLLoadProxy } from './url-load-proxy.ts';

interface Env extends OIDCEnv {
  ASSETS: Fetcher;
  FFMPEG_CORE: R2Bucket;
  /** The Scoreboard Worker (`packages/app-scoreboard`) of the same environment. */
  SCOREBOARD: Fetcher;
  /** The Dashboard Worker, which runs Accounts (the OIDC issuer), of the same environment. */
  ACCOUNTS: Fetcher;
  /** `preview` or `production` (`app-environment.ts`). */
  PLAY_ENVIRONMENT?: string;
  LIBRARY_PREFERENCES_SYNC?: string;
}

const URL_LOAD_PROXY_PATH = '/__url-load-proxy';
const SESSION_RENEWED_PATH = '/session-renewed';

// `toBlobURL` (in @be-music/player-browser) re-wraps the fetched bytes in a blob with its own explicit MIME, so the
// Content-Type here is mostly cosmetic — but keeping it correct makes a direct fetch / debugging session behave sanely.
const CONTENT_TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  wasm: 'application/wasm',
};

async function serveFFmpegCore(request: Request, env: Env, pathname: string): Promise<Response> {
  const key = ffmpegCoreBucketKey(pathname);
  if (key === undefined) {
    return new Response('Not Found', { status: 404 });
  }

  // The path names the `@ffmpeg/core` version, so the bytes are safe to cache indefinitely.
  return serveBucketFile(request, env.FFMPEG_CORE, key, CONTENT_TYPES[key.slice(key.lastIndexOf('.') + 1)]);
}

/**
 * `response` retitled for the deployment this Worker serves (`@be-music/app-play/app-title`): the player page's title and the web app
 * manifest's names. Production, other paths and misses pass through untouched. The embed page is not installable and
 * keeps its own title.
 */
async function withEnvironmentTitle(pathname: string, response: Response, env: Env): Promise<Response> {
  const environment = playEnvironment(env);
  if (environment === 'production' || !response.ok) return response;
  if (pathname === '/manifest.webmanifest') {
    const served = new Response(retitleManifest(await response.text(), environment), response);
    served.headers.delete('content-length');
    return served;
  }
  const isPage = response.headers.get('content-type')?.startsWith('text/html') === true;
  if (!isPage || pathname.startsWith('/embed/')) return response;
  return new HTMLRewriter()
    .on('title', {
      element(element) {
        element.setInnerContent(playAppTitle(environment));
      },
    })
    .on('meta[name="apple-mobile-web-app-title"]', {
      element(element) {
        element.setAttribute('content', playAppShortName(environment));
      },
    })
    .transform(response);
}

/**
 * `response` with the sibling services' origins in its `<head>` when it is a page (`service-origins.ts`), so the
 * player links the Scoreboard and the Dashboard this deployment configures, and with what link previews show
 * (`link-preview.ts`).
 */
function withServiceOrigins(request: Request, response: Response, env: Env): Response {
  if (!response.ok || response.headers.get('content-type')?.startsWith('text/html') !== true) return response;
  // The embed is shown inside other pages, and nobody shares its address.
  const preview = new URL(request.url).pathname.startsWith('/embed/') ? '' : linkPreviewMetaHTML(request.url, env);
  const meta = serviceOriginsMetaHTML(env) + preview;
  return new HTMLRewriter()
    .on('head', {
      element(element) {
        element.append(meta, { html: true });
      },
    })
    .transform(response);
}

/** The response to `request`, before the headers every response shares. */
async function route(request: Request, env: Env): Promise<Response> {
  const auth = await handleAuth(request, env);
  if (auth) return auth;
  const { pathname, origin } = new URL(request.url);
  if (origin !== env.PUBLIC_ORIGIN) return new Response('Unknown origin', { status: 400 });
  if (PLAY_AVATAR_PATH.test(pathname) && playEnvironment(env) === 'preview') return serveAvatar(request, env);
  if (pathname.startsWith(FFMPEG_CORE_PREFIX)) {
    return serveFFmpegCore(request, env, pathname);
  }
  if (pathname.startsWith(SOUND_FONT_PREFIX)) {
    const key = soundFontBucketKey(pathname);
    if (key === undefined) return new Response('Not Found', { status: 404 });
    // The file's name carries what it was built from, so its bytes never change.
    return serveBucketFile(request, env.FFMPEG_CORE, key, 'application/octet-stream');
  }
  if (pathname === URL_LOAD_PROXY_PATH) {
    return serveURLLoadProxy(request);
  }
  // Where the player's hidden frame lands after renewing the session (`@be-music/app-play` session-renewal.ts): a
  // page with nothing in it, not the whole player.
  if (pathname === SESSION_RENEWED_PATH) {
    return new Response('<!doctype html><title>Be-Music Play</title>', {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  // Options dialog settings. Handled here, not forwarded: the Scoreboard does not keep them. The device cookie and
  // the R2 copy survive Safari deleting script-written storage.
  if (pathname === PLAYER_SETTINGS_PATH || pathname === LIBRARY_PREFERENCES_PATH) {
    const session = await readSession(request, env);
    return handlePlayerSettings(
      request,
      env.FFMPEG_CORE,
      session?.identity.sub,
      Date.now(),
      env.LIBRARY_PREFERENCES_SYNC !== 'off',
    );
  }
  if (pathname === LINKED_GUESTS_PATH || pathname.startsWith(`${LINKED_GUESTS_PATH}/`)) {
    const session = await readSession(request, env);
    return handleLinkedGuests(
      request,
      env.FFMPEG_CORE,
      session?.identity.sub,
      async () => (session?.identity.linkedGuestCount ? readLinkedGuests(session.accessToken, env) : []),
      env.LIBRARY_PREFERENCES_SYNC !== 'off',
    );
  }
  // The browser only calls this origin. Strip browser credentials and forward the server-held API token.
  if (isScoreboardPath(pathname)) {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.get('origin') !== env.PUBLIC_ORIGIN)
      return new Response('Invalid origin', { status: 403 });
    const session = await readSession(request, env);
    const headers = new Headers(request.headers);
    const mismatch = librarySessionError(pathname, headers.get('be-music-library-owner'), session?.identity.sub);
    if (mismatch)
      return Response.json(
        { error: 'session-changed' },
        { status: mismatch, headers: { 'cache-control': 'no-store' } },
      );
    headers.delete('be-music-library-owner');
    headers.delete('cookie');
    headers.delete('authorization');
    if (session) headers.set('authorization', `Bearer ${session.accessToken}`);
    const url = new URL(request.url);
    url.host = new URL(env.API_AUDIENCE).host;
    return env.SCOREBOARD.fetch(new Request(url, new Request(request, { headers })));
  }
  // Everything else: static assets, with the player's page for every page they do not have (`static-files.ts`). The
  // service worker and the web app manifest get their own headers (`pwa-assets.ts`), and the page and the manifest the
  // title of this deployment (`@be-music/app-play/app-title`).
  const asset = await withEnvironmentTitle(pathname, await serveStaticFile(request, env.ASSETS), env);
  return withPWAAssetHeaders(pathname, withServiceOrigins(request, asset, env));
}

export default {
  // Every response of the Worker carries the cross-origin isolation headers (`cross-origin-isolation.ts`): the pages need them to be
  // isolated, and their workers and the service worker need them too to share that isolation. The preview's also keep
  // it out of search engines (`search-indexing.ts`).
  async fetch(request: Request, env: Env): Promise<Response> {
    return withCrossOriginIsolation(withSearchIndexing(await route(request, env), env));
  },
} satisfies ExportedHandler<Env>;
