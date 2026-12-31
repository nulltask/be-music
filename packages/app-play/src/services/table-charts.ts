import { createEmptyJSON } from '@be-music/chart-source';
import type { CourseChartLookup, TableFetchText } from '@be-music/player-engine/course';
import type { ChartPlayVariant } from '@be-music/chart-model';
import {
  isPlayableListing,
  seedLibraryChartPlayVariant,
  type LibraryCategoryLabels,
  type LibraryChart,
  type LibraryFolder,
  type LibraryFolderCount,
} from '@be-music/player-scene-model';
import { parseTableSongs, tableSongIndexOf, type TableSong, type TableSongIndex } from '../course-table-songs.ts';
import { narrowedEntryRowId, registryChartRowId } from './registry-catalog-charts.ts';
import { releaseLoadFailure } from './release-load-failure.ts';
import { resolveRegistryChart } from './registry-kept-charts.ts';
import type { OfferedEntry } from './registry-offer.ts';
import { TableChartPicks } from './table-chart-picks.ts';

/*
 * The charts a difficulty table lists, on the built-in select screen (the select list spec, §4.4 and §6.5). A table's
 * folder lists a folder for each of its levels, then its courses. A level lists each chart the table names: the
 * library's, found by its file's SHA-256, else its MD5; else the Be-Music Registry is asked for it once one of the
 * level's charts is focused. One release that delivers it lists the Registry's chart, to try; several make the player
 * pick one; none leaves a row that cannot be played and names the table's pages for it. The table's song list is read
 * when its folder is opened, or when one of its courses needs it. The LR2 and beatoraja screens list the courses only.
 */

type Fetch = typeof fetch;

/** A difficulty table imported by its URL, as its folder is labelled and its song list found. */
export interface TableInfo {
  label: string;
  dataURL?: string;
  symbol?: string;
  levelOrder?: readonly string[];
  /** The key count of the table's charts, when the table names one: its charts not yet read are listed under it. */
  keyMode?: number;
}

/** What the Registry was found to deliver for a table's chart, by the chart's key ({@link tableSongKey}). */
type Lookup = { state: 'looking' } | { state: 'none' } | { state: 'found'; entries: readonly OfferedEntry[] };

/**
 * How many of a table's `charts` there are and how many can be played: the library's, and those the Registry delivers,
 * one still to pick included. `partial` while the Registry has not been asked for every one.
 */
export function countTableCharts(charts: readonly Pick<LibraryChart, 'availability'>[]): LibraryFolderCount {
  const playable = charts.filter(isPlayableListing).length;
  const partial = charts.some((chart) => chart.availability === 'looking');
  return { total: charts.length, playable, ...(partial ? { partial } : {}) };
}

/** The prefix of the id of a table's chart the library does not hold. */
export const TABLE_CHART_ID_PREFIX = 'table:';

/** The prefix of the `moreId` of a table's folder whose song list is not read yet. */
export const TABLE_SONGS_MORE_PREFIX = 'table-songs:';

/** How many charts are asked for at a time. */
const CONCURRENCY = 4;

/** How long after the Registry did not answer for a chart it is asked again, when the chart's level is focused. */
export const TABLE_LOOKUP_RETRY_MS = 30_000;

/** How many of the releases that deliver a chart are offered to pick from. */
const MAX_CANDIDATES = 5;

/** The key a table's chart is known by: its SHA-256, else its MD5. */
export function tableSongKey(song: Pick<TableSong, 'md5' | 'sha256'>): string {
  return song.sha256 ?? song.md5 ?? '';
}

/**
 * A table's songs grouped by level: the levels `levelOrder` names in its order, then the others in the order the song
 * list first names them.
 */
export function tableLevels(
  songs: readonly TableSong[],
  levelOrder: readonly string[] = [],
): { level: string; songs: TableSong[] }[] {
  const byLevel = new Map<string, TableSong[]>();
  for (const level of levelOrder) byLevel.set(level, []);
  for (const song of songs) {
    const listed = byLevel.get(song.level);
    if (listed === undefined) byLevel.set(song.level, [song]);
    else listed.push(song);
  }
  return [...byLevel].filter(([, listed]) => listed.length > 0).map(([level, listed]) => ({ level, songs: listed }));
}

/**
 * The releases that deliver a table's chart, each narrowed to the chart, newest first: `GET /v0/charts/resolve` by the
 * chart's SHA-256, else its MD5, then each Distribution's newest release that delivers it, as its track's catalog lists
 * it now. Empty when none does.
 */
export async function findTableChartEntries(
  song: Pick<TableSong, 'md5' | 'sha256'>,
  origin: string,
  options: { fetch?: Fetch; resolve?: (id: string) => Promise<OfferedEntry | undefined> } = {},
): Promise<OfferedEntry[]> {
  const doFetch = options.fetch ?? fetch;
  const resolve = options.resolve ?? ((id: string) => resolveRegistryChart(id, { fetch: doFetch }));
  for (const [key, value] of [
    ['sha256', song.sha256],
    ['md5', song.md5],
  ] as const) {
    if (value === undefined) continue;
    const url = new URL('/v0/charts/resolve', origin);
    url.searchParams.set(key, value);
    const response = await doFetch(url.href, { credentials: 'omit' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as {
      items?: { chartId?: unknown; release?: { id?: unknown; distributionId?: unknown } }[];
    };
    const newest = new Map<string, string>();
    for (const item of body.items ?? []) {
      const { chartId, release } = item;
      if (typeof chartId !== 'string' || typeof release?.id !== 'string') continue;
      const distribution = typeof release.distributionId === 'string' ? release.distributionId : release.id;
      if (!newest.has(distribution)) newest.set(distribution, registryChartRowId(origin, release.id, chartId));
    }
    if (newest.size === 0) continue;
    const found = await Promise.all(
      [...newest.values()].slice(0, MAX_CANDIDATES).map((id) => resolve(id).catch(undefinedWhenGone)),
    );
    return found.filter((candidate): candidate is OfferedEntry => {
      if (!candidate || candidate.issuer !== origin) return false;
      const chart = candidate.entry.charts?.[0];
      if (!chart || chart[key] !== value) return false;
      // An MD5 fallback may recover a missing index entry, never a different SHA-256.
      if (song.sha256 && chart.sha256 !== song.sha256) return false;
      return (
        newest.get(candidate.entry.distributionId) === narrowedEntryRowId(candidate) ||
        (!newest.has(candidate.entry.distributionId) &&
          newest.get(candidate.entry.releaseId) === narrowedEntryRowId(candidate))
      );
    });
  }
  return [];
}

/** A release that is gone by the time it is read delivers nothing; any other failure leaves the question open. */
function undefinedWhenGone(error: unknown): undefined {
  const { kind } = releaseLoadFailure(error);
  if (kind !== 'not-found' && kind !== 'taken-down') throw error;
  return undefined;
}

/** The play variants a table's key count names. */
const KEY_MODE_VARIANTS: Readonly<Record<number, ChartPlayVariant>> = {
  5: '5',
  7: '7',
  9: '9',
  10: '10',
  14: '14',
  24: '24',
  48: '48',
};

/**
 * The row standing for a table's chart the library does not hold, labelled as the table names it: its notes, length
 * and BPM are unknown, and its key mode is the table's when it names one.
 */
function placeholderRow(id: string, song: TableSong, table: TableInfo): LibraryChart {
  const title = song.title ?? tableSongKey(song);
  const chart = createEmptyJSON('bms');
  Object.assign(chart.metadata, { title, artist: song.artist });
  const row: LibraryChart = {
    id,
    sourceId: id,
    sourceLabel: table.label,
    sourceKind: 'files',
    chartPath: id,
    directoryLabel: table.label,
    fileLabel: title,
    title,
    ...(song.artist !== undefined ? { artist: song.artist } : {}),
    totalNotes: 0,
    catalogStats: {},
    availability: 'looking',
    chart,
  };
  const variant = table.keyMode === undefined ? undefined : KEY_MODE_VARIANTS[table.keyMode];
  if (variant !== undefined) seedLibraryChartPlayVariant(row, variant);
  return row;
}

/** A table's chart the library does not hold: what the table says of it, and the releases found to deliver it. */
export interface TableChartChoice {
  song: TableSong;
  /** The releases to pick from; empty when none delivers it, or while it is looked up. */
  entries: readonly OfferedEntry[];
}

export interface TableChartsDeps {
  /** Reads a table's song list, through the copies kept of it. */
  readonly fetchText: () => TableFetchText;
  /** The Registry that is asked for the charts the library does not hold; `undefined` outside a page. */
  readonly origin: () => string | undefined;
  readonly find: (song: TableSong, origin: string) => Promise<OfferedEntry[]>;
  /** Lists the Registry's charts the tables show, to try (`RegistryCatalogCharts.listTableCharts`). */
  readonly listEntries: (entries: readonly OfferedEntry[]) => void;
  /** The listed row of a Registry chart (`RegistryCatalogCharts.rowOf`). */
  readonly rowOf: (id: string) => LibraryChart | undefined;
  /** Lists the folders again, keeping the select screen where it was. */
  readonly relist: () => Promise<void>;
  /** The releases the player picked, kept across visits. */
  readonly picks?: TableChartPicks;
  /** Milliseconds on any steady clock. */
  readonly now?: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

/** The difficulty tables' charts, their song lists, and what the Registry was found to deliver for them this session. */
export class TableCharts {
  private readonly deps: TableChartsDeps;
  private readonly tables = new Map<string, TableInfo>();
  /** The song lists being read or read, by URL: each is read once a session, and again after it failed. */
  private readonly reads = new Map<string, Promise<TableSong[]>>();
  private readonly songLists = new Map<string, { songs: TableSong[]; index: TableSongIndex }>();
  private readonly lookups = new Map<string, Lookup>();
  /** When the Registry last did not answer for a chart, by the chart's key. */
  private readonly failedAt = new Map<string, number>();
  private readonly picks: TableChartPicks;
  /** The songs the Registry's rows stand for, when several releases deliver them, by row id. */
  private readonly pickedSongs = new Map<string, TableSong>();
  private readonly placeholders = new Map<string, LibraryChart>();
  /** The songs of the level each placeholder row is listed in, asked for together. */
  private readonly levelOf = new Map<string, readonly TableSong[]>();

  private filtered = false;

  public get playableOnly(): boolean {
    return this.filtered;
  }

  public setPlayableOnly(on: boolean): void {
    if (on === this.filtered) return;
    this.filtered = on;
    void this.deps.relist();
  }

  public constructor(deps: TableChartsDeps) {
    this.deps = deps;
    this.picks = deps.picks ?? new TableChartPicks();
  }

  /** Notes the table imported from `url`; its folder lists its levels once its song list is read. */
  public install(url: string, table: TableInfo): void {
    this.tables.set(url, table);
  }

  public remove(url: string): void {
    this.tables.delete(url);
  }

  /** The tables imported this visit: those of `urls` in its order, then the others as they were imported. */
  public installed(urls: readonly string[]): TableInfo[] {
    return [...new Set([...urls, ...this.tables.keys()])].flatMap((url) => this.tables.get(url) ?? []);
  }

  /** The song list behind `dataURL`, read once a session (`undefined` when it cannot be read: it is asked again). */
  public async songIndex(dataURL: string): Promise<TableSongIndex | undefined> {
    return (await this.readSongs(dataURL))?.index;
  }

  /** Whether a table's song list has been read, whose charts are found in the library by their hashes. */
  public get hasSongs(): boolean {
    return this.songLists.size > 0;
  }

  /**
   * Reads the song lists read this visit again (after a reload), keeping each in use until its new one is in. Returns
   * whether one was read.
   */
  public async readAgain(fetchText: TableFetchText, signal?: AbortSignal): Promise<boolean> {
    this.reads.clear();
    const read = await Promise.all(
      [...this.songLists.keys()].map(async (dataURL) => {
        try {
          return [dataURL, parseTableSongs(await fetchText(dataURL))] as const;
        } catch (error) {
          signal?.throwIfAborted();
          this.deps.warn(`course table song list failed: ${dataURL}`, error);
          return undefined;
        }
      }),
    );
    signal?.throwIfAborted();
    for (const entry of read) {
      if (entry !== undefined) this.songLists.set(entry[0], { songs: entry[1], index: tableSongIndexOf(entry[1]) });
    }
    return read.some((entry) => entry !== undefined);
  }

  /** The song list behind `dataURL` once it has been read. */
  public loadedSongIndex(dataURL: string): TableSongIndex | undefined {
    return this.songLists.get(dataURL)?.index;
  }

  private async readSongs(dataURL: string): Promise<{ songs: TableSong[]; index: TableSongIndex } | undefined> {
    const loaded = this.songLists.get(dataURL);
    if (loaded !== undefined) return loaded;
    let pending = this.reads.get(dataURL);
    if (pending === undefined) {
      pending = this.deps
        .fetchText()(dataURL)
        .then((text) => parseTableSongs(text));
      this.reads.set(dataURL, pending);
    }
    let songs: TableSong[];
    try {
      songs = await pending;
    } catch (error) {
      this.reads.delete(dataURL);
      this.deps.warn(`course table song list failed: ${dataURL}`, error);
      return undefined;
    }
    if (!this.songLists.has(dataURL)) {
      this.songLists.set(dataURL, { songs, index: tableSongIndexOf(songs) });
      await this.deps.relist();
    }
    return this.songLists.get(dataURL);
  }

  /**
   * Reads the song list of the table a folder's `moreId` names ({@link TABLE_SONGS_MORE_PREFIX}): asked as its folder
   * is opened. Returns whether the id was a table's.
   */
  public more(id: string): boolean {
    if (this.filtered && id.startsWith('table-level:')) {
      const pending = this.placeholders.get(id.slice('table-level:'.length));
      if (pending) void this.lookUp(pending);
      return true;
    }
    if (!id.startsWith(TABLE_SONGS_MORE_PREFIX)) return false;
    const dataURL = this.tables.get(id.slice(TABLE_SONGS_MORE_PREFIX.length))?.dataURL;
    if (dataURL !== undefined && !this.reads.has(dataURL)) {
      void this.readSongs(dataURL);
      void this.deps.relist();
    }
    return true;
  }

  /**
   * The built-in screen's table folders: each table's levels, once its song list is read, then a folder of its courses
   * (`courses`, by the table's label) when it has any.
   */
  public folders(
    lookup: CourseChartLookup<LibraryChart>,
    courses: ReadonlyMap<string, LibraryFolder>,
    labels: Pick<LibraryCategoryLabels, 'courses' | 'loading' | 'noLevel'>,
  ): LibraryFolder[] {
    this.levelOf.clear();
    this.pickedSongs.clear();
    const folders: LibraryFolder[] = [];
    for (const [url, table] of this.tables) {
      const courseFolder = courses.get(table.label);
      const courseFolders: LibraryFolder[] =
        courseFolder?.courses !== undefined && courseFolder.courses.length > 0
          ? [{ label: labels.courses, courses: courseFolder.courses, charts: [] }]
          : [];
      const songList = table.dataURL === undefined ? undefined : this.songLists.get(table.dataURL);
      const allLevels =
        songList === undefined
          ? []
          : tableLevels(songList.songs, table.levelOrder).map(({ level, songs }) => {
              const charts = songs.map((song) => this.rowOf(song, songs, table, lookup));
              const label = level === '' ? labels.noLevel : `${table.symbol ?? ''}${level}`;
              return { label, charts, count: countTableCharts(charts) };
            });
      const levels = this.filtered
        ? allLevels.map((level) => {
            const pending = level.charts.find((chart) => chart.availability === 'looking');
            return {
              ...level,
              charts: level.charts.filter(isPlayableListing),
              ...(pending ? { moreId: 'table-level:' + pending.id } : {}),
            };
          })
        : allLevels;
      const unread = table.dataURL !== undefined && songList === undefined;
      folders.push({
        label: table.label,
        kind: 'difficulty-table',
        ordered: true,
        charts: [],
        folders: [...levels, ...courseFolders],
        ...(levels.length > 0 ? { count: countTableCharts(allLevels.flatMap(({ charts }) => charts)) } : {}),
        ...(unread ? { moreId: `${TABLE_SONGS_MORE_PREFIX}${url}` } : {}),
        ...(unread && this.reads.has(table.dataURL!) ? { loading: { label: labels.loading } } : {}),
      });
    }
    return folders;
  }

  /** The row a table's chart is listed as: the library's, the Registry's to try, or one standing for it. */
  private rowOf(
    song: TableSong,
    level: readonly TableSong[],
    table: TableInfo,
    lookup: CourseChartLookup<LibraryChart>,
  ): LibraryChart {
    const local =
      song.sha256 !== undefined
        ? lookup.bySHA256(song.sha256)
        : song.md5 !== undefined
          ? lookup.byMD5(song.md5)
          : undefined;
    if (local !== undefined) return local;
    const key = tableSongKey(song);
    const found = this.lookups.get(key);
    if (found?.state === 'found') {
      const entry = this.picks.of(key, found.entries);
      const row = entry === undefined ? undefined : this.deps.rowOf(narrowedEntryRowId(entry));
      if (row !== undefined) {
        if (found.entries.length > 1) this.pickedSongs.set(row.id, song);
        return row;
      }
    }
    const id = `${TABLE_CHART_ID_PREFIX}${key}`;
    let row = this.placeholders.get(id);
    if (row === undefined) {
      row = placeholderRow(id, song, table);
      this.placeholders.set(id, row);
    }
    row.availability =
      found?.state === 'found'
        ? 'candidates'
        : found?.state === 'none' || this.deps.origin() === undefined
          ? 'unresolved'
          : 'looking';
    this.levelOf.set(id, level);
    return row;
  }

  /**
   * Asks the Registry for the charts of the level `chart` is listed in that the library does not hold and that were not
   * asked for yet, as `chart` is focused; lists the level again once one is answered. A chart the Registry did not
   * answer for is asked again on a focus after {@link TABLE_LOOKUP_RETRY_MS}: listing again focuses the chart again, so
   * asking at once would not stop while the Registry is down.
   */
  public async lookUp(chart: LibraryChart): Promise<void> {
    const level = this.levelOf.get(chart.id);
    const origin = this.deps.origin();
    if (level === undefined || origin === undefined) return;
    const now = this.deps.now ?? (() => performance.now());
    const since = now() - TABLE_LOOKUP_RETRY_MS;
    const asked = new Map<string, TableSong>();
    for (const song of level) {
      const key = tableSongKey(song);
      if ((this.failedAt.get(key) ?? -Infinity) > since) continue;
      if (!this.lookups.has(key) && this.placeholders.has(`${TABLE_CHART_ID_PREFIX}${key}`)) asked.set(key, song);
    }
    if (asked.size === 0) return;
    for (const key of asked.keys()) this.lookups.set(key, { state: 'looking' });
    const queue = [...asked];
    let answered = false;
    const worker = async (): Promise<void> => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const [key, song] = next;
        try {
          const entries = await this.deps.find(song, origin);
          answered = true;
          this.failedAt.delete(key);
          this.lookups.set(key, entries.length === 0 ? { state: 'none' } : { state: 'found', entries });
        } catch (error) {
          this.lookups.delete(key);
          this.failedAt.set(key, now());
          this.deps.warn(`difficulty table: Registry lookup failed for ${key}`, error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    if (!answered) return;
    this.listEntries();
    await this.deps.relist();
  }

  /** Lists the Registry's charts the tables show: each found alone, and each the player picked. */
  private listEntries(): void {
    const entries: OfferedEntry[] = [];
    for (const [key, found] of this.lookups) {
      if (found.state !== 'found') continue;
      const entry = this.picks.of(key, found.entries);
      if (entry !== undefined) entries.push(entry);
    }
    this.deps.listEntries(entries);
  }

  /**
   * What a table's chart row the library does not hold stands for, the row of a release picked for it included, or
   * `undefined` for any other row.
   */
  public choiceOf(chart: Pick<LibraryChart, 'id'>): TableChartChoice | undefined {
    const song =
      this.pickedSongs.get(chart.id) ??
      this.levelOf.get(chart.id)?.find((listed) => chart.id === `${TABLE_CHART_ID_PREFIX}${tableSongKey(listed)}`);
    if (song === undefined) return undefined;
    const found = this.lookups.get(tableSongKey(song));
    return { song, entries: found?.state === 'found' ? found.entries : [] };
  }

  /** Lists the release the player picked for a chart several deliver, in its place, to try, on later visits too. */
  public async choose(song: TableSong, entry: OfferedEntry): Promise<void> {
    this.picks.set(tableSongKey(song), entry);
    this.listEntries();
    await this.deps.relist();
  }
}
