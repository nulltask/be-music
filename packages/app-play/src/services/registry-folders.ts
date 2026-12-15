// The Be-Music Registry folder of the select screen: what the player added from the Registry's links, by kind. It lists
// the releases of the Artists, Teams, Tracks and Packages the Account follows, the difficulty tables, and
// the Registry Courses, dan certifications and NONSTOP courses, each in a folder of its own.
import {
  libraryEntryKey,
  type BrowseSnapshot,
  type LibraryChart,
  type LibraryFolder,
} from '@be-music/player-scene-model';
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

/** The catalog a route comes from: a followed target, or an external catalog of the same shape. */
export interface RouteSource {
  type: 'artist' | 'team' | 'package' | 'track';
  name: string;
}

/**
 * The route a catalog entry is listed by: an Artist, Team or Package under its name, and a followed Track under the
 * Artist or Team that publishes it (so it sits with that publisher's other releases).
 */
export function routeOf(source: RouteSource, entry: Pick<CatalogEntry, 'publisher'>): RegistryRoute {
  return source.type === 'track'
    ? { kind: entry.publisher.kind, name: entry.publisher.name }
    : { kind: source.type, name: source.name };
}

/** The folder of the Registry folder a route's releases are listed in. */
function groupOf(kind: RegistryRouteKind): 'artist' | 'package' {
  return kind === 'package' ? 'package' : 'artist';
}

const JAPANESE_COLLATOR = new Intl.Collator('ja');

/** The release folder a Registry chart sits in (`registryReleaseFolder` without its prefix), or `undefined`. */
export function releaseFolderOf(chart: Pick<LibraryChart, 'directoryLabel'>): string | undefined {
  const [top, release] = chart.directoryLabel.split('/');
  return top === REGISTRY_RELEASES_FOLDER && release !== undefined && release !== '' ? release : undefined;
}

/**
 * One folder per route name of `group`, by name, each listing the charts of its releases in library order. A folder takes
 * the kind of the first route that names it, so an Artist and a Team of the same name share one folder.
 */
function routeFolders(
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
      charts: [...entries].sort(([, a], [, b]) => a - b).map(([chart]) => chart),
    }));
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
    { label: REGISTRY_FOLDER_LABELS.artist, charts: [], folders: routeFolders(input.charts, input.routes, 'artist') },
    {
      label: REGISTRY_FOLDER_LABELS.package,
      charts: [],
      folders: routeFolders(input.charts, input.routes, 'package'),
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
 * of `artist`, where the release is listed, with the cursor on its `chart`. The parent cursors follow the
 * folders opened, wherever they are listed.
 */
export function linkedReleaseNavigation(artist: string, chart: LibraryChart): BrowseSnapshot {
  return {
    folderPath: [REGISTRY_RELEASES_FOLDER, REGISTRY_FOLDER_LABELS.artist, artist],
    cursors: [0, 0, 0, 0],
    focusKey: libraryEntryKey({ kind: 'chart', chart }),
  };
}
