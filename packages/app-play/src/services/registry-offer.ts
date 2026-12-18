import { validateCatalogEntries, type CatalogEntry } from '@be-music/registry-schema';
import { registryOrigin } from '../service-links.ts';
import { absoluteCatalogEntry, readCatalog } from './registry-library.ts';

/*
 * What the Be-Music Registry offers to try (the select list spec, §6.3): its starter set and its newest releases,
 * listed under "Discover the Registry" on the built-in select screen. Playing them adds nothing to the library.
 */

type Fetch = typeof fetch;

/** One release offered, with the Registry that lists it. */
export interface OfferedEntry {
  issuer: string;
  entry: CatalogEntry;
}

/** The Registry's offer: the starter Packages' entries in their order, then the newest releases, newest first. */
export interface RegistryOffer {
  starter: OfferedEntry[];
  newest: OfferedEntry[];
}

/** The Registry of the environment the page runs in, or `undefined` outside a page. */
export function pageRegistryOrigin(): string | undefined {
  const hostname = globalThis.location?.hostname;
  return hostname === undefined || hostname === '' ? undefined : registryOrigin(hostname);
}

/** How many of the newest releases the folder lists. */
export const OFFERED_NEWEST = 50;

/**
 * Reads the offer of the Registry at `registryOrigin`: `GET /v0/discover/starter` and each starter Package's catalog,
 * and `GET /v0/discover/new`. A part that cannot be read is left empty and reported to `warn`, so a Registry without
 * the starter set, or one that is down, only leaves the folder out.
 */
export async function readRegistryOffer(
  registryOrigin: string,
  options: { fetch?: Fetch; signal?: AbortSignal; warn: (message: string, error: unknown) => void },
): Promise<RegistryOffer> {
  const doFetch = options.fetch ?? fetch;
  const init = { credentials: 'omit' as const, ...(options.signal === undefined ? {} : { signal: options.signal }) };
  const read = async <T>(what: string, run: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await run();
    } catch (error) {
      options.signal?.throwIfAborted();
      options.warn(`Registry offer: ${what} could not be read`, error);
      return [];
    }
  };
  const starter = await read('the starter set', async () => {
    const url = new URL('/v0/discover/starter', registryOrigin).href;
    const response = await doFetch(url, init);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const listed = starterCatalogURLs(await response.json(), url);
    const entries: OfferedEntry[] = [];
    for (const catalogURL of listed) {
      const catalog = await readCatalog(catalogURL, doFetch, options.signal);
      entries.push(...catalog.entries.map((entry) => ({ issuer: catalog.issuer, entry })));
    }
    return entries;
  });
  const newest = await read('the newest releases', async () => {
    const url = new URL(`/v0/discover/new?limit=${OFFERED_NEWEST}`, registryOrigin).href;
    const response = await doFetch(url, init);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return newestEntries(await response.json(), url);
  });
  return { starter, newest };
}

/** The catalog URLs of `GET /v0/discover/starter`'s Packages, resolved against `pageURL`. */
export function starterCatalogURLs(body: unknown, pageURL: string): string[] {
  const packages = (body as { packages?: unknown } | null)?.packages;
  if (!Array.isArray(packages)) throw new Error('The starter set is not a list of Packages.');
  return packages.flatMap((item: unknown) => {
    const url = (item as { catalogURL?: unknown } | null)?.catalogURL;
    return typeof url === 'string' && URL.canParse(url, pageURL) ? [new URL(url, pageURL).href] : [];
  });
}

/** The entries of a `GET /v0/discover/new` page, validated, with their URLs resolved against `pageURL`. */
export function newestEntries(body: unknown, pageURL: string): OfferedEntry[] {
  const page = body as { issuer?: unknown; entries?: unknown } | null;
  if (typeof page?.issuer !== 'string') throw new Error('The newest releases name no issuer.');
  const issuer = page.issuer;
  const result = validateCatalogEntries(page.entries);
  if (!result.ok) throw new Error(`The newest releases are invalid: ${result.issues[0]?.message ?? 'invalid'}`);
  return result.entries.map((entry) => ({ issuer, entry: absoluteCatalogEntry(entry, pageURL) }));
}
