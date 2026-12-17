import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { composeLibraryFolders, linkedReleaseChart, sourceFolders, triedChartIds } from './library-folders.ts';
import type { RegistryRoute } from './registry-folders.ts';

const copy = {
  library: 'Library',
  favorites: 'Favorites',
  favoriteCharts: 'Charts',
  favoriteMusic: 'Music',
  recent: 'Recent',
  recentPlays: 'Recently played',
  level: 'Level',
  noLevel: 'Other',
  tables: 'Difficulty tables',
  packages: 'Packages',
  creators: 'Creators',
  sources: 'Sources',
  records: 'Records',
  courses: 'Courses',
  localSources: 'Local',
  bemuseSources: 'Bemuse',
};

function chart(id: string, directoryLabel: string, extra: Partial<LibraryChart> = {}): LibraryChart {
  return { id, directoryLabel, chartPath: `${directoryLabel}/${id}.bms`, sourceLabel: 'src', ...extra } as LibraryChart;
}

const labels = (folders: readonly LibraryFolder[] | undefined) => (folders ?? []).map(({ label }) => label);

describe('sourceFolders', () => {
  test('lists the local folders and the Bemuse servers, leaving the Registry to its own categories', () => {
    const charts = [
      chart('local', 'Pack/Song'),
      chart('remote', 'Server/Song', { bemuseServer: true }),
      chart('registry:i:r:c', 'Be-Music Registry/A - B [00000001]'),
      chart('linked', 'Be-Music Registry/A - C [00000002]'),
    ];
    const [local, bemuse] = sourceFolders(charts, ['Server', 'Waiting'], copy);
    expect(labels(local?.folders)).toEqual(['Pack']);
    expect(labels(bemuse?.folders)).toEqual(['Server', 'Waiting']);
    expect(bemuse?.folders?.[1]?.disabled).toBe(true);
  });
});

describe('triedChartIds', () => {
  test('is the charts of the releases only tried, never a catalog row', () => {
    const charts = [
      chart('linked', 'Be-Music Registry/A - C [00000002]'),
      chart('registry:i:r:c', 'Be-Music Registry/A - C [00000002]'),
      chart('kept', 'Be-Music Registry/A - D [00000003]'),
    ];
    expect([...triedChartIds(charts, new Set(['A - C [00000002]']))]).toEqual(['linked']);
    expect(triedChartIds(charts, new Set()).size).toBe(0);
  });
});

describe('composeLibraryFolders', () => {
  test('gives the LR2 and beatoraja screens their folders, and the built-in screen its categories', () => {
    const route: RegistryRoute = { kind: 'package', name: 'Pack' };
    const charts = [chart('a', 'Be-Music Registry/A - B [00000001]'), chart('b', 'Be-Music Registry/A - T [00000002]')];
    const table: LibraryFolder = { label: 'Insane', kind: 'difficulty-table', charts: [], courses: [] };
    const courseFile: LibraryFolder = { label: 'dan.lr2crs', charts: [], courses: [] };
    const mine: LibraryFolder = { label: 'MY DAN', charts: [], courses: [] };
    const { courseFolders, categories } = composeLibraryFolders({
      charts,
      listed: [table, courseFile],
      registryCourses: [],
      madeCourses: [mine],
      routes: {
        byFolder: new Map([
          ['A - B [00000001]', [route]],
          ['A - T [00000002]', [{ kind: 'artist', name: 'A' }]],
        ]),
        memberByFolder: new Map([['A - B [00000001]', [route]]]),
        triedFolders: new Set(['A - T [00000002]']),
      },
      recentChartIds: ['b'],
      copy,
    });
    expect(labels(courseFolders)).toEqual(['Be-Music Registry', 'dan.lr2crs', 'MY DAN']);
    expect(labels(categories.tables)).toEqual(['Insane']);
    expect(labels(categories.packages)).toEqual(['Pack']);
    // The release only tried is not under its artist in the built-in screen.
    expect(labels(categories.creators)).toEqual([]);
    expect([...(categories.trialChartIds ?? [])]).toEqual(['b']);
    expect(labels(categories.courses)).toEqual(['dan.lr2crs', 'MY DAN']);
    expect(categories.recentChartIds).toEqual(['b']);
  });
});

describe('linkedReleaseChart', () => {
  const release = { folder: 'Be-Music Registry/A - B [00000001]', manifest: { charts: [{ sourcePath: 'a.bms' }] } };

  test('is the first chart the release loaded, else the catalog row that lists it', () => {
    const loaded = chart('loaded', 'x', { sourceId: 's' });
    const row = chart('registry:i:r:c', 'y');
    const catalog = {
      listedRowOf: ({ chartPath }: { chartPath: string }) => (chartPath.endsWith('/a.bms') ? row : undefined),
    };
    expect(linkedReleaseChart([loaded], { release, sourceIds: new Set(['s']) }, catalog)).toBe(loaded);
    expect(linkedReleaseChart([row], { release, sourceIds: new Set(['s']) }, catalog)).toBe(row);
    expect(linkedReleaseChart([], { release, sourceIds: new Set() }, { listedRowOf: () => undefined })).toBeUndefined();
  });
});
