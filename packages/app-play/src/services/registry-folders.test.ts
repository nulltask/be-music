import {
  browseCursor,
  browseEntries,
  restoreBrowse,
  type LibraryChart,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import { seedChartFileHashes } from '@be-music/player-browser/collection';
import { createEmptyJSON } from '@be-music/chart-source';
import { describe, expect, test } from 'vite-plus/test';
import {
  catalogEntryRoute,
  linkedReleaseNavigation,
  registryFolder,
  RegistryReleaseRoutes,
  releaseFolderOf,
  routeOf,
  withoutRepeatedCharts,
  type RegistryRoute,
} from './registry-folders.ts';

const chart = (id: string, directoryLabel: string) => ({ id, directoryLabel }) as LibraryChart;
const publisher = { id: '00000000-0000-4000-8000-000000000001', kind: 'artist' as const, name: 'Label' };

describe('routeOf', () => {
  test('lists a followed target by its kind, and a Track or a chart under its publisher', () => {
    expect(routeOf({ type: 'artist', name: 'A' }, { publisher })).toEqual({ kind: 'artist', name: 'A' });
    expect(routeOf({ type: 'team', name: 'O' }, { publisher })).toEqual({ kind: 'team', name: 'O' });
    expect(routeOf({ type: 'package', name: 'C' }, { publisher })).toEqual({ kind: 'package', name: 'C' });
    expect(routeOf({ type: 'track', name: 'T' }, { publisher })).toEqual({ kind: 'artist', name: 'Label' });
    expect(routeOf({ type: 'chart', name: 'T' }, { publisher })).toEqual({ kind: 'artist', name: 'Label' });
    const team = { ...publisher, kind: 'team' as const, name: 'Crew' };
    expect(routeOf({ type: 'track', name: 'T' }, { publisher: team })).toEqual({ kind: 'team', name: 'Crew' });
  });
});

describe('releaseFolderOf', () => {
  test('reads the release folder of a Registry chart only', () => {
    expect(releaseFolderOf(chart('a', 'Be-Music Registry/A - Song [000000aa]/sub'))).toBe('A - Song [000000aa]');
    expect(releaseFolderOf(chart('b', 'Pack/Song'))).toBeUndefined();
    expect(releaseFolderOf(chart('c', 'Be-Music Registry'))).toBeUndefined();
  });
});

describe('registryFolder', () => {
  const one = chart('one', 'Be-Music Registry/A - One [00000001]');
  const two = chart('two', 'Be-Music Registry/B - Two [00000002]');
  const local = chart('local', 'Pack/x');
  const routes = new Map<string, RegistryRoute[]>([
    [
      'A - One [00000001]',
      [
        { kind: 'artist', name: 'Zed' },
        { kind: 'package', name: 'Pack Vol.1' },
      ],
    ],
    ['B - Two [00000002]', [{ kind: 'team', name: 'Alpha' }]],
  ]);
  const table: LibraryFolder = { label: 'Insane', kind: 'difficulty-table', charts: [], courses: [] };
  const dan: LibraryFolder = { label: 'Dan', charts: [], courses: [{ id: 'd' } as never] };

  test('lists Artist, Package, Difficulty Table, then the course kinds, each with something in it', () => {
    const folder = registryFolder({
      charts: [one, local, two],
      routes,
      tables: [table],
      courses: [{ label: 'Course', charts: [], courses: [] }, dan],
    })!;
    expect(folder.label).toBe('Be-Music Registry');
    expect(folder.folders!.map(({ label }) => label)).toEqual(['Artist', 'Package', 'Difficulty Table', 'Dan']);
    const [artist, pkg, tables] = folder.folders!;
    expect(artist!.folders!.map(({ label, kind, charts }) => [label, kind, charts.map(({ id }) => id)])).toEqual([
      ['Alpha', 'team', ['two']],
      ['Zed', 'artist', ['one']],
    ]);
    expect(pkg!.folders).toEqual([{ label: 'Pack Vol.1', kind: 'package', charts: [one] }]);
    expect(tables!.folders).toEqual([table]);
  });

  test('uses the Package position and only lists charts named by its entry', () => {
    const a = { ...one, chartPath: 'prefix/song/a.bms' };
    const b = { ...one, id: 'sibling', chartPath: 'prefix/song/b.bms' };
    const later = { ...two, chartPath: 'prefix/song/c.bms' };
    const folder = registryFolder({
      charts: [a, b, later],
      routes: new Map([
        [releaseFolderOf(a)!, [{ kind: 'package', name: 'Pack', paths: ['song/b.bms'], position: 3 }]],
        [releaseFolderOf(later)!, [{ kind: 'package', name: 'Pack', position: 1 }]],
      ]),
      tables: [],
      courses: [],
    });
    expect(folder?.folders?.[0]?.folders?.[0]?.charts).toEqual([later, b]);
  });

  test('lists an Artist and a Team of the same name in one folder, of the kind first named', () => {
    const folder = registryFolder({
      charts: [one, two],
      routes: new Map([
        [releaseFolderOf(one)!, [{ kind: 'team', name: 'Same' }]],
        [releaseFolderOf(two)!, [{ kind: 'artist', name: 'Same' }]],
      ]),
      tables: [],
      courses: [],
    });
    expect(folder?.folders?.[0]?.folders).toEqual([{ label: 'Same', kind: 'team', charts: [one, two] }]);
  });

  test('leaves out a release no longer followed, and is disabled while only such releases are loaded', () => {
    const folder = registryFolder({ charts: [one], routes: new Map(), tables: [], courses: [] });
    expect(folder).toEqual({ label: 'Be-Music Registry', charts: [], folders: [], disabled: true });
    expect(registryFolder({ charts: [local], routes: new Map(), tables: [], courses: [] })).toBeUndefined();
  });
});

/** A Registry chart whose file has `sha256`. */
function hashed(id: string, directoryLabel: string, sha256?: string): LibraryChart {
  const json = createEmptyJSON('bms');
  if (sha256 !== undefined) seedChartFileHashes(json, { sha256, md5: sha256.slice(0, 32) });
  return { id, directoryLabel, chartPath: `${directoryLabel}/a.bms`, chart: json } as LibraryChart;
}

describe('withoutRepeatedCharts', () => {
  const same = 'a'.repeat(64);
  const older = hashed('older', 'Be-Music Registry/A - Song [00000001]', same);
  const other = hashed('other', 'Be-Music Registry/A - Other [00000002]', 'b'.repeat(64));
  const newer = hashed('newer', 'Be-Music Registry/A - Song [00000003]', same);
  const unhashed = hashed('unhashed', 'Be-Music Registry/A - Song [00000004]');
  const unhashedAgain = hashed('unhashed-again', 'Be-Music Registry/A - Song [00000005]');

  test('keeps the chart of the release listed last in the library, where it is listed', () => {
    const library = [older, other, newer];
    expect(withoutRepeatedCharts([older, other, newer], library).map(({ id }) => id)).toEqual(['other', 'newer']);
    expect(withoutRepeatedCharts([newer, other, older], library).map(({ id }) => id)).toEqual(['newer', 'other']);
  });

  test('keeps every chart whose file hash is not known', () => {
    const library = [unhashed, unhashedAgain];
    expect(withoutRepeatedCharts(library, library)).toEqual([unhashed, unhashedAgain]);
  });
});

describe('registryFolder repeated releases', () => {
  test('lists a chart file registered in two releases once, from the newer release', () => {
    const same = 'c'.repeat(64);
    const first = hashed('first', 'Be-Music Registry/A - Song [00000001]', same);
    const again = hashed('again', 'Be-Music Registry/A - Song [00000002]', same);
    const routes = new Map<string, RegistryRoute[]>([
      ['A - Song [00000001]', [{ kind: 'artist', name: 'A' }]],
      ['A - Song [00000002]', [{ kind: 'artist', name: 'A' }]],
    ]);
    const folder = registryFolder({ charts: [first, again], routes, tables: [], courses: [] })!;
    expect(folder.folders![0]!.folders!.map(({ label, charts }) => [label, charts.map(({ id }) => id)])).toEqual([
      ['A', ['again']],
    ]);
  });
});

describe('linkedReleaseNavigation', () => {
  test("opens the release's artist folder in the Registry folder, on its chart", () => {
    const listed = chart('registry:a', 'Be-Music Registry/Ann - Old [00000001]');
    const linked = [
      chart('registry:b1', 'Be-Music Registry/Ann - New [00000002]'),
      chart('registry:b2', 'Be-Music Registry/Ann - New [00000002]'),
    ];
    const charts = [chart('pack:x', 'Pack/Song'), listed, ...linked];
    const routes = new Map<string, RegistryRoute[]>([
      ['Ann - Old [00000001]', [{ kind: 'artist', name: 'Ann' }]],
      ['Ann - New [00000002]', [{ kind: 'artist', name: 'Ann' }]],
    ]);
    const registry = registryFolder({ charts, routes, tables: [], courses: [] })!;
    const library = { charts, courseFolders: [registry] };
    const { state, restoredDepth } = restoreBrowse(library, linkedReleaseNavigation('Ann', linked[1]!));
    expect(restoredDepth).toBe(3);
    expect(state.path.map((folder) => folder.label)).toEqual(['Be-Music Registry', 'Artist', 'Ann']);
    const focused = browseEntries(library, state)[browseCursor(state)];
    expect(focused?.kind === 'chart' ? focused.chart.id : undefined).toBe('registry:b2');
  });

  test("finds the chart as loaded first, else as the Registry's row of it", () => {
    const loaded = chart('loaded:a', 'Be-Music Registry/Ann - New [00000002]');
    const row = chart('registry:i:r:a', 'Ann - New');
    const other = chart('registry:i:r:b', 'Ann - New');
    const recent = (charts: LibraryChart[]): LibraryFolder => ({
      label: 'Recent',
      charts: [],
      folders: [{ label: 'Recently played', charts }],
    });
    const focusedId = (charts: LibraryChart[]) => {
      const library = { charts: [loaded], rootFolders: [{ label: 'Library', charts: [other] }, recent(charts)] };
      const { state } = restoreBrowse(library, linkedReleaseNavigation('Ann', loaded, undefined, row.id));
      const focused = browseEntries(library, state)[browseCursor(state)];
      return focused?.kind === 'chart' ? focused.chart.id : focused?.kind;
    };
    expect(focusedId([other, loaded])).toBe('loaded:a');
    expect(focusedId([other, row])).toBe('registry:i:r:a');
  });

  test("opens the folder the link's page picks, else wherever the library lists the chart", () => {
    const row = chart('registry:i:r:c', 'Be-Music Registry/Ann - New [00000002]');
    const pack: LibraryFolder = { label: 'Pack', charts: [row] };
    const packages: LibraryFolder = { label: 'Packages', charts: [], folders: [pack] };
    const library = { charts: [row], rootFolders: [{ label: 'Library', charts: [row] }, packages] };
    const opened = restoreBrowse(library, linkedReleaseNavigation('Ann', row, ['Packages', 'Pack'])).state;
    expect(opened.path.map((folder) => folder.label)).toEqual(['Packages', 'Pack']);
    const located = restoreBrowse(library, linkedReleaseNavigation('Ann', row)).state;
    expect(located.path.map((folder) => folder.label)).toEqual(['Library']);
  });

  test('finds the chart where a catalog lists it, when it is not under its artist', () => {
    const row = chart('registry:i:r:c', 'Be-Music Registry/Ann - New [00000002]');
    const routes = new Map<string, RegistryRoute[]>([['Ann - New [00000002]', [{ kind: 'package', name: 'Pack' }]]]);
    const registry = registryFolder({ charts: [row], routes, tables: [], courses: [] })!;
    const library = { charts: [row], courseFolders: [registry] };
    const { state } = restoreBrowse(library, linkedReleaseNavigation('Ann', row));
    expect(state.path.map((folder) => folder.label)).toEqual(['Be-Music Registry', 'Package', 'Pack']);
  });
});

describe('RegistryReleaseRoutes', () => {
  const manifest = (releaseId: string, artist: string, publisher = { kind: 'user', name: 'someone' }) => ({
    issuer: 'https://registry.example',
    releaseId,
    publisher,
    track: { artist },
    charts: [{ chartId: `${releaseId}-a`, sourcePath: 'a.bms' }, { sourcePath: 'legacy.bms' }],
  });

  test('lists a linked release under its artist, by its library folder', () => {
    const routes = new RegistryReleaseRoutes();
    routes.addLinked({ folder: 'Registry/Artist - Track', manifest: manifest('r1', 'Artist') });
    expect([...routes.byFolder]).toEqual([['Artist - Track', [{ kind: 'artist', name: 'Artist' }]]]);
  });

  test('lists a linked release under a Team credited by the name it publishes as', () => {
    const routes = new RegistryReleaseRoutes();
    routes.addLinked({ folder: 'Registry/T', manifest: manifest('r1', 'Crew', { kind: 'team', name: 'Crew' }) });
    expect(routes.byFolder.get('T')).toEqual([{ kind: 'team', name: 'Crew' }]);
  });

  test("gathers the subscriptions' routes with the linked ones, and says whether they changed", () => {
    const routes = new RegistryReleaseRoutes();
    routes.setFolder('r2', 'Registry/Other');
    routes.setSubscribed(new Map([['r2', [{ kind: 'package', name: 'Pack' } as const]]]));
    expect(routes.compose()).toBe(true);
    expect(routes.byFolder.get('Other')).toEqual([{ kind: 'package', name: 'Pack' }]);
    expect(routes.compose()).toBe(false);
  });

  test('keeps a release only tried out of the library until a subscription lists it', () => {
    const routes = new RegistryReleaseRoutes();
    routes.addLinked({ folder: 'Registry/Tried', manifest: manifest('r1', 'Artist') }, { tried: true });
    routes.addLinked({ folder: 'Registry/Added', manifest: manifest('r2', 'Artist') });
    expect([...routes.triedFolders]).toEqual(['Tried']);
    expect([...routes.memberByFolder.keys()]).toEqual(['Added']);
    expect([...routes.byFolder.keys()].sort()).toEqual(['Added', 'Tried']);
    routes.setSubscribed(new Map([['r1', [{ kind: 'package', name: 'Pack' } as const]]]));
    expect(routes.compose()).toBe(true);
    expect([...routes.triedFolders]).toEqual([]);
    expect(routes.memberByFolder.get('Tried')).toEqual([{ kind: 'package', name: 'Pack' }]);
  });

  test('names the Registry chart of a chart file only tried, until a subscription lists its release', () => {
    const routes = new RegistryReleaseRoutes();
    routes.addLinked({ folder: 'Registry/Tried', manifest: manifest('r1', 'Artist') }, { tried: true });
    routes.addLinked({ folder: 'Registry/Added', manifest: manifest('r2', 'Artist') });
    expect(routes.triedChartOf('Registry/Tried/a.bms')).toEqual({
      issuer: 'https://registry.example',
      releaseId: 'r1',
      chartId: 'r1-a',
    });
    expect(routes.triedChartOf('Registry/Tried/legacy.bms')).toBeUndefined();
    expect(routes.triedChartOf('Registry/Added/a.bms')).toBeUndefined();
    routes.setSubscribed(new Map([['r1', [{ kind: 'package', name: 'Pack' } as const]]]));
    expect(routes.triedChartOf('Registry/Tried/a.bms')).toBeUndefined();
  });
});

describe('catalogEntryRoute', () => {
  const source = { type: 'package', name: 'Pack' } as const;

  test('keeps a route to the charts a catalog entry names, scoped to its own rows', () => {
    const entry = { publisher, charts: [{ sourcePath: 'a.bms' }], position: 2 } as never;
    expect(catalogEntryRoute(source, 'https://r:rel', entry, undefined)).toEqual({
      kind: 'package',
      name: 'Pack',
      scope: 'https://r:rel',
      paths: ['a.bms'],
      position: 2,
    });
  });

  test('reads the paths of an entry without charts from its release', () => {
    const entry = { publisher, chartIds: ['c1', 'gone'] } as never;
    expect(catalogEntryRoute(source, 'k', entry, new Map([['c1', 'x/a.bms']]))).toEqual({
      kind: 'package',
      name: 'Pack',
      paths: ['x/a.bms'],
    });
  });
});
