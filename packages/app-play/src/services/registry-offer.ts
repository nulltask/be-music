import { validateCatalogEntries, type CatalogEntry } from '@be-music/registry-schema';
import type { LibraryCategorySources } from '@be-music/player-scene-model';
import { registryOrigin } from '../service-links.ts';
import type { RegistryCatalogCharts } from './registry-catalog-charts.ts';
import { absoluteCatalogEntry, readCatalog } from './registry-library.ts';

/*
 * What the Be-Music Registry offers to try (the select list spec, §6.3): its starter set and its newest releases,
 * listed under "Discover the Registry" on the built-in select screen. Playing them adds nothing to the library. Both
 * are listed, saying so, while they are read; the newest releases are read a page at a time, the next one as the
 * cursor nears the end of those listed (`browseWantsMore`).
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

/** A page of the newest releases, and the cursor of the next one (`undefined` after the last). */
export interface NewestPage {
  entries: OfferedEntry[];
  nextCursor?: string;
}

/** The Registry of the environment the page runs in, or `undefined` outside a page. */
export function pageRegistryOrigin(): string | undefined {
  const hostname = globalThis.location?.hostname;
  return hostname === undefined || hostname === '' ? undefined : registryOrigin(hostname);
}

/** How many of the newest releases a page lists. */
export const OFFERED_NEWEST = 50;

/** The `moreId` of the newest releases' folder: the key the select screen asks for their next page by. */
export const NEWEST_MORE_ID = 'registry-newest';

/** How long a page that could not be read waits before it is asked for again. */
export const NEWEST_RETRY_MS = 5000;

const readOptions = (signal: AbortSignal | undefined) => ({
  credentials: 'omit' as const,
  ...(signal === undefined ? {} : { signal }),
});

/** The starter Packages' entries, in their order: `GET /v0/discover/starter`, then each Package's catalog. */
export async function readStarterSet(
  registryOrigin: string,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<OfferedEntry[]> {
  const doFetch = options.fetch ?? fetch;
  const url = new URL('/v0/discover/starter', registryOrigin).href;
  const response = await doFetch(url, readOptions(options.signal));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const entries: OfferedEntry[] = [];
  for (const catalogURL of starterCatalogURLs(await response.json(), url)) {
    const catalog = await readCatalog(catalogURL, doFetch, options.signal);
    entries.push(...catalog.entries.map((entry) => ({ issuer: catalog.issuer, entry })));
  }
  return entries;
}

/** A page of the newest releases, `GET /v0/discover/new`: the first, or the one `cursor` names. */
export async function readNewestPage(
  registryOrigin: string,
  cursor: string | undefined,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<NewestPage> {
  const url = new URL('/v0/discover/new', registryOrigin);
  url.searchParams.set('limit', String(OFFERED_NEWEST));
  if (cursor !== undefined) url.searchParams.set('cursor', cursor);
  const response = await (options.fetch ?? fetch)(url.href, readOptions(options.signal));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return newestPage(await response.json(), url.href);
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

/** A `GET /v0/discover/new` page, validated, with its URLs resolved against `pageURL`. */
export function newestPage(body: unknown, pageURL: string): NewestPage {
  const page = body as { issuer?: unknown; entries?: unknown; nextCursor?: unknown } | null;
  if (typeof page?.issuer !== 'string') throw new Error('The newest releases name no issuer.');
  const issuer = page.issuer;
  const result = validateCatalogEntries(page.entries);
  if (!result.ok) throw new Error(`The newest releases are invalid: ${result.issues[0]?.message ?? 'invalid'}`);
  const entries = result.entries.map((entry) => ({ issuer, entry: absoluteCatalogEntry(entry, pageURL) }));
  const next = page.nextCursor;
  return typeof next === 'string' && next !== '' ? { entries, nextCursor: next } : { entries };
}

interface ExploreDeps {
  readonly origin: () => string | undefined;
  readonly readStarter: typeof readStarterSet;
  readonly readNewest: typeof readNewestPage;
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

/**
 * The Registry's offer as the select screen lists it: read once a session from {@link start}, the newest releases a
 * page further on each {@link more}. Every change lists the rows through `charts` and asks the host to relist.
 */
export class RegistryExplore {
  private readonly charts: RegistryCatalogCharts;
  private readonly relist: () => unknown;
  private readonly deps: ExploreDeps;
  private readonly origin: string | undefined;
  private started = false;
  private starter: OfferedEntry[] = [];
  private newest: OfferedEntry[] = [];
  private starterLoading: boolean;
  private newestLoading: boolean;
  /** The next page's cursor; `null` after the last page. */
  private next: string | null | undefined;
  private retryAt = 0;

  public constructor(charts: RegistryCatalogCharts, relist: () => unknown, deps: Partial<ExploreDeps> = {}) {
    this.charts = charts;
    this.relist = relist;
    this.deps = {
      origin: pageRegistryOrigin,
      readStarter: readStarterSet,
      readNewest: readNewestPage,
      now: () => Date.now(),
      warn: (message, error) => console.warn(message, error),
      ...deps,
    };
    this.origin = this.deps.origin();
    // Outside a page there is no Registry: nothing is listed. In one, both parts are listed as read from the start.
    this.starterLoading = this.newestLoading = this.origin !== undefined;
  }

  /** The offer for `LibraryCategorySources.explore`, or `undefined` without a Registry. */
  public sources(): LibraryCategorySources['explore'] {
    if (this.origin === undefined) return undefined;
    const { starter, newest } = this.charts.offeredCharts();
    const more = !this.newestLoading && this.next !== null && this.newest.length > 0;
    return {
      starter: { charts: starter, loading: this.starterLoading },
      newest: { charts: newest, loading: this.newestLoading, ...(more ? { moreId: NEWEST_MORE_ID } : {}) },
    };
  }

  /** Reads the starter set and the first page of the newest releases, once a session. */
  public start(): void {
    const origin = this.origin;
    if (origin === undefined || this.started) return;
    this.started = true;
    void this.deps
      .readStarter(origin)
      .then((entries) => {
        this.starter = entries;
      })
      .catch((error: unknown) => this.deps.warn('Registry offer: the starter set could not be read', error))
      .finally(() => {
        this.starterLoading = false;
        this.list();
      });
    void this.readNewest(origin, undefined);
  }

  /** Reads the next page of the part `id` names, unless it is read already, there is none, or one just failed. */
  public more(id: string): void {
    const origin = this.origin;
    if (id !== NEWEST_MORE_ID || origin === undefined || !this.started) return;
    if (this.newestLoading || this.next === null || this.deps.now() < this.retryAt) return;
    this.newestLoading = true;
    this.relist();
    void this.readNewest(origin, this.next);
  }

  private async readNewest(origin: string, cursor: string | undefined): Promise<void> {
    try {
      const page = await this.deps.readNewest(origin, cursor);
      // A release published while the pages were read may come again on the next page: it is listed once.
      const listed = new Set(this.newest.map(({ entry }) => entry.releaseId));
      this.newest = [...this.newest, ...page.entries.filter(({ entry }) => !listed.has(entry.releaseId))];
      this.next = page.nextCursor ?? null;
    } catch (error) {
      this.deps.warn('Registry offer: the newest releases could not be read', error);
      this.retryAt = this.deps.now() + NEWEST_RETRY_MS;
    } finally {
      this.newestLoading = false;
      this.list();
    }
  }

  private list(): void {
    this.charts.offer({ starter: this.starter, newest: this.newest });
    this.relist();
  }
}
