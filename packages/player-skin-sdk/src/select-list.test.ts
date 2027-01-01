import { describe, expect, it, test } from 'vite-plus/test';
import {
  browseEntryBadge,
  browseEntryCount,
  browseEntryTitle,
  describeCourseCard,
  describeDanRanks,
  selectListRows,
} from './select-list.ts';
import type { LibraryChart, LibraryCourse } from './chart.ts';

const entries = Array.from({ length: 20 }, (_, index) => index);

describe('selectListRows', () => {
  it('is exactly the window at rest', () => {
    expect(selectListRows({ entries, firstVisibleIndex: 5, visibleRows: 3, listScroll: 0 }, 30)).toEqual([
      { entryIndex: 5, slot: 0, alpha: 1 },
      { entryIndex: 6, slot: 1, alpha: 1 },
      { entryIndex: 7, slot: 2, alpha: 1 },
    ]);
    expect(selectListRows({ entries, firstVisibleIndex: 5, visibleRows: 3 }, 30)).toHaveLength(3);
  });

  it('moves the rows up and slides the next one in while pulled toward later entries', () => {
    expect(selectListRows({ entries, firstVisibleIndex: 5, visibleRows: 3, listScroll: 15 }, 30)).toEqual([
      { entryIndex: 5, slot: -0.5, alpha: 0.5 },
      { entryIndex: 6, slot: 0.5, alpha: 1 },
      { entryIndex: 7, slot: 1.5, alpha: 1 },
      { entryIndex: 8, slot: 2.5, alpha: 0.5 },
    ]);
  });

  it('moves the rows down and slides the previous one in while pulled toward earlier entries', () => {
    const rows = selectListRows({ entries, firstVisibleIndex: 5, visibleRows: 3, listScroll: -6 }, 30);
    expect(rows.map((row) => row.entryIndex)).toEqual([4, 5, 6, 7]);
    expect(rows[0]!.slot).toBeCloseTo(-0.8);
    expect(rows[0]!.alpha).toBeCloseTo(0.2);
    expect(rows[3]!.alpha).toBeCloseTo(0.8);
  });

  it('leaves out rows past either end of the list', () => {
    expect(
      selectListRows({ entries, firstVisibleIndex: 0, visibleRows: 3, listScroll: -10 }, 30).map((r) => r.entryIndex),
    ).toEqual([0, 1, 2]);
    expect(
      selectListRows({ entries: [0, 1], firstVisibleIndex: 0, visibleRows: 3, listScroll: 0 }, 30).map(
        (r) => r.entryIndex,
      ),
    ).toEqual([0, 1]);
  });

  it('holds the pull under one row', () => {
    const rows = selectListRows({ entries, firstVisibleIndex: 5, visibleRows: 3, listScroll: 90 }, 30);
    expect(rows[0]).toEqual({ entryIndex: 6, slot: 0, alpha: 1 });
  });
});

describe('browse entry row text', () => {
  const chart = {
    id: 's',
    sourceId: 'd',
    sourceLabel: 'pack',
    sourceKind: 'directory',
    chartPath: 's.bms',
    directoryLabel: 'pack',
    fileLabel: 's.bms',
    title: 'Song',
    playLevel: 12,
    totalNotes: 10,
    chart: {},
  } as unknown as LibraryChart;
  const course = {
    id: 'dan#0',
    definition: { name: 'Dan', kind: 'grade' },
    stages: [{ title: 'Song', chart }, { title: 'Gone' }],
    playable: false,
  } as unknown as LibraryCourse;

  test('counts in Japanese', () => {
    const folder = { label: 'pack', charts: [chart] };
    expect(browseEntryCount({ kind: 'chart', chart }, 'ja')).toBeUndefined();
    expect(browseEntryCount({ kind: 'folder', folder }, 'ja')).toBe('1 譜面');
    expect(browseEntryCount({ kind: 'folder', folder: { label: 'R', charts: [], folders: [folder] } }, 'ja')).toBe(
      '1 フォルダ',
    );
    expect(browseEntryCount({ kind: 'folder', folder: { label: 'dan', charts: [], courses: [course] } }, 'ja')).toBe(
      '1 コース',
    );
    expect(browseEntryCount({ kind: 'course', course }, 'ja')).toBe('2 ステージ · 1 譜面なし');
    const random = { ...course, random: {} } as unknown as LibraryCourse;
    expect(browseEntryCount({ kind: 'course', course: random }, 'ja')).toBe('2 ステージ · ランダム');
    const newCourse = { ...course, stages: [], newCourse: true } as unknown as LibraryCourse;
    expect(describeCourseCard(newCourse, undefined, 'ja').detail).toBe('コースを作る');
    const randomMix = { ...course, stages: [], randomMix: true } as unknown as LibraryCourse;
    expect(browseEntryCount({ kind: 'course', course: randomMix }, 'ja')).toBe('コースを抽選');
    // A folder still being read says so in the host's words; its loading bar shows no count or badge.
    const reading = { label: 'New', charts: [chart], loading: { label: '読み込み中…' } };
    expect(browseEntryCount({ kind: 'folder', folder: reading }, 'ja')).toBe('読み込み中…');
    // One read once it is opened shows no size until then, and its size while more of it can be read.
    const unread = { label: 'Pack', charts: [], moreId: 'pack' };
    expect(browseEntryCount({ kind: 'folder', folder: unread }, 'ja')).toBe('');
    expect(browseEntryCount({ kind: 'folder', folder: { ...unread, folders: [] } }, 'ja')).toBe('');
    expect(browseEntryCount({ kind: 'folder', folder: { ...unread, charts: [chart] } }, 'ja')).toBe('1 譜面');
    const bar = {
      kind: 'folder',
      folder: { label: '読み込み中…', kind: 'loading', disabled: true, charts: [] },
    } as const;
    expect(browseEntryCount(bar, 'ja')).toBe('');
    // A heading of the search results counts nothing either, and has no badge.
    const heading = {
      kind: 'folder',
      folder: { label: 'Registry', kind: 'section', disabled: true, charts: [] },
    } as const;
    expect(browseEntryCount(heading, 'ja')).toBe('');
    expect(browseEntryBadge(heading)).toBe('');
    expect(browseEntryBadge(bar)).toBe('');
    // The kind, lamp and trophy keep their names.
    expect(describeCourseCard(course, { lamp: 'EX_HARD', trophy: 'goldmedal' }, 'ja').detail).toBe(
      'DAN · 2 ステージ · 1 譜面なし · EX HARD · goldmedal',
    );
  });

  test('tells the charts of a difficulty table from those that can be played', () => {
    const count = (value: { total: number; playable: number; partial?: true }, lang: 'en' | 'ja' = 'en') =>
      browseEntryCount({ kind: 'folder', folder: { label: '★1', charts: [], folders: [], count: value } }, lang);
    expect(count({ total: 40, playable: 12 })).toBe('40 charts · 12 playable');
    expect(count({ total: 40, playable: 12, partial: true })).toBe('40 charts · 12+ playable');
    expect(count({ total: 40, playable: 0, partial: true }, 'ja')).toBe('40 譜面 · 遊べる 0+');
    expect(count({ total: 1, playable: 1 })).toBe('1 chart');
  });

  test('titles, counts and badges for charts, folders, course folders and courses', () => {
    expect(browseEntryTitle({ kind: 'chart', chart })).toBe('Song');
    expect(browseEntryCount({ kind: 'chart', chart })).toBeUndefined();
    expect(browseEntryBadge({ kind: 'chart', chart })).toBe('12');
    const folder = { label: 'pack', charts: [chart] };
    expect(browseEntryTitle({ kind: 'folder', folder })).toBe('pack');
    expect(browseEntryCount({ kind: 'folder', folder })).toBe('1 chart');
    expect(browseEntryCount({ kind: 'folder', folder: { label: 'R', charts: [], folders: [folder, folder] } })).toBe(
      '2 folders',
    );
    expect(browseEntryBadge({ kind: 'folder', folder })).toBe('DIR');
    expect(browseEntryCount({ kind: 'folder', folder: { label: 'dan', charts: [], courses: [course, course] } })).toBe(
      '2 courses',
    );
    expect(browseEntryTitle({ kind: 'course', course })).toBe('Dan');
    expect(browseEntryCount({ kind: 'course', course })).toBe('2 stages · 1 missing');
    expect(browseEntryBadge({ kind: 'course', course })).toBe('DAN');
    expect(
      browseEntryBadge({ kind: 'course', course: { ...course, definition: { ...course.definition, kind: 'expert' } } }),
    ).toBe('CRS');
    const kindOf = (kind: 'expert' | 'nonstop') =>
      describeCourseCard({ ...course, definition: { ...course.definition, kind } }).detail;
    expect(kindOf('expert')).toBe('EXPERT · 2 stages · 1 missing');
    expect(kindOf('nonstop')).toBe('NONSTOP · 2 stages · 1 missing');
    const random = {
      ...course,
      stages: [{ title: 'level = 12' }, { title: 'RANDOM' }],
      random: {},
      playable: true,
    } as unknown as LibraryCourse;
    expect(browseEntryCount({ kind: 'course', course: random })).toBe('2 stages · random');
    const newCourse = { ...course, stages: [], newCourse: true } as unknown as LibraryCourse;
    expect(browseEntryCount({ kind: 'course', course: newCourse })).toBe('make a course');
    expect(browseEntryBadge({ kind: 'course', course: newCourse })).toBe('NEW');
    expect(describeCourseCard(newCourse)).toEqual({ title: 'Dan', detail: 'make a course', stages: [] });
    const randomMix = { ...course, stages: [], randomMix: true } as unknown as LibraryCourse;
    expect(browseEntryCount({ kind: 'course', course: randomMix })).toBe('draw a course');
    expect(browseEntryBadge({ kind: 'course', course: randomMix })).toBe('RND');
    expect(describeCourseCard(randomMix)).toEqual({ title: 'Dan', detail: 'draw a course', stages: [] });
    expect(describeCourseCard(course)).toEqual({
      title: 'Dan',
      detail: 'DAN · 2 stages · 1 missing',
      stages: course.stages.map((stage) => stage.title),
    });
    expect(describeCourseCard(random).detail).toBe('RANDOM COURSE · 2 stages · random');
    // The player's record on the course adds its best lamp and trophy; a course never played adds nothing.
    expect(describeCourseCard(course, { lamp: 'EX_HARD', trophy: 'goldmedal' }).detail).toBe(
      'DAN · 2 stages · 1 missing · EX HARD · goldmedal',
    );
    expect(describeCourseCard(course, { lamp: 'NO_PLAY' }).detail).toBe('DAN · 2 stages · 1 missing');
    expect(
      browseEntryCount({
        kind: 'folder',
        folder: { label: 'mine', charts: [], courses: [course, newCourse, randomMix] },
      }),
    ).toBe('1 course');
  });
});

describe('describeDanRanks', () => {
  it('lists the ranks fewest keys first', () => {
    expect(
      describeDanRanks([
        { keyMode: 14, rank: 'dan-1', label: '初段' },
        { keyMode: 7, rank: 'insane-3', label: '発狂三段' },
      ]),
    ).toBe('7K 発狂三段 · 14K 初段');
  });

  it('is empty without ranks', () => {
    expect(describeDanRanks(undefined)).toBe('');
    expect(describeDanRanks([])).toBe('');
  });
});
