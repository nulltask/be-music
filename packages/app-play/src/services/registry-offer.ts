import { localOnly } from '../local-only.ts';
import { storageKey } from './library-owner.ts';
import { validateCatalogEntries, type CatalogEntry } from '@be-music/registry-schema';
import {
  chartGroupFolders,
  levelFolders,
  type LibraryCategorySources,
  type LibraryFolder,
  type LibraryChart,
} from '@be-music/player-scene-model';
import { registryOrigin } from '../service-links.ts';
import { LIST_RETRY_MS, PagedList, StaleCursorError, type DirectoryProvider, type ListPage } from './paged-list.ts';
import { playerText } from '../player-copy.ts';
import { SharedStore } from '../shared-store.ts';
import { registryChartRowId, type RegistryCatalogCharts } from './registry-catalog-charts.ts';
import { absoluteCatalogEntry, readCatalog } from './registry-library.ts';

/*
 * What the Be-Music Registry offers to try (the select list spec, §6.3): its public Packages and its newest releases,
 * listed under "Be-Music Registry" on the built-in select screen. Playing them adds nothing to the library. Both
 * are listed, saying so, while they are read, and read a page at a time, the next one as the cursor nears the end of
 * those listed (`browseWantsMore`). A Package's charts are read once its folder is opened.
 */

type Fetch = typeof fetch;

/** One release offered, with the Registry that lists it. */
export interface OfferedEntry {
  issuer: string;
  entry: CatalogEntry;
  /** The year it was published on the Registry. */
  publicationYear?: number;
  genre?: string;
  /** The year its chart files last changed, which is when the work was made; unset where the Registry does not know. */
  productionYear?: number;
}

/** Public trials stay separate from subscriptions even when several views share a row. */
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
  event?: true;
}

/** The Registry of the environment the page runs in, or `undefined` outside a page. */
export function pageRegistryOrigin(): string | undefined {
  if (localOnly) return undefined;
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

const readOptions = (signal: AbortSignal | undefined) => ({
  credentials: 'omit' as const,
  ...(signal === undefined ? {} : { signal }),
});

interface PageOptions {
  fetch?: Fetch;
  signal?: AbortSignal;
  snapshotId?: string;
}

async function readPage(
  path: string,
  registryOrigin: string,
  cursor: string | undefined,
  options: PageOptions,
): Promise<{ body: unknown; url: string }> {
  const url = new URL(path, registryOrigin);
  url.searchParams.set('limit', String(OFFER_PAGE_SIZE));
  if (cursor !== undefined) url.searchParams.set('cursor', cursor);
  if (options.snapshotId !== undefined) url.searchParams.set('snapshotId', options.snapshotId);
  const response = await (options.fetch ?? fetch)(url.href, readOptions(options.signal));
  if ((cursor !== undefined || options.snapshotId !== undefined) && response.status === 409)
    throw new StaleCursorError('The Registry changed the list');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { body: await response.json(), url: url.href };
}

/** A page of the public Packages, newest first, `GET /v0/discover/packages`: the first, or the one `cursor` names. */
export async function readPackagesPage(
  registryOrigin: string,
  cursor: string | undefined,
  options: PageOptions = {},
): Promise<ListPage<OfferedPackage>> {
  const { body, url } = await readPage('/v0/discover/packages', registryOrigin, cursor, options);
  return packagesPage(body, url);
}

/** A page of the newest releases, `GET /v0/discover/new`: the first, or the one `cursor` names. */
export async function readNewestPage(
  registryOrigin: string,
  cursor: string | undefined,
  options: PageOptions = {},
): Promise<ListPage<OfferedEntry>> {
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
export function packagesPage(body: unknown, pageURL: string): ListPage<OfferedPackage> {
  const page = body as { items?: unknown; snapshotId?: unknown; nextCursor?: unknown } | null;
  if (!Array.isArray(page?.items)) throw new Error('The Packages are not a list.');
  const items = page.items.flatMap((item: unknown): OfferedPackage[] => {
    const { id, title, owner, catalogURL, event } = (item ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || typeof title !== 'string') return [];
    if (typeof catalogURL !== 'string' || !URL.canParse(catalogURL, pageURL)) return [];
    const name = (owner as { name?: unknown } | null | undefined)?.name;
    return [
      {
        id,
        title,
        ...(event === true ? { event: true as const } : {}),
        owner: typeof name === 'string' ? name : '',
        catalogURL: new URL(catalogURL, pageURL).href,
      },
    ];
  });
  return { items, ...pagePosition(page) };
}

const validYear = (year: unknown): number | undefined =>
  typeof year === 'number' && Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : undefined;

/** A `GET /v0/discover/new` page, validated, with its URLs resolved against `pageURL`. */
export function newestPage(body: unknown, pageURL: string): ListPage<OfferedEntry> {
  const page = body as {
    issuer?: unknown;
    publicationYears?: Record<string, unknown>;
    genres?: Record<string, unknown>;
    filesModifiedYears?: Record<string, unknown>;
    entries?: unknown;
    snapshotId?: unknown;
    nextCursor?: unknown;
  } | null;
  if (typeof page?.issuer !== 'string') throw new Error('The newest releases name no issuer.');
  const issuer = page.issuer;
  const result = validateCatalogEntries(page.entries);
  if (!result.ok) throw new Error(`The newest releases are invalid: ${result.issues[0]?.message ?? 'invalid'}`);
  const items = result.entries.map((entry) => {
    const publicationYear = validYear(page.publicationYears?.[entry.releaseId]);
    const productionYear = validYear(page.filesModifiedYears?.[entry.releaseId]);
    const genre = page.genres?.[entry.releaseId];
    return {
      issuer,
      entry: absoluteCatalogEntry(entry, pageURL),
      ...(publicationYear === undefined ? {} : { publicationYear }),
      ...(productionYear === undefined ? {} : { productionYear }),
      ...(typeof genre === 'string' && genre.trim() !== '' ? { genre } : {}),
    };
  });
  return { items, ...pagePosition(page) };
}

function pagePosition({ snapshotId, nextCursor }: { snapshotId?: unknown; nextCursor?: unknown }) {
  if (snapshotId !== undefined && (typeof snapshotId !== 'string' || !snapshotId.trim()))
    throw new StaleCursorError('Invalid discovery snapshot');
  return {
    ...(typeof snapshotId === 'string' ? { snapshotId } : {}),
    ...(typeof nextCursor === 'string' && nextCursor !== '' ? { nextCursor } : {}),
  };
}

function discoveryDirectory<Page>(
  origin: string,
  read: (origin: string, cursor: string | undefined, options: PageOptions) => Promise<Page>,
): DirectoryProvider<Page> {
  return { list: ({ cursor, ...position }, signal) => read(origin, cursor, { ...position, signal }) };
}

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

type LevelRange = readonly [number, number];

function validRange(value: unknown): value is LevelRange {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && value[0] <= value[1];
}

/** `charts` in a folder a year, newest first, those of no known year last. */
function yearFolder(
  label: string,
  charts: readonly LibraryChart[],
  yearOf: (chart: LibraryChart) => number | undefined,
): LibraryFolder {
  const groups = new Map<number, LibraryChart[]>();
  for (const chart of charts) {
    const year = yearOf(chart) ?? 0;
    const group = groups.get(year) ?? [];
    group.push(chart);
    groups.set(year, group);
  }
  return {
    label,
    charts: [],
    ordered: true,
    folders: [...groups]
      .sort(([a], [b]) => b - a)
      .map(([year, charts]) => ({
        label: year ? String(year) : playerText().selectCategories.unknownYear,
        charts,
        ordered: true,
      })),
  };
}

/**
 * The views of the newest releases read so far: by level (or the player's range), title, artist, genre and BPM as the
 * library is grouped, the event Packages, and by the years of publication and making. While a view or a group in it is open, the pages
 * left are read (`more`, `LibraryFolder.readWhole`), so that no group lacks a release the Registry lists.
 */
function discoveryFolders(
  charts: readonly LibraryChart[],
  releases: readonly OfferedEntry[],
  range: LevelRange | undefined,
  events: LibraryFolder[],
  more: Pick<LibraryFolder, 'moreId' | 'readWhole' | 'loading'>,
): LibraryFolder[] {
  const labels = playerText().selectCategories;
  const folders: LibraryFolder[] = [];
  const offers = new Map<string, OfferedEntry>();
  const readOn = (view: LibraryFolder): LibraryFolder => ({
    ...view,
    ...more,
    ...(view.folders ? { folders: view.folders.map((group) => ({ ...group, ...more })) } : {}),
  });

  for (const release of releases) {
    const { issuer, entry } = release;
    for (const chart of entry.charts ?? []) {
      offers.set(registryChartRowId(issuer, entry.releaseId, chart.chartId), release);
    }
  }
  if (range) {
    const [min, max] = range;
    const selected = charts.filter((chart) => {
      const raw = chart.playLevel;
      if (raw === undefined || String(raw).trim() === '') return false;
      const value = Number(raw);
      return Number.isFinite(value) && value >= min && value <= max;
    });
    if (charts.length)
      folders.push(
        readOn({
          label: labels.yourLevel,
          charts: selected,
          ordered: true,
          emptyLabel: labels.nothingListed,
          chartNotes: new Map(selected.map((chart) => [chart.id, labels.yourLevel + ' · ' + min + '–' + max])),
        }),
      );
  } else if (charts.length) {
    folders.push(
      readOn({
        label: labels.byLevel,
        charts: [],
        ordered: true,
        folders: levelFolders(charts, labels).map((folder) => ({ ...folder, ordered: true as const })),
      }),
    );
  }
  if (charts.length)
    folders.push(...chartGroupFolders(charts, labels, ({ id, genre }) => offers.get(id)?.genre ?? genre).map(readOn));
  if (events.length) folders.push({ label: labels.events, charts: [], folders: events });
  if (charts.length)
    folders.push(
      readOn(yearFolder(labels.byYear, charts, ({ id }) => offers.get(id)?.publicationYear)),
      readOn(yearFolder(labels.byProductionYear, charts, ({ id }) => offers.get(id)?.productionYear)),
    );
  return folders;
}

interface ExploreDeps {
  readonly origin: () => string | undefined;
  readonly readPackages: typeof readPackagesPage;
  readonly readPackage: typeof readPackageEntries;
  readonly readNewest: typeof readNewestPage;
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

/**
 * What to store of a Registry's offer for an account that a guest was merged into: the charts either of them hid, and
 * the account's own choices for the rest, where it made any.
 */
export function withGuestDiscovery(account: string | null, guest: string): string {
  if (account === null) return guest;
  const [own, theirs] = [account, guest].map((text) => (JSON.parse(text) ?? {}) as { hidden?: unknown });
  const hidden = [own, theirs].flatMap((saved) => (Array.isArray(saved?.hidden) ? (saved.hidden as unknown[]) : []));
  return JSON.stringify({ ...own, hidden: [...new Set(hidden)] });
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
  private requests = new AbortController();
  private enabled = true;
  private range: LevelRange | undefined;
  public get levelRange(): LevelRange | undefined {
    return this.range;
  }
  public setLevelRange(range: LevelRange | undefined): boolean {
    if (range !== undefined && !validRange(range)) return false;
    this.changePreferences(() => (this.range = range));
    this.relist();
    return true;
  }
  private readonly hidden = new Set<string>();
  /** The preferences as stored, which every tab changes: a release hidden in one stays hidden in the others. */
  private readonly preferences: SharedStore;

  public get visible(): boolean {
    return this.enabled;
  }

  public setVisible(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.changePreferences(() => (this.enabled = enabled));
    this.relist();
  }

  public isHidden(id: string): boolean {
    return this.hidden.has(id);
  }

  public setHidden(id: string, hidden: boolean): void {
    this.changePreferences(() => {
      if (hidden) this.hidden.add(id);
      else this.hidden.delete(id);
    });
    this.relist();
  }

  private readonly listeners = new Set<() => void>();

  public onPreferencesChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public restoreAll(): void {
    this.changePreferences(() => this.hidden.clear());
    this.relist();
  }

  /** Makes `change` to the preferences as they are stored now, where another tab may have turned discovery on or off. */
  private changePreferences(change: () => void): void {
    const before = this.enabled;
    this.preferences.change(change);
    if (before && !this.enabled) {
      this.requests.abort();
      this.requests = new AbortController();
      this.opening.clear();
      this.refreshing = false;
      this.started = false;
    }
    this.preferences.save();
    for (const listener of this.listeners) listener();
    if (!before && this.enabled) this.start();
  }

  /** Missing or malformed preferences leave discovery on, with nothing hidden. */
  private readPreferences(text: string | null): boolean {
    let saved: { enabled?: unknown; range?: unknown; hidden?: unknown };
    try {
      saved = (JSON.parse(text ?? '{}') ?? {}) as typeof saved;
    } catch {
      return false;
    }
    this.enabled = saved.enabled !== false;
    this.range = validRange(saved.range) ? saved.range : undefined;
    this.hidden.clear();
    if (Array.isArray(saved.hidden)) for (const id of saved.hidden) if (typeof id === 'string') this.hidden.add(id);
    return true;
  }

  private packages: PagedList<OfferedPackage>;
  private newest: PagedList<OfferedEntry>;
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
    this.preferences = new SharedStore({
      key: storageKey('be-music.discovery:', String(this.origin)),
      storage: () => globalThis.localStorage,
      read: (text) => this.readPreferences(text),
      write: () => JSON.stringify({ enabled: this.enabled, range: this.range, hidden: [...this.hidden] }),
    });
    // Outside a page there is no Registry: nothing is listed. In one, both parts are listed as read from the start.
    const loading = this.origin !== undefined;
    this.packages = new PagedList('Registry offer: the Packages', loading, ({ id }) => id);
    this.newest = new PagedList('Registry offer: the newest releases', loading, ({ entry }) => entry.releaseId);
  }

  /** The offer for `LibraryCategorySources.explore`, or `undefined` without a Registry. */
  public sources(): LibraryCategorySources['explore'] {
    if (!this.enabled || this.origin === undefined) return undefined;
    const { packages, newest } = this.charts.offeredCharts();
    const labels = packageLabels(this.packages.items);
    const visible = newest.filter(({ id }) => !this.hidden.has(id));
    const packageRows = this.packages.items.map(({ id }, index) => ({
      label: labels[index]!,
      charts: packages.get(id) ?? [],
      loading: this.opening.has(id),
      ...(this.opened.has(id) ? {} : { moreId: PACKAGE_MORE_PREFIX + id }),
    }));
    const events = packageRows.flatMap((item, index) =>
      this.packages.items[index]?.event
        ? [
            {
              label: item.label,
              charts: item.charts,
              kind: 'package' as const,
              ordered: true as const,
              ...(item.moreId ? { moreId: item.moreId } : {}),
              ...(item.loading ? { loading: { label: playerText().selectCategories.loading } } : {}),
            },
          ]
        : [],
    );
    const newestMoreId = this.newest.hasMore ? NEWEST_MORE_ID : undefined;
    const folders = discoveryFolders(visible, this.newest.items, this.range, events, {
      ...(newestMoreId === undefined ? {} : { moreId: newestMoreId, readWhole: true }),
      ...(this.newest.loading ? { loading: { label: playerText().selectCategories.loading } } : {}),
    });
    return {
      ...(folders.length ? { folders } : {}),
      packages: {
        packages: packageRows,
        loading: this.packages.loading,
        ...(this.packages.hasMore ? { moreId: PACKAGES_MORE_ID } : {}),
      },
      newest: {
        charts: visible,
        loading: this.newest.loading,
        ...(newestMoreId === undefined ? {} : { moreId: newestMoreId }),
      },
    };
  }

  /** Reads the next page of each feed on request, without a view of them being open. */
  public async extendDiscovery(): Promise<'complete' | 'more' | 'failed'> {
    const origin = this.origin;
    if (
      !origin ||
      !this.enabled ||
      !this.started ||
      this.refreshing ||
      this.needsRefresh ||
      this.newest.loading ||
      this.packages.loading
    )
      return 'failed';
    const signal = this.requests.signal;
    const now = this.deps.now();
    const work: Promise<void>[] = [];
    if (this.newest.canRead(now)) work.push(this.readNewest(origin));
    if (this.packages.canRead(now)) work.push(this.readPackages(origin));
    if (work.length) this.relist();
    await Promise.all(work);
    if (signal.aborted || this.newest.failed || this.packages.failed) return 'failed';
    return this.newest.complete && this.packages.complete ? 'complete' : 'more';
  }

  public get needsRefresh(): boolean {
    return this.newest.stale || this.packages.stale;
  }

  private refreshing = false;

  /** Replace the first pages together. Retain the previous offer on either failure. */
  public async refresh(): Promise<boolean> {
    const origin = this.origin;
    if (
      !this.enabled ||
      !origin ||
      !this.started ||
      this.refreshing ||
      this.opening.size ||
      this.packages.loading ||
      this.newest.loading
    )
      return false;
    const { signal } = this.requests;
    this.refreshing = true;
    try {
      const packages = new PagedList<OfferedPackage>('Registry offer: the Packages', false, ({ id }) => id);
      const newest = new PagedList<OfferedEntry>(
        'Registry offer: the newest releases',
        false,
        ({ entry }) => entry.releaseId,
      );
      await Promise.all([
        packages.readDirectory(discoveryDirectory(origin, this.deps.readPackages), this.deps, signal),
        newest.readDirectory(discoveryDirectory(origin, this.deps.readNewest), this.deps, signal),
      ]);
      if (signal.aborted || packages.failed || newest.failed) return false;
      this.packages = packages;
      this.newest = newest;
      this.opened.clear();
      this.retryAt.clear();
      this.list();
      return true;
    } finally {
      if (!signal.aborted) this.refreshing = false;
    }
  }

  /** Reads the first page of the Packages and of the newest releases, once a session. */
  public start(): void {
    const origin = this.origin;
    if (!this.enabled || origin === undefined || this.started) return;
    this.started = true;
    if (this.packages.unstarted) void this.readPackages(origin);
    if (this.newest.unstarted) void this.readNewest(origin);
  }

  /**
   * Reads the next page of the part `id` names, or the charts of the Package it names, unless that is read already or
   * just failed.
   */
  public more(id: string): void {
    const origin = this.origin;
    if (!this.enabled || origin === undefined || !this.started || this.refreshing) return;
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
    const { signal } = this.requests;
    await this.packages.readDirectory(discoveryDirectory(origin, this.deps.readPackages), this.deps, signal);
    if (!signal.aborted) this.relist();
  }

  private async readNewest(origin: string): Promise<void> {
    const { signal } = this.requests;
    await this.newest.readDirectory(discoveryDirectory(origin, this.deps.readNewest), this.deps, signal);
    if (signal.aborted) return;
    this.list();
  }

  private async openPackage(id: string): Promise<void> {
    const item = this.packages.items.find((listed) => listed.id === id);
    if (item === undefined || this.opened.has(id) || this.opening.has(id)) return;
    if (this.deps.now() < (this.retryAt.get(id) ?? 0)) return;
    const { signal } = this.requests;
    this.opening.add(id);
    this.relist();
    try {
      const entries = await this.deps.readPackage(item.catalogURL, { signal });
      if (!signal.aborted) this.opened.set(id, entries);
    } catch (error) {
      if (signal.aborted) return;
      this.deps.warn(`Registry offer: the Package ${id} could not be read`, error);
      this.retryAt.set(id, this.deps.now() + LIST_RETRY_MS);
    } finally {
      if (!signal.aborted) {
        this.opening.delete(id);
        this.list();
      }
    }
  }

  private list(): void {
    this.charts.offer({ packages: this.opened, newest: this.newest.items });
    this.relist();
  }
}
