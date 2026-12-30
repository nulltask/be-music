import { resolveLibraryChartPlayVariant, type LibraryChart, type LibraryFolder } from '@be-music/player-scene-model';
import type { CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { FetchStatusError } from './bemuse-fetch.ts';
import { RegistryCatalogCharts, registryChartRowId } from './registry-catalog-charts.ts';
import type { OfferedEntry } from './registry-offer.ts';
import { TABLE_CHART_PICKS_STORAGE_KEY, TableChartPicks } from './table-chart-picks.ts';
import {
  countTableCharts,
  findTableChartEntries,
  TABLE_LOOKUP_RETRY_MS,
  TABLE_SONGS_MORE_PREFIX,
  TableCharts,
  tableLevels,
  tableSongKey,
  type TableChartsDeps,
} from './table-charts.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

const origin = 'https://registry.example';
const uuid = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const md5 = (n: number) => String(n).padStart(32, '0');
const summary = (n: number): CatalogChart => ({
  chartId: uuid(100 + n),
  format: 'bms',
  title: `Chart ${n}`,
  sourcePath: `song${n}/a.bms`,
  sha256: 'a'.repeat(64),
  md5: md5(n),
  chartFingerprint: `bmfp0:${'c'.repeat(64)}`,
  mode: '7',
  requiredCapabilities: ['bms'],
});
const entryOf = (n: number): CatalogEntry => ({
  releaseId: uuid(n),
  distributionId: uuid(200 + n),
  trackId: uuid(300 + n),
  publisher: { id: uuid(400), name: `Publisher ${n}`, kind: 'artist' },
  title: `Song ${n}`,
  artist: 'Artist',
  manifestURL: `${origin}/v0/releases/${uuid(n)}/manifest`,
  manifestDigest: 'a'.repeat(64),
  charts: [summary(n)],
});
const offered = (n: number): OfferedEntry => ({ issuer: origin, entry: entryOf(n) });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const HEADER_URL = 'https://table.example/header.json';
const DATA_URL = 'https://table.example/data.json';
const LABELS = { courses: 'Courses', loading: 'Loading…', noLevel: 'No level' };
const NO_CHARTS = { bySHA256: () => undefined, byMD5: () => undefined };

describe('tableSongKey and tableLevels', () => {
  test('know a chart by its SHA-256, else its MD5', () => {
    expect(tableSongKey({ md5: md5(1), sha256: 'f'.repeat(64) })).toBe('f'.repeat(64));
    expect(tableSongKey({ md5: md5(1) })).toBe(md5(1));
  });

  test("group the songs by level, in the table's order, then as the song list names the others", () => {
    const songs = [
      { level: '2', md5: md5(1) },
      { level: '?', md5: md5(2) },
      { level: '1', md5: md5(3) },
      { level: '2', md5: md5(4) },
    ];
    expect(tableLevels(songs, ['1', '2', '3']).map(({ level, songs: listed }) => [level, listed.length])).toEqual([
      ['1', 1],
      ['2', 2],
      ['?', 1],
    ]);
  });
});

describe('findTableChartEntries', () => {
  test("asks by SHA-256, then MD5, and resolves each Distribution's newest release", async () => {
    const urls: string[] = [];
    const items = [
      { chartId: uuid(101), release: { id: uuid(1), distributionId: uuid(201) } },
      { chartId: uuid(101), release: { id: uuid(9), distributionId: uuid(201) } },
      { chartId: uuid(102), release: { id: uuid(2), distributionId: uuid(202) } },
    ];
    const resolve = vi.fn(async (id: string) => (id.includes(uuid(2)) ? undefined : offered(1)));
    const found = await findTableChartEntries({ md5: md5(1), sha256: 'a'.repeat(64) }, origin, {
      fetch: (async (url: string) => {
        urls.push(url);
        return json({ items: url.includes('sha256') ? [] : items });
      }) as typeof fetch,
      resolve,
    });
    expect(urls.map((url) => new URL(url).search)).toEqual([`?sha256=${'a'.repeat(64)}`, `?md5=${md5(1)}`]);
    expect(resolve.mock.calls.map(([id]) => id)).toEqual([
      registryChartRowId(origin, uuid(1), uuid(101)),
      registryChartRowId(origin, uuid(2), uuid(102)),
    ]);
    expect(found).toEqual([offered(1)]);
  });

  test('leaves out a release that is gone, and says so when one cannot be read', async () => {
    const items = [1, 2].map((n) => ({
      chartId: uuid(100 + n),
      release: { id: uuid(n), distributionId: uuid(200 + n) },
    }));
    const find = (status: number) =>
      findTableChartEntries({ md5: md5(1) }, origin, {
        fetch: (async () => json({ items })) as typeof fetch,
        resolve: async (id) => {
          if (id.includes(uuid(2))) throw new FetchStatusError('manifest', status);
          return offered(1);
        },
      });
    expect(await find(410)).toEqual([offered(1)]);
    await expect(find(503)).rejects.toThrow('manifest');
  });

  test('rejects conflicting chart hashes and a different distribution even on a matching MD5', async () => {
    const resolve = async () => offered(1);
    const fetch = async () =>
      json({ items: [{ chartId: uuid(101), release: { id: uuid(1), distributionId: uuid(201) } }] });
    expect(
      await findTableChartEntries({ md5: md5(1), sha256: 'f'.repeat(64) }, origin, {
        fetch: async (url) =>
          (url instanceof Request ? url.url : url.toString()).includes('sha256') ? json({ items: [] }) : fetch(),
        resolve,
      }),
    ).toEqual([]);
    expect(
      await findTableChartEntries({ md5: md5(1) }, origin, {
        fetch,
        resolve: async () => ({ ...offered(1), entry: { ...entryOf(1), distributionId: uuid(202) } }),
      }),
    ).toEqual([]);
  });
  test('says so when the Registry does not answer', async () => {
    await expect(
      findTableChartEntries({ md5: md5(1) }, origin, { fetch: (async () => json({}, 503)) as typeof fetch }),
    ).rejects.toThrow('HTTP 503');
  });
});

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

function tables(
  find: TableChartsDeps['find'],
  songs: unknown[],
  storage = memoryStorage(),
  now: () => number = () => 0,
) {
  const catalog = new RegistryCatalogCharts();
  const relist = vi.fn(async () => undefined);
  const charts = new TableCharts({
    fetchText: () => async (url) => {
      if (url !== DATA_URL) throw new Error(`404 ${url}`);
      return JSON.stringify(songs);
    },
    origin: () => origin,
    find,
    listEntries: (entries) => catalog.listTableCharts(entries),
    rowOf: (id) => catalog.rowOf(id),
    relist,
    picks: new TableChartPicks(() => storage),
    now,
    warn: () => undefined,
  });
  charts.install(HEADER_URL, { label: 'Table', dataURL: DATA_URL, symbol: '★', levelOrder: ['1'], keyMode: 14 });
  return { charts, catalog, relist };
}

const levelCharts = (folders: LibraryFolder[], level = 0): readonly LibraryChart[] =>
  folders[0]!.folders![level]!.charts;

describe('TableCharts', () => {
  test("lists the tables imported in the player's order, one it does not keep last", () => {
    const { charts } = tables(vi.fn(), []);
    charts.install('b', { label: 'B' });
    charts.install('a', { label: 'A' });
    const labels = () => charts.installed(['a', 'gone', 'b']).map(({ label }) => label);
    expect(labels()).toEqual(['A', 'B', 'Table']);
    charts.remove('a');
    expect(labels()).toEqual(['B', 'Table']);
  });

  test('does not use a local MD5 hit when the supplied SHA-256 is missing', async () => {
    const { charts } = tables(vi.fn(), [{ level: 1, md5: md5(1), sha256: 'b'.repeat(64) }]);
    await charts.songIndex(DATA_URL);
    const lookup = { bySHA256: () => undefined, byMD5: () => ({ id: 'other' }) as LibraryChart };
    const level = levelCharts(charts.folders(lookup, new Map(), LABELS));
    expect(level[0]?.availability).toBe('looking');
  });
  test('keeps the full table count and resolves hidden rows in playable-only mode', async () => {
    const find = vi.fn(async (song: { md5?: string }) => (song.md5 === md5(1) ? [offered(1)] : []));
    const { charts } = tables(
      find,
      [1, 2].map((n) => ({ level: 1, md5: md5(n), title: String(n) })),
    );
    await charts.songIndex(DATA_URL);
    charts.setPlayableOnly(true);
    const table = () => charts.folders(NO_CHARTS, new Map(), LABELS)[0]!;
    const level = table().folders![0]!;
    expect(level.charts).toHaveLength(0);
    expect(charts.more(level.moreId!)).toBe(true);
    await vi.waitFor(() => expect(table().count).toEqual({ total: 2, playable: 1 }));
    expect(table().folders![0]!.charts).toHaveLength(1);
    charts.setPlayableOnly(false);
    expect(table().folders![0]!.charts).toHaveLength(2);
  });

  test("reads a table's song list when its folder is opened, then lists its levels and courses", async () => {
    const { charts, relist } = tables(vi.fn(), [{ level: 1, md5: md5(1), title: 'One' }]);
    const course = { label: 'Table', kind: 'difficulty-table' as const, charts: [], courses: [{} as never] };
    const unread = charts.folders(NO_CHARTS, new Map([['Table', course]]), LABELS);
    expect(unread[0]).toMatchObject({ label: 'Table', moreId: `${TABLE_SONGS_MORE_PREFIX}${HEADER_URL}` });
    expect(unread[0]!.folders!.map((folder) => folder.label)).toEqual(['Courses']);
    expect(charts.more('registry-newest')).toBe(false);
    expect(charts.more(`${TABLE_SONGS_MORE_PREFIX}${HEADER_URL}`)).toBe(true);
    expect(charts.folders(NO_CHARTS, new Map(), LABELS)[0]!.loading).toEqual({ label: 'Loading…' });
    await vi.waitFor(() => expect(charts.loadedSongIndex(DATA_URL)).toBeDefined());
    expect(relist).toHaveBeenCalled();
    const read = charts.folders(NO_CHARTS, new Map([['Table', course]]), LABELS);
    expect(read[0]!.moreId).toBeUndefined();
    expect(read[0]!.folders!.map((folder) => folder.label)).toEqual(['★1', 'Courses']);
  });

  test("lists the library's chart, the Registry's one to try, one to pick, and one found nowhere", async () => {
    const songs = [1, 2, 3, 4].map((n) => ({ level: 1, md5: md5(n), title: `Song ${n}` }));
    const find = vi.fn(async (song: { md5?: string }) =>
      song.md5 === md5(2) ? [offered(2)] : song.md5 === md5(3) ? [offered(3), offered(5)] : [],
    );
    const { charts, relist } = tables(find, songs);
    await charts.songIndex(DATA_URL);
    const own = { id: 'local' } as LibraryChart;
    const lookup = { bySHA256: () => undefined, byMD5: (hash: string) => (hash === md5(1) ? own : undefined) };
    const before = levelCharts(charts.folders(lookup, new Map(), LABELS));
    expect(before[0]).toBe(own);
    expect(before.slice(1).map((chart) => chart.availability)).toEqual(['looking', 'looking', 'looking']);
    // Its notes, length and BPM are unknown, and it is listed under the table's key mode.
    expect(before[1]!.catalogStats).toEqual({});
    expect(resolveLibraryChartPlayVariant(before[1]!)).toBe('14');
    relist.mockClear();
    await charts.lookUp(before[1]!);
    expect(find).toHaveBeenCalledTimes(3);
    expect(relist).toHaveBeenCalledTimes(1);
    const after = levelCharts(charts.folders(lookup, new Map(), LABELS));
    expect(after[1]).toMatchObject({ id: registryChartRowId(origin, uuid(2), uuid(102)), availability: 'trial' });
    expect(after[2]).toMatchObject({ id: `table:${md5(3)}`, availability: 'candidates' });
    expect(after[3]).toMatchObject({ id: `table:${md5(4)}`, availability: 'unresolved', title: 'Song 4' });
    expect(charts.choiceOf(after[2]!)?.entries).toEqual([offered(3), offered(5)]);
    expect(charts.choiceOf(after[3]!)).toEqual({ song: { level: '1', md5: md5(4), title: 'Song 4' }, entries: [] });
    // Each chart is asked once a session.
    await charts.lookUp(after[3]!);
    expect(find).toHaveBeenCalledTimes(3);
    // The release picked stands for the chart from then on.
    await charts.choose(charts.choiceOf(after[2]!)!.song, offered(5));
    const picked = levelCharts(charts.folders(lookup, new Map(), LABELS));
    expect(picked[2]).toMatchObject({ id: registryChartRowId(origin, uuid(5), uuid(105)), availability: 'trial' });
    // It can be picked again; a chart one release delivers has nothing to pick.
    expect(charts.choiceOf(picked[2]!)?.entries).toHaveLength(2);
    expect(charts.choiceOf(picked[1]!)).toBeUndefined();
  });

  test('keeps the release picked for the next visit, by its Distribution', async () => {
    const storage = memoryStorage();
    const songs = [{ level: 1, md5: md5(3) }];
    const first = tables(async () => [offered(3), offered(5)], songs, storage).charts;
    await first.songIndex(DATA_URL);
    await first.choose({ level: '1', md5: md5(3) }, offered(5));
    expect(storage.getItem(TABLE_CHART_PICKS_STORAGE_KEY)).toContain(uuid(205));
    // Its Distribution has a newer release by then.
    const newer = { issuer: origin, entry: { ...entryOf(6), distributionId: uuid(205) } };
    const visit = async (entries: OfferedEntry[]) => {
      const { charts } = tables(async () => entries, songs, storage);
      await charts.songIndex(DATA_URL);
      await charts.lookUp(levelCharts(charts.folders(NO_CHARTS, new Map(), LABELS))[0]!);
      return levelCharts(charts.folders(NO_CHARTS, new Map(), LABELS))[0]!;
    };
    expect((await visit([offered(3), newer])).id).toBe(registryChartRowId(origin, uuid(6), uuid(106)));
    // Once it is gone, the player picks again, even if only one alternative remains.
    expect((await visit([offered(3)])).availability).toBe('candidates');
    expect((await visit([offered(3), offered(7)])).availability).toBe('candidates');
  });

  test('counts the charts of a level and of the table, and those that can be played', async () => {
    const songs = [1, 2, 3].map((n) => ({ level: n === 3 ? 2 : 1, md5: md5(n) }));
    const { charts } = tables(async (song) => (song.md5 === md5(1) ? [offered(1)] : []), songs);
    expect(charts.folders(NO_CHARTS, new Map(), LABELS)[0]).not.toHaveProperty('count');
    await charts.songIndex(DATA_URL);
    const [before] = charts.folders(NO_CHARTS, new Map(), LABELS);
    expect(before!.count).toEqual({ total: 3, playable: 0, partial: true });
    await charts.lookUp(before!.folders![0]!.charts[0]!);
    const [after] = charts.folders(NO_CHARTS, new Map(), LABELS);
    expect(after!.folders!.map(({ count }) => count)).toEqual([
      { total: 2, playable: 1 },
      { total: 1, playable: 0, partial: true },
    ]);
    expect(after!.count).toEqual({ total: 3, playable: 1, partial: true });
    expect(
      countTableCharts([
        {},
        { availability: 'candidates' },
        { availability: 'unavailable' },
        { availability: 'unresolved' },
      ]),
    ).toEqual({ total: 4, playable: 2 });
  });

  test('asks again, after a while, for a chart the Registry did not answer for', async () => {
    let clock = 0;
    const find = vi.fn(async () => {
      throw new Error('offline');
    });
    const { charts, relist } = tables(find, [{ level: 1, md5: md5(1) }], memoryStorage(), () => clock);
    await charts.songIndex(DATA_URL);
    relist.mockClear();
    const [row] = levelCharts(charts.folders(NO_CHARTS, new Map(), LABELS));
    await charts.lookUp(row!);
    expect(levelCharts(charts.folders(NO_CHARTS, new Map(), LABELS))[0]!.availability).toBe('looking');
    // Nothing changed, so nothing is listed again, and focusing the level again does not ask at once.
    expect(relist).not.toHaveBeenCalled();
    await charts.lookUp(row!);
    expect(find).toHaveBeenCalledTimes(1);
    clock += TABLE_LOOKUP_RETRY_MS;
    await charts.lookUp(row!);
    expect(find).toHaveBeenCalledTimes(2);
  });
});
