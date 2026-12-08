// The Be-Music Registry folder of the select screen: what the player added from the Registry's links, by kind. It lists
// the releases of the Artists, Organizations, Tracks and Compilations the Account follows, the difficulty tables, and
// the Registry Courses, dan certifications and NONSTOP courses, each in a folder of its own.
import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import type { CatalogEntry } from '@be-music/registry-schema';
import { REGISTRY_RELEASES_FOLDER } from './registry-releases.ts';

/** The folders inside the Registry folder, in the order the select screen lists them. */
export const REGISTRY_FOLDER_LABELS = {
  artist: 'Artist',
  compilation: 'Compilation',
  table: 'Difficulty Table',
  expert: 'Course',
  grade: 'Dan',
  nonstop: 'Non Stop',
} as const;

/** Where a release is listed: in the Artist folder or the Compilation folder, under `name`. */
export interface RegistryRoute {
  group: 'artist' | 'compilation';
  name: string;
}

/** The catalog a route comes from: a followed target, or an external catalog of the same shape. */
export interface RouteSource {
  type: 'artist' | 'organization' | 'compilation' | 'track';
  name: string;
}

/**
 * The route a catalog entry is listed by: an Artist or Organization under its name, a Compilation under its name, and a
 * followed Track under the publisher that distributes it (so it sits with that publisher's other releases).
 */
export function routeOf(source: RouteSource, entry: Pick<CatalogEntry, 'publisher'>): RegistryRoute {
  switch (source.type) {
    case 'compilation':
      return { group: 'compilation', name: source.name };
    case 'track':
      return { group: 'artist', name: entry.publisher.name };
    default:
      return { group: 'artist', name: source.name };
  }
}

const JAPANESE_COLLATOR = new Intl.Collator('ja');

/** The release folder a Registry chart sits in (`registryReleaseFolder` without its prefix), or `undefined`. */
export function releaseFolderOf(chart: Pick<LibraryChart, 'directoryLabel'>): string | undefined {
  const [top, release] = chart.directoryLabel.split('/');
  return top === REGISTRY_RELEASES_FOLDER && release !== undefined && release !== '' ? release : undefined;
}

/** One folder per route name of `group`, by name, each listing the charts of its releases in library order. */
function routeFolders(
  charts: readonly LibraryChart[],
  routes: ReadonlyMap<string, readonly RegistryRoute[]>,
  group: RegistryRoute['group'],
): LibraryFolder[] {
  const byName = new Map<string, LibraryChart[]>();
  for (const chart of charts) {
    const release = releaseFolderOf(chart);
    if (release === undefined) continue;
    const names = new Set((routes.get(release) ?? []).filter((route) => route.group === group).map(({ name }) => name));
    for (const name of names) byName.set(name, [...(byName.get(name) ?? []), chart]);
  }
  return [...byName.entries()]
    .sort(([left], [right]) => JAPANESE_COLLATOR.compare(left, right))
    .map(([label, entries]) => ({ label, charts: entries }));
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
 * The Be-Music Registry folder: Artist, Compilation, Difficulty Table, Course, Dan and Non Stop, each a folder of what
 * the player added through it, and only those with something in them. It takes the place of the chart folder the
 * Registry's releases are loaded in, so a release no longer followed is not listed; with nothing to list it is a
 * disabled bar while such releases are loaded, and `undefined` otherwise.
 */
export function registryFolder(input: RegistryFolderInput): LibraryFolder | undefined {
  const groups: LibraryFolder[] = [
    { label: REGISTRY_FOLDER_LABELS.artist, charts: [], folders: routeFolders(input.charts, input.routes, 'artist') },
    {
      label: REGISTRY_FOLDER_LABELS.compilation,
      charts: [],
      folders: routeFolders(input.charts, input.routes, 'compilation'),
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
