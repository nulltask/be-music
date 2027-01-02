import { describe, expect, test } from 'vite-plus/test';
import type { Library, LibraryEntry, LibraryFolder } from '../library/entries.ts';
import { makeChart, makeChartWith, makeCourse, makeCourseFolder } from '../test-support/library.ts';
import { captureBrowse, restoreBrowse } from './snapshot.ts';
import {
  browseCursor,
  browseEntries,
  browseHiddenOfflineCount,
  libraryFolderKey,
  browseFolder,
  browseWantsMore,
  createBrowseState,
  focusedChart,
  focusedCourse,
  focusedEntry,
  isFavorite,
  reduceBrowse,
  wrappedCursorDelta,
  type BrowseCommand,
  type BrowseState,
} from './state.ts';

const labels = (entries: readonly LibraryEntry[]): string[] =>
  entries.map((entry) =>
    entry.kind === 'folder' ? entry.folder.label : entry.kind === 'chart' ? entry.chart.id : entry.course.id,
  );

/** Two chart folders (`Alpha`: a1, a2, a3; `Beta`: b1) and a course folder (`Dan`: first, second, third). */
function makeLibrary(): Library {
  return {
    charts: [
      makeChart('a1', 'Alpha/x', { title: 'Ignition', artist: 'YAMD' }),
      makeChart('a2', 'Alpha/x', { title: 'Sleepless' }),
      makeChart('a3', 'Alpha/y', { title: 'Lapis' }),
      makeChart('b1', 'Beta/z', { title: 'Hikari' }),
    ],
    courseFolders: [makeCourseFolder('Dan', [makeCourse('first'), makeCourse('second'), makeCourse('third 10th')])],
  };
}

/** Applies commands in order and returns the last state. */
function run(library: Library, state: BrowseState, ...commands: BrowseCommand[]): BrowseState {
  return commands.reduce((current, command) => reduceBrowse(library, current, command).state, state);
}

describe('folder filters', () => {
  test('matches decimal chart levels above 12 without interpreting table labels as numbers', () => {
    const library: Library = {
      charts: ['13.5', '★14', '', '14+', '16', '15'].map((level, index) =>
        makeChart(String(index), 'Pack/x', { playLevel: level }),
      ),
    };
    const filter = { text: '', source: '', playableOnly: false, minLevel: 13.5, maxLevel: 15 };
    const state = run(library, createBrowseState(), { type: 'open' }, { type: 'folder-filter', filter });
    expect(labels(browseEntries(library, state))).toEqual(['0', '5']);
    expect(restoreBrowse(library, captureBrowse(library, state)).state.folderFilter).toEqual(filter);
  });

  test('combines exact clear lamp and DJ level without treating missing records as NO PLAY', () => {
    const library: Library = {
      ...makeLibrary(),
      chartFilterRecord: (chart) => (chart.id === 'a1' ? { score: { clear: 6, exscore: 178, notes: 100 } } : {}),
    };
    const opened = run(library, createBrowseState(), { type: 'open' });
    const filter = { text: '', source: '', playableOnly: false, lamp: 'HARD', djLevel: 'AAA' } as const;
    const matches = run(library, opened, { type: 'folder-filter', filter });
    expect(labels(browseEntries(library, matches))).toEqual(['a1']);
    for (const change of [{ djLevel: 'AA' }, { lamp: 'NORMAL' }, { lamp: 'NO_PLAY', djLevel: undefined }] as const) {
      const next = run(library, opened, { type: 'folder-filter', filter: { ...filter, ...change } });
      expect(browseEntries(library, next)).toEqual([]);
    }
  });

  test('filters initial BPM and notes inclusively and keeps unknown totals out of bounded results', () => {
    const library = makeLibrary();
    library.charts[0]!.catalogStats = { bpm: { initial: 135.5, min: 80, max: 200 }, noteCount: 32 };
    library.charts[1]!.availability = 'trial';
    library.charts[1]!.totalNotes = 0;
    const opened = run(library, createBrowseState(), { type: 'open' });
    const filter = {
      text: '',
      source: '',
      playableOnly: false,
      minBPM: 135.5,
      maxBPM: 135.5,
      minNotes: 32,
      maxNotes: 32,
    };
    const filtered = run(library, opened, { type: 'folder-filter', filter });
    expect(browseEntries(library, filtered)).toHaveLength(1);
    expect(focusedChart(library, filtered)?.id).toBe(library.charts[0]!.id);
    expect(restoreBrowse(library, captureBrowse(library, filtered)).state.folderFilter).toEqual(filter);
    const zero = run(library, opened, {
      type: 'folder-filter',
      filter: { text: '', source: '', playableOnly: false, maxNotes: 0 },
    });
    expect(labels(browseEntries(library, zero))).not.toContain('a2');
  });

  test('limits text, source and playability to the open chart folder, retaining focus and clearing conditions on exit', () => {
    const library = makeLibrary();
    library.charts[0]!.sourceLabel = 'Imported';
    library.charts[1]!.sourceLabel = 'Imported';
    library.charts[0]!.availability = 'unavailable';
    const opened = run(library, createBrowseState(), { type: 'open' }, { type: 'jump', index: 1 });
    const filter = { text: '', source: 'IMPORTED', playableOnly: true };
    const filtered = run(library, opened, { type: 'folder-filter', filter });
    expect(labels(browseEntries(library, filtered))).toEqual(['a2']);
    expect(focusedChart(library, filtered)?.id).toBe('a2');
    const restored = restoreBrowse(library, captureBrowse(library, filtered)).state;
    expect(labels(browseEntries(library, restored))).toEqual(['a2']);
    const empty = run(library, filtered, { type: 'folder-filter', filter: { ...filter, text: 'Hikari' } });
    expect(browseEntries(library, empty)).toEqual([]);
    expect(run(library, empty, { type: 'search', text: 'Hikari' }).folderFilter).toBeUndefined();
    const reset = run(library, filtered, { type: 'folder-filter', filter: undefined });
    expect(browseCursor(reset)).toBe(1);
    const sibling = run(library, filtered, { type: 'close' }, { type: 'jump', index: 1 }, { type: 'open' });
    expect(sibling.folderFilter).toBeUndefined();
    expect(labels(browseEntries(library, sibling))).toEqual(['b1']);
  });
});

describe('browse list', () => {
  const library = makeLibrary();

  test('lists the chart folders, then the course folders, at the root', () => {
    expect(labels(browseEntries(library, createBrowseState()))).toEqual(['Alpha', 'Beta', 'Dan']);
  });

  test('lists the charts of a chart folder and the courses of a course folder', () => {
    const inAlpha = run(library, createBrowseState(), { type: 'open' });
    expect(labels(browseEntries(library, inAlpha))).toEqual(['a1', 'a2', 'a3']);
    const inDan = run(library, createBrowseState(), { type: 'jump', index: 2 }, { type: 'open' });
    expect(labels(browseEntries(library, inDan))).toEqual(['first', 'second', 'third 10th']);
  });

  test('reuses the list while only the cursor moves', () => {
    const state = createBrowseState();
    const moved = run(library, state, { type: 'move', delta: 1 });
    expect(browseEntries(library, moved)).toBe(browseEntries(library, state));
  });

  test('reads the bar, chart and course under the cursor', () => {
    const root = createBrowseState();
    expect(focusedEntry(library, root)?.kind).toBe('folder');
    // A folder bar is no chart, as beatoraja reads none there (the info panels go blank).
    expect(focusedChart(library, root)).toBeUndefined();
    const inAlpha = run(library, root, { type: 'open' }, { type: 'move', delta: 1 });
    expect(focusedChart(library, inAlpha)?.id).toBe('a2');
    const inDan = run(library, root, { type: 'jump', index: 2 }, { type: 'open' });
    expect(focusedCourse(library, inDan)?.id).toBe('first');
  });
});

describe('cursor', () => {
  const library = makeLibrary();

  test('wraps past either end of the list, and reports the step asked for so a wrap slides the way the key points', () => {
    const last = reduceBrowse(library, createBrowseState(), { type: 'move', delta: -1 });
    expect(browseCursor(last.state)).toBe(2);
    expect(last.event).toEqual({ kind: 'cursor', from: 0, to: 2, delta: -1 });
    const first = reduceBrowse(library, last.state, { type: 'move', delta: 1 });
    expect(browseCursor(first.state)).toBe(0);
    expect(first.event).toEqual({ kind: 'cursor', from: 2, to: 0, delta: 1 });
  });

  test('moves several bars at once modulo the list length', () => {
    expect(browseCursor(run(library, createBrowseState(), { type: 'move', delta: 10 }))).toBe(1);
  });

  test('jumps to a bar clamped to the list, animating the shortest way around', () => {
    const end = reduceBrowse(library, createBrowseState(), { type: 'jump', index: 99 });
    expect(browseCursor(end.state)).toBe(2);
    expect(end.event).toEqual({ kind: 'cursor', from: 0, to: 2, delta: -1 });
    expect(browseCursor(run(library, end.state, { type: 'jump', index: -4 }))).toBe(0);
  });

  test('picks a random bar other than the focused one from the draw it is given', () => {
    const state = createBrowseState();
    expect(browseCursor(run(library, state, { type: 'random', value: 0.99 }))).toBe(2);
    // The draw lands on the focused bar: the next one is taken, so the player sees the cursor move.
    expect(browseCursor(run(library, state, { type: 'random', value: 0.1 }))).toBe(1);
    const alone = { charts: [makeChart('only', 'Solo/x')] };
    expect(reduceBrowse(alone, createBrowseState(), { type: 'random', value: 0.5 }).event).toEqual({ kind: 'none' });
  });

  test('does nothing on an empty list', () => {
    const empty = { charts: [] };
    expect(reduceBrowse(empty, createBrowseState(), { type: 'move', delta: 1 }).event).toEqual({ kind: 'none' });
    expect(reduceBrowse(empty, createBrowseState(), { type: 'jump', index: 3 }).event).toEqual({ kind: 'none' });
  });
});

describe('folders', () => {
  const library = makeLibrary();

  test('keeps an unavailable server folder focused when asked to open it', () => {
    const pending = { charts: [], bemuseServerFolders: ['Bemuse Alpha'] };
    const state = createBrowseState();
    expect(reduceBrowse(pending, state, { type: 'open' })).toEqual({ state, event: { kind: 'none' } });
  });

  test('opens the focused folder at its first bar and backs out onto the folder bar it was opened from', () => {
    const onBeta = run(library, createBrowseState(), { type: 'move', delta: 1 });
    const opened = reduceBrowse(library, onBeta, { type: 'open' });
    expect(opened.event).toMatchObject({ kind: 'folder-opened', folder: { label: 'Beta' } });
    expect(browseFolder(opened.state)?.label).toBe('Beta');
    expect(opened.state.cursors).toEqual([1, 0]);
    const closed = reduceBrowse(library, opened.state, { type: 'close' });
    expect(closed.event).toMatchObject({ kind: 'folder-closed', folder: { label: 'Beta' } });
    expect(closed.state.path).toEqual([]);
    expect(browseCursor(closed.state)).toBe(1);
  });

  test('backs out of a course folder onto the course folder bar', () => {
    const inDan = run(
      library,
      createBrowseState(),
      { type: 'jump', index: 2 },
      { type: 'open' },
      { type: 'move', delta: 2 },
    );
    expect(browseCursor(run(library, inDan, { type: 'close' }))).toBe(2);
  });

  test('opens a folder of folders, then a folder in it, and backs out one level at a time', () => {
    const nested: Library = {
      charts: [makeChart('a1', 'Alpha/x')],
      courseFolders: [
        {
          label: 'Registry',
          charts: [],
          folders: [
            makeCourseFolder('Course', [makeCourse('c1')]),
            { label: 'Artist', charts: [], folders: [{ label: 'Someone', charts: [makeChart('r1', 'Registry/x')] }] },
          ],
        },
      ],
    };
    const inRegistry = run(nested, createBrowseState(), { type: 'jump', index: 1 }, { type: 'open' });
    expect(labels(browseEntries(nested, inRegistry))).toEqual(['Course', 'Artist']);
    const inArtist = run(nested, inRegistry, { type: 'move', delta: 1 }, { type: 'open' }, { type: 'open' });
    expect(inArtist.path.map((folder) => folder.label)).toEqual(['Registry', 'Artist', 'Someone']);
    expect(labels(browseEntries(nested, inArtist))).toEqual(['r1']);
    const back = run(nested, inArtist, { type: 'close' }, { type: 'close' });
    expect(browseFolder(back)?.label).toBe('Registry');
    expect(browseCursor(back)).toBe(1);
  });

  test('opens nothing from a chart or course bar', () => {
    const inAlpha = run(library, createBrowseState(), { type: 'open' });
    const transition = reduceBrowse(library, inAlpha, { type: 'open' });
    expect(transition.event).toEqual({ kind: 'none' });
    expect(transition.state).toBe(inAlpha);
  });

  test('reports a close at the root, so the screen can leave', () => {
    const transition = reduceBrowse(library, createBrowseState(), { type: 'close' });
    expect(transition.event).toEqual({ kind: 'at-root' });
  });

  test('backs out onto the folder bar wherever a sort changed while the folder was open moved it', () => {
    // Without a sort the root lists the chart folders, then the course folders; a sort orders every folder by label.
    const shuffled: Library = {
      charts: [makeChart('z1', 'Zeta/x'), makeChart('b1', 'Beta/x')],
      courseFolders: [makeCourseFolder('Dan', [makeCourse('first')])],
    };
    const inZeta = run(shuffled, createBrowseState(), { type: 'jump', index: 1 }, { type: 'open' });
    expect(browseFolder(inZeta)?.label).toBe('Zeta');
    const closed = run(shuffled, inZeta, { type: 'list', options: { sort: 'TITLE' } }, { type: 'close' });
    expect(labels(browseEntries(shuffled, closed))).toEqual(['Beta', 'Dan', 'Zeta']);
    expect(browseCursor(closed)).toBe(2);
  });

  test('clamps the parent cursor when the parent list shrank while the folder was open', () => {
    // Open Dan (the third root bar), then search: back at the root the search lists the matching charts only.
    const inDan = run(library, createBrowseState(), { type: 'jump', index: 2 }, { type: 'open' });
    const searched = run(library, inDan, { type: 'search', text: 'ignition' });
    const closed = run(library, searched, { type: 'close' });
    expect(labels(browseEntries(library, closed))).toEqual(['a1']);
    expect(browseCursor(closed)).toBe(0);
  });
});

describe('search', () => {
  const library = makeLibrary();

  test('lists every matching chart of the library at the root, flattened out of the folders', () => {
    const transition = reduceBrowse(library, createBrowseState(), { type: 'search', text: 'i' });
    expect(transition.event).toEqual({ kind: 'list-changed' });
    expect(labels(browseEntries(library, transition.state))).toEqual(['a1', 'a3', 'b1']);
  });

  test('filters the charts of the open folder, and the courses of a course folder by name', () => {
    const inAlpha = run(library, createBrowseState(), { type: 'open' }, { type: 'search', text: 'SLEEP' });
    expect(labels(browseEntries(library, inAlpha))).toEqual(['a2']);
    const inDan = run(
      library,
      createBrowseState(),
      { type: 'jump', index: 2 },
      { type: 'open' },
      { type: 'search', text: '10th' },
    );
    expect(labels(browseEntries(library, inDan))).toEqual(['third 10th']);
  });

  test('searches by the trimmed, lower-cased text and keeps the text as typed', () => {
    const state = run(library, createBrowseState(), { type: 'search', text: '  YAMD ' });
    expect(state.searchText).toBe('  YAMD ');
    expect(labels(browseEntries(library, state))).toEqual(['a1']);
  });

  test('puts the cursor back on top when the query changes, and keeps it when only the spacing does', () => {
    const inAlpha = run(library, createBrowseState(), { type: 'open' }, { type: 'move', delta: 2 });
    const changed = run(library, inAlpha, { type: 'search', text: 'a' });
    expect(browseCursor(changed)).toBe(0);
    const moved = run(library, changed, { type: 'move', delta: 1 });
    const respaced = reduceBrowse(library, moved, { type: 'search', text: 'a ' });
    expect(respaced.event).toEqual({ kind: 'none' });
    expect(browseCursor(respaced.state)).toBe(1);
  });
});

describe('chart filter search', () => {
  /** a1 lv 12, a2 lv 3, a3 lv 9, b1 lv 12; a1 and a3 have best records. */
  function makeFilterLibrary(): Library {
    const library = makeLibrary();
    const levels: Record<string, number> = { a1: 12, a2: 3, a3: 9, b1: 12 };
    const clears: Record<string, number> = { a1: 5, a3: 7 };
    return {
      ...library,
      charts: library.charts.map((chart) => ({ ...chart, playLevel: levels[chart.id] })),
      chartFilterRecord: (chart) => ({
        title: chart.title,
        level: levels[chart.id],
        ...(clears[chart.id] !== undefined ? { score: { clear: clears[chart.id] } } : {}),
      }),
    };
  }

  test('lists the charts of every folder an expression selects, at the root', () => {
    const library = makeFilterLibrary();
    const state = run(library, createBrowseState(), { type: 'search', text: '?level >= 9' });
    expect(labels(browseEntries(library, state))).toEqual(['a1', 'a3', 'b1']);
  });

  test('reads the best record through the library', () => {
    const library = makeFilterLibrary();
    const unplayed = run(library, createBrowseState(), { type: 'search', text: '?score.clear IS NULL' });
    expect(labels(browseEntries(library, unplayed))).toEqual(['a2', 'b1']);
    const below = run(library, createBrowseState(), { type: 'search', text: '? score.clear < 6' });
    expect(labels(browseEntries(library, below))).toEqual(['a1']);
    // A new record reader derives the list again.
    const updated: Library = { ...library, chartFilterRecord: () => ({ score: { clear: 1 } }) };
    expect(labels(browseEntries(updated, below))).toEqual(['a1', 'a2', 'a3', 'b1']);
  });

  test("keeps the expression's case and its ORDER BY / LIMIT, over the list's sort", () => {
    const library = makeFilterLibrary();
    const exact = run(library, createBrowseState(), { type: 'search', text: "?title = 'Lapis'" });
    expect(labels(browseEntries(library, exact))).toEqual(['a3']);
    const lower = run(library, createBrowseState(), { type: 'search', text: "?title = 'lapis'" });
    expect(labels(browseEntries(library, lower))).toEqual([]);
    const ordered = run(library, createBrowseState({ list: { sort: 'TITLE' } }), {
      type: 'search',
      text: '?level > 0 ORDER BY level, title DESC LIMIT 3',
    });
    expect(labels(browseEntries(library, ordered))).toEqual(['a2', 'a3', 'a1']);
  });

  test('filters the open folder and lists no folder or course bar', () => {
    const library = makeFilterLibrary();
    const inAlpha = run(library, createBrowseState(), { type: 'open' }, { type: 'search', text: '?level = 12' });
    expect(labels(browseEntries(library, inAlpha))).toEqual(['a1']);
    const inDan = run(
      library,
      createBrowseState(),
      { type: 'jump', index: 2 },
      { type: 'open' },
      { type: 'search', text: '?1' },
    );
    expect(labels(browseEntries(library, inDan))).toEqual([]);
  });

  test('an invalid expression, or `?` alone, filters nothing', () => {
    const library = makeFilterLibrary();
    for (const text of ['?level >', '?', '?bogus = 1']) {
      const state = run(library, createBrowseState(), { type: 'search', text });
      expect(labels(browseEntries(library, state))).toEqual(['Alpha', 'Beta', 'Dan']);
    }
  });

  test('without a record reader the library entry supplies the song columns', () => {
    const library: Library = { charts: [makeChart('x', 'X', { title: 'Hello', playLevel: '7', totalNotes: 500 })] };
    const state = run(library, createBrowseState(), {
      type: 'search',
      text: "?level = 7 AND song.notes = 500 AND title LIKE 'he%'",
    });
    expect(labels(browseEntries(library, state))).toEqual(['x']);
  });
});

describe('list options', () => {
  const library: Library = {
    charts: [
      makeChartWith('five-hyper', 'Pack/x', { channels: ['11'], difficulty: 3 }, { title: 'Zulu', playLevel: 9 }),
      makeChartWith(
        'seven-normal',
        'Pack/x',
        { channels: ['11', '18'], difficulty: 2 },
        { title: 'Echo', playLevel: 3 },
      ),
      makeChartWith(
        'seven-hyper',
        'Pack/x',
        { channels: ['11', '18'], difficulty: 3 },
        { title: 'Alpha', playLevel: 7 },
      ),
    ],
    courseFolders: [makeCourseFolder('Dan', [makeCourse('seven', {}, 7), makeCourse('five', {}, 5)])],
  };
  const inPack = run(library, createBrowseState(), { type: 'open' });

  test('filters the charts by key mode and difficulty, and the courses by key mode', () => {
    const sevenKeys = run(library, inPack, { type: 'list', options: { keysFilter: 'KEYS_7' } });
    expect(labels(browseEntries(library, sevenKeys))).toEqual(['seven-normal', 'seven-hyper']);
    const hyper = run(library, sevenKeys, { type: 'list', options: { difficultyFilter: 'HYPER' } });
    expect(labels(browseEntries(library, hyper))).toEqual(['seven-hyper']);
    const inDan = run(library, sevenKeys, { type: 'close' }, { type: 'jump', index: 1 }, { type: 'open' });
    expect(labels(browseEntries(library, inDan))).toEqual(['seven']);
  });

  test('keeps every folder bar at the root whatever the filters', () => {
    const filtered = createBrowseState({ list: { keysFilter: 'KEYS_14', difficultyFilter: 'INSANE' } });
    expect(labels(browseEntries(library, filtered))).toEqual(['Pack', 'Dan']);
  });

  test('sorts the list', () => {
    const byTitle = run(library, inPack, { type: 'list', options: { sort: 'TITLE' } });
    expect(labels(browseEntries(library, byTitle))).toEqual(['seven-hyper', 'seven-normal', 'five-hyper']);
    const byLevel = run(library, inPack, { type: 'list', options: { sort: 'LEVEL' } });
    expect(labels(browseEntries(library, byLevel))).toEqual(['seven-normal', 'seven-hyper', 'five-hyper']);
  });

  test('puts a folder in the order the host read for it, under the sort it read it for only', () => {
    const byRank = run(library, inPack, { type: 'list', options: { sort: 'RANK' } });
    const before = labels(browseEntries(library, byRank));
    expect(before).toEqual(labels(browseEntries(library, inPack)));
    const ids = browseEntries(library, byRank).flatMap((entry) => (entry.kind === 'chart' ? [entry.chart.id] : []));
    const keys = new Map(ids.map((id, index) => [id, -index]));
    const folder = libraryFolderKey(byRank.path);
    const read = { ...library, folderOrder: { sort: 'RANK' as const, folder, keys } };
    expect(labels(browseEntries(read, byRank))).toEqual([...before].reverse());
    const byRate = run(library, inPack, { type: 'list', options: { sort: 'CLEAR_RATE' } });
    expect(labels(browseEntries(read, byRate))).toEqual(before);
    const other = { ...library, folderOrder: { sort: 'RANK' as const, folder: 'elsewhere', keys } };
    expect(labels(browseEntries(other, byRank))).toEqual(before);
  });

  test('keeps the cursor on the focused bar when it is still listed', () => {
    const onZulu = run(library, inPack, { type: 'jump', index: 0 });
    const sorted = reduceBrowse(library, onZulu, { type: 'list', options: { sort: 'TITLE' } });
    expect(sorted.event).toEqual({ kind: 'list-changed' });
    expect(focusedChart(library, sorted.state)?.id).toBe('five-hyper');
    expect(browseCursor(sorted.state)).toBe(2);
  });

  test('keeps the cursor on its row, clamped, when the focused bar is filtered out', () => {
    const onLast = run(library, inPack, { type: 'jump', index: 2 });
    const filtered = run(library, onLast, { type: 'list', options: { keysFilter: 'KEYS_5' } });
    expect(browseCursor(filtered)).toBe(0);
    expect(focusedChart(library, filtered)?.id).toBe('five-hyper');
  });

  test('does nothing when the options do not change', () => {
    const transition = reduceBrowse(library, inPack, { type: 'list', options: { sort: 'OFF' } });
    expect(transition.event).toEqual({ kind: 'none' });
    expect(transition.state).toBe(inPack);
  });
});

describe('favourites', () => {
  const library = makeLibrary();

  test('marks and unmarks the focused chart in either list', () => {
    const inAlpha = run(library, createBrowseState(), { type: 'open' }, { type: 'move', delta: 1 });
    const marked = reduceBrowse(library, inAlpha, { type: 'favorite', list: 'charts' });
    expect(marked.event).toEqual({ kind: 'favorite', chartId: 'a2', list: 'charts', favorite: true });
    expect(isFavorite(marked.state, 'a2', 'charts')).toBe(true);
    expect(isFavorite(marked.state, 'a2', 'music')).toBe(false);
    const music = run(library, marked.state, { type: 'favorite', list: 'music' });
    expect(music.favorites).toEqual({ music: ['a2'], charts: ['a2'] });
    const unmarked = run(library, music, { type: 'favorite', list: 'charts' });
    expect(unmarked.favorites).toEqual({ music: ['a2'], charts: [] });
  });

  test('marks nothing on a folder bar', () => {
    expect(reduceBrowse(library, createBrowseState(), { type: 'favorite', list: 'charts' }).event).toEqual({
      kind: 'none',
    });
  });
});

describe('createBrowseState', () => {
  test('starts at the top of the root list with the given search, list options and favourites', () => {
    const state = createBrowseState({ searchText: 'x', list: { sort: 'LEVEL' }, favorites: { charts: ['c'] } });
    expect(state.path).toEqual([]);
    expect(state.cursors).toEqual([0]);
    expect(state.searchText).toBe('x');
    expect(state.list).toEqual({ sort: 'LEVEL', keysFilter: 'ALL', difficultyFilter: 'ALL' });
    expect(state.favorites).toEqual({ music: [], charts: ['c'] });
  });

  test('never changes the state a command is given', () => {
    const library = makeLibrary();
    const state = createBrowseState();
    const frozen = JSON.stringify(state);
    run(library, state, { type: 'move', delta: 1 }, { type: 'open' }, { type: 'search', text: 'a' });
    reduceBrowse(library, state, { type: 'open' });
    expect(JSON.stringify(state)).toBe(frozen);
  });
});

describe('a folder that says something of its charts', () => {
  const charts = [makeChart('a', 'Reg/a'), makeChart('b', 'Reg/b')];
  const libraryOf = (listed: typeof charts): Library => ({
    charts,
    rootFolders: [
      { label: 'Near', charts: listed, ordered: true, emptyLabel: 'None', chartNotes: new Map([['a', '1 to AAA']]) },
    ],
  });
  const opened = (library: Library) => run(library, createBrowseState(), { type: 'open' });

  test("puts its note on the chart's entry, in that folder only", () => {
    const library = libraryOf(charts);
    expect(browseEntries(library, opened(library))).toEqual([
      { kind: 'chart', chart: charts[0], note: '1 to AAA' },
      { kind: 'chart', chart: charts[1] },
    ]);
  });

  test('says that it has nothing to list on a disabled bar, and goes back up', () => {
    const library = libraryOf([]);
    const state = opened(library);
    expect(browseEntries(library, state)).toMatchObject([
      { kind: 'folder', folder: { label: 'None', kind: 'section', disabled: true } },
    ]);
    expect(run(library, state, { type: 'open' }).path).toHaveLength(1);
    expect(run(library, state, { type: 'close' }).path).toHaveLength(0);
    expect(browseEntries(library, run(library, state, { type: 'search', text: 'zzz' }))).toEqual([]);
  });
});

describe('a folder read in parts', () => {
  const charts = Array.from({ length: 15 }, (_, index) =>
    makeChart(`n${index}`, `Reg/n${index}`, { title: `${15 - index}` }),
  );
  /** A root of one folder, the newest releases, with `count` of them read so far. */
  const libraryOf = (count: number, folder: Partial<LibraryFolder> = {}): Library => ({
    charts: [],
    rootFolders: [{ label: 'New', charts: charts.slice(0, count), ordered: true, moreId: 'newest', ...folder }],
    searchWholeLibrary: true,
  });
  const opened = (library: Library) => run(library, createBrowseState({ list: { sort: 'TITLE' } }), { type: 'open' });

  test('keeps its own order, and lists a loading bar last while it is read', () => {
    const reading = libraryOf(3, { loading: { label: 'Loading…' } });
    const entries = browseEntries(reading, opened(reading));
    expect(labels(entries)).toEqual(['n0', 'n1', 'n2', 'Loading…']);
    expect(entries.at(-1)).toMatchObject({ kind: 'folder', folder: { kind: 'loading', disabled: true } });
    // The bar stays the same entry while the folder is listed, so the list does not change under the cursor.
    expect(browseEntries(reading, opened(reading)).at(-1)).toBe(entries.at(-1));
  });

  test('asks for the next part as the cursor nears the end, or wraps to it', () => {
    const library = libraryOf(15);
    const top = opened(library);
    expect(browseWantsMore(library, top)).toBeUndefined();
    expect(browseWantsMore(library, run(library, top, { type: 'jump', index: 5 }))).toBe('newest');
    // From the first bar up to the last: the next part is read at once.
    expect(browseWantsMore(library, run(library, top, { type: 'move', delta: -1 }))).toBe('newest');
    // A short list asks as soon as it is open; a nearer threshold waits.
    const small = libraryOf(2);
    const filtered = run(small, opened(small), {
      type: 'folder-filter',
      filter: { text: 'absent', source: '', playableOnly: false },
    });
    expect(browseWantsMore(small, filtered)).toBeUndefined();
    expect(browseWantsMore(small, run(small, filtered, { type: 'folder-filter', filter: undefined }))).toBe('newest');
    expect(browseWantsMore(libraryOf(2), opened(libraryOf(2)))).toBe('newest');
    expect(browseWantsMore(library, run(library, top, { type: 'jump', index: 5 }), 3)).toBeUndefined();
  });

  test('asks for the rest of a folder read whole wherever the cursor is, one part at a time', () => {
    const library = libraryOf(15, { readWhole: true });
    expect(browseWantsMore(library, opened(library))).toBe('newest');
    const reading = libraryOf(15, { readWhole: true, loading: { label: 'Loading…' } });
    expect(browseWantsMore(reading, opened(reading))).toBeUndefined();
    const done = libraryOf(15, { readWhole: true, moreId: undefined });
    expect(browseWantsMore(done, opened(done))).toBeUndefined();
  });

  test('asks for nothing while a part is read, when there is no more, or while searching the whole library', () => {
    const reading = libraryOf(2, { loading: { label: 'Loading…' } });
    expect(browseWantsMore(reading, opened(reading))).toBeUndefined();
    const done = libraryOf(2, { moreId: undefined });
    expect(browseWantsMore(done, opened(done))).toBeUndefined();
    const library = libraryOf(2);
    expect(browseWantsMore(library, run(library, opened(library), { type: 'search', text: 'n' }))).toBeUndefined();
    expect(browseWantsMore(library, createBrowseState())).toBeUndefined();
  });

  test('leaves the cursor on its chart as a part arrives, and on the first new chart from the loading bar', () => {
    const reading = libraryOf(3, { loading: { label: 'Loading…' } });
    const onChart = run(reading, opened(reading), { type: 'jump', index: 1 });
    const onBar = run(reading, opened(reading), { type: 'jump', index: 3 });
    const arrived = libraryOf(6);
    expect(focusedEntry(arrived, restoreBrowse(arrived, captureBrowse(reading, onChart)).state)).toMatchObject({
      chart: { id: 'n1' },
    });
    expect(focusedEntry(arrived, restoreBrowse(arrived, captureBrowse(reading, onBar)).state)).toMatchObject({
      chart: { id: 'n3' },
    });
  });
});

describe('wrappedCursorDelta', () => {
  test('returns 0 for an empty list', () => {
    expect(wrappedCursorDelta(0, 0)).toBe(0);
    expect(wrappedCursorDelta(5, 0)).toBe(0);
  });

  test('passes short trips through unchanged', () => {
    expect(wrappedCursorDelta(1, 10)).toBe(1);
    expect(wrappedCursorDelta(-1, 10)).toBe(-1);
    expect(wrappedCursorDelta(3, 10)).toBe(3);
    expect(wrappedCursorDelta(-4, 10)).toBe(-4);
  });

  test('collapses long forward jumps to a backward step and vice versa', () => {
    expect(wrappedCursorDelta(9, 10)).toBe(-1);
    expect(wrappedCursorDelta(-9, 10)).toBe(1);
    expect(wrappedCursorDelta(8, 10)).toBe(-2);
  });

  test('keeps the direction of the key on rings of two and three bars', () => {
    expect(wrappedCursorDelta(1, 2)).toBe(1);
    expect(wrappedCursorDelta(-1, 2)).toBe(-1);
    expect(wrappedCursorDelta(1, 3)).toBe(1);
    expect(wrappedCursorDelta(-1, 3)).toBe(-1);
    expect(wrappedCursorDelta(-2, 3)).toBe(1);
    expect(wrappedCursorDelta(2, 3)).toBe(-1);
  });
});

describe('the built-in search results beyond the library', () => {
  const free = (id: string) => makeChart(id, 'Lib', { title: `Freedom ${id}` });
  const other = makeChart('other', 'Lib', { title: 'Something else' });
  const tried = free('tried');
  const kept = free('kept');
  const sectionLabels = {
    recent: 'Recently played',
    registry: 'Be-Music Registry',
    registrySearching: 'Searching…',
    registryFailed: 'Failed',
    registryNone: 'None',
  };
  const libraryWith = (registry?: NonNullable<Library['searchSections']>['registry']): Library => ({
    charts: [free('b'), free('a'), other, tried],
    rootFolders: [{ label: 'Library', charts: [] }],
    searchWholeLibrary: true,
    searchSections: {
      outside: new Set(['tried']),
      recent: [kept, tried, free('a')],
      ...(registry === undefined ? {} : { registry }),
      labels: sectionLabels,
    },
  });
  const searched = (library: Library, text: string) =>
    browseEntries(library, run(library, createBrowseState({ list: { sort: 'TITLE' } }), { type: 'search', text }));

  test('prefers the library and registered sources over recent plays and duplicate remote results', () => {
    const library = libraryWith({ query: 'freedom', state: 'done', charts: [free('r'), free('table')] });
    const searchSections = { ...library.searchSections!, external: [free('a'), free('table'), tried, other] };
    expect(labels(searched({ ...library, searchSections }, 'freedom'))).toEqual([
      'a',
      'b',
      'Other sources and tables',
      'table',
      'tried',
      'Recently played',
      'kept',
      'Be-Music Registry',
      'r',
    ]);
  });

  test('lists the library first, then the charts outside it played lately, then the Registry', () => {
    const registry = { query: 'freedom', state: 'done' as const, charts: [free('r1'), free('a'), free('kept')] };
    const entries = searched(libraryWith(registry), 'freedom');
    // A chart is listed once, in the first part with it; the Registry matched its own results.
    expect(labels(entries)).toEqual(['a', 'b', 'Recently played', 'kept', 'tried', 'Be-Music Registry', 'r1']);
    expect(entries[2]).toMatchObject({ kind: 'folder', folder: { kind: 'section', disabled: true } });
    expect(
      focusedEntry(
        libraryWith(registry),
        run(libraryWith(registry), createBrowseState(), { type: 'search', text: 'freedom' }),
      ),
    ).toMatchObject({
      kind: 'chart',
    });
  });

  test('requests only the active query near the end and retains earlier pages on failure', () => {
    const registry = { query: 'freedom', state: 'done' as const, charts: [free('r1')], moreId: 'next' };
    const library = libraryWith(registry);
    const state = run(library, createBrowseState(), { type: 'search', text: 'freedom' });
    expect(browseWantsMore(library, state, 1)).toBeUndefined();
    expect(browseWantsMore(library, state, 10)).toBe('next');
    expect(browseWantsMore(libraryWith({ ...registry, query: 'other' }), state)).toBeUndefined();
    expect(labels(searched(libraryWith({ ...registry, state: 'failed' }), 'freedom')).slice(-2)).toEqual([
      'r1',
      'Failed',
    ]);
  });

  test('puts the cursor on the first chart past a heading', () => {
    const library: Library = {
      ...libraryWith({ query: 'zz', state: 'done', charts: [free('r1')] }),
      charts: [],
    };
    const state = run(library, createBrowseState(), { type: 'search', text: 'zz' });
    expect(focusedEntry(library, state)).toMatchObject({ kind: 'chart', chart: { id: 'r1' } });
  });

  test("says while the Registry's search runs, when it failed or found nothing", () => {
    const tail = (state: 'searching' | 'failed' | 'done') =>
      labels(searched(libraryWith({ query: 'freedom', state, charts: [] }), 'freedom')).slice(-2);
    expect(tail('searching')).toEqual(['Be-Music Registry', 'Searching…']);
    expect(tail('failed')).toEqual(['Be-Music Registry', 'Failed']);
    expect(tail('done')).toEqual(['Be-Music Registry', 'None']);
  });

  test('leaves out a Registry search for another text, and every part from a chart filter expression', () => {
    const stale = libraryWith({ query: 'free', state: 'done', charts: [free('r1')] });
    expect(labels(searched(stale, 'freedom'))).toEqual(['a', 'b', 'Recently played', 'kept', 'tried']);
    // A chart filter expression searches the library alone, as before.
    expect(labels(searched(libraryWith(), '?title LIKE "%Freedom%"'))).not.toContain('Recently played');
    // Without a search, the root lists its folders.
    expect(labels(browseEntries(libraryWith(), createBrowseState()))).toEqual(['Library']);
  });
});

test('leaving a source clears its scope without hiding other sources in Library', () => {
  const local = makeChart('l', 'Local');
  const remote = makeChart('r', 'Registry');
  const charts = [local, remote];
  const library: Library = {
    charts,
    rootFolders: [
      { label: 'Sources', kind: 'sources', charts: [], folders: [{ label: 'Registry', charts: [remote] }] },
      { label: 'Library', kind: 'library', charts },
    ],
  };
  const source = run(library, createBrowseState(), { type: 'open' }, { type: 'open' });
  expect(labels(browseEntries(library, source))).toEqual(['r']);
  const all = run(library, source, { type: 'close' }, { type: 'close' }, { type: 'jump', index: 1 }, { type: 'open' });
  expect(labels(browseEntries(library, all)).sort()).toEqual(['l', 'r']);
});

test('counts only offline charts that would return when clearing playability', () => {
  const offline = { availability: 'unavailable', unavailableReason: 'offline' } as const;
  const charts = [
    makeChart('local', 'Pack'),
    makeChart('remote', 'Pack', offline),
    makeChart('other', 'Pack', { ...offline, sourceLabel: 'Different' }),
    makeChart('withdrawn', 'Pack', { ...offline, unavailableReason: 'taken-down' }),
    makeChart('unsupported', 'Pack', { availability: 'unsupported' }),
  ];
  const library = { charts };
  const filter = { text: '', source: 'test', playableOnly: true };
  const state = run(library, createBrowseState(), { type: 'open' }, { type: 'folder-filter', filter });
  expect(labels(browseEntries(library, state))).toEqual(['local']);
  expect(browseHiddenOfflineCount(library, state)).toBe(1);
  const none = run(library, state, { type: 'folder-filter', filter: { ...filter, text: 'remote' } });
  expect(browseEntries(library, none)).toHaveLength(0);
  expect(browseHiddenOfflineCount(library, none)).toBe(1);
  expect(browseHiddenOfflineCount(library, { ...none, retainedOrder: ['remote'] })).toBe(1);
  const shown = run(library, state, { type: 'folder-filter', filter: { ...filter, playableOnly: false } });
  expect(browseHiddenOfflineCount(library, shown)).toBe(0);
  expect(labels(browseEntries(library, shown))).toContain('remote');
  expect(browseHiddenOfflineCount(library, run(library, state, { type: 'search', text: 'remote' }))).toBe(0);
});

describe('offline chart priority', () => {
  const offline = { availability: 'unavailable', unavailableReason: 'offline' } as const;
  const charts = [
    makeChart('C', 'Pack', offline),
    makeChart('D', 'Pack'),
    makeChart('A', 'Pack', offline),
    makeChart('B', 'Pack'),
  ];
  const library = { charts };
  const folder = { label: 'Pack', charts };
  const view = (kind: LibraryFolder['kind'], leaf: LibraryFolder = folder) => ({
    ...createBrowseState(),
    path: [{ label: 'Root', charts: [], ...(kind ? { kind } : {}) }, leaf],
    cursors: [0, 0, 0],
  });

  test.each(['library', 'level', 'origins', 'favorites', 'records'] as const)(
    'lists local files first in %s without dropping remote entries',
    (kind) => {
      const state = view(kind);
      expect(labels(browseEntries(library, state))).toEqual(['D', 'B', 'C', 'A']);
      const sorted = run(library, state, { type: 'list', options: { sort: 'TITLE' } });
      expect(labels(browseEntries(library, sorted))).toEqual(['B', 'D', 'A', 'C']);
      expect(focusedChart(library, sorted)?.id).toBe('D');
      const filtered = run(library, sorted, {
        type: 'folder-filter',
        filter: { text: '', source: '', playableOnly: true },
      });
      expect(labels(browseEntries(library, filtered))).toEqual(['B', 'D']);
      expect(browseHiddenOfflineCount(library, filtered)).toBe(2);
    },
  );
  test.each(['recent', 'difficulty-table', 'explore', 'rivals', undefined] as const)(
    'preserves order in %s',
    (kind) => {
      expect(labels(browseEntries(library, view(kind)))).toEqual(['C', 'D', 'A', 'B']);
    },
  );
  test('leaves ordered lists, tables, searches and scoreboard order alone', () => {
    for (const state of [
      view('origins', { ...folder, ordered: true }),
      view('origins', { ...folder, kind: 'difficulty-table' }),
      { ...view('library'), searchText: '.bms' },
      run(library, view('library'), { type: 'list', options: { sort: 'RANK' } }),
    ]) {
      expect(labels(browseEntries(library, state))).toEqual(['C', 'D', 'A', 'B']);
    }
  });
  test.each(['taken-down', 'unreachable'] as const)('does not treat %s releases as an offline session', (reason) => {
    const other = charts.map((chart) =>
      chart.availability === 'unavailable' ? { ...chart, unavailableReason: reason } : chart,
    );
    expect(labels(browseEntries({ charts: other }, view('library', { ...folder, charts: other })))).toEqual([
      'C',
      'D',
      'A',
      'B',
    ]);
  });
});
