import { describe, expect, test, vi } from 'vite-plus/test';
import type { BestRecord } from '@be-music/player-engine/records';
import { browseEntries, createBrowseState, reduceBrowse } from '../browse/state.ts';
import { captureBrowse, locateLibraryEntry, locateLibraryFolder, restoreBrowse } from '../browse/snapshot.ts';
import { makeChart, makeCourse, makeCourseFolder } from '../test-support/library.ts';
import {
  buildLibraryCategories,
  chartGroupFolders,
  buildLibrarySearchSections,
  DEFAULT_LIBRARY_CATEGORY_LABELS as LABELS,
  levelFolders,
  recordFolders,
} from './categories.ts';
import { chartMusicKey, type Library, type LibraryFolder } from './entries.ts';

const NO_FAVORITES = { music: [], charts: [] };

function labels(folders: readonly LibraryFolder[] | undefined): string[] {
  return (folders ?? []).map((folder) => folder.label);
}

describe('buildLibraryCategories', () => {
  test('keeps All tracks first and groups only library charts, including those with missing metadata', () => {
    const charts = [
      makeChart('β', 'pack', { title: '漢字', artist: ' Z ', genre: 'Techno', bpm: 120 }),
      makeChart('a', 'pack', { title: 'ａ', artist: 'A', genre: 'Techno', bpm: 99.9 }),
      makeChart('b', 'pack', { title: 'が', artist: 'Z', genre: 'Pop', bpm: 119.9 }),
      makeChart('c', 'pack', { title: 'ｷ', artist: ' ', bpm: 100 }),
      makeChart('d', 'pack', { title: '３', bpm: 0 }),
      makeChart('e', 'pack', { title: 'ワ', catalogStats: { bpm: { initial: 180, min: 90, max: 210 } } }),
      makeChart('outside', 'pack'),
    ];
    const root = buildLibraryCategories({ charts, favorites: NO_FAVORITES, trialChartIds: new Set(['outside']) })[0]!;
    expect(labels(root.folders)).toEqual(['All tracks', 'By title', 'By artist', 'By genre', 'By BPM']);
    const [all, title, artist, genre, bpm] = root.folders!;
    expect(all?.charts).toEqual(charts.slice(0, -1));
    expect(labels(title?.folders)).toEqual(['0–9', 'A', 'か行', 'わ行', 'Other']);
    expect(labels(artist?.folders)).toEqual(['A', 'Z', 'Unknown']);
    expect(artist?.folders?.[1]?.charts.map((c) => c.id)).toEqual(['β', 'b']);
    expect(labels(genre?.folders)).toEqual(['Pop', 'Techno', 'Unknown']);
    expect(labels(bpm?.folders)).toEqual(['<100', '100–119', '120–139', '180–199', 'Unknown']);
    for (const folder of root.folders!.slice(1)) {
      expect(folder.folders?.flatMap((group) => group.charts.map((c) => c.id)).sort()).toEqual(
        all?.charts.map((c) => c.id).sort(),
      );
    }
  });

  test('always lists the library, and only the categories that list something', () => {
    expect(labels(buildLibraryCategories({ charts: [], favorites: NO_FAVORITES }))).toEqual([LABELS.library]);
    const charts = [makeChart('a', 'Pack/A', { playLevel: 3 })];
    expect(labels(buildLibraryCategories({ charts, favorites: NO_FAVORITES }))).toEqual([LABELS.library, LABELS.level]);
  });

  test('follows a chart to its new lamp instead of focusing the next failed chart after play', () => {
    const charts = ['a', 'b'].map((id) => makeChart(id, 'Pack', { playLevel: 12 }));
    const library = {
      charts,
      rootFolders: buildLibraryCategories({
        charts,
        packages: [{ label: 'Event', charts }],
        favorites: NO_FAVORITES,
        recordOf: (chart) => ({ lamp: chart.id === 'a' ? 'HARD' : 'FAILED', missCount: 1 }),
      }),
    };
    for (const path of [
      [LABELS.records, 'FAILED'],
      [LABELS.records, LABELS.packages, 'Event', 'FAILED', '12'],
    ]) {
      const { state } = restoreBrowse(library, {
        folderPath: path,
        cursors: Array(path.length + 1).fill(0),
        focusKey: 'chart:a',
      });
      expect(captureBrowse(library, state)).toMatchObject({
        folderPath: path.map((label) => (label === 'FAILED' ? 'HARD CLEAR' : label)),
        focusKey: 'chart:a',
      });
    }
  });

  test('limits lamp and level progress to the included charts of each package', () => {
    const charts = ['done', 'new', 'other', 'excluded'].map((id, i) =>
      makeChart(id, 'Pack/' + id, { playLevel: i === 2 ? 11 : 12 }),
    );
    const root = buildLibraryCategories({
      charts,
      favorites: NO_FAVORITES,
      trialChartIds: new Set(['excluded']),
      packages: [{ label: 'Event', charts }],
      recordOf: (chart) => (chart.id === 'done' ? { lamp: 'HARD', missCount: 0 } : undefined),
    });
    const records = root.find((folder) => folder.kind === 'records')!;
    const event = records.folders!.find((folder) => folder.kind === 'package')!.folders![0]!;
    const unplayed = event.folders!.find((folder) => folder.label === 'NO PLAY')!;
    expect(labels(unplayed.folders)).toEqual(['11', '12']);
    const level = unplayed.folders![1]!;
    expect(level.charts).toEqual([charts[1]]);
    expect(level.chartNotes?.get('new')).toBe('Event · 1/3');
  });

  test('groups charts by title, artist, genre and BPM, with the genre the caller knows', () => {
    const charts = [
      makeChart('a', 'P', { title: 'Beta', bpm: 150 }),
      makeChart('b', 'P', { title: 'Alpha', bpm: 128 }),
    ];
    const genreOf = ({ id }: { id: string }) => (id === 'a' ? 'TRANCE' : undefined);
    const folders = chartGroupFolders(charts, LABELS, genreOf);
    expect(labels(folders)).toEqual(['By title', 'By artist', 'By genre', 'By BPM']);
    expect(labels(folders[0]?.folders)).toEqual(['A', 'B']);
    expect(labels(folders[2]?.folders)).toEqual(['TRANCE', 'Unknown']);
    expect(labels(folders[3]?.folders)).toEqual(['120–139', '140–159']);
  });

  test('lists the categories in their fixed order', () => {
    const chart = makeChart('a', 'Pack/A', { playLevel: 3 });
    const folder = (label: string): LibraryFolder => ({ label, charts: [chart] });
    const root = buildLibraryCategories({
      charts: [chart],
      favorites: { music: [], charts: ['a'] },
      recentChartIds: ['a'],
      rivals: [{ label: 'Ann', charts: [], folders: [folder('Behind')] }],
      tables: [folder('Insane')],
      packages: [folder('Starter')],
      creators: [folder('nulltask')],
      sources: [folder('Local')],
      courses: [makeCourseFolder('MY DAN', [makeCourse('dan')])],
      explore: { newest: { charts: [makeChart('new', 'Be-Music Registry/N')] } },
      recordOf: () => ({ lamp: 'HARD', missCount: 2 }),
    });
    expect(labels(root)).toEqual([
      LABELS.explore,
      LABELS.library,
      LABELS.favorites,
      LABELS.recent,
      LABELS.challenge,
      LABELS.rivals,
      LABELS.level,
      LABELS.tables,
      LABELS.courses,
      LABELS.records,
      LABELS.origins,
    ]);
    expect(root.map((category) => category.kind)).toEqual([
      'explore',
      'library',
      'favorites',
      'recent',
      'challenge',
      'rivals',
      'level',
      'difficulty-table',
      'courses',
      'records',
      'origins',
    ]);
    const inside = (kind: LibraryFolder['kind']) => root.find((folder) => folder.kind === kind)?.folders;
    expect(labels(inside('origins'))).toEqual([LABELS.packages, LABELS.creators, LABELS.sources]);
    expect(inside('origins')?.map((folder) => folder.kind)).toEqual(['package', 'creators', 'sources']);
    expect(labels(inside('challenge'))).toEqual([LABELS.almostThere]);
    expect(inside('challenge')?.[0]?.charts.length).toBeGreaterThan(0);
  });

  test('lists where a rival passed the player first in Challenges, before anything was played', () => {
    const overtaken: LibraryFolder = { label: 'Overtaken', charts: [], moreId: 'more' };
    const input = { charts: [makeChart('a', 'A')], favorites: NO_FAVORITES, overtaken };
    const challenge = (given: Parameters<typeof buildLibraryCategories>[0]) =>
      buildLibraryCategories(given).find(({ kind }) => kind === 'challenge')?.folders;
    expect(challenge(input)).toEqual([overtaken]);
    const recordOf = (): BestRecord => ({ lamp: 'EASY', missCount: 1 });
    expect(labels(challenge({ ...input, recordOf }))).toEqual(['Overtaken', LABELS.almostThere]);
  });

  test('hands the charts near a goal to the host, which adds its own', () => {
    const chart = makeChart('a', 'A');
    const added = makeChart('b', 'B');
    const input = { charts: [chart], favorites: NO_FAVORITES };
    const near = vi.fn((own: LibraryFolder | undefined): LibraryFolder | undefined =>
      own === undefined ? undefined : { ...own, charts: [...own.charts, added] },
    );
    const challenge = (given: Parameters<typeof buildLibraryCategories>[0]) =>
      buildLibraryCategories(given).find(({ kind }) => kind === 'challenge')?.folders;
    expect(challenge({ ...input, near })).toBeUndefined();
    expect(near).toHaveBeenCalledWith(undefined);
    const recordOf = (): BestRecord => ({ lamp: 'EASY', missCount: 1 });
    expect(challenge({ ...input, near, recordOf })?.[0]?.charts).toEqual([chart, added]);
  });

  test('lists what nobody achieved last in Challenges, from the library without the charts only tried', () => {
    const [kept, tried] = [makeChart('kept', 'A'), makeChart('tried', 'B')];
    const folder: LibraryFolder = { label: 'Not yet achieved', charts: [], folders: [{ label: 'x', charts: [kept] }] };
    const unachieved = vi.fn(() => folder);
    const root = buildLibraryCategories({
      charts: [kept, tried],
      trialChartIds: new Set(['tried']),
      favorites: NO_FAVORITES,
      recordOf: (): BestRecord => ({ lamp: 'EASY', missCount: 1 }),
      unachieved,
    });
    expect(unachieved).toHaveBeenCalledWith([kept]);
    expect(labels(root.find(({ kind }) => kind === 'challenge')?.folders)).toEqual([LABELS.almostThere, folder.label]);
  });

  test("finds a chart tried from a rival's list in Favorites and Recent, and nowhere else", () => {
    const tried = makeChart('tried', 'Be-Music Registry/B', { playLevel: 2 });
    const rival: LibraryFolder = { label: 'Ann', charts: [], folders: [{ label: 'Behind', charts: [tried] }] };
    const input = { charts: [], favorites: { music: [], charts: ['tried'] }, recentChartIds: ['tried'] };
    const root = buildLibraryCategories({ ...input, rivals: [rival] });
    expect(root.map(({ kind }) => kind)).toEqual(['library', 'favorites', 'recent', 'rivals']);
    expect(root[0]?.charts).toEqual([]);
    // Without rivals there is no such category.
    expect(buildLibraryCategories({ ...input, rivals: [] }).map(({ kind }) => kind)).toEqual(['library']);
  });

  test('lists the courses played lately in a folder of their own in Recent, in their order', () => {
    const courses = [makeCourse('second'), makeCourse('first')];
    const root = buildLibraryCategories({ charts: [], favorites: NO_FAVORITES, recentCourses: courses });
    const recent = root.find((folder) => folder.kind === 'recent');
    expect(labels(recent?.folders)).toEqual([LABELS.recentCourses]);
    expect(recent?.folders?.[0]).toMatchObject({ courses, ordered: true });
  });

  test('lists a chart played lately that can no longer be reached by the row standing for it', () => {
    const here = makeChart('here', 'Pack/A');
    const gone = makeChart('gone', 'Gone', { availability: 'unavailable' });
    const root = buildLibraryCategories({
      charts: [here],
      favorites: NO_FAVORITES,
      recentChartIds: ['gone', 'here', 'forgotten'],
      recentPlays: [gone, makeChart('here', 'Gone', { availability: 'unavailable' })],
    });
    const recent = root.find((folder) => folder.kind === 'recent')?.folders?.[0]?.charts;
    // The chart the player still reaches is listed itself; one with nothing kept of it is left out.
    expect(recent).toEqual([gone, here]);
  });

  test('lists trial lamps once and reserves NO PLAY for the library', () => {
    const owned = makeChart('owned', 'Local');
    const trial = makeChart('trial', 'Registry');
    const tried = makeChart('tried', 'Registry');
    const unplayed = makeChart('unplayed', 'Registry');
    const folders = buildLibraryCategories({
      charts: [owned, trial],
      trialChartIds: new Set(['trial']),
      kept: [trial, tried, unplayed],
      recentChartIds: ['trial', 'tried', 'unplayed', 'owned'],
      favorites: NO_FAVORITES,
      recordOf: ({ id }) => ({ lamp: id === 'trial' ? 'FAILED' : id === 'tried' ? 'HARD' : 'NO_PLAY' }) as BestRecord,
    });
    expect(
      folders
        .find(({ kind }) => kind === 'records')
        ?.folders?.map(({ label, charts }) => [label, charts.map(({ id }) => id)]),
    ).toEqual([
      ['NO PLAY', ['owned']],
      ['FAILED', ['trial']],
      ['HARD CLEAR', ['tried']],
    ]);
  });

  test('keeps a tried chart without a record out of the library, its levels and its records, but lists it in Recent', () => {
    const kept = makeChart('kept', 'Pack/A', { playLevel: 1 });
    const tried = makeChart('tried', 'Be-Music Registry/B', { playLevel: 2 });
    const root = buildLibraryCategories({
      charts: [kept, tried],
      favorites: NO_FAVORITES,
      trialChartIds: new Set(['tried']),
      recentChartIds: ['tried'],
      recordOf: () => undefined,
    });
    const byKind = new Map(root.map((folder) => [folder.kind, folder]));
    expect(byKind.get('library')?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['kept']);
    expect(labels(byKind.get('level')?.folders)).toEqual(['1']);
    expect(byKind.get('records')?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['kept']);
    expect(byKind.get('recent')?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['tried']);
  });

  test("lists the Registry's offer apart from the library, and in Recent once played", () => {
    const kept = makeChart('kept', 'Pack/A', { playLevel: 1 });
    const starter = makeChart('starter', 'Be-Music Registry/S', { playLevel: 2 });
    const newest = [makeChart('new-1', 'Be-Music Registry/N'), makeChart('new-2', 'Be-Music Registry/M')];
    const root = buildLibraryCategories({
      charts: [kept],
      favorites: NO_FAVORITES,
      explore: {
        packages: {
          packages: [
            { label: 'Pack', charts: [starter] },
            { label: 'Unread', charts: [], moreId: 'package:unread' },
          ],
        },
        newest: { charts: newest },
      },
      recentChartIds: ['new-2'],
      recordOf: () => undefined,
    });
    const byKind = new Map(root.map((folder) => [folder.kind, folder]));
    const explore = byKind.get('explore');
    expect(labels(explore?.folders)).toEqual([LABELS.exploreNewest, LABELS.exploreUnplayed, LABELS.explorePackages]);
    // A folder per Package, one not read yet too: it is read once opened.
    expect(explore?.folders?.[2]?.folders).toEqual([
      { label: 'Pack', kind: 'package', ordered: true, charts: [starter] },
      { label: 'Unread', kind: 'package', ordered: true, charts: [], moreId: 'package:unread' },
    ]);
    expect(explore?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['new-1', 'new-2']);
    // The offer is not the library: neither the library nor its levels and records list it.
    expect(byKind.get('library')?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['kept']);
    expect(labels(byKind.get('level')?.folders)).toEqual(['1']);
    expect(byKind.get('recent')?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['new-2']);
    // Without a Package, only the newest releases are listed.
    const withoutPackages = buildLibraryCategories({
      charts: [],
      favorites: NO_FAVORITES,
      explore: { packages: { packages: [] }, newest: { charts: newest } },
    });
    expect(labels(withoutPackages.find((folder) => folder.kind === 'explore')?.folders)).toEqual([
      LABELS.exploreNewest,
    ]);
  });

  test("lists the offer's charts without a record apart, the host's views before the Packages and the events last", () => {
    const newest = ['played', 'failed', 'fresh'].map((id) => makeChart(id, 'Be-Music Registry/N'));
    const view: LibraryFolder = { label: 'By genre', charts: newest };
    const events: LibraryFolder = { label: 'Events', charts: [], folders: [{ label: 'Pack', charts: newest }] };
    const offer = (lamps: Record<string, BestRecord['lamp']>) =>
      buildLibraryCategories({
        charts: [],
        favorites: NO_FAVORITES,
        explore: {
          newest: { charts: newest, moreId: 'newest' },
          folders: [view],
          packages: { packages: [{ label: 'Pack', charts: newest }] },
          events,
        },
        recordOf: ({ id }) => (lamps[id] === undefined ? undefined : { lamp: lamps[id] }),
      }).find(({ kind }) => kind === 'explore')?.folders;
    const folders = offer({ played: 'HARD', failed: 'FAILED' });
    expect(labels(folders)).toEqual(['New', 'Not played yet', 'By genre', 'Packages', 'Events']);
    expect(folders?.[1]).toMatchObject({ charts: [{ id: 'fresh' }], ordered: true, moreId: 'newest' });
    // With every chart played the folder stays, and says so.
    const none = offer({ played: 'HARD', failed: 'FAILED', fresh: 'EASY' })?.[1];
    expect(none).toMatchObject({ charts: [], emptyLabel: LABELS.nothingListed });
  });

  test("lists the offer's parts while they are read, in their own order, and the part read further", () => {
    const newest = [makeChart('b', 'Be-Music Registry/B'), makeChart('a', 'Be-Music Registry/A')];
    const root = buildLibraryCategories({
      charts: [],
      favorites: NO_FAVORITES,
      explore: { packages: { packages: [], loading: true }, newest: { charts: newest, moreId: 'newest' } },
    });
    const [newer, packages] = root.find((folder) => folder.kind === 'explore')?.folders ?? [];
    // Read but not arrived yet, the Packages are listed, saying so.
    expect(packages).toMatchObject({ label: LABELS.explorePackages, charts: [], loading: { label: LABELS.loading } });
    expect(newer).toMatchObject({ label: LABELS.exploreNewest, ordered: true, moreId: 'newest' });
    expect(newer?.loading).toBeUndefined();
  });

  test('lists favourite charts as marked and every chart of a favourite piece of music', () => {
    const charts = [
      makeChart('n', 'Song/X', { trackId: 't1' }),
      makeChart('h', 'Song/X', { trackId: 't1' }),
      makeChart('other', 'Song/Y', { trackId: 't2' }),
      makeChart('local-a', 'Folder/Z'),
      makeChart('local-b', 'Folder/Z'),
    ];
    const root = buildLibraryCategories({
      charts,
      favorites: { music: ['h', 'local-a'], charts: ['other', 'n', 'gone'] },
    });
    const favorites = root.find((folder) => folder.kind === 'favorites');
    expect(labels(favorites?.folders)).toEqual([LABELS.favoriteCharts, LABELS.favoriteMusic]);
    expect(favorites?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['other', 'n']);
    expect(favorites?.folders?.[1]?.charts.map((chart) => chart.id)).toEqual(['n', 'h', 'local-a', 'local-b']);
  });

  test('lists favourites and recent plays outside the library: offered and kept charts', () => {
    const owned = makeChart('owned', 'Pack/A', { trackId: 't0' });
    const offered = makeChart('offered', 'Be-Music Registry/O', { trackId: 't1' });
    const sibling = makeChart('sibling', 'Be-Music Registry/O', { trackId: 't1' });
    const kept = makeChart('kept', 'Be-Music Registry/K', { trackId: 't2' });
    const root = buildLibraryCategories({
      charts: [owned],
      favorites: { music: ['offered'], charts: ['kept', 'offered', 'gone'] },
      explore: { newest: { charts: [offered] } },
      kept: [kept, sibling],
      recentChartIds: ['kept', 'owned', 'offered'],
      recordOf: () => undefined,
    });
    const byKind = new Map(root.map((folder) => [folder.kind, folder]));
    const favorites = byKind.get('favorites')?.folders;
    expect(favorites?.[0]?.charts.map((chart) => chart.id)).toEqual(['kept', 'offered']);
    // The music marked lists every chart of it the player can reach, wherever it is listed.
    expect(favorites?.[1]?.charts.map((chart) => chart.id)).toEqual(['offered', 'sibling']);
    expect(byKind.get('recent')?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['kept', 'owned', 'offered']);
    // Kept charts stay out of the library, its levels and its records.
    expect(byKind.get('library')?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['owned']);
    expect(byKind.get('records')?.folders?.flatMap((folder) => folder.charts.map((chart) => chart.id))).toEqual([
      'owned',
    ]);
  });

  test('lists recent charts newest first, once each, leaving out the ones gone', () => {
    const charts = [makeChart('a', 'P/A'), makeChart('b', 'P/B')];
    const root = buildLibraryCategories({ charts, favorites: NO_FAVORITES, recentChartIds: ['b', 'gone', 'a', 'b'] });
    const recent = root.find((folder) => folder.kind === 'recent');
    expect(recent?.folders?.[0]?.charts.map((chart) => chart.id)).toEqual(['b', 'a']);
  });

  test('leaves out a host folder with nothing in it', () => {
    const root = buildLibraryCategories({
      charts: [],
      favorites: NO_FAVORITES,
      packages: [{ label: 'Empty', charts: [] }],
      sources: [{ label: 'server', kind: 'bemuse-server', charts: [], disabled: true }],
      // A difficulty table whose song list is read when its folder is opened.
      tables: [{ label: 'Table', kind: 'difficulty-table', charts: [], folders: [], moreId: 'table-songs:t' }],
    });
    expect(labels(root)).toEqual([LABELS.library, LABELS.tables, LABELS.origins]);
  });
});

describe('levelFolders', () => {
  test('groups by the level as written, in numeric order, then the charts without one', () => {
    const charts = [
      makeChart('a', 'P/A', { playLevel: 12 }),
      makeChart('b', 'P/B', { playLevel: 2 }),
      makeChart('c', 'P/C'),
      makeChart('d', 'P/D', { playLevel: '2' }),
      makeChart('e', 'P/E', { playLevel: '★3' }),
    ];
    const folders = levelFolders(charts);
    expect(labels(folders)).toEqual(['2', '12', '★3', LABELS.noLevel]);
    expect(folders[0]?.charts.map((chart) => chart.id)).toEqual(['b', 'd']);
  });
});

describe('recordFolders', () => {
  test('groups the charts by best lamp, worst first, a chart never played under NO PLAY', () => {
    const charts = [makeChart('a', 'P/A'), makeChart('b', 'P/B'), makeChart('c', 'P/C')];
    const lamps = new Map([
      ['a', 'FULL_COMBO'],
      ['c', 'FAILED'],
    ] as const);
    const folders = recordFolders(charts, (chart) => lamps.get(chart.id as 'a' | 'c'));
    expect(labels(folders)).toEqual(['NO PLAY', 'FAILED', 'FULL COMBO']);
    expect(recordFolders(charts, undefined)).toEqual([]);
  });
});

describe('chartMusicKey', () => {
  test('is the track when a catalog names one, else the chart directory', () => {
    expect(chartMusicKey(makeChart('a', 'P/A', { trackId: 't' }))).toBe('track:t');
    expect(chartMusicKey(makeChart('a', 'P/A'))).toBe('folder:test/P/A');
  });
});

describe('the categories as a library root', () => {
  const charts = [
    makeChart('b', 'Pack/B', { title: 'Beta', playLevel: 5 }),
    makeChart('a', 'Pack/A', { title: 'Alpha', playLevel: 1 }),
  ];
  const library: Library = {
    charts,
    rootFolders: buildLibraryCategories({ charts, favorites: NO_FAVORITES, sources: [{ label: 'Pack', charts }] }),
    searchWholeLibrary: true,
  };

  test('keeps the categories in their own order whatever the sort', () => {
    const state = createBrowseState({ list: { sort: 'TITLE' } });
    expect(browseEntries(library, state).map((entry) => (entry.kind === 'folder' ? entry.folder.label : ''))).toEqual([
      LABELS.library,
      LABELS.level,
      LABELS.origins,
    ]);
  });

  test('searches the whole library from inside a folder', () => {
    let state = createBrowseState();
    state = reduceBrowse(library, state, { type: 'jump', index: 1 }).state;
    state = reduceBrowse(library, state, { type: 'open' }).state;
    state = reduceBrowse(library, state, { type: 'open' }).state;
    expect(state.path.map((folder) => folder.label)).toEqual([LABELS.level, '1']);
    state = reduceBrowse(library, state, { type: 'search', text: 'beta' }).state;
    expect(browseEntries(library, state).map((entry) => (entry.kind === 'chart' ? entry.chart.id : ''))).toEqual(['b']);
  });

  test('finds a chart or folder of the player before the same one offered by the Registry', () => {
    const offered = makeChart('offered', 'Be-Music Registry/O');
    const only = makeChart('only', 'Be-Music Registry/P');
    const own: LibraryFolder = { label: 'Recent', charts: [], folders: [{ label: 'By title', charts: [offered] }] };
    const explore: LibraryFolder = {
      label: LABELS.explore,
      kind: 'explore',
      charts: [],
      folders: [{ label: 'By title', charts: [offered, only] }],
    };
    const both = { ...library, rootFolders: [explore, own] };
    expect(locateLibraryEntry(both, 'chart:offered')).toEqual(['Recent', 'By title']);
    expect(locateLibraryFolder(both, ['By title'])).toEqual(['Recent', 'By title']);
    expect(locateLibraryEntry(both, 'chart:only')).toEqual([LABELS.explore, 'By title']);
  });

  test('finds a chart from another tree where the library lists it first', () => {
    expect(locateLibraryEntry(library, 'chart:b')).toEqual([LABELS.library, 'All tracks']);
    expect(locateLibraryEntry(library, 'chart:none')).toBeUndefined();
    // A position from the LR2 tree (the chart folder Pack) is not there: the chart is found in the library.
    const { state } = restoreBrowse(library, { folderPath: ['Nowhere'], cursors: [0, 1], focusKey: 'chart:a' });
    expect(state.path.map((folder) => folder.label)).toEqual([LABELS.library, 'All tracks']);
    expect(captureBrowse(library, state).focusKey).toBe('chart:a');
  });

  test('opens a folder from another tree where this one lists it', () => {
    // A dropped folder, or a position saved on the LR2 screen: the chart folder Pack, under Added from here.
    expect(locateLibraryFolder(library, ['Pack'])).toEqual([LABELS.origins, LABELS.sources, 'Pack']);
    expect(locateLibraryFolder(library, ['Other', 'Pack'])).toBeUndefined();
    expect(locateLibraryFolder(library, [])).toBeUndefined();
    const dropped = restoreBrowse(library, { folderPath: ['Pack'], cursors: [0, 1] }).state;
    expect(dropped.path.map((folder) => folder.label)).toEqual([LABELS.origins, LABELS.sources, 'Pack']);
    expect(captureBrowse(library, dropped).focusKey).toBe('chart:a');
    const focused = restoreBrowse(library, { folderPath: ['Pack'], cursors: [0, 0], focusKey: 'chart:a' }).state;
    expect(focused.path.map((folder) => folder.label)).toEqual([LABELS.origins, LABELS.sources, 'Pack']);
    expect(captureBrowse(library, focused).focusKey).toBe('chart:a');
    // And back: the LR2 tree lists Pack at its root.
    const lr2: Library = { charts };
    const back = restoreBrowse(lr2, {
      folderPath: [LABELS.origins, LABELS.sources, 'Pack'],
      cursors: [0, 0, 0, 0],
      focusKey: 'chart:a',
    });
    expect(back.state.path.map((folder) => folder.label)).toEqual(['Pack']);
  });

  test('looks for a linked chart elsewhere only when asked to', () => {
    const position = { folderPath: [LABELS.level, '5'], cursors: [1, 0], focusKey: 'chart:a' };
    expect(captureBrowse(library, restoreBrowse(library, position).state).focusKey).toBe('chart:b');
    const linked = restoreBrowse(library, { ...position, locate: true }).state;
    expect(linked.path.map((folder) => folder.label)).toEqual([LABELS.library, 'All tracks']);
    expect(captureBrowse(library, linked).focusKey).toBe('chart:a');
  });
});

describe('buildLibrarySearchSections', () => {
  test('searches indexed source charts without opening their folders', () => {
    const owned = makeChart('owned', 'Pack');
    const trial = makeChart('trial', 'Pack');
    const source = {
      label: 'Pack',
      charts: [],
      descendantCharts: [owned, trial, trial],
      get folders(): never {
        throw new Error('Opened an indexed folder');
      },
    };
    const input = { charts: [owned], favorites: NO_FAVORITES, sources: [source] };
    expect(buildLibrarySearchSections(input).external).toEqual([trial]);
    expect(labels(buildLibraryCategories(input))).toContain(LABELS.origins);
  });

  test('includes nested registered folders once and leaves out unregistered discovery offers', () => {
    const owned = makeChart('owned', 'Pack');
    const outside = makeChart('trial', 'Pack');
    const table = makeChart('table', 'Table');
    const sections = buildLibrarySearchSections({
      charts: [owned, outside],
      trialChartIds: new Set(['trial']),
      packages: [{ label: 'Pack', charts: [owned, outside] }],
      tables: [{ label: 'Table', charts: [], folders: [{ label: 'Level', charts: [outside, table] }] }],
    });
    expect(sections.external).toEqual([outside, table]);
  });
  test('lists the charts outside the library played lately, newest first, with the Registry search', () => {
    const inLibrary = makeChart('lib', 'Pack');
    const tried = makeChart('tried', 'Reg');
    const kept = makeChart('kept', 'Reg');
    const registry = { query: 'x', state: 'searching' as const, charts: [] };
    const sections = buildLibrarySearchSections({
      charts: [inLibrary, tried],
      trialChartIds: new Set(['tried']),
      recentChartIds: ['lib', 'kept', 'gone', 'tried'],
      kept: [kept],
      registrySearch: registry,
    });
    expect([...sections.outside]).toEqual(['tried']);
    // A chart of the library is found by the library's part, and a chart no longer listed is left out.
    expect(sections.recent.map((chart) => chart.id)).toEqual(['kept', 'tried']);
    expect(sections.registry).toBe(registry);
    expect(sections.labels).toMatchObject({ recent: 'Recently played', registry: 'Be-Music Registry' });
    expect(buildLibrarySearchSections({ charts: [] })).not.toHaveProperty('registry');
    // A chart that can no longer be reached is listed by the row standing for it, unless the library holds it.
    const gone = makeChart('gone', 'Gone', { availability: 'unavailable' });
    const standIn = makeChart('lib', 'Gone', { availability: 'unavailable' });
    const withGone = buildLibrarySearchSections({
      charts: [inLibrary],
      recentChartIds: ['gone', 'lib'],
      recentPlays: [gone, standIn],
    });
    expect(withGone.recent).toEqual([gone]);
  });
});

test('Recently added lists current members by known date without changing play history or ties', () => {
  const charts = ['a', 'b', 'c', 'd', 'trial', 'unknown'].map((id) => makeChart(id, 'Pack'));
  const input = { charts, favorites: NO_FAVORITES, recentChartIds: ['trial', 'a'], trialChartIds: new Set(['trial']) };
  const addedAtByChart = new Map([
    ['a', 1],
    ['b', 2],
    ['c', 2],
    ['trial', 3],
    ['unknown', NaN],
  ]);
  const recent = buildLibraryCategories({ ...input, addedAtByChart }).find((folder) => folder.kind === 'recent')!;
  expect(recent.folders?.map((folder) => [folder.label, folder.charts.map((chart) => chart.id)])).toEqual([
    ['Recently played', ['trial', 'a']],
    ['Recently added', ['b', 'c', 'a']],
  ]);
  expect(recent.folders?.[1]?.ordered).toBe(true);
  expect(buildLibraryCategories(input).find((folder) => folder.kind === 'recent')?.folders).toHaveLength(1);
});
