import { SharedStore, type SharedStorage } from '../shared-store.ts';
import { storageKey } from './library-owner.ts';
import { checkExternalURL } from './external-url.ts';
// How Be-Music reads a Bemuse music server over the network. A request goes to the server first; when the browser
// blocks it because the server does not let other sites read it (no CORS header), it goes again through the player's
// same-origin proxy (`/__url-load-proxy`, which the `?music=` links use), and later requests to that origin go straight
// to the proxy. The origins that need the proxy are remembered across visits, and those of the default servers known
// to send no CORS header are listed from the start, so the browser's CORS error is logged at most once per origin, not
// on every visit. What is kept between visits lives with the reader (`services/bemuse-servers.ts`).
import { URL_LOAD_PROXY_PATH } from '../url-load.ts';

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The largest document read from an external host; a catalog page or a manifest is far smaller. */
export const EXTERNAL_DOCUMENT_MAX_BYTES = 4 * 1024 * 1024;
/** How long one external document may take. */
export const EXTERNAL_FETCH_TIMEOUT_MS = 15_000;

class DocumentSizeError extends Error {}

/**
 * A fetch for external documents: no credentials, at most `maxBytes` of body (counted as it arrives, so a huge answer
 * stops early) and at most `timeoutMs` in all.
 */
export function limitedFetch(
  base: Fetch,
  { maxBytes = EXTERNAL_DOCUMENT_MAX_BYTES, timeoutMs = EXTERNAL_FETCH_TIMEOUT_MS } = {},
): Fetch {
  return async (url, init = {}) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    const headers = new Headers(init.headers);
    headers.delete('authorization');
    headers.delete('proxy-authorization');
    const response = await base(url, {
      ...init,
      headers,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    });
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel();
      throw new DocumentSizeError(`External document is larger than ${maxBytes} bytes`);
    }
    if (response.body === null) return response;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new DocumentSizeError(`External document is larger than ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
}

/** The reads `readBemuseServerFiles` makes. */
export interface BemuseFetcher {
  /**
   * A file's bytes. `init.cache` picks how the browser's HTTP cache answers (`no-cache` to ask the server again).
   * `onBytes` is told how many bytes each part of the body brought as it arrives.
   */
  bytes(url: string, init?: RequestInit, onBytes?: (count: number) => void): Promise<Uint8Array>;
  json(url: string, init?: RequestInit): Promise<unknown>;
  /** Whether `url` answers a HEAD request with a success; false on any failure. */
  exists(url: string, signal?: AbortSignal): Promise<boolean>;
}

/** Origins whose requests go straight to the proxy. */
export interface BemuseProxiedOrigins {
  has(origin: string): boolean;
  add(origin: string): void;
}

/** `localStorage` key of the origins that needed the proxy on an earlier visit. */
export const BEMUSE_PROXIED_ORIGINS_STORAGE_KEY = 'be-music.bemuse-proxied-origins';

/**
 * Origins of the default servers that send no CORS header (`DEFAULT_BEMUSE_SERVER_URLS`): METTATUNES and The Forgetalia.
 * Their requests go to the proxy from the first visit, without a direct try the browser would log as a CORS error.
 */
export const KNOWN_PROXIED_BEMUSE_ORIGINS: readonly string[] = ['https://bmson.nekokan.dyndns.info'];

/** At most this many learned origins are kept, the most recent ones. */
const PROXIED_ORIGINS_LIMIT = 64;

/**
 * The proxied origins: the known ones and those stored in `storage`, to which a newly learned origin is written. Without
 * storage (a private window, a worker test) the learned origins last for the session.
 */
export function createStoredBemuseProxiedOrigins(
  storage: SharedStorage | undefined = defaultStorage(),
): BemuseProxiedOrigins {
  let learned: string[] = [];
  const origins = new Set(KNOWN_PROXIED_BEMUSE_ORIGINS);
  // Every open tab learns origins, and a full or blocked storage has them learned again on the next visit.
  const store = new SharedStore({
    key: storageKey(BEMUSE_PROXIED_ORIGINS_STORAGE_KEY),
    storage: () => storage,
    read: (text) => {
      learned = parseOrigins(text);
      for (const origin of learned) origins.add(origin);
    },
    write: () => JSON.stringify(learned.slice(-PROXIED_ORIGINS_LIMIT)),
  });
  return {
    has: (origin) => origins.has(origin),
    add(origin) {
      if (origins.has(origin)) return;
      origins.add(origin);
      store.change(() => {
        if (!learned.includes(origin)) learned.push(origin);
      });
      store.save();
    },
  };
}

let pageProxiedOrigins: BemuseProxiedOrigins | undefined;

/** The page's proxied origins, shared by every server read so that one server's write does not undo another's. */
function sharedProxiedOrigins(): BemuseProxiedOrigins {
  pageProxiedOrigins ??= createStoredBemuseProxiedOrigins();
  return pageProxiedOrigins;
}

function parseOrigins(text: string | null): string[] {
  let value: unknown;
  try {
    value = JSON.parse(text ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const origins: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    try {
      const url = new URL(entry);
      if (url.protocol === 'https:' && url.origin === entry && !origins.includes(entry)) origins.push(entry);
    } catch {
      // Not a URL: dropped.
    }
  }
  return origins.slice(-PROXIED_ORIGINS_LIMIT);
}

function defaultStorage(): SharedStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** The proxy URL that reads `url` for this page, or `undefined` when the proxy cannot (not https, or same origin). */
export function bemuseProxyURL(url: string, pageHref: string | undefined): string | undefined {
  if (pageHref === undefined) return undefined;
  let target: URL;
  let page: URL;
  try {
    target = new URL(url);
    page = new URL(pageHref);
  } catch {
    return undefined;
  }
  if (target.protocol !== 'https:' || target.origin === page.origin) return undefined;
  if (page.protocol !== 'https:' && page.protocol !== 'http:') return undefined;
  const proxy = new URL(URL_LOAD_PROXY_PATH, page);
  proxy.searchParams.set('url', target.href);
  return proxy.href;
}

/** A response's body, telling `onBytes` what each part brought; read in one piece when nobody follows it. */
export async function readResponseBytes(response: Response, onBytes?: (count: number) => void): Promise<Uint8Array> {
  if (onBytes === undefined || response.body === null) {
    const whole = new Uint8Array(await response.arrayBuffer());
    onBytes?.(whole.length);
    return whole;
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    length += value.length;
    onBytes(value.length);
  }
  const whole = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    whole.set(part, offset);
    offset += part.length;
  }
  return whole;
}

/** A request that reached no server: the network failed, or the server does not let other sites read it. */
export class FetchNetworkError extends Error {
  public override readonly name = 'FetchNetworkError';
}

/** A server's answer that was not OK, with its HTTP status. */
export class FetchStatusError extends Error {
  public override readonly name = 'FetchStatusError';

  public readonly status: number;

  public constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function createBemuseFetcher(
  options: {
    fetch?: Fetch;
    pageHref?: string;
    /** Origins whose requests go through the proxy; defaults to the page's, kept in `localStorage`. */
    proxiedOrigins?: BemuseProxiedOrigins;
  } = {},
): BemuseFetcher {
  const fetchFn: Fetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const pageHref = options.pageHref ?? globalThis.location?.href;
  const proxied = options.proxiedOrigins ?? sharedProxiedOrigins();

  async function request(url: string, init?: RequestInit): Promise<Response> {
    // Validate the original target before routing it through a same-origin proxy.
    const target = checkExternalURL(url);
    if (!target.ok) throw new Error('Invalid external source URL.');
    url = target.url;
    init = { ...init, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' };
    const origin = new URL(url).origin;
    const proxyURL = bemuseProxyURL(url, pageHref);
    if (proxyURL !== undefined && proxied.has(origin)) return fetchFn(proxyURL, init);
    try {
      return await fetchFn(url, init);
    } catch (error) {
      // A bare TypeError is the browser refusing a cross-origin read (or the network failing): try the proxy once, and
      // send the origin there from now on when the proxy reached the server.
      init?.signal?.throwIfAborted();
      if (proxyURL === undefined || !(error instanceof TypeError)) throw error;
      const response = await fetchFn(proxyURL, init);
      if (response.ok) proxied.add(origin);
      return response;
    }
  }

  async function ok(url: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await request(url, init);
    } catch (error) {
      init?.signal?.throwIfAborted();
      if (error instanceof DocumentSizeError || (error instanceof DOMException && error.name === 'TimeoutError'))
        throw error;
      throw new FetchNetworkError(
        `could not fetch ${url} — network error or the server does not allow other sites to read it`,
        {
          cause: error,
        },
      );
    }
    if (!response.ok) throw new FetchStatusError(`could not fetch ${url} — HTTP ${response.status}`, response.status);
    return response;
  }

  const bytes = async (url: string, init?: RequestInit, onBytes?: (count: number) => void) =>
    readResponseBytes(await ok(url, init), onBytes);

  return {
    bytes,
    json: async (url, init) => (await ok(url, init)).json(),
    async exists(url, signal) {
      try {
        return (await request(url, { method: 'HEAD', ...(signal === undefined ? {} : { signal }) })).ok;
      } catch {
        signal?.throwIfAborted();
        return false;
      }
    },
  };
}
