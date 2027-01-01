import { optionSettingsSync } from '../option-settings-sync.ts';
import { LibraryMembership } from './library-membership.ts';
import type { LibraryCatalogEntries } from './registry-library.ts';
import { playerText } from '../player-copy.ts';
import {
  buildLibraryCategories,
  buildLibrarySearchSections,
  type LibraryChart,
  type LibraryCourse,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import {
  composeLibraryFolders,
  linkContextPath,
  linkedReleaseChart,
  linkedReleaseRecentCharts,
  REGISTRY_COURSE_LABELS,
  sourceFolders,
  SourceDirectory,
  triedChartIds,
} from './library-folders.ts';
import type { RegistryRoute } from './registry-folders.ts';

const copy = {
  ...playerText().selectCategories,
  library: 'Library',
  favorites: 'Favorites',
  favoriteCharts: 'Charts',
  favoriteMusic: 'Music',
  recent: 'Recent',
  recentPlays: 'Recently played',
  recentCourses: 'Recent courses',
  challenge: 'Challenges',
  overtaken: 'Overtaken',
  overtakenBy: (name: string, points: number) => `${points} behind ${name}`,
  nearClear: (gauge: number) => `${gauge}% of gauge to clear`,
  nearPlace: (place: number, points: number) => `${points} to #${place}`,
  notYetAchieved: 'Not yet achieved',
  nobodyCleared: 'Not cleared',
  nobodyFullCombo: 'No FULL COMBO',
  nobodyPlayed: 'No records',
  nothingListedSoFar: (charts: number) => `None in the first ${charts} charts`,
  almostThere: 'Almost there',
  nearRank: (rank: string, points: number) => `${points} to ${rank}`,
  nearFullCombo: (bp: number) => `${bp} BP to FULL COMBO`,
  nothingListed: 'No matching charts',
  rivals: 'Rivals',
  rivalBehind: 'Behind',
  rivalClose: 'Close',
  rivalCleared: 'Cleared only by them',
  rivalRecent: 'Played lately',
  scoreboardUnread: 'The Scoreboard could not be read',
  level: 'Level',
  noLevel: 'Other',
  tables: 'Difficulty tables',
  packages: 'Packages',
  creators: 'Creators',
  origins: 'Added from',
  sources: 'Folders and servers',
  records: 'Records',
  courses: 'Courses',
  explore: 'Discover the Registry',
  explorePackages: 'Packages',
  exploreNewest: 'New',
  loading: 'Loading…',
  searchRegistry: 'Be-Music Registry',
  searchRegistrySearching: 'Searching the Registry…',
  searchRegistryFailed: 'The Registry could not be searched',
  searchRegistryNone: 'Nothing found on the Registry',
  localSources: 'Local',
  localTree: 'By directory',
  bemuseSources: 'Bemuse',
};

function chart(id: string, directoryLabel: string, extra: Partial<LibraryChart> = {}): LibraryChart {
  return { id, directoryLabel, chartPath: `${directoryLabel}/${id}.bms`, sourceLabel: 'src', ...extra } as LibraryChart;
}

const labels = (folders: readonly LibraryFolder[] | undefined) => (folders ?? []).map(({ label }) => label);

describe('SourceDirectory', () => {
  test('keeps membership and order across pages without copying live chart rows', async () => {
    const rows = Array.from({ length: 1025 }, (_, index) => chart(String(index), 'Pack'));
    const last = rows[1024]!;
    const directory = new SourceDirectory(rows);
    const signal = new AbortController().signal;
    const first = await directory.list({}, signal);
    expect(first.items).toHaveLength(1024);
    expect(first.items[0]).toBe(rows[0]);
    rows.reverse();
    last.availability = 'unavailable';
    const next = { cursor: first.nextCursor!, snapshotId: first.snapshotId };
    const page = await directory.list(next, signal);
    expect(page.items).toEqual([last]);
    expect(page.items[0]).toBe(last);
    expect(page.nextCursor).toBeUndefined();
    expect(page.snapshotId).toBe(first.snapshotId);
    await expect(new SourceDirectory(rows).list(next, signal)).rejects.toThrow('Invalid source directory position');
    await expect(directory.list({ cursor: next.cursor }, signal)).rejects.toThrow('Invalid source directory position');
    for (const cursor of ['0', '1', '-1024', '1024.0', '2048', 'NaN']) {
      await expect(directory.list({ ...next, cursor }, signal)).rejects.toThrow('Invalid source directory position');
    }
  });

  test('stops before starting and while waiting for another batch', async () => {
    const directory = new SourceDirectory(Array.from({ length: 1025 }, () => chart('c', 'Pack')));
    const controller = new AbortController();
    const first = await directory.list({}, controller.signal);
    const pending = directory.list({ cursor: first.nextCursor!, snapshotId: first.snapshotId }, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(directory.list({}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(sourceFolders([], [], copy, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  test('can cancel during nested folder construction without returning partial folders', async () => {
    const controller = new AbortController();
    let batches = 0;
    const scheduler = {
      async yield() {
        expect(this).toBe(scheduler);
        if (++batches === 2) controller.abort();
      },
    };
    vi.stubGlobal('scheduler', scheduler);
    try {
      const rows = Array.from({ length: 1025 }, (_, i) => chart(String(i), 'Pack/' + i));
      await expect(sourceFolders(rows, [], copy, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
      expect(batches).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('keeps every chart in source order across a 30,000-row local and Bemuse listing', async () => {
    const rows = Array.from({ length: 30_000 }, (_, i) =>
      i % 3 === 0 ? chart(String(i), 'Server', { bemuseServer: true }) : chart(String(i), 'Local'),
    );
    const [flat, servers] = await sourceFolders(rows, ['Server'], copy);
    expect(flat!.folders![0]!.charts).toHaveLength(20_000);
    expect(servers!.folders![0]!.charts).toHaveLength(10_000);
    expect(flat!.folders![0]!.charts.at(-1)).toBe(rows[29_999]);
    expect(servers!.folders![0]!.charts.at(-1)).toBe(rows[29_997]);
  });

  test('continues past Registry-only batches and combines local and Bemuse rows across page boundaries', async () => {
    const registry = Array.from({ length: 1024 }, (_, i) => chart('registry:' + i, 'Registry'));
    const rows = Array.from({ length: 2049 }, (_, i) =>
      i % 2 ? chart('b' + i, 'Server/Song', { bemuseServer: true }) : chart('l' + i, 'Pack/Group'),
    );
    const [flat, servers, tree] = await sourceFolders([...registry, ...rows], ['Server', 'Waiting'], copy);
    expect(flat!.folders![0]!.charts).toEqual(rows.filter((c) => !c.bemuseServer));
    expect(servers!.folders![0]!.charts).toEqual(rows.filter((c) => c.bemuseServer));
    expect(labels(servers!.folders)).toEqual(['Server', 'Waiting']);
    expect(tree!.folders![0]!.folders![0]!.charts).toHaveLength(1025);
  });
});

describe('sourceFolders', () => {
  test('lists and searches a deep local source without traversing its directory tree', async () => {
    const row = chart('deep', 'Pack/' + 'sub/'.repeat(12000) + 'Track');
    const sources = await sourceFolders([row], [], copy);
    const input = { sources, charts: [], favorites: { music: [], charts: [] } };
    expect(buildLibraryCategories(input).some((folder) => folder.kind === 'origins')).toBe(true);
    expect(buildLibrarySearchSections(input).external).toEqual([row]);
  });

  test('keeps path snapshots, file order and literal names across lazy directory levels', async () => {
    const direct = chart('direct', '/./Pack//.');
    const first = chart('one', 'Pack//./.group/../Track/.');
    const second = chart('two', './Pack/.group/..//Track/');
    const loose = chart('loose', '././', { sourceLabel: 'Pack' });
    const [, , tree] = await sourceFolders([direct, first, second, loose], [], copy);
    Object.defineProperty(first, 'directoryLabel', { value: 'Other' });
    expect(labels(tree!.folders)).toEqual(['Pack']);
    const pack = tree!.folders![0]!;
    expect(labels(pack.folders)).toEqual(['.', '.group']);
    expect(pack.folders![0]!.charts).toEqual([direct, loose]);
    const group = pack.folders![1]!;
    expect(labels(group.folders)).toEqual(['..']);
    const track = group.folders![0]!.folders![0]!;
    expect(track.label).toBe('Track');
    expect(track.charts).toEqual([first, second]);
    expect(track.folders).toBeUndefined();
  });

  test('caches each local listing and reads path notes only for the requested leaf', async () => {
    const row = chart('z', 'Pack/Z');
    const path = vi.fn(() => 'Pack/Z/z.bms');
    Object.defineProperty(row, 'chartPath', { get: path });
    const [, , tree] = await sourceFolders([row, chart('a', 'Pack/A')], [], copy);
    path.mockClear();
    const pack = tree!.folders![0]!;
    expect(labels(pack.folders)).toEqual(['A', 'Z']);
    expect(pack.folders).toBe(pack.folders);
    expect(pack.folders![0]!.chartNotes!.get('a')).toBe('Pack/A/a.bms');
    expect(path).not.toHaveBeenCalled();
    const leaf = pack.folders![1]!;
    expect(leaf.chartNotes!.get('z')).toBe('Pack/Z/z.bms');
    expect(leaf.chartNotes).toBe(leaf.chartNotes);
    expect(path).toHaveBeenCalledTimes(1);
  });

  test('keeps nested paths and files alongside subfolders in local sources', async () => {
    const root = chart('one', 'Pack');
    const nested = chart('two', 'Pack/Group/Track');
    const [flat, , local] = await sourceFolders([root, nested], [], copy);
    expect(flat!.folders![0]!.charts).toEqual([root, nested]);
    const pack = local!.folders![0]!;
    expect(labels(pack.folders)).toEqual(['.', 'Group']);
    expect(pack.folders![0]!.charts).toEqual([root]);
    const track = pack.folders![1]!.folders![0]!;
    expect(track.label).toBe('Track');
    expect(track.charts).toEqual([nested]);
    expect(track.chartNotes?.get('two')).toBe('Pack/Group/Track/two.bms');
  });
  test('groups flat sources independently on first access and reuses each listing', async () => {
    const local = chart('local', '');
    const remote = chart('remote', '', { bemuseServer: true });
    const localLabel = vi.fn(() => 'Pack');
    const remoteLabel = vi.fn(() => 'Server');
    Object.defineProperty(local, 'sourceLabel', { get: localLabel });
    Object.defineProperty(remote, 'sourceLabel', { get: remoteLabel });
    const servers = ['Server', 'Waiting'];
    const sources = await sourceFolders([local, remote], servers, copy);
    servers.push('Later');
    const input = { sources, charts: [], favorites: { music: [], charts: [] } };
    expect(buildLibraryCategories(input).some((folder) => folder.kind === 'origins')).toBe(true);
    expect(buildLibrarySearchSections(input).external).toEqual([local, remote]);
    expect(localLabel).not.toHaveBeenCalled();
    expect(remoteLabel).not.toHaveBeenCalled();
    const [flat, bemuse] = sources;
    expect(labels(flat!.folders)).toEqual(['Pack']);
    expect(flat!.folders).toBe(flat!.folders);
    expect(localLabel).toHaveBeenCalledTimes(1);
    expect(remoteLabel).not.toHaveBeenCalled();
    expect(labels(bemuse!.folders)).toEqual(['Server', 'Waiting']);
    expect(bemuse!.folders).toBe(bemuse!.folders);
    expect(remoteLabel).toHaveBeenCalledTimes(1);
  });

  test('keeps a source with only pending servers visible', async () => {
    const sources = await sourceFolders([], ['Waiting'], copy);
    const categories = buildLibraryCategories({ sources, charts: [], favorites: { music: [], charts: [] } });
    const origins = categories.find((folder) => folder.kind === 'origins');
    const listed = origins?.folders?.find((folder) => folder.kind === 'sources');
    expect(labels(listed?.folders)).toEqual([copy.bemuseSources]);
    expect(listed?.folders?.[0]?.folders?.[0]).toMatchObject({ label: 'Waiting', disabled: true });
  });

  test('lists the local folders and the Bemuse servers, leaving the Registry to its own categories', async () => {
    const charts = [
      chart('local', 'Pack/Song'),
      chart('remote', 'Server/Song', { bemuseServer: true }),
      chart('registry:i:r:c', 'Be-Music Registry/A - B [00000001]'),
      chart('linked', 'Be-Music Registry/A - C [00000002]'),
    ];
    const [local, bemuse] = await sourceFolders(charts, ['Server', 'Waiting'], copy);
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
  test('gives the LR2 and beatoraja screens their folders, and the built-in screen its categories', async () => {
    const route: RegistryRoute = { kind: 'package', name: 'Pack' };
    const charts = [chart('a', 'Be-Music Registry/A - B [00000001]'), chart('b', 'Be-Music Registry/A - T [00000002]')];
    const table: LibraryFolder = { label: 'Insane', kind: 'difficulty-table', charts: [], courses: [] };
    const courseFile: LibraryFolder = { label: 'dan.lr2crs', charts: [], courses: [] };
    const mine: LibraryFolder = { label: 'MY DAN', charts: [], courses: [] };
    const { courseFolders, categories } = await composeLibraryFolders({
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
    expect(
      categories.sources?.find((folder) => folder.label === 'Be-Music Registry')?.charts.map((row) => row.id),
    ).toEqual(['a']);
    expect(labels(categories.packages)).toEqual(['Pack']);
    // The release only tried is not under its artist in the built-in screen.
    expect(labels(categories.creators)).toEqual([]);
    expect([...(categories.trialChartIds ?? [])]).toEqual(['b']);
    expect(labels(categories.courses)).toEqual(['dan.lr2crs', 'MY DAN']);
    expect(categories.recentChartIds).toEqual(['b']);
  });
});

describe('a Registry Course opened by its link', () => {
  test('is in the Registry folder of the LR2 and beatoraja screens by its kind, and not among the courses added', async () => {
    const entry = (id: string) =>
      ({ id, definition: { name: id, kind: 'grade' }, stages: [], playable: false }) as unknown as LibraryCourse;
    const { courseFolders, categories } = await composeLibraryFolders({
      charts: [],
      listed: [],
      registryCourses: [{ label: REGISTRY_COURSE_LABELS.grade, charts: [], courses: [entry('added')] }],
      linkedCourses: [entry('linked')],
      madeCourses: [],
      routes: { byFolder: new Map(), memberByFolder: new Map(), triedFolders: new Set() },
      recentChartIds: [],
      copy,
    });
    const grade = courseFolders[0]!.folders!.find((folder) => folder.label === REGISTRY_COURSE_LABELS.grade);
    expect(grade!.courses!.map(({ id }) => id)).toEqual(['added', 'linked']);
    expect(categories.courses![0]!.courses!.map(({ id }) => id)).toEqual(['added']);
  });
});

describe('linkedReleaseChart', () => {
  const release = { folder: 'Be-Music Registry/A - B [00000001]', manifest: { charts: [{ sourcePath: 'a.bms' }] } };

  test('is the catalog row that lists the chart, else the chart the release loaded', () => {
    const loaded = chart('loaded', 'x', { sourceId: 's', chartPath: 'Be-Music Registry/A - B [00000001]/a.bms' });
    const row = chart('registry:i:r:c', 'y');
    const listed = {
      listedRowOf: ({ chartPath }: { chartPath: string }) => (chartPath.endsWith('/a.bms') ? row : undefined),
    };
    const unlisted = { listedRowOf: () => undefined };
    expect(linkedReleaseChart([row], { release, sourceIds: new Set(['s']) }, listed)).toBe(row);
    expect(linkedReleaseChart([loaded], { release, sourceIds: new Set(['s']) }, unlisted)).toBe(loaded);
    expect(linkedReleaseChart([], { release, sourceIds: new Set() }, unlisted)).toBeUndefined();
  });
});

describe('linkedReleaseChart with a chart ID', () => {
  const release = {
    folder: 'R',
    manifest: {
      charts: [
        { chartId: 'c1', sourcePath: 'a.bms' },
        { chartId: 'c2', sourcePath: 'b.bms' },
      ],
    },
  };
  const a = chart('a', 'R', { sourceId: 's', chartPath: 'R/a.bms' });
  const b = chart('b', 'R', { sourceId: 's', chartPath: 'R/b.bms' });
  const none = { listedRowOf: () => undefined };

  test('puts the cursor on the chart the link names, not the first', () => {
    expect(linkedReleaseChart([a, b], { release, sourceIds: new Set(['s']) }, none, 'c2')).toBe(b);
  });

  test('only defaults to the first chart when the link omits its ID', () => {
    expect(linkedReleaseChart([a, b], { release, sourceIds: new Set(['s']) }, none, 'gone')).toBeUndefined();
    expect(linkedReleaseChart([a], { release, sourceIds: new Set(['s']) }, none, 'c2')).toBeUndefined();
    expect(linkedReleaseChart([a, b], { release, sourceIds: new Set(['s']) }, none)).toBe(a);
  });

  test('Recent notes the whole release, the opened chart first, unless the library lists it all', () => {
    const loaded = { release, sourceIds: new Set(['s']) };
    expect(linkedReleaseRecentCharts(b, [a, b], loaded, none)).toEqual([b, a]);
    expect(linkedReleaseRecentCharts(a, [a, b], loaded, none)).toEqual([a, b]);
    const rows = new Map([
      ['R/a.bms', chart('registry:a', 'R')],
      ['R/b.bms', chart('registry:b', 'R')],
    ]);
    const rowB = rows.get('R/b.bms')!;
    const all = { listedRowOf: ({ chartPath }: { chartPath: string }) => rows.get(chartPath) };
    expect(linkedReleaseRecentCharts(rowB, [...rows.values()], loaded, all)).toEqual([rowB]);
    // A library that holds one chart of it does not show the others, so Recent lists them together.
    const one = {
      listedRowOf: ({ chartPath }: { chartPath: string }) => (chartPath === 'R/b.bms' ? rowB : undefined),
    };
    expect(linkedReleaseRecentCharts(rowB, [a, rowB], loaded, one)).toEqual([rowB, a]);
  });
});

describe('linkContextPath', () => {
  const names = new Map([
    ['package:p1', 'Starter Pack'],
    ['creator:u1', 'nulltask'],
  ]);

  test("opens a Package's or a creator's folder the library lists", () => {
    expect(linkContextPath({ kind: 'package', id: 'p1' }, names, copy)).toEqual([
      'Added from',
      'Packages',
      'Starter Pack',
    ]);
    expect(linkContextPath({ kind: 'creator', id: 'u1' }, names, copy)).toEqual(['Added from', 'Creators', 'nulltask']);
  });

  test('leaves the folder to the library for a page it cannot place', () => {
    expect(linkContextPath({ kind: 'package', id: 'p2' }, names, copy)).toBeUndefined();
    expect(linkContextPath({ kind: 'table', id: 't' }, names, copy)).toBeUndefined();
    expect(linkContextPath(undefined, names, copy)).toBeUndefined();
  });
});

test('folder-only servers remain in Sources but not Library or Level, and can be restored', async () => {
  const url = 'https://songs.example.com/index.json';
  const modes = vi.spyOn(optionSettingsSync, 'folderOnlySourceURLs', 'get').mockReturnValue([url]);
  try {
    const relist = vi.fn();
    const membership = new LibraryMembership(relist);
    const server = chart('online', 'Server/Song', {
      sourceId: 'remote',
      bemuseServer: true,
      playLevel: 12,
      title: 'remote',
    });
    const local = chart('local', 'Server/Song', { sourceId: 'disk', playLevel: 12, title: 'local' });
    const charts = [server, local];
    const loads = [{ bemuseURL: url, sourceIds: ['remote'] }];
    const { outside } = membership.selection(charts, loads);
    expect([...outside]).toEqual(['online']);
    const sources = await sourceFolders(charts, [], copy);
    const input = { charts, sources, trialChartIds: outside, favorites: { music: [], charts: [] } };
    expect(buildLibrarySearchSections(input).external).toContain(server);
    const categories = buildLibraryCategories(input);
    expect(categories.find((folder) => folder.kind === 'library')?.folders?.[0]?.charts).toEqual([local]);
    expect(categories.find((folder) => folder.kind === 'level')?.folders?.flatMap((folder) => folder.charts)).toEqual([
      local,
    ]);
    modes.mockReturnValue([]);
    membership.refreshSourceModes();
    expect(relist).toHaveBeenCalledOnce();
    expect(membership.selection(charts, loads).outside.size).toBe(0);
  } finally {
    modes.mockRestore();
  }
});

test('external catalogs keep their own folder and respect independent reasons for the same release', () => {
  const url = 'https://songs.example.com/catalog.json';
  const issuer = 'https://songs.example.com';
  const modes = vi.spyOn(optionSettingsSync, 'folderOnlySourceURLs', 'get').mockReturnValue([url]);
  try {
    const membership = new LibraryMembership(vi.fn());
    const catalog = {
      externalURL: url,
      issuer,
      name: 'External',
      source: { type: 'package', name: 'External' },
      entries: [{ releaseId: 'r', trackId: 't', charts: [{ chartId: 'c' }] }],
    } as LibraryCatalogEntries;
    const entry = chart('registry:' + issuer + ':r:c', 'Registry');
    membership.list([catalog]);
    expect(membership.selection([entry], [])).toMatchObject({
      outside: new Set([entry.id]),
      externalFolders: [{ charts: [entry] }],
    });
    membership.list([catalog, { ...catalog, externalURL: undefined, subscription: { type: 'package', id: 'p' } }]);
    expect(membership.selection([entry], [])).toMatchObject({
      outside: new Set(),
      externalFolders: [{ charts: [entry] }],
    });
  } finally {
    modes.mockRestore();
  }
});

test('a folder-only manifest keeps its loaded files separate from identical local paths', () => {
  const url = 'https://songs.example.com/manifest.json';
  const modes = vi.spyOn(optionSettingsSync, 'folderOnlySourceURLs', 'get').mockReturnValue([url]);
  try {
    const membership = new LibraryMembership(vi.fn());
    const release = {
      folder: 'R',
      manifest: { issuer: 'https://songs.example.com', releaseId: 'r', charts: [{ sourcePath: 'a.bms' }] },
    };
    membership.noteRelease(url, release);
    const remote = chart('a', 'R', { sourceId: 'remote' });
    const local = chart('local', 'R', { sourceId: 'disk', chartPath: remote.chartPath });
    const loads = [{ registryRows: new Map<string, string>(), sourceIds: ['remote'] }];
    expect(membership.selection([remote, local], loads)).toMatchObject({
      outside: new Set(['a']),
      externalFolders: [{ charts: [remote] }],
    });
    membership.noteRelease('https://other.example.com/manifest.json', release);
    expect(membership.selection([remote, local], loads).outside.size).toBe(0);
  } finally {
    modes.mockRestore();
  }
});

test('dates only known additions and uses the newest active subscription for a shared chart', () => {
  const membership = new LibraryMembership(vi.fn());
  const issuer = 'https://catalog.example.com';
  const id = 'registry:' + issuer + ':r:c';
  const catalog = (subscribedAt: string) =>
    ({
      issuer,
      subscribedAt,
      name: 'Pack',
      source: { type: 'package', name: 'Pack' },
      entries: [{ releaseId: 'r', trackId: 't', charts: [{ chartId: 'c' }] }],
    }) as LibraryCatalogEntries;
  const older = catalog('2025-02-03T00:00:00Z'),
    newer = catalog('2025-03-03T00:00:00Z');
  membership.list([newer, older, catalog('invalid')]);
  const charts = [
    chart(id, 'Pack'),
    chart('local', 'Folder', { sourceId: 'manual' }),
    chart('restore', 'Folder', { sourceId: 'startup' }),
  ];
  const loads = [{ sourceIds: ['manual'], addedAt: 123 }, { sourceIds: ['startup'] }];
  const dates = membership.selection(charts, loads).addedAtByChart;
  expect([...dates]).toEqual([
    [id, Date.parse(newer.subscribedAt!)],
    ['local', 123],
  ]);
  membership.list([older]);
  expect(membership.selection(charts, loads).addedAtByChart.get(id)).toBe(Date.parse(older.subscribedAt!));
});
