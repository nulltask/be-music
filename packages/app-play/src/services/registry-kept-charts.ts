import { validateCatalogEntries } from '@be-music/registry-schema';
import type { BrowseFavorites, LibraryCategorySources, LibraryChart } from '@be-music/player-scene-model';
import { isRegistryIssuer } from '../service-links.ts';
import { readStoredFavorites } from './favorites-storage.ts';
import {
  indexedDBRecentPlayStore,
  recentPlayOf,
  recentPlayRow,
  withRecentPlay,
  type RecentPlay,
  type RecentPlayStore,
} from './recent-plays.ts';
import { parseRegistryChartRowId, registryChartRowId, type RegistryCatalogCharts } from './registry-catalog-charts.ts';
import { catalogURLOf, readCatalog } from './registry-library.ts';
import { releaseLoadFailure } from './release-load-failure.ts';
import { pageRegistryOrigin, type OfferedEntry } from './registry-offer.ts';
import { readRegistryReleaseSummary } from './registry-releases.ts';

/*
 * The Registry charts the player keeps outside the library (the select list spec, §5.2 and §6.4): those they
 * favourited or played lately, a chart of the Registry's offer or of a link among them. Each is kept by its catalog
 * entry, narrowed to the chart, so Favorites and Recent still list it, playable, once the offer has moved on, after a
 * reload, and while the Registry is out of reach. A favourite marked on another device is looked up on the Registry.
 */

type Fetch = typeof fetch;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** `localStorage` key of the kept charts' entries. */
export const KEPT_REGISTRY_CHARTS_STORAGE_KEY = 'be-music.kept-registry-charts';

/** `localStorage` key of the kept charts whose release the Registry no longer delivers, by row id. */
export const WITHDRAWN_REGISTRY_CHARTS_STORAGE_KEY = 'be-music.withdrawn-registry-charts';

/** How long the cursor rests on a kept chart before the Registry is asked whether it still delivers it. */
export const KEPT_CHART_CHECK_DELAY_MS = 400;

/** Stored row ids of Registry charts. */
export function parseWithdrawnCharts(raw: string | null | undefined): Set<string> {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(value)) return new Set();
    return new Set(value.filter((id) => typeof id === 'string' && parseRegistryChartRowId(id) !== undefined));
  } catch {
    return new Set();
  }
}

/** Whether `error` says the release is gone: taken down, made private or deleted, not merely out of reach. */
export function isWithdrawnRelease(error: unknown): boolean {
  const { kind } = releaseLoadFailure(error);
  return kind === 'not-found' || kind === 'taken-down';
}

/** The manifest URL of the release the row `id` names. */
function manifestURLOf({ issuer, releaseId }: { issuer: string; releaseId: string }): string {
  return new URL(`/v0/releases/${releaseId}/manifest`, issuer).href;
}

/** The row id of the one chart `kept` lists. */
const rowIdOf = ({ issuer, entry }: OfferedEntry): string =>
  registryChartRowId(issuer, entry.releaseId, entry.charts?.[0]?.chartId ?? '');

/** Stored entries: valid ones listing one chart each, once per chart. */
export function parseKeptRegistryCharts(raw: string | null | undefined): OfferedEntry[] {
  if (raw === null || raw === undefined || raw === '') return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const kept = new Map<string, OfferedEntry>();
  for (const item of value) {
    const { issuer, entry } = (item ?? {}) as { issuer?: unknown; entry?: unknown };
    if (typeof issuer !== 'string') continue;
    const result = validateCatalogEntries([entry]);
    if (!result.ok || result.entries[0]?.charts?.length !== 1) continue;
    const offered = { issuer, entry: result.entries[0] };
    kept.set(rowIdOf(offered), offered);
  }
  return [...kept.values()];
}

/**
 * The entry of the Registry chart whose row id is `id`, narrowed to it: its release's manifest names the track, whose
 * catalog lists the release. `undefined` when the track no longer lists that release.
 */
export async function resolveRegistryChart(
  id: string,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<OfferedEntry | undefined> {
  const ref = parseRegistryChartRowId(id);
  if (ref === undefined) return undefined;
  const doFetch = options.fetch ?? fetch;
  const { trackId } = await readRegistryReleaseSummary(manifestURLOf(ref), {
    fetch: doFetch,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  const catalog = await readCatalog(catalogURLOf(ref.issuer, { type: 'track', id: trackId }), doFetch, options.signal);
  const entry = catalog.entries.find(({ releaseId }) => releaseId === ref.releaseId);
  const summary = entry?.charts?.find(({ chartId }) => chartId === ref.chartId);
  if (entry === undefined || summary === undefined) return undefined;
  return { issuer: catalog.issuer, entry: { ...entry, charts: [summary] } };
}

/**
 * The Registry chart each chart of a release opened by its link was loaded from, by the loaded chart's id: what Recent
 * notes it as, so a later visit finds the chart on the Registry again once the release's files are gone.
 */
export function releaseChartRowIds(
  release: {
    readonly folder: string;
    readonly manifest: {
      readonly issuer: string;
      readonly releaseId: string;
      readonly charts: readonly { readonly chartId?: string; readonly sourcePath: string }[];
    };
  },
  charts: readonly Pick<LibraryChart, 'id' | 'chartPath'>[],
): Map<string, string> {
  const { issuer, releaseId } = release.manifest;
  const byPath = new Map(charts.map((chart) => [chart.chartPath, chart.id]));
  const ids = new Map<string, string>();
  for (const { chartId, sourcePath } of release.manifest.charts) {
    const id = byPath.get(`${release.folder}/${sourcePath}`);
    if (id !== undefined && chartId !== undefined && parseRegistryChartRowId(id) === undefined) {
      ids.set(id, registryChartRowId(issuer, releaseId, chartId));
    }
  }
  return ids;
}

interface KeptDeps {
  readonly storage: Store | undefined;
  /** The Registry a favourite from elsewhere is looked up on; others are not asked. */
  readonly origin: () => string | undefined;
  readonly resolve: (id: string) => Promise<OfferedEntry | undefined>;
  /** Reads a release's manifest; throws when the Registry does not deliver it. */
  readonly probe: (manifestURL: string) => Promise<unknown>;
  readonly setTimeout: (run: () => void, ms: number) => unknown;
  readonly clearTimeout: (timer: unknown) => void;
  /** Where the charts played lately are kept. */
  readonly recentStore: RecentPlayStore;
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

function defaultStorage(): Store | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The charts played lately and the Registry charts kept for them and for the favourites. Every change lists the kept
 * rows through `charts` and, when they change, asks the host to relist.
 */
export class RegistryKeptCharts {
  private readonly charts: RegistryCatalogCharts;
  private readonly relist: () => unknown;
  private readonly deps: KeptDeps;
  private recent: RecentPlay[] = [];
  /** The charts noted this session, by the id they were noted as: Recent lists them while they are loaded. */
  private readonly noted = new Map<string, LibraryChart>();
  /** The rows standing for the charts played lately, made once per chart. */
  private readonly rows = new Map<string, { play: RecentPlay; row: LibraryChart }>();
  private favorites: BrowseFavorites;
  private entries: Map<string, OfferedEntry>;
  /** The charts looked up on the Registry this session, found or not: each is asked once. */
  private readonly asked = new Set<string>();
  /** The charts looked up and not found, or not answered for. */
  private readonly missed = new Set<string>();
  /** The charts whose release the Registry no longer delivers, as of the last time it was asked. */
  private withdrawn: Set<string> = new Set();
  /** The kept charts the Registry was asked about this session ({@link check}). */
  private readonly checked = new Set<string>();
  private checkTimer: unknown;
  private started = false;

  public constructor(charts: RegistryCatalogCharts, relist: () => unknown, deps: Partial<KeptDeps> = {}) {
    this.charts = charts;
    this.relist = relist;
    this.deps = {
      storage: defaultStorage(),
      origin: pageRegistryOrigin,
      resolve: (id) => resolveRegistryChart(id),
      probe: (manifestURL) => readRegistryReleaseSummary(manifestURL),
      setTimeout: (run, ms) => setTimeout(run, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      recentStore: indexedDBRecentPlayStore,
      now: () => Date.now(),
      warn: (message, error) => console.warn(message, error),
      ...deps,
    };
    const { storage } = this.deps;
    this.favorites = readStoredFavorites(storage);
    let stored: OfferedEntry[] = [];
    try {
      stored = parseKeptRegistryCharts(storage?.getItem(KEPT_REGISTRY_CHARTS_STORAGE_KEY));
      this.withdrawn = parseWithdrawnCharts(storage?.getItem(WITHDRAWN_REGISTRY_CHARTS_STORAGE_KEY));
    } catch {
      // Blocked storage keeps nothing from an earlier visit.
    }
    this.entries = new Map(stored.map((entry) => [rowIdOf(entry), entry]));
    this.charts.keep([...this.entries.values()]);
    this.charts.withdraw(this.withdrawn);
    this.loaded = this.deps.recentStore.readAll().then(
      (plays) => {
        if (plays.length === 0) return;
        // A chart noted while the plays were read stays first.
        const noted = new Set(this.recent.map(({ id }) => id));
        this.recent = [...this.recent, ...plays.filter(({ id }) => !noted.has(id))];
        this.retain();
        this.relist();
      },
      (error: unknown) => this.deps.warn('Recent plays: could not read them', error),
    );
  }

  /** Settles once the plays kept from earlier visits are read. */
  public readonly loaded: Promise<void>;

  /** What the built-in screen lists in Recent and Favorites beside the library. */
  public sources(): Required<Pick<LibraryCategorySources, 'recentChartIds' | 'recentPlays' | 'kept'>> {
    return {
      recentChartIds: this.recent.map(({ id }) => id),
      recentPlays: this.recent.map((play) => this.noted.get(play.id) ?? this.rowOf(play)),
      kept: this.charts.keptCharts(),
    };
  }

  private rowOf(play: RecentPlay): LibraryChart {
    let made = this.rows.get(play.id);
    if (made === undefined || made.play.title !== play.title) {
      made = { play, row: recentPlayRow(play) };
      this.rows.set(play.id, made);
    }
    made.row.availability = this.isSought(play.id) ? 'looking' : 'unavailable';
    return made.row;
  }

  /** Whether the Registry is being asked for the chart `id`, or will be once the library has been read. */
  private isSought(id: string): boolean {
    return this.canLookUp(id) && !this.missed.has(id);
  }

  /** Whether `id` is a chart of the page's Registry: others are not asked. */
  private canLookUp(id: string): boolean {
    const ref = parseRegistryChartRowId(id);
    const origin = this.deps.origin();
    return ref !== undefined && origin !== undefined && isRegistryIssuer(ref.issuer, origin);
  }

  /**
   * The cursor is on `chart` (or on no chart): once it rests there, the Registry is asked, once a session, whether it
   * still delivers a kept chart, and the row says so when it does not, or when it does again.
   */
  public check(chart: LibraryChart | undefined): void {
    this.deps.clearTimeout(this.checkTimer);
    if (chart === undefined || (chart.availability !== 'trial' && chart.availability !== 'unavailable')) return;
    const { id } = chart;
    const ref = parseRegistryChartRowId(id);
    if (ref === undefined || !this.entries.has(id) || this.checked.has(id) || !this.canLookUp(id)) return;
    // A chart already read this session plays without the Registry.
    if (!this.charts.needsLoading(chart)) return;
    this.checkTimer = this.deps.setTimeout(() => {
      this.checked.add(id);
      void this.deps.probe(manifestURLOf(ref)).then(
        () => this.setWithdrawn(id, false),
        (error: unknown) => {
          if (isWithdrawnRelease(error)) this.setWithdrawn(id, true);
          // Out of reach says nothing about the release: it is asked again the next time.
          else this.checked.delete(id);
        },
      );
    }, KEPT_CHART_CHECK_DELAY_MS);
  }

  /** `chart` could not be loaded to play: its row says so when its release is gone. */
  public noteLoadFailure(chart: LibraryChart, error: unknown): void {
    if (parseRegistryChartRowId(chart.id) !== undefined && isWithdrawnRelease(error)) {
      this.setWithdrawn(chart.id, true);
    }
  }

  private setWithdrawn(id: string, withdrawn: boolean): void {
    if (this.withdrawn.has(id) === withdrawn) return;
    if (withdrawn) this.withdrawn.add(id);
    else this.withdrawn.delete(id);
    this.storeWithdrawn();
    if (this.charts.withdraw(this.withdrawn)) this.relist();
  }

  private storeWithdrawn(): void {
    try {
      const kept = [...this.withdrawn].filter((id) => this.entries.has(id));
      this.deps.storage?.setItem(WITHDRAWN_REGISTRY_CHARTS_STORAGE_KEY, JSON.stringify(kept));
    } catch {
      // Private mode or a full quota: the rows say so for this visit.
    }
  }

  /**
   * Keeps the charts as the library has been read: the ones it lists now take their entries from there, and a
   * favourite marked elsewhere is looked up on the Registry. Once a session.
   */
  public start(): void {
    if (this.started) return;
    this.started = true;
    this.retain();
  }

  /**
   * Notes `chart` as played or opened now, as `id`: its own id, or the Registry chart it was loaded from (a release
   * opened by its link), which a later visit finds again.
   */
  public noteRecent(chart: LibraryChart, id: string = chart.id): void {
    const play = recentPlayOf(id, chart, this.deps.now());
    const { plays, dropped } = withRecentPlay(this.recent, play);
    this.recent = plays;
    this.noted.set(id, chart);
    for (const gone of dropped) {
      this.noted.delete(gone);
      this.rows.delete(gone);
    }
    this.deps.recentStore
      .save(play, dropped)
      .catch((error: unknown) => this.deps.warn('Recent plays: could not keep them', error));
    this.retain();
  }

  /** Notes the favourites as they stand now. */
  public noteFavorites(favorites: BrowseFavorites): void {
    this.favorites = favorites;
    this.retain();
  }

  /** The Registry charts to keep: the favourites, then the charts played lately. */
  private wanted(): string[] {
    const ids = [...this.favorites.charts, ...this.favorites.music, ...this.recent.map(({ id }) => id)];
    return [...new Set(ids)].filter((id) => parseRegistryChartRowId(id) !== undefined);
  }

  private retain(): void {
    const next = new Map<string, OfferedEntry>();
    for (const id of this.wanted()) {
      const entry = this.charts.entryOf(id) ?? this.entries.get(id);
      if (entry !== undefined) next.set(id, entry);
      else this.lookUp(id);
    }
    const same =
      next.size === this.entries.size &&
      [...next].every(([id, entry]) => this.entries.get(id)?.entry.manifestDigest === entry.entry.manifestDigest);
    this.entries = next;
    if (!same) this.listKept();
  }

  private listKept(): void {
    try {
      this.deps.storage?.setItem(KEPT_REGISTRY_CHARTS_STORAGE_KEY, JSON.stringify([...this.entries.values()]));
    } catch {
      // Private mode or a full quota: the charts stay kept for this visit.
    }
    if (this.charts.keep([...this.entries.values()])) this.relist();
  }

  /** Looks the chart `id` up on the page's Registry, once, after the library has been read ({@link start}). */
  private lookUp(id: string): void {
    if (!this.started || this.asked.has(id) || !this.canLookUp(id)) return;
    this.asked.add(id);
    void this.deps
      .resolve(id)
      .then((entry) => {
        if (entry === undefined) return this.miss(id);
        if (!this.wanted().includes(id) || this.entries.has(id)) return;
        this.entries.set(id, entry);
        this.listKept();
      })
      .catch((error: unknown) => {
        this.deps.warn(`Registry chart ${id}: could not look it up`, error);
        this.miss(id);
      });
  }

  /** The Registry does not give the chart `id`: its row in Recent stops saying it is looked up. */
  private miss(id: string): void {
    this.missed.add(id);
    if (this.recent.some((play) => play.id === id)) this.relist();
  }
}
