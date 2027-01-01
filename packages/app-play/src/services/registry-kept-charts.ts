import { storageKey, currentLibraryOwner, UNVERIFIED_OWNER } from './library-owner.ts';
import { validateCatalogEntries, type CatalogEntry } from '@be-music/registry-schema';
import type {
  BrowseFavorites,
  BrowseSnapshot,
  LibraryCategorySources,
  LibraryChart,
} from '@be-music/player-scene-model';
import type { PlayerStorage } from '../player-storage.ts';
import { isRegistryIssuer } from '../service-links.ts';
import { storedFavorites } from './favorites-storage.ts';
import { SharedMap } from '../shared-store.ts';
import {
  indexedDBRecentPlayStore,
  recentPlayOf,
  recentPlayRow,
  withRecentPlay,
  type RecentPlay,
  type RecentPlayStore,
} from './recent-plays.ts';
import {
  parseRegistryChartRowId,
  registryChartRowId,
  type RegistryCatalogCharts,
  type RegistryChartObstacle,
} from './registry-catalog-charts.ts';
import { absoluteCatalogEntry, catalogURLOf, readCatalog } from './registry-library.ts';
import { releaseLoadFailure } from './release-load-failure.ts';
import { pageRegistryOrigin, type OfferedEntry } from './registry-offer.ts';
import { readRegistryReleaseSummary, type RegistryReleaseSummary } from './registry-releases.ts';

/*
 * The Registry charts the player keeps outside the library (the select list spec, §5.2 and §6.4): those they
 * favourited or played lately, a chart of the Registry's offer or of a link among them. Each is kept by its catalog
 * entry, narrowed to the chart, so Favorites and Recent still list it, playable, once the offer has moved on, after a
 * reload, and while the Registry is out of reach. A favourite marked on another device is looked up on the Registry.
 */

type Fetch = typeof fetch;
type Store = Pick<PlayerStorage, 'getItem' | 'setItem'>;

/** `localStorage` key of the kept charts' entries. */
export const KEPT_REGISTRY_CHARTS_STORAGE_KEY = 'be-music.kept-registry-charts';

/** `localStorage` key of the kept charts whose release the Registry no longer delivers, and why, by row id. */
export const WITHDRAWN_REGISTRY_CHARTS_STORAGE_KEY = 'be-music.withdrawn-registry-charts';

/** How long the cursor rests on a kept chart before the Registry is asked whether it still delivers it. */
export const KEPT_CHART_CHECK_DELAY_MS = 400;

const WITHDRAWN_REASONS = ['not-found', 'taken-down'] as const;
type WithdrawnReason = (typeof WITHDRAWN_REASONS)[number];

/** Stored withdrawn charts: why each release is gone, by the row id of the chart. */
export function parseWithdrawnCharts(raw: string | null | undefined): Map<string, WithdrawnReason> {
  const charts = new Map<string, WithdrawnReason>();
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return charts;
    for (const [id, stored] of Object.entries(value)) {
      const reason = WITHDRAWN_REASONS.find((known) => known === stored);
      if (reason !== undefined && parseRegistryChartRowId(id) !== undefined) charts.set(id, reason);
    }
  } catch {
    // Nothing readable was kept.
  }
  return charts;
}

/**
 * What `error`, from reading a release, says keeps its chart from being played: it is gone, out of reach for now, or
 * not supported. `undefined` when the error says none of these.
 */
export function registryChartObstacle(error: unknown): RegistryChartObstacle | undefined {
  const { kind } = releaseLoadFailure(error);
  if (kind === 'not-found' || kind === 'taken-down' || kind === 'unsupported') return kind;
  return kind === 'network' || kind === 'server' ? 'unreachable' : undefined;
}

const isWithdrawn = (obstacle: RegistryChartObstacle | undefined): obstacle is WithdrawnReason =>
  obstacle === 'not-found' || obstacle === 'taken-down';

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

const byRowId = (kept: readonly OfferedEntry[]): Map<string, OfferedEntry> =>
  new Map(kept.map((entry) => [rowIdOf(entry), entry]));

/** Makes to `stored` what this tab changed from `base` to `mine`, so what other tabs stored there since stays. */
function makeEdits<T>(stored: Map<string, T>, base: ReadonlyMap<string, T>, mine: ReadonlyMap<string, T>): void {
  for (const id of base.keys()) if (!mine.has(id)) stored.delete(id);
  for (const [id, value] of mine) if (base.get(id) !== value) stored.set(id, value);
}

/**
 * The entry of the chart `chartId` as its release's manifest describes it, with the fields a catalog would give.
 * `undefined` when no profile of the release delivers the chart.
 */
function manifestEntryOf(
  { manifest, manifestDigest, manifestURL }: RegistryReleaseSummary,
  chartId: string,
): CatalogEntry | undefined {
  const chart = manifest.charts.find((candidate) => candidate.chartId === chartId);
  if (chart === undefined || !manifest.profiles.some(({ chartIds }) => chartIds.includes(chartId))) return undefined;
  const preview = chart.presentation?.preview ?? manifest.presentation?.preview;
  const banner = chart.presentation?.banner ?? manifest.presentation?.banner;
  const { presentation: _own, ...facts } = chart;
  // Validation leaves out what a catalog does not list, such as the chart's assets.
  const result = validateCatalogEntries([
    {
      trackId: manifest.trackId,
      distributionId: manifest.distributionId,
      releaseId: manifest.releaseId,
      manifestURL,
      manifestDigest,
      title: manifest.track.title,
      artist: manifest.track.artist,
      publisher: manifest.publisher,
      charts: [
        { ...facts, ...(preview === undefined && banner === undefined ? {} : { presentation: { preview, banner } }) },
      ],
    },
  ]);
  return result.ok ? absoluteCatalogEntry(result.entries[0]!, manifestURL) : undefined;
}

/**
 * The entry of the Registry chart whose row id is `id`, narrowed to it: its release's manifest names the track, whose
 * catalog lists the release. That catalog lists only the latest public releases, so one it leaves out, an unlisted one
 * opened by its link above all, is described by its manifest: the Registry delivers that only while it may be played.
 */
export async function resolveRegistryChart(
  id: string,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<OfferedEntry | undefined> {
  const ref = parseRegistryChartRowId(id);
  if (ref === undefined) return undefined;
  const doFetch = options.fetch ?? fetch;
  const manifest = await readRegistryReleaseSummary(manifestURLOf(ref), {
    fetch: doFetch,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  const { trackId } = manifest;
  const original = manifest.charts.find((chart) => chart.chartId === ref.chartId);
  if (!original || manifest.issuer !== ref.issuer || manifest.releaseId !== ref.releaseId) return undefined;
  const catalog = await readCatalog(catalogURLOf(ref.issuer, { type: 'track', id: trackId }), doFetch, options.signal);
  if (catalog.issuer !== ref.issuer) return undefined;
  const entry = catalog.entries.find(({ releaseId }) => releaseId === ref.releaseId);
  if (entry === undefined) {
    const described = manifestEntryOf(manifest, ref.chartId);
    return described === undefined ? undefined : { issuer: ref.issuer, entry: described };
  }
  const summary = entry?.charts?.find(({ chartId }) => chartId === ref.chartId);
  if (
    !summary ||
    entry.trackId !== trackId ||
    entry.distributionId !== manifest.distributionId ||
    summary.sourcePath !== original.sourcePath ||
    summary.sha256 !== original.sha256 ||
    summary.chartFingerprint !== original.chartFingerprint
  )
    return undefined;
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

/**
 * `position` with the other key its chart may be listed by, from `rowIds` ({@link releaseChartRowIds}): a chart opened by
 * a link is listed as loaded on one screen and as the Registry's row on another, so a change of skin keeps the cursor.
 */
export function withLinkedChartKey(position: BrowseSnapshot, rowIds: ReadonlyMap<string, string>): BrowseSnapshot {
  for (const [id, rowId] of rowIds) {
    const [loaded, row] = [`chart:${id}`, `chart:${rowId}`];
    if (position.focusKey === loaded) return { ...position, otherFocusKey: row };
    if (position.focusKey === row) return { ...position, otherFocusKey: loaded };
  }
  return position;
}

interface KeptDeps {
  readonly storage: Store | undefined;
  /** The Registry a favourite from elsewhere is looked up on; others are not asked. */
  readonly origin: () => string | undefined;
  readonly resolve: (id: string) => Promise<OfferedEntry | undefined>;
  /** Reads a release's manifest; throws when the Registry does not deliver it. */
  readonly probe: (manifestURL: string, id: string) => Promise<unknown>;
  readonly setTimeout: (run: () => void, ms: number) => unknown;
  readonly clearTimeout: (timer: unknown) => void;
  /** Where the charts played lately are kept. */
  readonly recentStore: RecentPlayStore;
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

function defaultStorage(): Store | undefined {
  try {
    if (currentLibraryOwner() === UNVERIFIED_OWNER) return undefined;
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
  /** The entries and withdrawn charts every tab stores, and what of this tab's went into them last. */
  private readonly storedEntries: SharedMap<OfferedEntry>;
  private readonly storedWithdrawn: SharedMap<WithdrawnReason>;
  private ownEntries: ReadonlyMap<string, OfferedEntry>;
  private ownWithdrawn: ReadonlyMap<string, WithdrawnReason>;
  /** The charts looked up on the Registry this session, found or not: each is asked once. */
  private readonly asked = new Set<string>();
  /** The charts looked up and not found, or not answered for, and why. */
  private readonly missed = new Map<string, 'not-found' | 'taken-down' | 'unreachable'>();
  /** The charts whose release the Registry no longer delivers, as of the last time it was asked. */
  private withdrawn = new Map<string, WithdrawnReason>();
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
      probe: async (manifestURL, id) => {
        const summary = await readRegistryReleaseSummary(manifestURL);
        if (
          !summary.charts.some((chart) => registryChartRowId(summary.issuer, summary.releaseId, chart.chartId) === id)
        )
          throw new Error('The manifest does not identify the requested chart.');
      },
      setTimeout: (run, ms) => setTimeout(run, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      recentStore: indexedDBRecentPlayStore,
      now: () => Date.now(),
      warn: (message, error) => console.warn(message, error),
      ...deps,
    };
    const { storage } = this.deps;
    this.favorites = storedFavorites.current(storage);
    this.storedEntries = new SharedMap({
      key: storageKey(KEPT_REGISTRY_CHARTS_STORAGE_KEY),
      storage: () => storage,
      parse: (text) => byRowId(parseKeptRegistryCharts(text)),
      serialize: (entries) => JSON.stringify([...entries.values()]),
    });
    this.storedWithdrawn = new SharedMap({
      key: storageKey(WITHDRAWN_REGISTRY_CHARTS_STORAGE_KEY),
      storage: () => storage,
      parse: parseWithdrawnCharts,
      serialize: (withdrawn) => JSON.stringify(Object.fromEntries(withdrawn)),
    });
    this.entries = new Map(this.storedEntries.current);
    this.withdrawn = new Map(this.storedWithdrawn.current);
    this.ownEntries = new Map(this.entries);
    this.ownWithdrawn = new Map(this.withdrawn);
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
    const recentPlays = this.recent.map((play) => this.noted.get(play.id) ?? this.rowOf(play));
    return {
      // A chart opened by its link is noted as the Registry's row of it. Until that row is listed, or when the Registry
      // gives none, the chart as loaded stands in, by its own id.
      recentChartIds: this.recent.map(({ id }, index) =>
        this.charts.rowOf(id) === undefined ? recentPlays[index]!.id : id,
      ),
      recentPlays,
      kept: this.charts.keptCharts(),
    };
  }

  private rowOf(play: RecentPlay): LibraryChart {
    let made = this.rows.get(play.id);
    if (made === undefined || made.play.title !== play.title) {
      made = { play, row: recentPlayRow(play) };
      this.rows.set(play.id, made);
    }
    const { row } = made;
    if (this.isSought(play.id)) {
      row.availability = 'looking';
      delete row.unavailableReason;
    } else {
      row.availability = 'unavailable';
      row.unavailableReason = this.missed.get(play.id) ?? 'not-loaded';
    }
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
      const previous = this.withdrawn.get(id);
      void this.deps.probe(manifestURLOf(ref), id).then(
        () => {
          // A newer failed play takes precedence over an earlier background check.
          if (this.withdrawn.get(id) !== previous) return;
          this.setWithdrawn(id, undefined);
          if (this.charts.fail(id, undefined)) this.relist();
        },
        (error: unknown) => {
          const obstacle = registryChartObstacle(error);
          if (isWithdrawn(obstacle)) this.setWithdrawn(id, obstacle);
          // Out of reach says nothing about the release: it is asked again the next time.
          else this.checked.delete(id);
        },
      );
    }, KEPT_CHART_CHECK_DELAY_MS);
  }

  /** `chart` could not be loaded to play: its row says why, when the error tells. */
  public noteLoadFailure(chart: LibraryChart, error: unknown): void {
    const obstacle = registryChartObstacle(error);
    if (obstacle === undefined || parseRegistryChartRowId(chart.id) === undefined) return;
    if (isWithdrawn(obstacle)) this.setWithdrawn(chart.id, obstacle);
    if (this.charts.fail(chart.id, obstacle)) this.relist();
  }

  /**
   * Tries `chart`, which was out of reach, again. Returns whether it can be started now: a listed chart is read again as
   * it starts, while one only Recent still names is first looked up, and its row says so.
   */
  public retry(chart: LibraryChart): boolean {
    const { id } = chart;
    if (this.charts.rowOf(id) === chart) {
      if (this.charts.fail(id, undefined)) this.relist();
      return true;
    }
    this.missed.delete(id);
    this.asked.delete(id);
    this.lookUp(id);
    this.relist();
    return false;
  }

  private setWithdrawn(id: string, reason: WithdrawnReason | undefined): void {
    if (this.withdrawn.get(id) === reason) return;
    if (reason === undefined) this.withdrawn.delete(id);
    else this.withdrawn.set(id, reason);
    this.storeWithdrawn();
    if (this.charts.withdraw(this.withdrawn)) this.relist();
  }

  private storeWithdrawn(): void {
    const mine = new Map([...this.withdrawn].filter(([id]) => this.entries.has(id)));
    const before = this.ownWithdrawn;
    this.ownWithdrawn = mine;
    this.storedWithdrawn.change((stored) => makeEdits(stored, before, mine));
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
    this.noteRecentCharts([{ chart, id }]);
  }

  /** Notes `charts` as opened together now ({@link noteRecent}), listed in their order on later visits too. */
  public noteRecentCharts(charts: readonly { readonly chart: LibraryChart; readonly id: string }[]): void {
    const now = this.deps.now();
    // The last one goes in first, and each is a millisecond older than the one before it, which keeps their order.
    for (const [index, { chart, id }] of [...charts.entries()].reverse()) {
      const play = recentPlayOf(id, chart, now - index);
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
    }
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
    // A chart favourited in another tab was kept there.
    let stored: ReadonlyMap<string, OfferedEntry> | undefined;
    for (const id of this.wanted()) {
      const entry = this.charts.entryOf(id) ?? this.entries.get(id) ?? (stored ??= this.storedEntries.current).get(id);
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
    const before = this.ownEntries;
    const mine = new Map(this.entries);
    this.ownEntries = mine;
    this.storedEntries.change((stored) => makeEdits(stored, before, mine));
    if (this.charts.keep([...this.entries.values()])) this.relist();
  }

  /** Looks the chart `id` up on the page's Registry, once, after the library has been read ({@link start}). */
  private lookUp(id: string): void {
    if (!this.started || this.asked.has(id) || !this.canLookUp(id)) return;
    this.asked.add(id);
    void this.deps
      .resolve(id)
      .then((entry) => {
        if (entry === undefined) return this.miss(id, 'not-found');
        if (!this.wanted().includes(id) || this.entries.has(id)) return;
        this.entries.set(id, entry);
        this.listKept();
      })
      .catch((error: unknown) => {
        this.deps.warn(`Registry chart ${id}: could not look it up`, error);
        const obstacle = registryChartObstacle(error);
        this.miss(id, isWithdrawn(obstacle) ? obstacle : 'unreachable');
      });
  }

  /** The Registry does not give the chart `id`: its row in Recent says why. */
  private miss(id: string, reason: 'not-found' | 'taken-down' | 'unreachable'): void {
    this.missed.set(id, reason);
    if (this.recent.some((play) => play.id === id)) this.relist();
  }
}
