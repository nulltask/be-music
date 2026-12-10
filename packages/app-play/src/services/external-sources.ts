// External sources (docs/registry-spec.md §3.5, §6.4): native catalogs and manifests the player reads from other
// hosts, kept like the Bemuse servers and difficulty tables in the Options settings document, which syncs them per
// account. The Registry never fetches them and keeps no record of them. The player fetches them directly, and through
// its proxy only when CORS blocks it, without credentials and within size and time limits.
import { parseBMSLibraryCatalog, parseBMSReleaseManifest } from '@be-music/registry-schema';
import { bemuseServerIndexURL } from '../bemuse-server.ts';
import { PLAYER_STORAGE_PREFIX } from '../player-storage.ts';
import { createBemuseFetcher, type Fetch } from './bemuse-fetch.ts';
import { SUBSCRIPTION_TYPES, type LibraryAddRequest } from './registry-library.ts';

export const EXTERNAL_SOURCES_STORAGE_KEY = `${PLAYER_STORAGE_PREFIX}external-sources`;

/** The most external sources one player keeps. */
export const MAX_EXTERNAL_SOURCES = 50;
/** The largest document read from an external host; a catalog page or a manifest is far smaller. */
export const EXTERNAL_DOCUMENT_MAX_BYTES = 4 * 1024 * 1024;
/** How long one external document may take. */
export const EXTERNAL_FETCH_TIMEOUT_MS = 15_000;
const MAX_URL_LENGTH = 2000;

/** A registered external source: a native catalog, followed like a subscription, or one Release's manifest. */
export interface ExternalSource {
  url: string;
  kind: 'catalog' | 'manifest';
}

/** Why a URL cannot be registered. */
export type ExternalURLProblem = 'invalid' | 'not-https' | 'credentials' | 'private-host' | 'secret';

/** Query parameters that carry a secret: a URL with one would spread it to every synced browser. */
const SECRET_PARAMETERS =
  /^(?:access[-_]?token|token|auth|authorization|api[-_]?key|key|secret|password|passwd|sig|signature|x-amz-signature|x-amz-credential|x-goog-signature|x-goog-credential|session)$/i;

function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Whether a host names this machine, the local network or a reserved address, rather than a public server. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) {
    // Every IPv6 literal: loopback, link-local and unique-local ones are private, and public servers use names.
    return true;
  }
  if (/^\d+(?:\.\d+){3}$/.test(host)) return isPrivateIPv4(host);
  if (/^[\d.]+$/.test(host) || /^0x/i.test(host)) return true;
  if (!host.includes('.')) return true;
  return /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|test|example|invalid|home\.arpa)$/.test(host);
}

/**
 * The URL as it is registered: HTTPS on a public host, without credentials, a fragment or a secret in its query; or
 * why it cannot be.
 */
export function checkExternalURL(
  input: string,
): { ok: true; url: string } | { ok: false; problem: ExternalURLProblem } {
  const text = input.trim();
  if (text === '' || text.length > MAX_URL_LENGTH) return { ok: false, problem: 'invalid' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, problem: 'invalid' };
  }
  if (url.protocol !== 'https:') return { ok: false, problem: 'not-https' };
  if (url.username !== '' || url.password !== '') return { ok: false, problem: 'credentials' };
  if (isPrivateHost(url.hostname)) return { ok: false, problem: 'private-host' };
  for (const name of url.searchParams.keys()) {
    if (SECRET_PARAMETERS.test(name)) return { ok: false, problem: 'secret' };
  }
  url.hash = '';
  return { ok: true, url: url.href };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * What a Registry URL names, when it is one the player follows or adds instead of registering it: a Track page
 * (`/tracks/:id`), a catalog (`/v0/catalogs/:type/:id`), or a published Course or table (`/v0/courses/:id`,
 * `/v0/tables/:id`). The Registry's origin is fixed, so the ID is read from the path; nothing is fetched.
 */
export function registryRequestOf(url: string, registryOrigin: string): LibraryAddRequest | undefined {
  const parsed = new URL(url);
  if (parsed.origin !== new URL(registryOrigin).origin) return undefined;
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 2 && segments[0] === 'tracks' && UUID.test(segments[1]!)) {
    return { type: 'track', id: segments[1]! };
  }
  if (segments[0] !== 'v0') return undefined;
  if (segments.length === 4 && segments[1] === 'catalogs' && UUID.test(segments[3]!)) {
    const type = segments[2]!;
    return (SUBSCRIPTION_TYPES as readonly string[]).includes(type)
      ? { type: type as LibraryAddRequest['type'], id: segments[3]! }
      : undefined;
  }
  if (segments.length === 3 && (segments[1] === 'courses' || segments[1] === 'tables') && UUID.test(segments[2]!)) {
    return { type: segments[1] === 'courses' ? 'course' : 'table', id: segments[2]! };
  }
  return undefined;
}

/** Stored sources, keeping valid, distinct ones in order, at most {@link MAX_EXTERNAL_SOURCES}. */
export function parseExternalSources(value: unknown): ExternalSource[] {
  if (!Array.isArray(value)) return [];
  const sources: ExternalSource[] = [];
  for (const item of value) {
    const { url, kind } = (item ?? {}) as { url?: unknown; kind?: unknown };
    if (typeof url !== 'string' || (kind !== 'catalog' && kind !== 'manifest')) continue;
    const checked = checkExternalURL(url);
    if (!checked.ok || sources.some((source) => source.url === checked.url)) continue;
    sources.push({ url: checked.url, kind });
    if (sources.length === MAX_EXTERNAL_SOURCES) break;
  }
  return sources;
}

function defaultStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** The registered external sources; none when nothing is stored or storage is blocked. */
export function readStoredExternalSources(
  storage: Pick<Storage, 'getItem'> | undefined = defaultStorage(),
): ExternalSource[] {
  try {
    const raw = storage?.getItem(EXTERNAL_SOURCES_STORAGE_KEY);
    return raw == null ? [] : parseExternalSources(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Stores `sources` and returns what was stored; blocked storage keeps nothing. */
export function storeExternalSources(
  sources: readonly ExternalSource[],
  storage: Pick<Storage, 'setItem'> | undefined = defaultStorage(),
): ExternalSource[] {
  const stored = parseExternalSources(sources);
  try {
    storage?.setItem(EXTERNAL_SOURCES_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Private windows / blocked storage: the source still loads for this session.
  }
  return stored;
}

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
    const response = await base(url, { ...init, credentials: 'omit', signal });
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel();
      throw new Error(`${url} is larger than ${maxBytes} bytes`);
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
        throw new Error(`${url} is larger than ${maxBytes} bytes`);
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

/** What a URL serves, as the add field tells it: a native catalog or manifest, a Bemuse server, or nothing known. */
export type DetectedSource =
  | { kind: 'catalog' | 'manifest'; url: string; name: string }
  | { kind: 'bemuse'; indexURL: string }
  | { kind: 'unknown' };

/**
 * Reads `url` once and tells what it is: a BMS Library Catalog or BMS Release Manifest (validated as the Registry's
 * are), a Bemuse server's `index.json` or a song's `bemuse-song.json`, or an unknown format. Throws when it cannot be
 * read.
 */
export async function detectExternalSource(
  url: string,
  options: { fetch?: Fetch; pageHref?: string; signal?: AbortSignal } = {},
): Promise<DetectedSource> {
  const fetcher = createBemuseFetcher({
    fetch: limitedFetch(options.fetch ?? ((input, init) => globalThis.fetch(input, init))),
    ...(options.pageHref === undefined ? {} : { pageHref: options.pageHref }),
  });
  const init = options.signal === undefined ? {} : { signal: options.signal };
  const isBemuse = (bytes: Uint8Array) => {
    try {
      const record = (JSON.parse(new TextDecoder().decode(bytes)) ?? {}) as { songs?: unknown; charts?: unknown };
      return Array.isArray(record.songs) || Array.isArray(record.charts);
    } catch {
      return false;
    }
  };
  let bytes: Uint8Array | undefined;
  let failure: unknown;
  try {
    bytes = await fetcher.bytes(url, init);
  } catch (error) {
    options.signal?.throwIfAborted();
    failure = error;
  }
  if (bytes !== undefined) {
    const catalog = parseBMSLibraryCatalog(bytes, { maxBytes: EXTERNAL_DOCUMENT_MAX_BYTES });
    if (catalog.ok) return { kind: 'catalog', url, name: catalog.catalog.target.name };
    const manifest = parseBMSReleaseManifest(bytes, { maxBytes: EXTERNAL_DOCUMENT_MAX_BYTES });
    if (manifest.ok) return { kind: 'manifest', url, name: manifest.manifest.track.title };
    if (isBemuse(bytes)) return { kind: 'bemuse', indexURL: bemuseServerIndexURL(url) ?? url };
  }
  // A Bemuse server is often given as its folder: its `index.json` beside it.
  const indexURL = bemuseServerIndexURL(url);
  if (indexURL !== undefined && indexURL !== url) {
    try {
      if (isBemuse(await fetcher.bytes(indexURL, init))) return { kind: 'bemuse', indexURL };
    } catch {
      options.signal?.throwIfAborted();
    }
  }
  if (bytes === undefined) throw failure;
  return { kind: 'unknown' };
}
