import {
  browseCursor,
  browseEntries,
  restoreBrowse,
  type LibraryChart,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import {
  linkedReleaseNavigation,
  registryFolder,
  releaseFolderOf,
  routeOf,
  type RegistryRoute,
} from './registry-folders.ts';

const chart = (id: string, directoryLabel: string) => ({ id, directoryLabel }) as LibraryChart;
const publisher = { id: '00000000-0000-4000-8000-000000000001', kind: 'artist' as const, name: 'Label' };

describe('routeOf', () => {
  test('lists a followed target by its kind, and a Track under its publisher', () => {
    expect(routeOf({ type: 'artist', name: 'A' }, { publisher })).toEqual({ group: 'artist', name: 'A' });
    expect(routeOf({ type: 'team', name: 'O' }, { publisher })).toEqual({ group: 'artist', name: 'O' });
    expect(routeOf({ type: 'compilation', name: 'C' }, { publisher })).toEqual({ group: 'compilation', name: 'C' });
    expect(routeOf({ type: 'track', name: 'T' }, { publisher })).toEqual({ group: 'artist', name: 'Label' });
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
        { group: 'artist', name: 'Zed' },
        { group: 'compilation', name: 'Pack Vol.1' },
      ],
    ],
    ['B - Two [00000002]', [{ group: 'artist', name: 'Alpha' }]],
  ]);
  const table: LibraryFolder = { label: 'Insane', kind: 'difficulty-table', charts: [], courses: [] };
  const dan: LibraryFolder = { label: 'Dan', charts: [], courses: [{ id: 'd' } as never] };

  test('lists Artist, Compilation, Difficulty Table, then the course kinds, each with something in it', () => {
    const folder = registryFolder({
      charts: [one, local, two],
      routes,
      tables: [table],
      courses: [{ label: 'Course', charts: [], courses: [] }, dan],
    })!;
    expect(folder.label).toBe('Be-Music Registry');
    expect(folder.folders!.map(({ label }) => label)).toEqual(['Artist', 'Compilation', 'Difficulty Table', 'Dan']);
    const [artist, compilation, tables] = folder.folders!;
    expect(artist!.folders!.map(({ label, charts }) => [label, charts.map(({ id }) => id)])).toEqual([
      ['Alpha', ['two']],
      ['Zed', ['one']],
    ]);
    expect(compilation!.folders).toEqual([{ label: 'Pack Vol.1', charts: [one] }]);
    expect(tables!.folders).toEqual([table]);
  });

  test('uses the Compilation position and only lists charts named by its entry', () => {
    const a = { ...one, chartPath: 'prefix/song/a.bms' };
    const b = { ...one, id: 'sibling', chartPath: 'prefix/song/b.bms' };
    const later = { ...two, chartPath: 'prefix/song/c.bms' };
    const folder = registryFolder({
      charts: [a, b, later],
      routes: new Map([
        [releaseFolderOf(a)!, [{ group: 'compilation', name: 'Pack', paths: ['song/b.bms'], position: 3 }]],
        [releaseFolderOf(later)!, [{ group: 'compilation', name: 'Pack', position: 1 }]],
      ]),
      tables: [],
      courses: [],
    });
    expect(folder?.folders?.[0]?.folders?.[0]?.charts).toEqual([later, b]);
  });

  test('leaves out a release no longer followed, and is disabled while only such releases are loaded', () => {
    const folder = registryFolder({ charts: [one], routes: new Map(), tables: [], courses: [] });
    expect(folder).toEqual({ label: 'Be-Music Registry', charts: [], folders: [], disabled: true });
    expect(registryFolder({ charts: [local], routes: new Map(), tables: [], courses: [] })).toBeUndefined();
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
      ['Ann - Old [00000001]', [{ group: 'artist', name: 'Ann' }]],
      ['Ann - New [00000002]', [{ group: 'artist', name: 'Ann' }]],
    ]);
    const registry = registryFolder({ charts, routes, tables: [], courses: [] })!;
    const library = { charts, courseFolders: [registry] };
    const { state, restoredDepth } = restoreBrowse(library, linkedReleaseNavigation('Ann', linked[1]!));
    expect(restoredDepth).toBe(3);
    expect(state.path.map((folder) => folder.label)).toEqual(['Be-Music Registry', 'Artist', 'Ann']);
    const focused = browseEntries(library, state)[browseCursor(state)];
    expect(focused?.kind === 'chart' ? focused.chart.id : undefined).toBe('registry:b2');
  });
});
