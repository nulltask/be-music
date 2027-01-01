// The folders the select screens list beside the chart folders: the course folders of the LR2 and beatoraja screens,
// with the Be-Music Registry folder first, and what the built-in screen lists in its categories
// (`buildLibraryCategories`): the difficulty tables, the Packages and creators added, the sources and the courses.
import {
  groupChartsByFolder,
  type LibraryCategorySources,
  type LibraryChart,
  type LibraryCourse,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import { REGISTRY_RELEASES_FOLDER } from './registry-releases.ts';
import { StaleCursorError, type DirectoryProvider, type DirectoryQuery, type ListPage } from './paged-list.ts';
import type { PlayerCopy } from '../player-copy.ts';
import type { PlayLinkContext } from '../play-link.ts';
import { registryChartRowId, type RegistryCatalogCharts } from './registry-catalog-charts.ts';
import {
  REGISTRY_FOLDER_LABELS,
  registryFolder,
  registryRouteFolders,
  releaseFolderOf,
  type RegistryReleaseRoutes,
} from './registry-folders.ts';

/** The folders the Registry Courses added are listed in, by kind (`RegistryCourses.folders`). */
export const REGISTRY_COURSE_LABELS = {
  expert: REGISTRY_FOLDER_LABELS.expert,
  grade: REGISTRY_FOLDER_LABELS.grade,
  nonstop: REGISTRY_FOLDER_LABELS.nonstop,
} as const;

/** A release opened by its link, as loaded. */
interface LinkedRelease {
  readonly release: {
    readonly folder: string;
    readonly manifest: {
      issuer?: string;
      releaseId?: string;
      readonly charts: readonly { readonly chartId?: string; readonly sourcePath: string }[];
    };
  };
  readonly sourceIds: ReadonlySet<string>;
}

/** The charts of `loaded` this player read, in the manifest's order: as loaded, or the row of a catalog that lists it. */
function releaseCharts(
  charts: readonly LibraryChart[],
  { release, sourceIds }: LinkedRelease,
  catalog: Pick<RegistryCatalogCharts, 'listedRowOf'>,
): { chartId: string | undefined; chart: LibraryChart; listed: boolean }[] {
  const { issuer, releaseId } = release.manifest;
  const own = new Map(
    charts.filter(({ sourceId }) => sourceIds.has(sourceId)).map((chart) => [chart.chartPath, chart]),
  );
  return release.manifest.charts.flatMap(({ sourcePath, chartId }) => {
    const chartPath = `${release.folder}/${sourcePath}`;
    const row = catalog.listedRowOf(
      { chartPath },
      issuer && releaseId && chartId ? registryChartRowId(issuer, releaseId, chartId) : undefined,
    );
    const chart = row ?? own.get(chartPath);
    return chart === undefined ? [] : [{ chartId, chart, listed: row !== undefined }];
  });
}

/**
 * The chart a release opened by its own link puts the cursor on: the chart `chartId` names (`?chart=`), else its first
 * chart; as loaded, or the row of a catalog that lists it, which takes the loaded chart's place.
 */
export function linkedReleaseChart(
  charts: readonly LibraryChart[],
  loaded: LinkedRelease,
  catalog: Pick<RegistryCatalogCharts, 'listedRowOf'>,
  chartId?: string,
): LibraryChart | undefined {
  const delivered = releaseCharts(charts, loaded, catalog);
  if (chartId !== undefined) return delivered.find((chart) => chart.chartId === chartId)?.chart;
  return delivered[0]?.chart ?? charts.find((chart) => loaded.sourceIds.has(chart.sourceId));
}

/**
 * The charts Recent notes for a release opened on `opened`, that one first: every chart of the release, since Recent is
 * the only place the built-in screen lists a release only tried. Just `opened` when the library lists them all.
 */
export function linkedReleaseRecentCharts(
  opened: LibraryChart,
  charts: readonly LibraryChart[],
  loaded: LinkedRelease,
  catalog: Pick<RegistryCatalogCharts, 'listedRowOf'>,
): LibraryChart[] {
  const delivered = releaseCharts(charts, loaded, catalog);
  if (delivered.every(({ listed }) => listed)) return [opened];
  return [...new Set([opened, ...delivered.map(({ chart }) => chart)])];
}

/**
 * The built-in select screen's folder a play link opens in, by the page it came from (`?from=`): a Package's or a
 * creator's folder the library lists, by the name `names` gives its ID (`package:<id>`, `creator:<id>`). `undefined` for
 * any other page or a container the library does not list, which opens wherever the library lists the chart.
 */
export function linkContextPath(
  from: PlayLinkContext | undefined,
  names: ReadonlyMap<string, string>,
  copy: Pick<PlayerCopy['selectCategories'], 'origins' | 'packages' | 'creators'>,
): string[] | undefined {
  if (from === undefined || from.kind === 'table') return undefined;
  const name = names.get(`${from.kind}:${from.id}`);
  if (name === undefined) return undefined;
  return [copy.origins, from.kind === 'package' ? copy.packages : copy.creators, name];
}

/** What {@link composeLibraryFolders} lists. */
export interface LibraryFoldersInput {
  readonly addedAtByChart?: ReadonlyMap<string, number>;
  readonly outside?: ReadonlySet<string>;
  readonly externalFolders?: readonly LibraryFolder[];
  readonly charts: readonly LibraryChart[];
  /** The Bemuse servers' folder labels, listed greyed out before their charts arrive. */
  readonly bemuseServerFolders?: readonly string[];
  /** The course folders of the dropped course files and the difficulty tables (`resolveCourseFolders`). */
  readonly listed: readonly LibraryFolder[];
  /** The Registry Courses added, by kind (`RegistryCourses.folders`). */
  readonly registryCourses: readonly LibraryFolder[];
  /**
   * The Registry Courses a link opened without adding them: only the LR2 and beatoraja screens list them here, as the
   * built-in screen lists them in Recent.
   */
  readonly linkedCourses?: readonly LibraryCourse[];
  /** The player's own courses (`resolveCourseMakerFolders`). */
  readonly madeCourses: readonly LibraryFolder[];
  readonly routes: Pick<RegistryReleaseRoutes, 'byFolder' | 'memberByFolder' | 'triedFolders'>;
  /** The charts played or opened lately, newest first. */
  readonly recentChartIds: readonly string[];
  /** The rows standing for the charts played lately, for those no longer reached otherwise (`RegistryKeptCharts`). */
  readonly recentPlays?: LibraryCategorySources['recentPlays'];
  /** The courses played lately, newest first (`RecentCourses`). */
  readonly recentCourses?: LibraryCategorySources['recentCourses'];
  /** The Registry charts kept outside the library for the favourites and Recent (`RegistryKeptCharts`). */
  readonly kept?: LibraryCategorySources['kept'];
  /** What the Registry offers to try, listed apart from the library (`RegistryCatalogCharts.offeredCharts`). */
  readonly explore?: LibraryCategorySources['explore'];
  /** The charts the player and their Scoreboard rivals are compared on, a folder per rival (`RivalCharts.folders`). */
  readonly rivals?: LibraryCategorySources['rivals'];
  /** The charts on which a rival passed the player (`RivalCharts.overtaken`). */
  readonly overtaken?: LibraryCategorySources['overtaken'];
  /** Adds what the Scoreboard says the player is near to Almost there (`RivalCharts.near`). */
  readonly near?: LibraryCategorySources['near'];
  /** The library's charts nobody cleared, full-comboed or played (`UnachievedCharts.folder`). */
  readonly unachieved?: LibraryCategorySources['unachieved'];
  /** The select screen's Registry search, listed after a search's library results (`RegistrySearch`). */
  readonly registrySearch?: LibraryCategorySources['registrySearch'];
  /**
   * The built-in screen's difficulty tables, each a folder of its levels and courses (`TableCharts.folders`); without
   * them, a table lists its courses, as on the LR2 and beatoraja screens.
   */
  readonly tableFolders?: readonly LibraryFolder[];
  readonly copy: PlayerCopy['selectCategories'];
}

/** The course folders of the LR2 and beatoraja screens, and the built-in screen's categories. */
export interface LibraryFolders {
  readonly courseFolders: LibraryFolder[];
  readonly categories: LibraryCategorySources;
}

/** Composes the folders the select screens list beside the chart folders. See the module comment. */
export async function composeLibraryFolders(input: LibraryFoldersInput, signal?: AbortSignal): Promise<LibraryFolders> {
  const sources = await sourceFolders(input.charts, input.bemuseServerFolders ?? [], input.copy, signal);
  signal?.throwIfAborted();
  const tables = input.listed.filter((folder) => folder.kind === 'difficulty-table');
  const courseFiles = input.listed.filter((folder) => folder.kind !== 'difficulty-table');
  const registry = registryFolder({
    charts: input.charts,
    routes: input.routes.byFolder,
    tables,
    courses: withLinkedCourses(input.registryCourses, input.linkedCourses ?? []),
  });
  const members = input.routes.memberByFolder;
  const trialChartIds = triedChartIds(input.charts, input.routes.triedFolders);
  for (const id of input.outside ?? []) trialChartIds.add(id);
  sources.push(...(input.externalFolders ?? []));
  const registered = input.charts.filter((chart) => isRegistryChart(chart) && !trialChartIds.has(chart.id));
  if (registered.length) sources.push({ label: REGISTRY_RELEASES_FOLDER, charts: registered });
  return {
    courseFolders: [
      // The Registry folder lists the difficulty tables and the courses added from the Registry.
      ...(registry === undefined ? [] : [registry]),
      ...courseFiles,
      ...input.madeCourses,
    ],
    categories: {
      tables: input.tableFolders ?? tables,
      packages: registryRouteFolders(input.charts, members, 'package'),
      creators: registryRouteFolders(input.charts, members, 'artist'),
      sources,
      courses: [
        ...input.registryCourses,
        ...courseFiles,
        ...input.madeCourses,
        ...tables.filter((table) => table.courses?.length),
      ],
      trialChartIds,
      addedAtByChart: input.addedAtByChart,
      recentChartIds: input.recentChartIds,
      ...(input.recentPlays === undefined ? {} : { recentPlays: input.recentPlays }),
      ...(input.recentCourses === undefined ? {} : { recentCourses: input.recentCourses }),
      ...(input.kept === undefined ? {} : { kept: input.kept }),
      ...(input.explore === undefined ? {} : { explore: input.explore }),
      ...(input.rivals === undefined ? {} : { rivals: input.rivals }),
      ...(input.overtaken === undefined ? {} : { overtaken: input.overtaken }),
      ...(input.near === undefined ? {} : { near: input.near }),
      ...(input.unachieved === undefined ? {} : { unachieved: input.unachieved }),
      ...(input.registrySearch === undefined ? {} : { registrySearch: input.registrySearch }),
      labels: input.copy,
    },
  };
}

/** `folders`, the Registry Courses added by kind, with the courses a link opened after those of their kind. */
function withLinkedCourses(
  folders: readonly LibraryFolder[],
  linked: readonly LibraryCourse[],
): readonly LibraryFolder[] {
  if (linked.length === 0) return folders;
  return Object.entries(REGISTRY_COURSE_LABELS).flatMap(([kind, label]) => {
    const courses = [
      ...(folders.find((folder) => folder.label === label)?.courses ?? []),
      ...linked.filter(({ definition }) => definition.kind === kind),
    ];
    return courses.length === 0 ? [] : [{ label, charts: [], courses }];
  });
}

/** Whether `chart` came from the Be-Music Registry: a catalog's row, or a release loaded in full. */
function isRegistryChart(chart: LibraryChart): boolean {
  return chart.id.startsWith('registry:') || releaseFolderOf(chart) !== undefined;
}

const SOURCE_PAGE_SIZE = 1024;
let sourceGeneration = 0;

/** Let input and cancellation run between batches, even when every chart is cached. */
async function yieldSourceBatch(signal: AbortSignal): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (scheduler?.yield) await scheduler.yield();
  else await new Promise<void>((resolve) => setTimeout(resolve, 0));
  signal.throwIfAborted();
}

interface SourcePage extends ListPage<LibraryChart> {
  snapshotId: string;
}

/** A snapshot of loaded local and Bemuse rows. Keep row identity so later availability changes remain visible. */
export class SourceDirectory implements DirectoryProvider<SourcePage> {
  private readonly snapshotId = String(++sourceGeneration);
  private readonly rows: readonly LibraryChart[];

  public constructor(charts: readonly LibraryChart[]) {
    this.rows = charts.slice();
  }

  public async list({ cursor, snapshotId }: DirectoryQuery, signal: AbortSignal): Promise<SourcePage> {
    signal.throwIfAborted();
    const offset = cursor === undefined ? 0 : Number(cursor);
    if (
      (snapshotId !== undefined && snapshotId !== this.snapshotId) ||
      (cursor !== undefined &&
        (snapshotId === undefined ||
          String(offset) !== cursor ||
          !Number.isSafeInteger(offset) ||
          offset <= 0 ||
          offset >= this.rows.length ||
          offset % SOURCE_PAGE_SIZE !== 0))
    )
      throw new StaleCursorError('Invalid source directory position');
    if (offset) await yieldSourceBatch(signal);
    const end = offset + SOURCE_PAGE_SIZE;
    const items = this.rows.slice(offset, end).filter((chart) => chart.bemuseServer || !isRegistryChart(chart));
    return { items, snapshotId: this.snapshotId, ...(end < this.rows.length ? { nextCursor: String(end) } : {}) };
  }
}

/** Added from keeps the local directory tree and groups Bemuse charts by server. */
export async function sourceFolders(
  charts: readonly LibraryChart[],
  bemuseServerFolders: readonly string[],
  copy: Pick<PlayerCopy['selectCategories'], 'localSources' | 'bemuseSources' | 'localTree'>,
  signal: AbortSignal = new AbortController().signal,
): Promise<LibraryFolder[]> {
  signal.throwIfAborted();
  const directory = new SourceDirectory(charts);
  const servers = bemuseServerFolders.slice();
  const local: LibraryChart[] = [];
  const remote: LibraryChart[] = [];
  let position: DirectoryQuery = {};
  for (;;) {
    const page = await directory.list(position, signal);
    signal.throwIfAborted();
    for (const chart of page.items) (chart.bemuseServer ? remote : local).push(chart);
    if (page.nextCursor === undefined) break;
    position = { cursor: page.nextCursor, snapshotId: page.snapshotId };
  }
  return [
    sourceGroup(copy.localSources, local),
    sourceGroup(copy.bemuseSources, remote, servers),
    ...(local.some((chart) => chart.directoryLabel.includes('/'))
      ? [await localTree(copy.localTree, local, signal)]
      : []),
  ];
}

/** Category listing and search use the loaded rows. Group and sort only the source the player opens. */
function sourceGroup(label: string, rows: LibraryChart[], servers?: readonly string[]): LibraryFolder {
  let folders: LibraryFolder[] | undefined;
  return {
    label,
    ...(servers ? { kind: 'bemuse-server' as const } : {}),
    charts: [],
    descendantCharts: rows,
    get folders() {
      if (folders) return folders;
      folders = groupChartsByFolder(rows);
      if (servers?.length) {
        const listed = new Set(folders.map((folder) => folder.label));
        for (const server of servers) {
          if (!listed.has(server)) folders.push({ label: server, kind: 'bemuse-server', charts: [], disabled: true });
        }
      }
      return folders;
    },
  };
}

const localOrder = new Intl.Collator('ja');

interface LocalDirectory {
  label: string;
  pending?: { chart: LibraryChart; path: string; offset: number }[];
  files?: LibraryChart[];
}

function localFiles(label: string, charts: LibraryChart[]): LibraryFolder {
  let notes: Map<string, string> | undefined;
  return {
    label,
    charts,
    get chartNotes() {
      return (notes ??= new Map(charts.map((chart) => [chart.id, chart.chartPath])));
    },
  };
}

/** Skip separators and standalone dots, keeping names like ".pack" and ".." intact. */
function partStart(path: string, offset: number): number {
  while (offset < path.length) {
    if (path[offset] === '/') offset++;
    else if (path[offset] === '.' && (offset + 1 === path.length || path[offset + 1] === '/')) offset++;
    else break;
  }
  return offset;
}

/** Read one component and save the remaining path for when the player opens this directory. */
function indexLocalChart(groups: Map<string, LocalDirectory>, chart: LibraryChart, path: string, offset: number): void {
  const slash = path.indexOf('/', offset);
  const label = offset === path.length ? chart.sourceLabel : path.slice(offset, slash < 0 ? path.length : slash);
  let group = groups.get(label);
  if (!group) {
    group = { label };
    groups.set(label, group);
  }
  const next = slash < 0 ? path.length : partStart(path, slash + 1);
  if (next === path.length) (group.files ??= []).push(chart);
  else (group.pending ??= []).push({ chart, path, offset: next });
}

function localListing(groups: Map<string, LocalDirectory>): LibraryFolder[] {
  return [...groups.values()].sort((a, b) => localOrder.compare(a.label, b.label)).map(localFolder);
}

function localFolder(node: LocalDirectory): LibraryFolder {
  if (!node.pending) return localFiles(node.label, node.files!);
  let folders: LibraryFolder[] | undefined;
  return {
    label: node.label,
    charts: [],
    get folders() {
      if (!folders) {
        const groups = new Map<string, LocalDirectory>();
        for (const { chart, path, offset } of node.pending!) indexLocalChart(groups, chart, path, offset);
        folders = localListing(groups);
        delete node.pending;
        // Keep charts beside subfolders reachable through ".".
        if (node.files) folders.unshift(localFiles('.', node.files));
      }
      return folders;
    },
  };
}

/** Index only the first level in cancellable batches. */
async function localTree(label: string, charts: readonly LibraryChart[], signal: AbortSignal): Promise<LibraryFolder> {
  const roots = new Map<string, LocalDirectory>();
  for (const [index, chart] of charts.entries()) {
    if (index && index % SOURCE_PAGE_SIZE === 0) await yieldSourceBatch(signal);
    const path = chart.directoryLabel;
    indexLocalChart(roots, chart, path, partStart(path, 0));
  }
  let folders: LibraryFolder[] | undefined;
  return {
    label,
    charts: [],
    descendantCharts: charts,
    get folders() {
      if (!folders) {
        folders = localListing(roots);
        roots.clear();
      }
      return folders;
    },
  };
}

/** The charts of the releases only tried, which the library leaves out. A catalog's row is always in it. */
export function triedChartIds(charts: readonly LibraryChart[], triedFolders: ReadonlySet<string>): Set<string> {
  if (triedFolders.size === 0) return new Set();
  return new Set(
    charts
      .filter((chart) => !chart.id.startsWith('registry:'))
      .filter((chart) => {
        const folder = releaseFolderOf(chart);
        return folder !== undefined && triedFolders.has(folder);
      })
      .map((chart) => chart.id),
  );
}

/** `folder`, and the folders inside it, with the kept courses of each in place of those `replacedIds` names. */
export function withKeptCourses(
  folder: LibraryFolder,
  kept: readonly { readonly folderLabel: string; readonly course: LibraryCourse }[],
  replacedIds: ReadonlySet<string>,
): LibraryFolder {
  if (folder.folders !== undefined) {
    return { ...folder, folders: folder.folders.map((inner) => withKeptCourses(inner, kept, replacedIds)) };
  }
  if (folder.courses === undefined) return folder;
  return {
    ...folder,
    courses: [
      ...folder.courses.filter((course) => !replacedIds.has(course.id)),
      ...kept.filter((entry) => entry.folderLabel === folder.label).map((entry) => entry.course),
    ],
  };
}

/** Each chart with its chart file's hashes, for matching course stages and table charts. */
export function hashCharts<H extends object>(
  charts: readonly LibraryChart[],
  hashesOf: (chart: LibraryChart) => Promise<H | undefined>,
): Promise<({ chart: LibraryChart } & Partial<H>)[]> {
  return Promise.all(
    charts.map(async (chart) => ({ chart, ...(await hashesOf(chart)) }) as { chart: LibraryChart } & Partial<H>),
  );
}
