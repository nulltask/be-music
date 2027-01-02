import type { CatalogChart } from '@be-music/registry-schema';
import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import { registryChartRowId } from './registry-catalog-charts.ts';
import type { OfferedEntry } from './registry-offer.ts';
import { DAILY_PICKS, dailyPicks, dayOf, registryViews } from './registry-views.ts';

const issuer = 'https://registry.example';

/** A release `id` of one chart per key mode in `modes`, and its rows. */
function release(
  id: string,
  facts: Partial<OfferedEntry> & { publisher?: { id: string; name: string }; level?: number } = {},
  modes: readonly string[] = ['7'],
): { offered: OfferedEntry; rows: LibraryChart[] } {
  const { publisher = { id: 'p', name: 'Ann' }, level, ...rest } = facts;
  const charts = modes.map((mode) => ({ chartId: `${id}-${mode}`, mode }) as CatalogChart);
  const entry = {
    releaseId: id,
    publisher: { ...publisher, kind: 'artist' },
    charts,
  } as unknown as OfferedEntry['entry'];
  const rows = charts.map(
    ({ chartId }) => ({ id: registryChartRowId(issuer, id, chartId), title: id, playLevel: level }) as LibraryChart,
  );
  return { offered: { issuer, entry, ...rest }, rows };
}

const many = (count: number, modes?: readonly string[]) =>
  Array.from({ length: count }, (_, n) => release(`r${n}`, { level: n % 15 }, modes));
const rowsOf = (releases: ReturnType<typeof many>) => releases.flatMap(({ rows }) => rows);
const offeredOf = (releases: ReturnType<typeof many>) => releases.map(({ offered }) => offered);

describe('dailyPicks', () => {
  test('picks the same charts all day, in whatever order they come, and others the next day', () => {
    const releases = many(60);
    const ids = (day: string, rows = rowsOf(releases)) =>
      dailyPicks(rows, offeredOf(releases), day).map(({ id }) => id);
    expect(ids('2027-1-2')).toHaveLength(DAILY_PICKS);
    expect(ids('2027-1-2', rowsOf(releases).reverse())).toEqual(ids('2027-1-2'));
    expect(ids('2027-1-3')).not.toEqual(ids('2027-1-2'));
  });

  test('picks as many of each key mode, each of another release', () => {
    const releases = many(30, ['5', '7']);
    const picks = dailyPicks(rowsOf(releases), offeredOf(releases), 'day').map(({ id }) => id);
    for (const mode of ['5', '7']) {
      const ofMode = picks.filter((id) => id.endsWith(`-${mode}`));
      expect(ofMode).toHaveLength(DAILY_PICKS);
    }
    const twice = release('one', {}, ['7']);
    const second = { ...twice.rows[0]!, id: registryChartRowId(issuer, 'one', 'other') };
    twice.offered.entry.charts!.push({ chartId: 'other', mode: '7' } as CatalogChart);
    expect(dailyPicks([...twice.rows, second], [twice.offered], 'day')).toHaveLength(1);
  });

  test('names the day by the calendar of the player', () => {
    expect(dayOf(new Date(2027, 0, 2, 0, 0).getTime())).toBe('2027-1-2');
    expect(dayOf(new Date(2027, 0, 2, 23, 59).getTime())).toBe('2027-1-2');
  });
});

describe('registryViews', () => {
  const view = (releases: ReturnType<typeof many>, extra: Partial<Parameters<typeof registryViews>[0]> = {}) =>
    registryViews({
      charts: rowsOf(releases),
      releases: offeredOf(releases),
      range: undefined,
      day: 'day',
      popular: undefined,
      more: {},
      ...extra,
    });
  const labels = (folders: readonly LibraryFolder[] | undefined) => folders?.map(({ label }) => label);

  test('lists the views in their order, Most played where the Scoreboard tells it', () => {
    const popular: LibraryFolder = { label: 'Most played', charts: [] };
    expect(labels(view(many(1), { popular }))).toEqual([
      'Daily picks',
      'Most played',
      'By level',
      'By genre',
      'By BPM',
      'By artist',
      'By creator',
      'By title',
      'By year made',
      'Registry publication year',
    ]);
    expect(view([], { popular })).toEqual([]);
  });

  test('groups by who published a release, telling two of the same name apart', () => {
    const creators = view([
      release('a', { publisher: { id: '1', name: 'Zed' } }),
      release('b', { publisher: { id: '2', name: 'Ann' } }),
      release('c', { publisher: { id: '3', name: 'Ann' } }),
      release('d', { publisher: { id: '2', name: 'Ann' } }),
    ]).find(({ label }) => label === 'By creator')?.folders;
    expect(creators?.map(({ label, charts }) => [label, charts.map(({ title }) => title)])).toEqual([
      ['Ann', ['b', 'd']],
      ['Ann (2)', ['c']],
      ['Zed', ['a']],
    ]);
  });

  test('groups by the year made, apart from the year of publication', () => {
    const views = view([
      release('a', { productionYear: 2003, publicationYear: 2026 }),
      release('b', { productionYear: 2024, publicationYear: 2026 }),
      release('c', { publicationYear: 2026 }),
    ]);
    expect(labels(views.find(({ label }) => label === 'By year made')?.folders)).toEqual(['2024', '2003', 'Unknown']);
    expect(labels(views.at(-1)?.folders)).toEqual(['2026']);
  });

  test('picks within the levels the player set', () => {
    const [picks, level] = view(many(60), { range: [3, 4] });
    expect(new Set(picks?.charts.map(({ playLevel }) => playLevel))).toEqual(new Set([3, 4]));
    expect(level?.label).toBe('Your Level');
    expect(view(many(3), { range: [90, 99] })[0]).toMatchObject({ charts: [], emptyLabel: 'No matching charts' });
  });
});
