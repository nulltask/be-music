import { readSourceSetting } from './library-owner.ts';
import { StoredList } from './stored-list.ts';
import { checkExternalURL } from './external-url.ts';
export { checkExternalURL, isPrivateHost, type ExternalURLProblem } from './external-url.ts';
// External sources (docs/registry-spec.md §3.5, §6.4): native catalogs and manifests the player reads from other
// hosts, kept like the Bemuse servers and difficulty tables in the Options settings document, which syncs them per
// account. The Registry never fetches them and keeps no record of them. The player fetches them directly, and through
// its proxy only when CORS blocks it, without credentials and within size and time limits.
import { parseBMSLibraryCatalog, parseBMSReleaseManifest } from '@be-music/registry-schema';
import { bemuseServerIndexURL } from '../bemuse-server.ts';
import { PLAYER_STORAGE_PREFIX } from '../player-storage.ts';
export { EXTERNAL_DOCUMENT_MAX_BYTES, EXTERNAL_FETCH_TIMEOUT_MS, limitedFetch } from './bemuse-fetch.ts';
import { createBemuseFetcher, EXTERNAL_DOCUMENT_MAX_BYTES, limitedFetch, type Fetch } from './bemuse-fetch.ts';
import {
  previewCatalogUpdates,
  type LibraryCatalog,
  type LibrarySubscription,
  SUBSCRIPTION_TYPES,
  type LibraryAddRequest,
} from './registry-library.ts';

export const EXTERNAL_SOURCES_STORAGE_KEY = `${PLAYER_STORAGE_PREFIX}external-sources`;

/** The most external sources one player keeps. */
export const MAX_EXTERNAL_SOURCES = 50;
/** A registered external source: a native catalog, followed like a subscription, or one Release's manifest. */
export interface ExternalSource {
  url: string;
  kind: 'catalog' | 'manifest';
}

/** The Registry's sections whose pages have a Publisher's slug (`users` is another name of `artists`). */
const PUBLISHER_SECTIONS: ReadonlySet<string> = new Set(['artists', 'users', 'teams']);
const SLUG_SECTIONS: ReadonlySet<string> = new Set([...PUBLISHER_SECTIONS, 'packages', 'courses', 'tables']);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * What a Registry URL names, when it is one the player follows or adds instead of registering it: a Track page
 * (`/artists/:slug/tracks/:id`, `/teams/:slug/tracks/:id` or `/tracks/:id`), a catalog (`/v0/catalogs/:type/:id`), or a
 * published Course or table (`/v0/courses/:id`, `/v0/tables/:id`). The Registry's origin is fixed, so the ID is read
 * from the path; nothing is fetched. A page whose path has only a slug is {@link registryPagePathOf}'s.
 */
export function registryRequestOf(url: string, registryOrigin: string): LibraryAddRequest | undefined {
  const parsed = new URL(url);
  if (parsed.origin !== new URL(registryOrigin).origin) return undefined;
  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 2 && segments[0] === 'tracks' && UUID.test(segments[1]!)) {
    return { type: 'track', id: segments[1]! };
  }
  if (
    segments.length === 4 &&
    PUBLISHER_SECTIONS.has(segments[0]!) &&
    segments[2] === 'tracks' &&
    UUID.test(segments[3]!)
  ) {
    return { type: 'track', id: segments[3]! };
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

/**
 * The path of a Registry page that names its subject by slug alone: an Artist's, a Team's, a Package's, a Course's or a
 * difficulty table's. Only the Registry can tell the ID behind it (`fetchRegistryPage`); `undefined` for another URL.
 */
export function registryPagePathOf(url: string, registryOrigin: string): string | undefined {
  const parsed = new URL(url);
  if (parsed.origin !== new URL(registryOrigin).origin) return undefined;
  const segments = parsed.pathname.split('/').filter(Boolean);
  return segments.length === 2 && SLUG_SECTIONS.has(segments[0]!) ? `/${segments.join('/')}` : undefined;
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

/** The stored sources of a kind this version does not know, which {@link parseExternalSources} leaves out. */
export function sourcesOfUnknownKind(value: unknown): { url: string; kind: string }[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => {
    const { url, kind } = (item ?? {}) as { url?: unknown; kind?: unknown };
    return typeof kind === 'string' && kind !== 'catalog' && kind !== 'manifest' && typeof url === 'string';
  });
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
    const raw = readSourceSetting(storage, EXTERNAL_SOURCES_STORAGE_KEY, 'externalSources');
    return raw == null ? [] : parseExternalSources(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** The registered external sources. */
export const externalSourceList = new StoredList<ExternalSource>({
  read: readStoredExternalSources,
  clean: parseExternalSources,
  keys: { [EXTERNAL_SOURCES_STORAGE_KEY]: (sources) => sources },
});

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
  const checked = checkExternalURL(url);
  if (!checked.ok) throw new Error('Invalid external source URL.');
  url = checked.url;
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

export function previewStoredCatalogs(
  subscriptions: readonly LibrarySubscription[],
  read: Map<string, LibraryCatalog>,
  signal: AbortSignal,
) {
  return previewCatalogUpdates({
    subscriptions,
    read,
    signal,
    externalURLs: readStoredExternalSources()
      .filter((item) => item.kind === 'catalog')
      .map((item) => item.url),
    externalFetch: limitedFetch((url, init) => fetch(url, init)),
  });
}
