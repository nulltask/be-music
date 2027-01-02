import { parseBMS } from '@be-music/chart-parser';
import type { LibraryChart, LibraryCourse } from '@be-music/player-skin-sdk';
import { describe, expect, it } from 'vite-plus/test';
import { resolvePreviewGroups, resolvePreviewRows } from './preview-rows.ts';

const SEVEN_KEYS = '#00111:01\n#00118:01\n#00119:01';

const chart = (parts: Partial<LibraryChart>, bms = `#BPM 120\n${SEVEN_KEYS}`) =>
  ({ id: 'a', title: 'Song', chartPath: 'a.bms', totalNotes: 3, chart: parseBMS(bms), ...parts }) as LibraryChart;

const course = (parts: object, kind = 'grade') =>
  ({
    id: 'dan',
    definition: { name: 'Dan', kind },
    stages: [
      { title: 'First', chart: chart({}) },
      { title: 'Second', chart: chart({ totalNotes: 1200 }) },
    ],
    playable: true,
    ...parts,
  }) as unknown as LibraryCourse;

describe('resolvePreviewRows', () => {
  it('shows a chart by its names, difficulty and level, and what its play is like', () => {
    const rows = resolvePreviewRows({
      charts: [
        chart(
          { subtitle: '[ANOTHER]', artist: 'Artist', genre: 'TRANCE', playLevel: 12, totalNotes: 1234 },
          `#DIFFICULTY 4\n#BPM 120\n#BPM01 240\n#00108:01\n${SEVEN_KEYS}\n#LNTYPE 1\n#00151:0101\n#STOP01 48\n#00109:01\n#001D2:01`,
        ),
      ],
    });
    expect(rows).toEqual([
      {
        id: 'a',
        title: 'Song [ANOTHER]',
        artist: 'Artist',
        genre: 'TRANCE',
        difficulty: 'ANOTHER',
        level: 'Lv. 12',
        stats: ['7 KEYS', 'BPM 120-240', '1234 notes', '0:03', 'LN', 'STOP', 'MINE'],
        disabled: false,
      },
    ]);
  });

  it('leaves out what a chart does not name, and keeps a level of 0', () => {
    const [bare, zero] = resolvePreviewRows({ charts: [chart({ totalNotes: 1 }), chart({ id: 'b', playLevel: 0 })] });
    expect(bare).toEqual({
      id: 'a',
      title: 'Song',
      artist: '',
      genre: '',
      difficulty: undefined,
      level: undefined,
      stats: ['7 KEYS', 'BPM 120', '1 note', '0:02'],
      disabled: false,
    });
    expect(zero!.level).toBe('Lv. 0');
  });

  it('does not show a difficulty the chart only suggests', () => {
    const [row] = resolvePreviewRows({ charts: [chart({ subtitle: '[HYPER]' }, `#SUBTITLE [HYPER]\n${SEVEN_KEYS}`)] });
    expect(row!.difficulty).toBeUndefined();
  });

  it('shows the stats a catalog gives and leaves out the ones it does not', () => {
    const stats = (catalogStats: LibraryChart['catalogStats']) =>
      resolvePreviewRows({ charts: [chart({ catalogStats })] })[0]!.stats;
    expect(stats({ noteCount: 900, durationMs: 95_000, bpm: { initial: 150, min: 150, max: 180 } })).toEqual([
      '7 KEYS',
      'BPM 150-180',
      '900 notes',
      '1:35',
    ]);
    expect(stats({ durationMs: 95_000 })).toEqual(['7 KEYS', '1:35']);
  });

  it('shows courses instead of charts when it has them, with their stages summed up', () => {
    expect(resolvePreviewRows({ charts: [chart({})], courses: [course({})] })).toEqual([
      {
        id: 'dan',
        title: 'Dan',
        artist: 'First → Second',
        genre: 'GRADE · 2 stages',
        difficulty: undefined,
        level: undefined,
        stats: ['7 KEYS', '1203 notes', '0:04'],
        disabled: false,
      },
    ]);
  });

  it('sums up no course with a stage missing, and disables it', () => {
    const stages = [{ title: 'First', chart: chart({}) }, { title: 'Second' }];
    const [row] = resolvePreviewRows({ courses: [course({ stages, playable: false })] });
    expect(row).toMatchObject({ genre: 'GRADE · 2 stages · Missing charts', stats: [], disabled: true });
  });

  it('gives a NONSTOP course no sums, and one with several modes no keys', () => {
    const five = { title: 'Five', chart: chart({}, '#BPM 120\n#00111:01') };
    const stages = [{ title: 'Seven', chart: chart({}) }, five];
    const stats = (value: LibraryCourse) => resolvePreviewRows({ courses: [value] })[0]!.stats;
    expect(stats(course({}, 'nonstop'))).toEqual(['7 KEYS']);
    expect(stats(course({ stages }))).toEqual(['6 notes', '0:04']);
  });

  it('has no rows without a list', () => {
    expect(resolvePreviewRows({})).toEqual([]);
  });
});

describe('resolvePreviewGroups', () => {
  const section = { title: 'Song', artist: 'Artist', chartIds: ['a', 'b', 'c'] };

  it('leaves out of a row the title and the artist its heading says, and shows the ones that differ', () => {
    const groups = resolvePreviewGroups({
      charts: [
        chart({ artist: 'Artist' }),
        chart({ id: 'b', artist: 'Artist', subtitle: '[HYPER]' }),
        chart({ id: 'c', title: 'Song -remix-', artist: 'Artist / obj: Other', subtitle: '[EX]' }),
      ],
      sections: [section],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.section).toBe(section);
    expect(groups[0]!.rows.map(({ row }) => [row.title, row.artist])).toEqual([
      ['', ''],
      ['[HYPER]', ''],
      ['Song -remix- [EX]', 'Artist / obj: Other'],
    ]);
  });

  it('keeps the index in the whole list, and a chart in no section as it is', () => {
    const groups = resolvePreviewGroups({
      charts: [chart({ id: 'x', artist: 'Artist' }), chart({}), chart({ id: 'b' })],
      sections: [section],
    });
    expect(groups.map(({ section: heading, rows }) => [heading?.title, rows.map(({ index }) => index)])).toEqual([
      [undefined, [0]],
      ['Song', [1, 2]],
    ]);
    expect(groups[0]!.rows[0]!.row).toMatchObject({ title: 'Song', artist: 'Artist' });
  });

  it('puts courses under no heading', () => {
    const groups = resolvePreviewGroups({ courses: [course({ id: 'a' })], sections: [section] });
    expect(groups.map((group) => group.section)).toEqual([undefined]);
  });
});
