import { checkExternalURL } from './external-url.ts';
import type { ChartPlayVariant } from '@be-music/chart-model';
import { logger } from '@be-music/player-browser';
import { libraryChartFingerprint, seedPlaceholderChartFingerprint } from './library-chart-fingerprint.ts';
import { createEmptyJSON } from '@be-music/chart-source';
import {
  BrowserChartCollectionStore,
  DeferredDroppedFile,
  type BrowserAssetEntry,
  resolveChartSource,
  seedChartFileHashes,
  type BrowserAssetSource,
  type BrowserChartCollection,
} from '@be-music/player-browser/collection';
import {
  resolveLibraryChartPlayVariant,
  seedLibraryChartPlayVariant,
  type LibraryChart,
} from '@be-music/player-scene-model';
import type { BlobDescriptor, CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { FetchStatusError } from './bemuse-fetch.ts';
import type { OfferedEntry, RegistryOffer } from './registry-offer.ts';
import {
  PLAYER_RELEASE_CAPABILITIES,
  readRegistryReleaseFiles,
  registryReleaseFolder,
  verifyReleaseFileBytes,
} from './registry-releases.ts';

const registryLog = logger('registry');

/** Why a listed chart cannot be played: its row's `unavailableReason`, or this player does not support it. */
export type RegistryChartObstacle = NonNullable<LibraryChart['unavailableReason']> | 'unsupported';

interface LoadedCatalogChart {
  chart: LibraryChart;
  source: BrowserAssetSource;
}

interface CatalogChartLoad {
  row: LibraryChart;
  /** The entry the row was listed from, narrowed to the row's chart ({@link RegistryCatalogCharts.entryOf}). */
  entry: OfferedEntry;
  /** The manifest the row was listed from: a new one lists the chart afresh under the same id. */
  manifestDigest: string;
  source?: BrowserAssetSource;
  previewSource?: BrowserAssetSource;
  pending?: { readonly loaded: Promise<LoadedCatalogChart>; readonly controller: AbortController } | undefined;
  alternateURL?: string | undefined;
}

function isIssuerURL(issuer: string, url: string): boolean {
  try {
    const target = new URL(url);
    return (
      target.protocol === 'https:' && !target.username && !target.password && target.origin === new URL(issuer).origin
    );
  } catch {
    return false;
  }
}

function catalogStatsOf(summary: CatalogChart): NonNullable<LibraryChart['catalogStats']> {
  return { noteCount: summary.noteCount?.value, durationMs: summary.durationMs, bpm: summary.bpm };
}

/** The listed charts and the sources opened by activating them. Unlisted rows and their sources leave the collection. */
export class RegistryCatalogCharts {
  private offline = false;
  private listed = new Map<string, CatalogChartLoad>();
  private readonly pending = new WeakMap<LibraryChart, CatalogChartLoad>();
  private subscribed: readonly OfferedEntry[] = [];
  private offered: RegistryOffer = { packages: new Map(), newest: [] };
  /** The rows only the Registry's offer lists: they are tried, never part of the library ({@link charts}). */
  private offeredOnly = new Set<string>();
  private offerOrder: { packages: Map<string, string[]>; newest: string[] } = { packages: new Map(), newest: [] };
  /** The entries of the charts the player keeps outside the library: favourited or played lately. */
  private kept: readonly OfferedEntry[] = [];
  private keptOrder: string[] = [];
  /** The entries of the Registry charts difficulty tables list, to try (`TableCharts`). */
  private tableEntries: readonly OfferedEntry[] = [];
  /** The entries the select screen's Registry search found (`RegistrySearch`), and their rows' order. */
  private searchEntries: readonly OfferedEntry[] = [];
  private searchOrder: string[] = [];
  /** The entries of the Registry charts the Scoreboard's lists name, to try (`RivalCharts`). */
  private scoreboardEntries: readonly OfferedEntry[] = [];

  /** The rows the library lists: the subscribed catalogs', not those only offered. */
  public get charts(): LibraryChart[] {
    return [...this.listed.values()].flatMap(({ row }) => (this.offeredOnly.has(row.id) ? [] : [row]));
  }

  /**
   * The rows of the Registry's offer, those of each Package by its ID, in their order: a chart the library lists too is the library's row. They are
   * listed apart from the library (`LibraryCategorySources.explore`).
   */
  public offeredCharts(): { packages: Map<string, LibraryChart[]>; newest: LibraryChart[] } {
    const rows = (ids: readonly string[]) => ids.flatMap((id) => this.listed.get(id)?.row ?? []);
    const { packages, newest } = this.offerOrder;
    return { packages: new Map([...packages].map(([id, order]) => [id, rows(order)])), newest: rows(newest) };
  }

  /** The rows of the charts the player keeps ({@link keep}): a chart the library lists too is the library's row. */
  public keptCharts(): LibraryChart[] {
    return this.keptOrder.flatMap((id) => this.listed.get(id)?.row ?? []);
  }

  /** The listed row `id`, or `undefined` when nothing lists it now. */
  public rowOf(id: string): LibraryChart | undefined {
    return this.listed.get(id)?.row;
  }

  /** The entry the row `id` is listed from, narrowed to its chart, or `undefined` when no catalog lists it now. */
  public entryOf(id: string): OfferedEntry | undefined {
    return this.listed.get(id)?.entry;
  }

  private withdrawn: ReadonlyMap<string, RegistryChartObstacle> = new Map();
  /** Why the charts that could not be loaded this session were not ({@link fail}). */
  private readonly failed = new Map<string, RegistryChartObstacle>();
  private readonly read: typeof readRegistryReleaseFiles;

  public constructor(read = readRegistryReleaseFiles) {
    this.read = read;
  }

  /** Lists the subscribed catalogs' entries. Returns whether a row was added, removed or updated. */
  public replace(entries: readonly OfferedEntry[]): boolean {
    this.subscribed = entries;
    return this.relist();
  }

  /**
   * Lists the charts the player keeps outside the library, each by its own entry, after the catalogs and the offer,
   * whose newer entries win. Returns whether a row was added, removed or updated.
   */
  public keep(entries: readonly OfferedEntry[]): boolean {
    this.kept = entries;
    return this.relist();
  }

  /**
   * Lists the Registry charts difficulty tables show, each by its own entry, after the others, whose entries win.
   * Returns whether a row was added, removed or updated.
   */
  public listTableCharts(entries: readonly OfferedEntry[]): boolean {
    this.tableEntries = entries;
    return this.relist();
  }

  /**
   * Lists the Registry charts the Scoreboard's lists name, each by its own entry, after the others, whose entries win.
   * Returns whether a row was added, removed or updated.
   */
  public listScoreboardCharts(entries: readonly OfferedEntry[]): boolean {
    this.scoreboardEntries = entries;
    return this.relist();
  }

  /**
   * Lists the charts the select screen's Registry search found, each by its own entry, after the others, whose entries
   * win, and returns their rows in the search's order: a chart the library lists is the library's row.
   */
  public listSearchCharts(entries: readonly OfferedEntry[]): LibraryChart[] {
    this.searchEntries = entries;
    this.relist();
    return this.searchOrder.flatMap((id) => this.listed.get(id)?.row ?? []);
  }

  /** Lists the Registry's offer beside the library. Returns whether a row was added, removed or updated. */
  public offer(offer: RegistryOffer): boolean {
    this.offered = offer;
    return this.relist();
  }

  /**
   * Notes the charts whose release the Registry no longer delivers, and why: each affected row says
   * `unavailable` even if a subscription still lists it. Returns whether a row changed.
   */
  public withdraw(charts: ReadonlyMap<string, RegistryChartObstacle>): boolean {
    this.withdrawn = charts;
    return this.relist();
  }

  /**
   * Notes why the chart `id` could not be loaded, in the library or not, until it loads, its release is updated, or it
   * is cleared with `undefined`. Returns whether a row changed.
   */
  public fail(id: string, obstacle: RegistryChartObstacle | undefined): boolean {
    if (obstacle === undefined) this.failed.delete(id);
    else this.failed.set(id, obstacle);
    return this.relist();
  }

  public setOffline(offline: boolean): boolean {
    if (this.offline === offline) return false;
    this.offline = offline;
    return this.relist();
  }

  /** What keeps the listed chart `id` from being played, or `undefined` when nothing known does. */
  private obstacleOf(id: string, entry: OfferedEntry): RegistryChartObstacle | undefined {
    const required = entry.entry.charts?.[0]?.requiredCapabilities ?? [];
    if (required.some((capability) => !PLAYER_RELEASE_CAPABILITIES.has(capability))) return 'unsupported';
    const reason = this.withdrawn.get(id) ?? this.failed.get(id);
    if (reason && reason !== 'unreachable') return reason;
    return this.offline ? 'offline' : reason;
  }

  private relist(): boolean {
    const listed = new Map<string, CatalogChartLoad>();
    const order = {
      packages: new Map([...this.offered.packages.keys()].map((id) => [id, [] as string[]])),
      newest: [] as string[],
      kept: [] as string[],
      tables: [] as string[],
      search: [] as string[],
      scoreboard: [] as string[],
    };
    const sections: { entries: readonly OfferedEntry[]; order?: string[] }[] = [
      { entries: this.subscribed },
      ...[...this.offered.packages].map(([id, entries]) => ({ entries, order: order.packages.get(id)! })),
      { entries: this.offered.newest, order: order.newest },
      { entries: this.offered.starter ?? [], order: [] },
      { entries: this.kept, order: order.kept },
      { entries: this.tableEntries, order: order.tables },
      { entries: this.searchEntries, order: order.search },
      { entries: this.scoreboardEntries, order: order.scoreboard },
    ];
    const subscribedIds = new Set<string>();
    let changed = false;
    for (const section of sections) {
      const seen = new Set<string>();
      for (const { issuer, entry } of section.entries) {
        for (const summary of entry.charts ?? []) {
          const id = registryChartRowId(issuer, entry.releaseId, summary.chartId);
          if (section.order === undefined) subscribedIds.add(id);
          else if (!seen.has(id)) {
            seen.add(id);
            section.order.push(id);
          }
        }
      }
    }
    for (const section of sections)
      for (const { issuer, entry } of section.entries) {
        for (const summary of entry.charts ?? []) {
          const id = registryChartRowId(issuer, entry.releaseId, summary.chartId);
          const primary = listed.get(id);
          if (primary) {
            const selected = primary.entry.entry;
            const chart = selected.charts![0]!;
            // Only a second current library membership can supply a fallback. Never use a search or history URL.
            if (
              !primary.alternateURL &&
              section.entries === this.subscribed &&
              entry.manifestURL !== selected.manifestURL &&
              entry.manifestDigest === selected.manifestDigest &&
              entry.trackId === selected.trackId &&
              entry.distributionId === selected.distributionId &&
              chart.sourcePath === summary.sourcePath &&
              chart.sha256 === summary.sha256 &&
              chart.md5 === summary.md5 &&
              chart.chartFingerprint === summary.chartFingerprint &&
              isIssuerURL(issuer, selected.manifestURL) &&
              isIssuerURL(issuer, entry.manifestURL)
            ) {
              primary.alternateURL = entry.manifestURL;
            }
            continue;
          }
          const found = this.listed.get(id);
          if (found !== undefined && found.manifestDigest === entry.manifestDigest) {
            // A chart that was read shows its own facts ({@link takeLoadedChart}), not the catalog's.
            const unread = found.source === undefined;
            const previous = found.row.catalogStats;
            const stats = catalogStatsOf(summary);
            if (
              unread &&
              (previous?.noteCount !== stats.noteCount ||
                previous?.durationMs !== stats.durationMs ||
                previous?.bpm?.initial !== stats.bpm?.initial ||
                previous?.bpm?.min !== stats.bpm?.min ||
                previous?.bpm?.max !== stats.bpm?.max)
            ) {
              found.row.catalogStats = stats;
              found.row.bpm = stats.bpm?.initial;
              found.row.totalNotes = stats.noteCount ?? 0;
              changed = true;
            }
            found.alternateURL = undefined;
            if (found.entry.entry.manifestURL !== entry.manifestURL && this.failed.get(id) === 'unreachable')
              this.failed.delete(id);
            found.entry = narrowedEntry(issuer, entry, summary);
            listed.set(id, found);
            continue;
          }
          // A new release of the chart may load where the one before did not.
          if (found !== undefined) this.failed.delete(id);
          const row = this.toRow(id, entry, summary);
          const load = {
            row,
            entry: narrowedEntry(issuer, entry, summary),
            manifestDigest: entry.manifestDigest,
            previewSource: this.previewSource(row, summary),
          };
          listed.set(id, load);
          changed = true;
          this.pending.set(row, load);
        }
      }
    changed ||= this.listed.size !== listed.size;
    this.listed = listed;
    const offeredOnly = new Set([...listed.keys()].filter((id) => !subscribedIds.has(id)));
    // A chart outside the library is tried: its row says so, and stops saying so once the library lists it.
    for (const [id, { row, entry }] of listed) {
      const outside = offeredOnly.has(id);
      const obstacle = this.obstacleOf(id, entry);
      changed = markAvailability(row, obstacle ?? (outside ? 'trial' : 'online')) || changed;
    }
    // A row that moves between the library and the offer lists in other folders.
    changed ||=
      offeredOnly.size !== this.offeredOnly.size ||
      [...offeredOnly].some((id) => !this.offeredOnly.has(id)) ||
      [...order.packages].join() !== [...this.offerOrder.packages].join() ||
      order.newest.join() !== this.offerOrder.newest.join();
    changed ||= order.kept.join() !== this.keptOrder.join();
    this.offeredOnly = offeredOnly;
    this.offerOrder = { packages: order.packages, newest: order.newest };
    this.keptOrder = order.kept;
    this.searchOrder = order.search;
    return changed;
  }

  public needsLoading(chart: LibraryChart): boolean {
    const entry = this.pending.get(chart);
    return entry !== undefined && (entry.source === undefined || this.listed.get(chart.id) !== entry);
  }

  /**
   * Reads the listed `chart`, once for every call waiting for it. `signal` gives it up for all of them, which then fail
   * with its reason and leave the row as it was listed.
   */
  public async load(chart: LibraryChart, signal?: AbortSignal): Promise<void> {
    const entry = this.pending.get(chart);
    if (entry === undefined) return;
    if (this.listed.get(chart.id) !== entry) throw new Error('The chart is no longer listed.');
    signal?.throwIfAborted();
    if (this.blocked(entry)) throw new Error('The chart is unavailable.');
    if (entry.source !== undefined) return;
    if (entry.pending === undefined) {
      const controller = new AbortController();
      entry.pending = { loaded: this.openListed(entry, controller.signal), controller };
    }
    const pending = entry.pending;
    const finish = () => {
      if (entry.pending === pending) entry.pending = undefined;
    };
    const abort = () => {
      // Started again at once, the chart is read anew.
      finish();
      pending.controller.abort(signal?.reason);
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const { chart: loaded, source } = await pending.loaded;
      pending.controller.signal.throwIfAborted();
      if (this.listed.get(chart.id) !== entry) throw new Error('The chart is no longer listed.');
      if (this.blocked(entry)) throw new Error('The chart is unavailable.');
      const { issuer, entry: listed } = entry.entry;
      const differences = takeLoadedChart(chart, loaded, listed.charts![0]!);
      if (differences.length > 0) {
        registryLog.warn(
          `${issuer} lists ${listed.releaseId}/${chart.fileLabel} unlike its chart file: ${differences
            .map(({ field, catalog, chart: read }) => `${field} ${catalog}, read ${read}`)
            .join('; ')}`,
        );
      }
      entry.source = source;
      if (this.failed.has(chart.id)) this.fail(chart.id, undefined);
    } catch (error) {
      pending.controller.signal.throwIfAborted();
      throw error;
    } finally {
      signal?.removeEventListener('abort', abort);
      finish();
    }
  }

  // The suffix in a folder label is for display. Only a manifest can bind a full download to a catalog row.
  private readonly downloaded = new WeakMap<Pick<LibraryChart, 'chartPath'>, string>();

  public bindDownloads(
    charts: readonly LibraryChart[],
    sources: readonly string[],
    rows?: ReadonlyMap<string, string | undefined>,
  ): void {
    if (!rows?.size) return;
    const own = new Set(sources);
    for (const chart of charts) {
      if (!own.has(chart.sourceId)) continue;
      const id = rows.get(chart.chartPath);
      if (id) this.downloaded.set(chart, id);
    }
  }

  public listedRowOf(chart: Pick<LibraryChart, 'chartPath'>, id?: string): LibraryChart | undefined {
    const key = id ?? this.downloaded.get(chart);
    if (!key || this.offeredOnly.has(key)) return undefined;
    const load = this.listed.get(key);
    const summary = load?.entry.entry.charts?.[0];
    if (
      !load ||
      !summary ||
      registryChartPathKeyOf(chart.chartPath) !== registryChartPathKey(load.entry.entry.releaseId, summary.sourcePath)
    )
      return undefined;
    return load.row;
  }

  /**
   * `collection` with the listed rows in place of its earlier ones. A chart a release loaded in full delivers, and a
   * catalog also lists, is left out: the same chart is listed once, by its catalog row's id (docs: §3 of the select
   * list spec), which reads it when it is played.
   */
  public withCollection(collection: BrowserChartCollection): BrowserChartCollection {
    // Only the library's rows stand for a chart loaded in full: one only offered leaves it listed as it is.
    return {
      ...collection,
      charts: [
        ...collection.charts.filter((chart) => !chart.id.startsWith('registry:') && !this.listedRowOf(chart)),
        ...this.charts,
      ],
      sources: [
        ...collection.sources.filter(({ id }) => !id.startsWith('registry:')),
        ...[...this.listed.values()].flatMap(({ source, previewSource }) => {
          const selected = source ?? previewSource;
          return selected === undefined ? [] : [selected];
        }),
      ],
    };
  }

  private toRow(id: string, entry: CatalogEntry, summary: CatalogChart): LibraryChart {
    const folder = registryReleaseFolder({ releaseId: entry.releaseId, track: entry });
    const chartPath = `${folder}/${summary.sourcePath}`;
    const chart = createEmptyJSON(summary.format === 'bmson' ? 'bmson' : 'bms');
    Object.assign(chart.metadata, {
      title: summary.title,
      subtitle: summary.subtitle,
      artist: summary.artist ?? entry.artist,
      difficulty: summary.difficulty,
      playLevel: summary.level,
      bpm: summary.bpm?.initial ?? chart.metadata.bpm,
    });
    const row: LibraryChart = {
      id,
      trackId: entry.trackId,
      sourceId: id,
      sourceLabel: folder,
      sourceKind: 'files',
      chartPath,
      directoryLabel: folder,
      fileLabel: summary.sourcePath.split('/').at(-1)!,
      title: summary.title,
      subtitle: summary.subtitle,
      artist: summary.artist ?? entry.artist,
      playLevel: summary.level,
      bpm: summary.bpm?.initial,
      totalNotes: summary.noteCount?.value ?? 0,
      catalogStats: catalogStatsOf(summary),
      chart,
    };
    const variant = summary.mode.startsWith('9-') ? '9' : summary.mode;
    if (variant.startsWith('generic-')) chart.bmson.info = { modeHint: `${variant}keys` };
    else seedLibraryChartPlayVariant(row, variant as ChartPlayVariant);
    seedChartFileHashes(chart, { sha256: summary.sha256, md5: summary.md5 });
    // The placeholder stands for the chart the catalog names until the chart is read (`load`).
    seedPlaceholderChartFingerprint(chart, summary.chartFingerprint);
    return row;
  }

  private previewSource(row: LibraryChart, summary: CatalogChart): BrowserAssetSource | undefined {
    const { preview, banner } = summary.presentation ?? {};
    const files = new Map<string, BrowserAssetEntry>();
    const append = (name: string, blob: BlobDescriptor) => {
      const path = row.chartPath.slice(0, row.chartPath.lastIndexOf('/') + 1) + name;
      const file = new CatalogMediaFile(path, blob);
      files.set(path, file);
    };
    if (preview !== undefined) {
      const name = `registry-preview.${preview.mediaType === 'audio/mpeg' ? 'mp3' : 'ogg'}`;
      row.chart.bms.preview = name;
      append(name, preview);
    }
    if (banner !== undefined) {
      const name = `registry-banner.${banner.mediaType === 'image/jpeg' ? 'jpg' : 'png'}`;
      row.chart.metadata.banner = name;
      append(name, banner);
    }
    return files.size === 0 ? undefined : { id: row.sourceId, label: row.sourceLabel, kind: 'files', files };
  }

  private blocked(listed: CatalogChartLoad): boolean {
    const obstacle = this.obstacleOf(listed.row.id, listed.entry);
    return obstacle !== undefined && obstacle !== 'unreachable';
  }

  private async openListed(listed: CatalogChartLoad, signal: AbortSignal): Promise<LoadedCatalogChart> {
    const { issuer, entry } = listed.entry;
    const summary = entry.charts![0]!;
    const { row, alternateURL } = listed;
    try {
      return await this.open(row, summary, issuer, entry, signal);
    } catch (error) {
      signal.throwIfAborted();
      // Never retry a denial, removal, malformed release or integrity failure via another route.
      if (
        !(error instanceof FetchStatusError) ||
        ![502, 503, 504].includes(error.status) ||
        !alternateURL ||
        this.listed.get(row.id) !== listed ||
        listed.alternateURL !== alternateURL ||
        listed.entry.entry.manifestURL !== entry.manifestURL ||
        this.blocked(listed)
      )
        throw error;
      return this.open(row, summary, issuer, { ...entry, manifestURL: alternateURL }, signal);
    }
  }

  private async open(
    row: LibraryChart,
    summary: CatalogChart,
    issuer: string,
    entry: CatalogEntry,
    signal: AbortSignal,
  ): Promise<LoadedCatalogChart> {
    const release = await this.read(entry.manifestURL, {
      signal,
      chartIds: [summary.chartId],
      expectedRelease: { issuer, releaseId: entry.releaseId, manifestDigest: entry.manifestDigest },
    });
    const chart = release.manifest.charts.find(({ chartId }) => chartId === summary.chartId);
    if (
      chart === undefined ||
      chart.sha256 !== summary.sha256 ||
      chart.sourcePath !== summary.sourcePath ||
      chart.md5 !== summary.md5 ||
      chart.chartFingerprint !== summary.chartFingerprint
    ) {
      throw new Error('The chart does not match the catalog summary.');
    }
    const collection = await new BrowserChartCollectionStore().loadFromFiles(release.files);
    const parsed = collection.charts[0];
    const source = parsed === undefined ? undefined : resolveChartSource(collection, parsed);
    if (parsed === undefined || source === undefined) throw new Error('Could not open the selected Registry chart.');
    const fingerprint = libraryChartFingerprint(parsed);
    if (fingerprint !== chart.chartFingerprint) {
      console.warn(
        `Registry chart ${summary.chartId} reads as ${fingerprint}, the manifest says ${chart.chartFingerprint}`,
      );
    }
    seedChartFileHashes(parsed.chart, { sha256: chart.sha256, md5: chart.md5 });
    return { chart: parsed, source: { ...source, id: row.sourceId } };
  }
}

/** One value a catalog lists a chart with that its chart file does not have. */
export interface CatalogDifference {
  field: 'title' | 'playLevel' | 'bpm' | 'noteCount' | 'mode';
  catalog: string;
  chart: string;
}

/**
 * Puts the chart `loaded` from its file in `row`, with what the file says of it in place of what the catalog's
 * `summary` did: its title, artist, genre, level, BPM, notes and length, and its key mode, which comes with the chart. A
 * text the file leaves out stays the catalog's. Returns where the two differ, among the values the catalog gives.
 */
export function takeLoadedChart(row: LibraryChart, loaded: LibraryChart, summary: CatalogChart): CatalogDifference[] {
  const metadata = loaded.chart.metadata;
  const level = loaded.playLevel === undefined || loaded.playLevel === '' ? undefined : loaded.playLevel;
  const listedMode = resolveLibraryChartPlayVariant(row);
  row.chart = loaded.chart;
  row.chartPath = loaded.chartPath;
  row.totalNotes = loaded.totalNotes;
  row.bpm = loaded.bpm;
  // The select screens work the notes, length and BPM range out of the chart once the catalog's are gone.
  delete row.catalogStats;
  if (metadata.title) row.title = loaded.title;
  if (metadata.subtitle) row.subtitle = loaded.subtitle;
  if (metadata.artist) row.artist = loaded.artist;
  if (metadata.genre) row.genre = loaded.genre;
  if (level !== undefined) row.playLevel = level;
  const pairs: [CatalogDifference['field'], string | number | undefined, string | number | undefined][] = [
    ['title', summary.title, metadata.title ? loaded.title : undefined],
    ['playLevel', summary.level, level],
    ['bpm', summary.bpm?.initial, loaded.bpm],
    ['noteCount', summary.noteCount?.value, loaded.totalNotes],
    ['mode', listedMode, resolveLibraryChartPlayVariant(row)],
  ];
  return pairs.flatMap(([field, catalog, chart]) =>
    catalog === undefined || chart === undefined || String(catalog) === String(chart)
      ? []
      : [{ field, catalog: String(catalog), chart: String(chart) }],
  );
}

/** Marks `row` with how it is played, or why it is not. Returns whether that changed. */
function markAvailability(row: LibraryChart, state: 'online' | 'trial' | RegistryChartObstacle): boolean {
  const plain = state === 'online' || state === 'trial' || state === 'unsupported';
  const availability = plain ? state : 'unavailable';
  const reason = plain ? undefined : state;
  if (row.availability === availability && row.unavailableReason === reason) return false;
  row.availability = availability;
  if (reason === undefined) delete row.unavailableReason;
  else row.unavailableReason = reason;
  return true;
}

/**
 * The id of a catalog chart's row: the issuer, the release and the chart, without the manifest's digest, so a row keeps
 * its id (its favourites, its place on the select screen) when its release's metadata is updated.
 */
export function registryChartRowId(issuer: string, releaseId: string, chartId: string): string {
  return `registry:${issuer}:${releaseId}:${chartId}`;
}

/** The id of the row an entry narrowed to one chart is listed as. */
export const narrowedEntryRowId = ({ issuer, entry }: OfferedEntry): string =>
  registryChartRowId(issuer, entry.releaseId, entry.charts?.[0]?.chartId ?? '');

/** `entry` narrowed to the chart `summary`: what keeps that one chart listed ({@link RegistryCatalogCharts.keep}). */
function narrowedEntry(issuer: string, entry: CatalogEntry, summary: CatalogChart): OfferedEntry {
  const { trackId, distributionId, releaseId, manifestURL, manifestDigest, title, artist, publisher } = entry;
  return {
    issuer,
    entry: {
      trackId,
      distributionId,
      releaseId,
      manifestURL,
      manifestDigest,
      title,
      artist,
      publisher,
      charts: [summary],
    },
  };
}

/**
 * The issuer, release and chart of a catalog chart's row id ({@link registryChartRowId}), or `undefined` for another
 * row's id.
 */
export function parseRegistryChartRowId(
  id: string,
): { issuer: string; releaseId: string; chartId: string } | undefined {
  const match = /^registry:(.+):([0-9a-f-]{36}):([0-9a-f-]{36})$/u.exec(id);
  return match === null ? undefined : { issuer: match[1]!, releaseId: match[2]!, chartId: match[3]! };
}

/** A Registry chart by its release (the last 8 characters of its ID, as its library folder ends) and its path in it. */
function registryChartPathKey(releaseId: string, sourcePath: string): string {
  return `${releaseId.slice(-8)}/${sourcePath}`;
}

/**
 * {@link registryChartPathKey} of a chart a release loaded in full puts at `chartPath` (`registryReleaseFolder`
 * followed by its source path), or `undefined` for a chart outside the Registry's release folders.
 */
export function registryChartPathKeyOf(chartPath: string): string | undefined {
  const match = /^Be-Music Registry\/[^/]* \[([0-9A-Za-z-]{8})\]\/(.+)$/u.exec(chartPath);
  return match === null ? undefined : `${match[1]}/${match[2]}`;
}

class CatalogMediaFile extends DeferredDroppedFile {
  private readonly blob: BlobDescriptor;

  constructor(path: string, blob: BlobDescriptor) {
    super({ name: path.split('/').at(-1)!, file: () => undefined }, path, blob.size);
    this.blob = blob;
  }

  override async getFile(): Promise<File> {
    const { url, size, sha256, mediaType } = this.blob;
    if (!checkExternalURL(url).ok) throw new Error('Invalid catalog media URL.');
    const response = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error(`Could not read the Registry media file (HTTP ${response.status}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    await verifyReleaseFileBytes({ path: this.webkitRelativePath, role: 'asset', url, size, sha256, mediaType }, bytes);
    return new File([bytes], this.name, { type: mediaType });
  }
}

export function registryDownloadRows(
  releases: readonly {
    folder: string;
    manifest: { issuer: string; releaseId: string; charts: readonly { chartId?: string; sourcePath: string }[] };
  }[],
): Map<string, string | undefined> {
  const rows = new Map<string, string | undefined>();
  for (const { folder, manifest } of releases)
    for (const chart of manifest.charts) {
      if (!chart.chartId) continue;
      const path = folder + '/' + chart.sourcePath;
      const id = registryChartRowId(manifest.issuer, manifest.releaseId, chart.chartId);
      rows.set(path, rows.has(path) && rows.get(path) !== id ? undefined : id);
    }
  return rows;
}
