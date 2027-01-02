import {
  browseEntries,
  reduceBrowse,
  browseCursor,
  captureBrowse,
  createBrowseState,
  libraryEntryKey,
  type BrowseSnapshot,
  type BrowseState,
} from '@be-music/player-scene-model';
import { describe, expect, it } from 'vite-plus/test';
import { KeyPositions, openLibrary, restoreSelectBrowse, SELECT_POLICIES } from './select-policy.ts';
import { makeChart, makeCollection, makeCourse, makeCourseFolder } from './test-support.ts';

const LR2 = SELECT_POLICIES.lr2;
const BEATORAJA = SELECT_POLICIES.beatoraja;

describe('SELECT_POLICIES', () => {
  it('stabilizes Discover while open, updates delivery status and uses the new order on re-entry', () => {
    const folder = (ids: string[]) => ({
      label: 'Discover',
      kind: 'explore' as const,
      charts: [],
      folders: [{ label: 'New', ordered: true as const, charts: ids.map((id) => makeChart(id, 'Pack')) }],
    });
    const old = folder(['a', 'b', 'c']);
    const fresh = folder(['d', 'b', 'a']);
    fresh.folders[0]!.charts[1]!.availability = 'unavailable';
    const current = { ...createBrowseState(), path: [old, old.folders[0]!], cursors: [0, 0, 1] };
    const previous = { ...makeCollection([]), rootFolders: [old] };
    const snapshot = captureBrowse(previous, current);
    const library = { ...makeCollection([]), rootFolders: [fresh] };
    const policy = SELECT_POLICIES['built-in'];
    const { state } = restoreSelectBrowse(library, snapshot, current, policy, previous);
    expect(browseEntries(library, state).map((e) => e.kind === 'chart' && e.chart.id)).toEqual(['a', 'b', 'd']);
    expect(browseEntries(library, state)[browseCursor(state)]).toMatchObject({
      chart: { id: 'b', availability: 'unavailable' },
    });
    const reentered = restoreSelectBrowse(library, snapshot, createBrowseState(), policy);
    expect(reentered.state.path.at(-1)?.charts.map((c) => c.id)).toEqual(['d', 'b', 'a']);
  });
  it('sorts the groups of a view read whole as they arrive, on the same bar', () => {
    const view = (groups: string[], more: object) => {
      const folders = groups.map((label) => ({ label, charts: [makeChart(label, 'Pack')] }));
      const byTitle = { label: 'By title', ordered: true as const, charts: [], folders, ...more };
      return { label: 'Registry', kind: 'explore' as const, charts: [], folders: [byTitle] };
    };
    const old = view(['B', 'D'], { moreId: 'newest', readWhole: true });
    const previous = { ...makeCollection([]), rootFolders: [old] };
    const current = { ...createBrowseState(), path: [old, old.folders[0]!], cursors: [0, 0, 1] };
    const library = { ...makeCollection([]), rootFolders: [view(['A', 'B', 'C', 'D'], {})] };
    const snapshot = captureBrowse(previous, current);
    const { state } = restoreSelectBrowse(library, snapshot, current, SELECT_POLICIES['built-in'], previous);
    const shown = browseEntries(library, state).map((e) => e.kind === 'folder' && e.folder.label);
    expect(shown).toEqual(['A', 'B', 'C', 'D']);
    expect(shown[browseCursor(state)]).toBe('D');
  });
  it.each(['library', 'level', 'origins'] as const)(
    'preserves visible %s order only until a manual sort or exit',
    (kind) => {
      const folder = (ids: string[]) => ({ label: 'Pack', kind, charts: ids.map((id) => makeChart(id, 'Pack')) });
      const old = folder(['c', 'b']);
      const fresh = folder(['a', 'b', 'c']);
      const previous = { ...makeCollection(old.charts), rootFolders: [old] };
      const library = { ...makeCollection(fresh.charts), rootFolders: [fresh] };
      const current = { ...createBrowseState({ list: { sort: 'TITLE' } }), path: [old], cursors: [0, 1] };
      const snapshot = captureBrowse(previous, current);
      const { state } = restoreSelectBrowse(library, snapshot, current, SELECT_POLICIES['built-in'], previous);
      const ids = (view: typeof state) => browseEntries(library, view).map((e) => e.kind === 'chart' && e.chart.id);
      expect(ids(state)).toEqual(['b', 'c', 'a']);
      expect(ids(state)[browseCursor(state)]).toBe('c');
      const sorted = reduceBrowse(library, state, { type: 'list', options: { sort: 'OFF' } }).state;
      expect(ids(sorted)).toEqual(['a', 'b', 'c']);
      expect(ids(sorted)[browseCursor(sorted)]).toBe('c');
      expect(reduceBrowse(library, state, { type: 'close' }).state.retainedOrder).toBeUndefined();
    },
  );
  it('opens the related grades and restores the table level and chart on return', () => {
    const level = { label: '★1', charts: [makeChart('chart', 'Pack')] };
    const table = { label: 'Event', kind: 'difficulty-table' as const, charts: [], folders: [level] };
    const tables = { label: 'Tables', kind: 'difficulty-table' as const, charts: [], folders: [table] };
    const grades = { ...makeCourseFolder('Event', [makeCourse('Dan')]), kind: 'difficulty-table' as const };
    const courses = { label: 'Courses', kind: 'courses' as const, charts: [], folders: [grades] };
    const library = {
      ...makeCollection(level.charts),
      rootFolders: [{ label: 'Library', kind: 'library' as const, charts: level.charts }, tables, courses],
    };
    const music = { ...createBrowseState(), path: [tables, table, level], cursors: [1, 0, 0, 0] };
    const positions = new KeyPositions();
    expect(positions.toggle(library, music)).toMatchObject({ folderPath: ['Courses', 'Event'] });
    const back = positions.toggle(library, { ...createBrowseState(), path: [courses, grades], cursors: [2, 0, 0] });
    expect(back).toMatchObject({
      folderPath: ['Tables', 'Event', '★1'],
      focusKey: captureBrowse(library, music).focusKey,
    });
  });

  it('has the built-in screens follow LR2 over categories, and beatoraja leave at the root', () => {
    expect(SELECT_POLICIES['built-in']).toEqual({ ...LR2, openSingleFolder: false, layout: 'categories' });
    expect(LR2).toEqual({
      atRoot: 'stay',
      openSingleFolder: true,
      listOptions: 'play-options',
      keys: 'lr2',
      folderCursorCue: true,
      layout: 'folders',
    });
    expect(BEATORAJA).toEqual({
      atRoot: 'exit',
      openSingleFolder: false,
      listOptions: 'browse',
      keys: 'beatoraja',
      folderCursorCue: false,
      layout: 'folders',
    });
  });
});

describe('openLibrary', () => {
  const courses = makeCourseFolder('courses', [makeCourse('dan')]);

  it('opens the one chart folder of a library, course folders aside', () => {
    const library = makeCollection([makeChart('a', 'pack'), makeChart('b', 'pack')], [courses]);
    const state = openLibrary(library, LR2, { searchText: 'a' });
    expect(state.path.map((folder) => folder.label)).toEqual(['pack']);
    expect(state.cursors).toEqual([0, 0]);
    expect(state.searchText).toBe('a');
  });

  it('stays at the root of a library of several chart folders, or under a policy that does not open one', () => {
    const several = makeCollection([makeChart('a', 'one'), makeChart('b', 'two')]);
    expect(openLibrary(several, LR2).path).toEqual([]);
    const single = makeCollection([makeChart('a', 'pack')]);
    expect(openLibrary(single, BEATORAJA).path).toEqual([]);
  });

  it('stays at the root of an empty library', () => {
    expect(openLibrary(makeCollection([]), LR2)).toEqual(createBrowseState());
  });

  it('stays at the root when the only folder is an unavailable server', () => {
    expect(openLibrary({ charts: [], bemuseServerFolders: ['Bemuse Alpha'] }, LR2).path).toEqual([]);
  });
});

describe('restoreSelectBrowse', () => {
  const library = makeCollection(
    [makeChart('a', 'pack'), makeChart('b', 'pack'), makeChart('c', 'other')],
    [makeCourseFolder('courses', [makeCourse('dan')])],
  );

  it('keeps the list options in force when the play options hold them, and takes the snapshot’s otherwise', () => {
    const current = createBrowseState({ list: { sort: 'TITLE' } });
    const snapshot = { folderPath: ['pack'], cursors: [1, 0], list: { sort: 'LEVEL' as const } };
    expect(restoreSelectBrowse(library, snapshot, current, LR2).state.list.sort).toBe('TITLE');
    expect(restoreSelectBrowse(library, snapshot, current, BEATORAJA).state.list.sort).toBe('LEVEL');
    const { list: _list, ...noList } = snapshot;
    expect(restoreSelectBrowse(library, noList, current, BEATORAJA).state.list.sort).toBe('TITLE');
  });

  it('keeps the search in force when the snapshot names none', () => {
    const current = createBrowseState({ searchText: 'Fixture' });
    expect(restoreSelectBrowse(library, { folderPath: [], cursors: [0] }, current, LR2).state.searchText).toBe(
      'Fixture',
    );
    expect(
      restoreSelectBrowse(library, { folderPath: [], cursors: [0], searchText: '' }, current, LR2).state.searchText,
    ).toBe('');
  });

  it('restores a position it captured', () => {
    const current = restoreSelectBrowse(library, { folderPath: ['pack'], cursors: [1, 1] }, createBrowseState(), LR2);
    const again = restoreSelectBrowse(library, captureBrowse(library, current.state), createBrowseState(), LR2);
    expect(again.restoredDepth).toBe(1);
    expect(browseCursor(again.state)).toBe(1);
  });

  describe('on a link’s chart', () => {
    const target = makeChart('b', 'pack', { difficulty: 4 });
    const listed = makeCollection([makeChart('a', 'pack', { difficulty: 4 }), target]);
    const focusKey = libraryEntryKey({ kind: 'chart', chart: target });
    const link = { folderPath: ['gone'], cursors: [0, 0], focusKey, locate: true as const };
    const open = (current: BrowseState, snapshot: BrowseSnapshot = link, policy = LR2) => {
      const { state } = restoreSelectBrowse(listed, snapshot, current, policy);
      const entry = browseEntries(listed, state)[browseCursor(state)];
      return { key: entry && libraryEntryKey(entry), searchText: state.searchText, list: state.list };
    };

    it.each([
      [{ difficultyFilter: 'NORMAL' }, { keysFilter: 'ALL', difficultyFilter: 'ALL' }],
      [{ keysFilter: 'KEYS_14' }, { keysFilter: 'ALL', difficultyFilter: 'ALL' }],
      [
        { keysFilter: 'KEYS_14', difficultyFilter: 'HYPER' },
        { keysFilter: 'ALL', difficultyFilter: 'ALL' },
      ],
      [
        { keysFilter: 'KEYS_7', difficultyFilter: 'NORMAL' },
        { keysFilter: 'KEYS_7', difficultyFilter: 'ALL' },
      ],
    ] as const)('clears of %o what hides it', (list, left) => {
      for (const policy of [LR2, BEATORAJA]) {
        expect(open(createBrowseState({ list }), link, policy)).toMatchObject({ key: focusKey, list: left });
      }
    });

    it('clears the search that hides it, and keeps the filters that do not', () => {
      const current = createBrowseState({ searchText: 'zz', list: { keysFilter: 'KEYS_7' } });
      expect(open(current)).toMatchObject({ key: focusKey, searchText: '', list: { keysFilter: 'KEYS_7' } });
    });

    it('keeps the filters when the library does not list it, and for a position that is not a link’s', () => {
      const current = createBrowseState({ list: { keysFilter: 'KEYS_14' } });
      expect(open(current, { ...link, focusKey: 'chart:none' }).list.keysFilter).toBe('KEYS_14');
      const { locate: _locate, ...place } = link;
      expect(open(current, place).list.keysFilter).toBe('KEYS_14');
      // The other key a link gives for its chart will do.
      const { list } = open(createBrowseState(), { ...link, focusKey: 'chart:none', otherFocusKey: focusKey });
      expect(list.keysFilter).toBe('ALL');
    });
  });
});

it('keeps separate sort choices for matching leaf names, skipping ordered folders and searches', () => {
  const positions = new KeyPositions();
  const folder = (label: string) => ({ label, charts: [] });
  const state = { ...createBrowseState(), path: [folder('A'), folder('Songs')] };
  const other = { ...state, path: [folder('B'), folder('Songs')] };
  positions.rememberSort(state, 'TITLE');
  positions.rememberSort(other, 'LEVEL');
  positions.rememberSort({ ...state, searchText: 'query' }, 'ARTIST');
  positions.rememberSort({ ...other, path: [folder('B'), { ...folder('Songs'), ordered: true }] }, 'ARTIST');
  expect(positions.folderSort(state)).toBe('TITLE');
  expect(positions.folderSort(other)).toBe('LEVEL');
  for (let i = 0; i < 140; i++) positions.rememberSort({ ...state, path: [folder(String(i))] }, 'LEVEL');
  expect(positions.snapshot().folderSorts).toHaveLength(128);
  expect(positions.folderSort(state)).toBe('OFF');
});

it('keeps the focused chart during a disconnect and prioritizes local files on re-entry', () => {
  const collection = (offline: boolean) => {
    const remote = makeChart('A', 'Pack');
    remote.availability = 'online';
    if (offline) {
      remote.availability = 'unavailable';
      remote.unavailableReason = 'offline';
    }
    const charts = [remote, makeChart('B', 'Pack')];
    return { ...makeCollection(charts), rootFolders: [{ kind: 'library' as const, label: 'Library', charts }] };
  };
  const previous = collection(false);
  const library = collection(true);
  const current = reduceBrowse(previous, createBrowseState(), { type: 'open' }).state;
  const place = captureBrowse(previous, current);
  const { state } = restoreSelectBrowse(library, place, current, SELECT_POLICIES['built-in'], previous);
  expect(captureBrowse(library, state).focusKey).toBe('chart:A');
  expect(browseCursor(state)).toBe(0);
  const closed = reduceBrowse(library, state, { type: 'close' }).state;
  const reopened = reduceBrowse(library, closed, { type: 'open' }).state;
  expect(captureBrowse(library, reopened).focusKey).toBe('chart:B');
  const online = collection(false);
  const back = restoreSelectBrowse(
    online,
    captureBrowse(library, reopened),
    reopened,
    SELECT_POLICIES['built-in'],
    library,
  ).state;
  expect(captureBrowse(online, back).focusKey).toBe('chart:B');
  expect(browseCursor(back)).toBe(0);
  const parent = reduceBrowse(online, back, { type: 'close' }).state;
  const restored = reduceBrowse(online, parent, { type: 'open' }).state;
  expect(captureBrowse(online, restored).focusKey).toBe('chart:A');
});

it('cycles through generic counts in the loaded library once each and drops them on refresh', () => {
  const positions = new KeyPositions();
  const rows = [70, 6, 6, 0, 71, 7].map((keys, i) => makeChart(String(i), 'pack', { modeHint: `generic-${keys}keys` }));
  const library = makeCollection(rows);
  expect(positions.nextFilter(library, 'KEYS_48', 1)).toBe('KEYS_6');
  expect(positions.nextFilter(library, 'KEYS_6', 1)).toBe('KEYS_70');
  expect(positions.nextFilter(library, 'KEYS_70', 1)).toBe('ALL');
  expect(positions.nextFilter(library, 'ALL', -1)).toBe('KEYS_70');
  expect(positions.nextFilter(makeCollection([]), 'KEYS_48', 1)).toBe('ALL');
});

it('cycles through the key counts BMS charts declare with #4K, #6K and #8K', () => {
  const positions = new KeyPositions();
  const rows = ([4, 8, undefined] as const).map((keyMode, i) => {
    const row = makeChart(String(i), 'pack');
    if (keyMode !== undefined) row.chart.bms.keyMode = keyMode;
    return row;
  });
  const library = makeCollection(rows);
  expect(positions.nextFilter(library, 'KEYS_48', 1)).toBe('KEYS_4');
  expect(positions.nextFilter(library, 'KEYS_4', 1)).toBe('KEYS_8');
  expect(positions.nextFilter(library, 'KEYS_8', 1)).toBe('ALL');
});

it('separates sibling folders with identical labels after reordering', () => {
  const positions = new KeyPositions();
  const a = makeCourseFolder('Dan', [makeCourse('A')]);
  const b = makeCourseFolder('Dan', [makeCourse('B')]);
  const state = { ...createBrowseState(), path: [a] };
  const other = { ...state, path: [b] };
  const library = { charts: [], rootFolders: [a, b] };
  positions.rememberSort(state, 'TITLE', library);
  positions.rememberSort(other, 'LEVEL', library);
  const restored = new KeyPositions(undefined, positions.snapshot().folderSorts);
  library.rootFolders.reverse();
  expect(restored.folderSort(other, library)).toBe('LEVEL');
  expect(restored.folderSort(state, library)).toBe('TITLE');
});

it('isolates same-name packages even if both start with the same chart', () => {
  const shared = makeChart('shared', 'pack');
  const a = { label: 'Pack', charts: [shared, makeChart('a', 'pack')] };
  const b = { label: 'Pack', charts: [shared, makeChart('b', 'pack')] };
  const library = { charts: [], rootFolders: [a, b] };
  const first = { ...createBrowseState(), path: [a] };
  const second = { ...first, path: [b] };
  const positions = new KeyPositions();
  positions.rememberSort(first, 'TITLE', library);
  positions.rememberSort(second, 'ARTIST', library);
  library.rootFolders.reverse();
  expect(positions.folderSort(first, library)).toBe('TITLE');
  expect(positions.folderSort(second, library)).toBe('ARTIST');
});

it('restores nested category positions after restarting without reapplying the local filter', () => {
  const a = makeChart('a', 'Pack');
  const b = makeChart('b', 'Pack');
  const child = { label: 'Pack', charts: [a, b] };
  const sources = { label: 'Sources', kind: 'sources' as const, charts: [], folders: [child] };
  const libraryRoot = { label: 'Library', kind: 'library' as const, charts: [a, b] };
  const library = { charts: [a, b], rootFolders: [sources, libraryRoot] };
  const positions = new KeyPositions();
  const current = {
    ...createBrowseState(),
    path: [sources, child],
    cursors: [0, 0, 1],
    folderFilter: { text: '', source: '', playableOnly: false },
  };
  positions.category(library, current, 1);
  const saved = positions.snapshot();
  const next = new KeyPositions(undefined, undefined, saved.folderPositions);
  const here = { ...createBrowseState(), path: [libraryRoot], cursors: [1, 0] };
  expect(next.category(library, here, -1)).toEqual({
    folderPath: ['Sources', 'Pack'],
    cursors: [0, 0, 1],
    focusKey: 'chart:b',
  });
  expect(next.category(library, { ...here, list: { ...here.list, keysFilter: 'KEYS_7' } }, -1)?.folderPath).toEqual([
    'Sources',
  ]);
});
