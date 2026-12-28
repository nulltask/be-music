// The Be-Music Registry folder of the select screen: what the player added from the Registry's links, by kind. It lists
// the releases of the Artists, Teams, Tracks and Packages the Account follows, the difficulty tables, and
// the Registry Courses, dan certifications and NONSTOP courses, each in a folder of its own.
import {
  libraryEntryKey,
  type BrowseSnapshot,
  type LibraryChart,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import { seededChartFileHashes } from '@be-music/player-browser/collection';
import type { CatalogEntry } from '@be-music/registry-schema';
import { REGISTRY_RELEASES_FOLDER } from './registry-releases.ts';

/** The folders inside the Registry folder, in the order the select screen lists them. */
export const REGISTRY_FOLDER_LABELS = {
  artist: 'Artist',
  package: 'Package',
  table: 'Difficulty Table',
  expert: 'Course',
  grade: 'Dan',
  nonstop: 'Non Stop',
} as const;

/** The kind of Registry entity a route names, which the select screen draws as its folder's icon. */
export type RegistryRouteKind = 'artist' | 'team' | 'package';

/**
 * Where a release is listed: under `name`, an Artist or Team in the Artist folder, a Package in the Package folder.
 */
export interface RegistryRoute {
  kind: RegistryRouteKind;
  name: string;
  scope?: string;
  paths?: readonly string[];
  position?: number;
}

/** A chart of a Registry: the issuer, the Release that delivers it, and the logical chart. */
export interface RegistryChartRef {
  issuer: string;
  releaseId: string;
  chartId: string;
}

/** The catalog a route comes from: a followed target, or an external catalog of the same shape. */
export interface RouteSource {
  type: 'artist' | 'team' | 'package' | 'track' | 'chart';
  name: string;
}

/**
 * The route a catalog entry is listed by: an Artist, Team or Package under its name, and a followed Track or chart
 * under the Artist or Team that publishes it (so it sits with that publisher's other releases).
 */
export function routeOf(source: RouteSource, entry: Pick<CatalogEntry, 'publisher'>): RegistryRoute {
  return source.type === 'track' || source.type === 'chart'
    ? { kind: entry.publisher.kind, name: entry.publisher.name }
    : { kind: source.type, name: source.name };
}

/**
 * The route a subscribed catalog's entry is listed by ({@link routeOf}), keeping it to the charts the entry names: by
 * their paths, from the entry's charts or, for a catalog without them, the release's paths of its chart IDs. A catalog
 * with charts lists rows of its own (`registryChartRowId`), which the route's scope names.
 */
export function catalogEntryRoute(
  source: RouteSource,
  releaseKey: string,
  entry: Pick<CatalogEntry, 'publisher' | 'charts' | 'chartIds' | 'position'>,
  legacyPaths: ReadonlyMap<string, string> | undefined,
): RegistryRoute {
  const paths =
    entry.charts?.map(({ sourcePath }) => sourcePath) ?? entry.chartIds?.flatMap((id) => legacyPaths?.get(id) ?? []);
  return {
    ...routeOf(source, entry),
    ...(entry.charts === undefined ? {} : { scope: releaseKey }),
    ...(paths === undefined ? {} : { paths }),
    ...(entry.position === undefined ? {} : { position: entry.position }),
  };
}

/** The folder of the Registry folder a route's releases are listed in. */
function groupOf(kind: RegistryRouteKind): 'artist' | 'package' {
  return kind === 'package' ? 'package' : 'artist';
}

const JAPANESE_COLLATOR = new Intl.Collator('ja');

/** The release folder a Registry chart sits in (`registryReleaseFolder` without its prefix), or `undefined`. */
export function releaseFolderOf(chart: Pick<LibraryChart, 'directoryLabel'>): string | undefined {
  const [top, release] = chart.directoryLabel.split('/', 2);
  return top === REGISTRY_RELEASES_FOLDER && release !== undefined && release !== '' ? release : undefined;
}

/**
 * One folder per route name of `group`, by name, each listing the charts of its releases in library order. A folder takes
 * the kind of the first route that names it, so an Artist and a Team of the same name share one folder.
 */
export function registryRouteFolders(
  charts: readonly LibraryChart[],
  routes: ReadonlyMap<string, readonly RegistryRoute[]>,
  group: 'artist' | 'package',
): LibraryFolder[] {
  const byName = new Map<string, Map<LibraryChart, number>>();
  const kinds = new Map<string, RegistryRouteKind>();
  for (const chart of charts) {
    const release = releaseFolderOf(chart);
    if (release === undefined) continue;
    for (const route of routes.get(release) ?? []) {
      if (
        groupOf(route.kind) !== group ||
        (route.scope !== undefined && !chart.id.startsWith(`registry:${route.scope}:`))
      ) {
        continue;
      }
      if (route.paths !== undefined && !route.paths.some((path) => chart.chartPath.endsWith(`/${path}`))) continue;
      const listed = byName.get(route.name) ?? new Map();
      if (!listed.has(chart)) listed.set(chart, route.position ?? 0);
      byName.set(route.name, listed);
      if (!kinds.has(route.name)) kinds.set(route.name, route.kind);
    }
  }
  return [...byName.entries()]
    .sort(([left], [right]) => JAPANESE_COLLATOR.compare(left, right))
    .map(([label, entries]) => ({
      label,
      kind: kinds.get(label)!,
      charts: withoutRepeatedCharts(
        [...entries].sort(([, a], [, b]) => a - b).map(([chart]) => chart),
        charts,
      ),
    }));
}

/**
 * `listed` with each chart file listed once: when several releases deliver the same file (the same SHA-256, as when a
 * track is registered again), only the chart of the release that comes last in `library` stays, where it is listed. A
 * catalog lists its releases oldest first, so that is the newest. A chart without a known SHA-256 always stays.
 */
export function withoutRepeatedCharts(
  listed: readonly LibraryChart[],
  library: readonly LibraryChart[],
): LibraryChart[] {
  const order = new Map(library.map((chart, index) => [chart, index]));
  const kept = new Map<string, LibraryChart>();
  for (const chart of listed) {
    const sha256 = seededChartFileHashes(chart.chart)?.sha256;
    if (sha256 === undefined) continue;
    const previous = kept.get(sha256);
    if (previous === undefined || (order.get(chart) ?? -1) > (order.get(previous) ?? -1)) kept.set(sha256, chart);
  }
  return listed.filter((chart) => {
    const sha256 = seededChartFileHashes(chart.chart)?.sha256;
    return sha256 === undefined || kept.get(sha256) === chart;
  });
}

/** What the Registry folder is built from. */
export interface RegistryFolderInput {
  charts: readonly LibraryChart[];
  /** The routes of each loaded release, by its release folder ({@link releaseFolderOf}). A release without one is left out. */
  routes: ReadonlyMap<string, readonly RegistryRoute[]>;
  /** The difficulty tables' course folders. */
  tables: readonly LibraryFolder[];
  /** The Registry Courses' folders by kind (Course, Dan, Non Stop), as {@link REGISTRY_FOLDER_LABELS} names them. */
  courses: readonly LibraryFolder[];
}

/**
 * The Be-Music Registry folder: Artist, Package, Difficulty Table, Course, Dan and Non Stop, each a folder of what
 * the player added through it, and only those with something in them. It takes the place of the chart folder the
 * Registry's releases are loaded in, so a release no longer followed is not listed; with nothing to list it is a
 * disabled bar while such releases are loaded, and `undefined` otherwise.
 */
export function registryFolder(input: RegistryFolderInput): LibraryFolder | undefined {
  const groups: LibraryFolder[] = [
    {
      label: REGISTRY_FOLDER_LABELS.artist,
      charts: [],
      folders: registryRouteFolders(input.charts, input.routes, 'artist'),
    },
    {
      label: REGISTRY_FOLDER_LABELS.package,
      charts: [],
      folders: registryRouteFolders(input.charts, input.routes, 'package'),
    },
    { label: REGISTRY_FOLDER_LABELS.table, charts: [], folders: input.tables },
  ];
  const folders = [
    ...groups.filter((folder) => (folder.folders?.length ?? 0) > 0),
    ...input.courses.filter((folder) => (folder.courses?.length ?? 0) > 0),
  ];
  if (folders.length > 0) return { label: REGISTRY_RELEASES_FOLDER, charts: [], folders };
  return input.charts.some((chart) => releaseFolderOf(chart) !== undefined)
    ? { label: REGISTRY_RELEASES_FOLDER, charts: [], folders, disabled: true }
    : undefined;
}

/**
 * Where the select screen opens on a release loaded by its own link (`?release=`): the Registry folder's Artist folder
 * of `artist`, where the release is listed, or the `folderPath` the link's page picks, with the cursor on its `chart`;
 * wherever the library lists the chart when that path is not there. The parent cursors follow the folders opened. `rowId`
 * is the Registry's row of the chart, which the built-in screen's Recent lists in its place while the Registry's offer
 * or the kept charts have it.
 */
export function linkedReleaseNavigation(
  artist: string,
  chart: LibraryChart,
  folderPath?: string[],
  rowId?: string,
): BrowseSnapshot {
  return {
    folderPath: folderPath ?? [REGISTRY_RELEASES_FOLDER, REGISTRY_FOLDER_LABELS.artist, artist],
    cursors: [0, 0, 0, 0],
    focusKey: libraryEntryKey({ kind: 'chart', chart }),
    ...(rowId === undefined
      ? {}
      : { otherFocusKey: libraryEntryKey({ kind: 'chart', chart: { ...chart, id: rowId } }) }),
    // A catalog may list it elsewhere (by its publisher, as a Package's), and the built-in screen by category.
    locate: true,
  };
}

/**
 * Where the Registry folder lists each loaded Registry release, by its library folder: the routes the Account's
 * subscriptions and the external catalogs give, and those of releases loaded by their own link (`?release=`, an external
 * manifest, a course's missing stage), each under its artist.
 */
export class RegistryReleaseRoutes {
  /** The library folder (`registryReleaseFolder`, without its prefix) of each release loaded, by release ID. */
  private readonly folders = new Map<string, string>();
  /** The route of each release loaded by its own link, by release ID. */
  private readonly linked = new Map<string, RegistryRoute>();
  /** The releases only tried (opened by a link, a course's missing stage), not added to the library, by release ID. */
  private readonly tried = new Set<string>();
  /** The Registry chart each chart file of a release only tried is, by its library path. */
  private readonly triedCharts = new Map<string, RegistryChartRef>();
  /** Where the subscriptions and the external catalogs list each release, by release ID. */
  private subscribed: ReadonlyMap<string, readonly RegistryRoute[]> = new Map();
  /** The routes by library folder, as last composed. */
  public byFolder: ReadonlyMap<string, readonly RegistryRoute[]> = new Map();
  /** The routes by library folder of what is in the library: {@link byFolder} without the releases only tried. */
  public memberByFolder: ReadonlyMap<string, readonly RegistryRoute[]> = new Map();
  /** The library folders of the releases only tried, which no subscription lists. */
  public triedFolders: ReadonlySet<string> = new Set();

  /** Notes the library folder (`registryReleaseFolder`) a release's charts are listed in. */
  public setFolder(releaseId: string, folder: string): void {
    this.folders.set(releaseId, folder.slice(folder.indexOf('/') + 1));
  }

  /** Takes the routes the subscriptions and the external catalogs give now. */
  public setSubscribed(routes: ReadonlyMap<string, readonly RegistryRoute[]>): void {
    this.subscribed = routes;
  }

  /**
   * Lists a release loaded by its own link under its artist: a Team when the Team that publishes it is credited by its
   * name.
   */
  public addLinked(
    release: {
      folder: string;
      manifest: {
        issuer: string;
        releaseId: string;
        publisher: { kind: string; name: string };
        track: { artist: string };
        charts: readonly { chartId?: string; sourcePath: string }[];
      };
    },
    options: { readonly tried?: boolean } = {},
  ): void {
    const { issuer, releaseId, publisher, track, charts } = release.manifest;
    this.setFolder(releaseId, release.folder);
    const kind = publisher.kind === 'team' && publisher.name === track.artist ? 'team' : 'artist';
    this.linked.set(releaseId, { kind, name: track.artist });
    // A release the library also adds (an external manifest) is not a try, whichever way it came first.
    const tried = options.tried === true;
    if (tried) this.tried.add(releaseId);
    else this.tried.delete(releaseId);
    for (const { chartId, sourcePath } of charts) {
      const chartPath = `${release.folder}/${sourcePath}`;
      if (tried && chartId !== undefined) this.triedCharts.set(chartPath, { issuer, releaseId, chartId });
      else this.triedCharts.delete(chartPath);
    }
    this.compose();
  }

  /**
   * The Registry chart a chart file of a release only tried is, by its library path; `undefined` for any other, and
   * once a subscription lists the release.
   */
  public triedChartOf(chartPath: string): RegistryChartRef | undefined {
    const ref = this.triedCharts.get(chartPath);
    return ref !== undefined && !this.subscribed.has(ref.releaseId) ? ref : undefined;
  }

  /** Gathers the routes by library folder again. Returns whether that changed. */
  public compose(): boolean {
    const gather = (linked: (releaseId: string) => boolean) => {
      const byFolder = new Map<string, RegistryRoute[]>();
      const add = (releaseId: string, route: RegistryRoute) => {
        const folder = this.folders.get(releaseId);
        if (folder === undefined) return;
        byFolder.set(folder, [...(byFolder.get(folder) ?? []), route]);
      };
      for (const [releaseId, routes] of this.subscribed) for (const route of routes) add(releaseId, route);
      for (const [releaseId, route] of this.linked) if (linked(releaseId)) add(releaseId, route);
      return byFolder;
    };
    const byFolder = gather(() => true);
    const memberByFolder = gather((releaseId) => !this.tried.has(releaseId));
    const tried = new Set([...byFolder.keys()].filter((folder) => !memberByFolder.has(folder)));
    const changed =
      JSON.stringify([...byFolder]) !== JSON.stringify([...this.byFolder]) ||
      JSON.stringify([...tried]) !== JSON.stringify([...this.triedFolders]);
    this.byFolder = byFolder;
    this.memberByFolder = memberByFolder;
    this.triedFolders = tried;
    return changed;
  }
}
