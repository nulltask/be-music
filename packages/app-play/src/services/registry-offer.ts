import { validateCatalogEntries, type CatalogEntry } from '@be-music/registry-schema';
import type { LibraryCategorySources } from '@be-music/player-scene-model';
import { registryOrigin } from '../service-links.ts';
import type { RegistryCatalogCharts } from './registry-catalog-charts.ts';
import { absoluteCatalogEntry, readCatalog } from './registry-library.ts';

/*
 * What the Be-Music Registry offers to try (the select list spec, §6.3): its public Packages and its newest releases,
 * listed under "Discover the Registry" on the built-in select screen. Playing them adds nothing to the library. Both
 * are listed, saying so, while they are read, and read a page at a time, the next one as the cursor nears the end of
 * those listed (`browseWantsMore`). A Package's charts are read once its folder is opened.
 */

type Fetch = typeof fetch;

/** One release offered, with the Registry that lists it. */
export interface OfferedEntry {
  issuer: string;
  entry: CatalogEntry;
}

/** The Registry's offer: the entries of each Package read, by its ID, and the newest releases, newest first. */
export interface RegistryOffer {
  packages: ReadonlyMap<string, readonly OfferedEntry[]>;
  newest: readonly OfferedEntry[];
}

/** A public Package as the Registry lists it. */
export interface OfferedPackage {
  id: string;
  title: string;
  /** The name of the Publisher it belongs to. */
  owner: string;
  catalogURL: string;
}

/** A page of a list, and the cursor of the next one (`undefined` after the last). */
export interface OfferPage<T> {
  items: T[];
  nextCursor?: string;
}

/** The Registry of the environment the page runs in, or `undefined` outside a page. */
export function pageRegistryOrigin(): string | undefined {
  const hostname = globalThis.location?.hostname;
  return hostname === undefined || hostname === '' ? undefined : registryOrigin(hostname);
}

/** How many Packages, or newest releases, a page lists. */
export const OFFER_PAGE_SIZE = 50;

/** The `moreId` of the newest releases' folder: the key the select screen asks for their next page by. */
export const NEWEST_MORE_ID = 'registry-newest';

/** The `moreId` of the Packages' folder: the key the select screen asks for their next page by. */
export const PACKAGES_MORE_ID = 'registry-packages';

/** The prefix of the `moreId` of a Package's folder whose charts are not read yet, before the Package's ID. */
export const PACKAGE_MORE_PREFIX = 'registry-package:';

/** How long a page, or a Package, that could not be read waits before it is asked for again. */
export const OFFER_RETRY_MS = 5000;

const readOptions = (signal: AbortSignal | undefined) => ({
  credentials: 'omit' as const,
  ...(signal === undefined ? {} : { signal }),
});

async function readPage(
  path: string,
  registryOrigin: string,
  cursor: string | undefined,
  options: { fetch?: Fetch; signal?: AbortSignal },
): Promise<{ body: unknown; url: string }> {
  const url = new URL(path, registryOrigin);
  url.searchParams.set('limit', String(OFFER_PAGE_SIZE));
  if (cursor !== undefined) url.searchParams.set('cursor', cursor);
  const response = await (options.fetch ?? fetch)(url.href, readOptions(options.signal));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { body: await response.json(), url: url.href };
}

/** A page of the public Packages, newest first, `GET /v0/discover/packages`: the first, or the one `cursor` names. */
export async function readPackagesPage(
  registryOrigin: string,
  cursor: string | undefined,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<OfferPage<OfferedPackage>> {
  const { body, url } = await readPage('/v0/discover/packages', registryOrigin, cursor, options);
  return packagesPage(body, url);
}

/** A page of the newest releases, `GET /v0/discover/new`: the first, or the one `cursor` names. */
export async function readNewestPage(
  registryOrigin: string,
  cursor: string | undefined,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<OfferPage<OfferedEntry>> {
  const { body, url } = await readPage('/v0/discover/new', registryOrigin, cursor, options);
  return newestPage(body, url);
}

/** The entries of a Package, in its order, from its catalog. */
export async function readPackageEntries(
  catalogURL: string,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<OfferedEntry[]> {
  const { issuer, entries } = await readCatalog(catalogURL, options.fetch, options.signal);
  return entries.map((entry) => ({ issuer, entry }));
}

/** A `GET /v0/discover/packages` page, its URLs resolved against `pageURL`. A Package without a catalog is left out. */
export function packagesPage(body: unknown, pageURL: string): OfferPage<OfferedPackage> {
  const page = body as { items?: unknown; nextCursor?: unknown } | null;
  if (!Array.isArray(page?.items)) throw new Error('The Packages are not a list.');
  const items = page.items.flatMap((item: unknown): OfferedPackage[] => {
    const { id, title, owner, catalogURL } = (item ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || typeof title !== 'string') return [];
    if (typeof catalogURL !== 'string' || !URL.canParse(catalogURL, pageURL)) return [];
    const name = (owner as { name?: unknown } | null | undefined)?.name;
    return [{ id, title, owner: typeof name === 'string' ? name : '', catalogURL: new URL(catalogURL, pageURL).href }];
  });
  return { items, ...nextCursorOf(page.nextCursor) };
}

/** A `GET /v0/discover/new` page, validated, with its URLs resolved against `pageURL`. */
export function newestPage(body: unknown, pageURL: string): OfferPage<OfferedEntry> {
  const page = body as { issuer?: unknown; entries?: unknown; nextCursor?: unknown } | null;
  if (typeof page?.issuer !== 'string') throw new Error('The newest releases name no issuer.');
  const issuer = page.issuer;
  const result = validateCatalogEntries(page.entries);
  if (!result.ok) throw new Error(`The newest releases are invalid: ${result.issues[0]?.message ?? 'invalid'}`);
  const items = result.entries.map((entry) => ({ issuer, entry: absoluteCatalogEntry(entry, pageURL) }));
  return { items, ...nextCursorOf(page.nextCursor) };
}

const nextCursorOf = (cursor: unknown) =>
  typeof cursor === 'string' && cursor !== '' ? { nextCursor: cursor } : undefined;

/**
 * A folder label per Package, none twice, since a folder is opened by its label: a Package whose title an earlier one
 * has adds its owner, then a number. An earlier Package keeps its label as more are listed.
 */
export function packageLabels(packages: readonly Pick<OfferedPackage, 'title' | 'owner'>[]): string[] {
  const used = new Set<string>();
  return packages.map(({ title, owner }) => {
    const named = owner === '' ? title : `${title} (${owner})`;
    let label = used.has(title) ? named : title;
    for (let n = 2; used.has(label); n += 1) label = `${named} (${n})`;
    used.add(label);
    return label;
  });
}

interface ExploreDeps {
  readonly origin: () => string | undefined;
  readonly readPackages: typeof readPackagesPage;
  readonly readPackage: typeof readPackageEntries;
  readonly readNewest: typeof readNewestPage;
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

/** A list read a page at a time: what it lists so far, and whether more of it can be read now. */
class PagedList<T> {
  public items: readonly T[] = [];
  public loading: boolean;
  /** The next page's cursor; `null` after the last page. */
  private next: string | null | undefined;
  private retryAt = 0;
  private readonly name: string;
  private readonly keyOf: (item: T) => string;

  public constructor(name: string, loading: boolean, keyOf: (item: T) => string) {
    this.name = name;
    this.loading = loading;
    this.keyOf = keyOf;
  }

  public get hasMore(): boolean {
    return !this.loading && this.next !== null && this.items.length > 0;
  }

  public canRead(now: number): boolean {
    return !this.loading && this.next !== null && now >= this.retryAt;
  }

  /** Reads the next page through `read`; a page that fails is asked for again after {@link OFFER_RETRY_MS}. */
  public async read(
    read: (cursor: string | undefined) => Promise<OfferPage<T>>,
    deps: Pick<ExploreDeps, 'now' | 'warn'>,
  ): Promise<void> {
    this.loading = true;
    try {
      const page = await read(this.next ?? undefined);
      // An item added while the pages were read may come again on the next page: it is listed once.
      const listed = new Set(this.items.map(this.keyOf));
      this.items = [...this.items, ...page.items.filter((item) => !listed.has(this.keyOf(item)))];
      this.next = page.nextCursor ?? null;
    } catch (error) {
      deps.warn(`Registry offer: the ${this.name} could not be read`, error);
      this.retryAt = deps.now() + OFFER_RETRY_MS;
    } finally {
      this.loading = false;
    }
  }
}

/**
 * The Registry's offer as the select screen lists it: the first pages read once a session from {@link start}, what
 * follows on {@link more}. Every change lists the rows through `charts` and asks the host to relist.
 */
export class RegistryExplore {
  private readonly charts: RegistryCatalogCharts;
  private readonly relist: () => unknown;
  private readonly deps: ExploreDeps;
  private readonly origin: string | undefined;
  private started = false;
  private readonly packages: PagedList<OfferedPackage>;
  private readonly newest: PagedList<OfferedEntry>;
  /** The entries of the Packages opened, by Package ID; a Package being read, or that could not be, is in the others. */
  private readonly opened = new Map<string, readonly OfferedEntry[]>();
  private readonly opening = new Set<string>();
  private readonly retryAt = new Map<string, number>();

  public constructor(charts: RegistryCatalogCharts, relist: () => unknown, deps: Partial<ExploreDeps> = {}) {
    this.charts = charts;
    this.relist = relist;
    this.deps = {
      origin: pageRegistryOrigin,
      readPackages: readPackagesPage,
      readPackage: readPackageEntries,
      readNewest: readNewestPage,
      now: () => Date.now(),
      warn: (message, error) => console.warn(message, error),
      ...deps,
    };
    this.origin = this.deps.origin();
    // Outside a page there is no Registry: nothing is listed. In one, both parts are listed as read from the start.
    const loading = this.origin !== undefined;
    this.packages = new PagedList('Packages', loading, ({ id }) => id);
    this.newest = new PagedList('newest releases', loading, ({ entry }) => entry.releaseId);
  }

  /** The offer for `LibraryCategorySources.explore`, or `undefined` without a Registry. */
  public sources(): LibraryCategorySources['explore'] {
    if (this.origin === undefined) return undefined;
    const { packages, newest } = this.charts.offeredCharts();
    const labels = packageLabels(this.packages.items);
    return {
      packages: {
        packages: this.packages.items.map(({ id }, index) => ({
          label: labels[index]!,
          charts: packages.get(id) ?? [],
          loading: this.opening.has(id),
          ...(this.opened.has(id) ? {} : { moreId: `${PACKAGE_MORE_PREFIX}${id}` }),
        })),
        loading: this.packages.loading,
        ...(this.packages.hasMore ? { moreId: PACKAGES_MORE_ID } : {}),
      },
      newest: {
        charts: newest,
        loading: this.newest.loading,
        ...(this.newest.hasMore ? { moreId: NEWEST_MORE_ID } : {}),
      },
    };
  }

  /** Reads the first page of the Packages and of the newest releases, once a session. */
  public start(): void {
    const origin = this.origin;
    if (origin === undefined || this.started) return;
    this.started = true;
    void this.readPackages(origin);
    void this.readNewest(origin);
  }

  /**
   * Reads the next page of the part `id` names, or the charts of the Package it names, unless that is read already or
   * just failed.
   */
  public more(id: string): void {
    const origin = this.origin;
    if (origin === undefined || !this.started) return;
    if (id.startsWith(PACKAGE_MORE_PREFIX)) {
      void this.openPackage(id.slice(PACKAGE_MORE_PREFIX.length));
      return;
    }
    const now = this.deps.now();
    if (id === PACKAGES_MORE_ID && this.packages.canRead(now)) void this.readPackages(origin);
    else if (id === NEWEST_MORE_ID && this.newest.canRead(now)) void this.readNewest(origin);
    else return;
    this.relist();
  }

  private async readPackages(origin: string): Promise<void> {
    await this.packages.read((cursor) => this.deps.readPackages(origin, cursor), this.deps);
    this.relist();
  }

  private async readNewest(origin: string): Promise<void> {
    await this.newest.read((cursor) => this.deps.readNewest(origin, cursor), this.deps);
    this.list();
  }

  private async openPackage(id: string): Promise<void> {
    const item = this.packages.items.find((listed) => listed.id === id);
    if (item === undefined || this.opened.has(id) || this.opening.has(id)) return;
    if (this.deps.now() < (this.retryAt.get(id) ?? 0)) return;
    this.opening.add(id);
    this.relist();
    try {
      this.opened.set(id, await this.deps.readPackage(item.catalogURL));
    } catch (error) {
      this.deps.warn(`Registry offer: the Package ${id} could not be read`, error);
      this.retryAt.set(id, this.deps.now() + OFFER_RETRY_MS);
    } finally {
      this.opening.delete(id);
      this.list();
    }
  }

  private list(): void {
    this.charts.offer({ packages: this.opened, newest: this.newest.items });
    this.relist();
  }
}
