import { checkExternalURL } from '@be-music/app-play/external-url';
// `/__url-load-proxy?url=<https URL>`: fetches an archive from another origin for the player's `?music=` and the embed's
// `?track=`, and a difficulty table's page and header for the course import, whose hosts often send no CORS headers.
// The browser may keep the response but revalidates it on every use (`no-cache`): the upstream's ETag / Last-Modified
// pass through, and so do the browser's If-None-Match / If-Modified-Since, so an unchanged archive comes back as a 304
// instead of downloading again.
//
// What another site sends is data to the player, so no answer may run as a page or a script of the player's origin:
// every one, an error too, is sandboxed and names a type that does nothing when it is opened.

/** On every answer: what the player's own origin serves of another site runs no script and is not sniffed. */
const INERT_RESPONSE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; sandbox",
} as const;
/**
 * The upstream types passed on: archives, JSON, plain text, sounds, images and videos. The player reads the bytes alone,
 * so any other type (HTML, scripts, XML and the `+xml` types such as SVG) becomes `application/octet-stream`.
 */
const INERT_CONTENT_TYPE =
  /^(?:(?:audio|image|video)\/[\w.-]+|text\/plain|application\/(?:json|octet-stream|ogg|x-zip-compressed|zip))$/;

/** The validators the proxy carries from the browser to the upstream. */
const CONDITIONAL_REQUEST_HEADERS = ['if-none-match', 'if-modified-since'] as const;
/** The validators the proxy carries from the upstream back to the browser. */
const VALIDATOR_RESPONSE_HEADERS = ['etag', 'last-modified'] as const;
/**
 * The User-Agent the proxy names itself with upstream. A Worker's fetch sends none, and some hosts (忍者ホームページ, which
 * serves the NEW GENERATION difficulty tables) answer a request without one with 403. It names the service only, never
 * the player.
 */
export const URL_LOAD_PROXY_USER_AGENT = 'Be-Music URL proxy (+https://play.be-music.app)';

export function resolveURLLoadProxyTarget(rawURL: string | null): URL {
  if (!rawURL) {
    throw new Error('missing url query parameter');
  }
  const target = new URL(rawURL);
  if (target.protocol !== 'https:') {
    throw new Error('only https proxy targets are allowed');
  }
  if (target.username || target.password) {
    throw new Error('proxy target credentials are not allowed');
  }
  const checked = checkExternalURL(rawURL);
  if (!checked.ok) throw new Error('invalid proxy target');
  return new URL(checked.url);
}

/** The type an upstream `Content-Type` is answered with, without its parameters. */
function inertContentType(upstream: string | null): string {
  const type = upstream?.split(';')[0]!.trim().toLowerCase() ?? '';
  return INERT_CONTENT_TYPE.test(type) ? type : 'application/octet-stream';
}

export async function serveURLLoadProxy(
  request: Request,
  fetcher: (input: URL, init: RequestInit) => Promise<Response> = fetch,
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: { ...INERT_RESPONSE_HEADERS, Allow: 'GET, HEAD' },
    });
  }

  let target: URL;
  try {
    target = resolveURLLoadProxyTarget(new URL(request.url).searchParams.get('url'));
  } catch (error) {
    return new Response(error instanceof Error ? error.message : 'invalid proxy target', {
      status: 400,
      headers: INERT_RESPONSE_HEADERS,
    });
  }

  const upstreamHeaders = new Headers({ 'user-agent': URL_LOAD_PROXY_USER_AGENT });
  for (const name of CONDITIONAL_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) upstreamHeaders.set(name, value);
  }

  let upstream: Response;
  try {
    for (let hops = 0; ; hops++) {
      upstream = await fetcher(target, { method: request.method, headers: upstreamHeaders, redirect: 'manual' });
      if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
      await upstream.body?.cancel();
      const location = upstream.headers.get('location');
      if (!location || hops >= 5) throw new Error('Invalid redirect');
      const next = resolveURLLoadProxyTarget(new URL(location, target).href);
      if (next.origin !== target.origin) for (const name of CONDITIONAL_REQUEST_HEADERS) upstreamHeaders.delete(name);
      target = next;
    }
  } catch {
    return new Response('Could not fetch the requested resource.', { status: 502, headers: INERT_RESPONSE_HEADERS });
  }

  const headers = new Headers(INERT_RESPONSE_HEADERS);
  headers.set('content-type', inertContentType(upstream.headers.get('content-type')));
  // Keep it, but ask again each time: the same URL may serve a new archive.
  headers.set('cache-control', 'no-cache');
  headers.set('cross-origin-resource-policy', 'same-origin');
  for (const name of VALIDATOR_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) headers.set(name, value);
  }

  // A HEAD request asks for the size before the download (the embed's Load button on a phone). Only there: a GET body
  // may come decoded from a compressed transfer, which the upstream's length would not match.
  if (request.method === 'HEAD') {
    const length = upstream.headers.get('content-length');
    const encoding = upstream.headers.get('content-encoding') ?? 'identity';
    if (length !== null && encoding === 'identity') headers.set('content-length', length);
  }

  const bodyless = request.method === 'HEAD' || upstream.status === 304;
  return new Response(bodyless ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}
