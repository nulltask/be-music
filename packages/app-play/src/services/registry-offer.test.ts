import type { CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { describe, expect, test, vi } from 'vite-plus/test';
import { RegistryCatalogCharts } from './registry-catalog-charts.ts';
import {
  NEWEST_MORE_ID,
  NEWEST_RETRY_MS,
  newestPage,
  readNewestPage,
  readStarterSet,
  RegistryExplore,
  starterCatalogURLs,
  type NewestPage,
  type OfferedEntry,
} from './registry-offer.ts';

const origin = 'https://registry.example';
const summary: CatalogChart = {
  chartId: '018bcfe5-6800-7000-8000-000000000006',
  format: 'bms',
  title: 'One',
  sourcePath: 'song/a.bms',
  sha256: 'a'.repeat(64),
  md5: 'b'.repeat(32),
  chartFingerprint: `bmfp0:${'c'.repeat(64)}`,
  mode: '7',
  requiredCapabilities: ['bms'],
};
const releaseId = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const entryOf = (n: number): CatalogEntry => ({
  releaseId: releaseId(n),
  distributionId: '018bcfe5-6800-7000-8000-100000000002',
  trackId: '018bcfe5-6800-7000-8000-100000000003',
  publisher: { id: '018bcfe5-6800-7000-8000-100000000004', name: 'Artist', kind: 'artist' },
  title: `Song ${n}`,
  artist: 'Artist',
  manifestURL: `/v0/releases/${releaseId(n)}/manifest`,
  manifestDigest: 'a'.repeat(64),
  charts: [summary],
});
const offered = (n: number): OfferedEntry => ({ issuer: origin, entry: entryOf(n) });
const packageId = '018bcfe5-6800-7000-8000-000000000010';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('reading the offer', () => {
  test('lists the starter Packages’ catalog URLs, resolved against the page', () => {
    expect(
      starterCatalogURLs(
        { packages: [{ catalogURL: `/v0/catalogs/package/${packageId}` }, { catalogURL: 3 }] },
        `${origin}/v0/discover/starter`,
      ),
    ).toEqual([`${origin}/v0/catalogs/package/${packageId}`]);
    expect(() => starterCatalogURLs({}, origin)).toThrow('not a list');
  });

  test('validates a page of the newest releases and resolves its URLs', () => {
    const page = newestPage({ issuer: origin, entries: [entryOf(1)], nextCursor: 'c1' }, `${origin}/v0/discover/new`);
    expect(page.nextCursor).toBe('c1');
    expect(page.entries[0]?.entry.manifestURL).toBe(`${origin}${entryOf(1).manifestURL}`);
    expect(newestPage({ issuer: origin, entries: [], nextCursor: null }, origin)).toEqual({ entries: [] });
    expect(() => newestPage({ issuer: origin, entries: [{ title: 'x' }] }, origin)).toThrow('invalid');
    expect(() => newestPage({ entries: [] }, origin)).toThrow('issuer');
  });

  test('reads the starter Packages’ catalogs, and a page of the newest releases by its cursor', async () => {
    const catalog = {
      schemaVersion: '0.0.0',
      issuer: origin,
      target: { type: 'package', id: packageId, name: 'Starter' },
      revision: 1,
      updatedAt: '2026-12-01T00:00:00.000Z',
      entries: [{ ...entryOf(1), position: 0 }],
    };
    const doFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${origin}/v0/discover/starter`)
        return json({
          packages: [{ id: packageId, name: 'Starter', catalogURL: `/v0/catalogs/package/${packageId}` }],
        });
      if (url === `${origin}/v0/catalogs/package/${packageId}`) return json(catalog);
      if (url === `${origin}/v0/discover/new?limit=50&cursor=c1`) return json({ issuer: origin, entries: [] });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const starter = await readStarterSet(origin, { fetch: doFetch });
    expect(starter.map(({ entry }) => entry.releaseId)).toEqual([releaseId(1)]);
    expect(await readNewestPage(origin, 'c1', { fetch: doFetch })).toEqual({ entries: [] });
    await expect(readNewestPage(origin, undefined, { fetch: doFetch })).rejects.toThrow('HTTP 404');
    expect(doFetch).toHaveBeenCalledWith(`${origin}/v0/discover/starter`, { credentials: 'omit' });
  });
});

describe('RegistryExplore', () => {
  /** A reader whose reads the test settles: each call waits on the next `settle`. */
  function harness(options: { origin?: string | undefined } = {}) {
    const pages: Array<{
      cursor: string | undefined;
      resolve: (page: NewestPage) => void;
      reject: (error: Error) => void;
    }> = [];
    let starter!: { resolve: (entries: OfferedEntry[]) => void; reject: (error: Error) => void };
    let now = 0;
    const relist = vi.fn();
    const charts = new RegistryCatalogCharts(vi.fn());
    const explore = new RegistryExplore(charts, relist, {
      origin: () => ('origin' in options ? options.origin : origin),
      readStarter: () => new Promise((resolve, reject) => (starter = { resolve, reject })),
      readNewest: (_origin, cursor) => new Promise((resolve, reject) => pages.push({ cursor, resolve, reject })),
      now: () => now,
      warn: vi.fn(),
    });
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    return {
      explore,
      relist,
      pages,
      starter: () => starter,
      flush,
      wait: (ms: number) => (now += ms),
      ids: (part: 'starter' | 'newest') =>
        explore.sources()?.[part]?.charts.map((chart) => chart.id.split(':').at(-2)?.slice(-2)),
    };
  }

  test('lists both parts as read from the start, and each as it arrives', async () => {
    const { explore, relist, pages, starter, flush, ids } = harness();
    expect(explore.sources()).toEqual({
      starter: { charts: [], loading: true },
      newest: { charts: [], loading: true },
    });
    explore.start();
    explore.start();
    expect(pages).toHaveLength(1);
    pages[0]!.resolve({ entries: [offered(1), offered(2)], nextCursor: 'c1' });
    await flush();
    expect(explore.sources()?.newest).toMatchObject({ loading: false, moreId: NEWEST_MORE_ID });
    expect(ids('newest')).toEqual(['01', '02']);
    expect(explore.sources()?.starter?.loading).toBe(true);
    starter().reject(new Error('down'));
    await flush();
    // A starter set that could not be read is left empty, and no longer read.
    expect(explore.sources()?.starter).toEqual({ charts: [], loading: false });
    expect(relist).toHaveBeenCalledTimes(2);
  });

  test('reads the next page on asking, once at a time, until the last', async () => {
    const { explore, relist, pages, flush, ids } = harness();
    explore.start();
    explore.more(NEWEST_MORE_ID);
    // The first page is read still.
    expect(pages).toHaveLength(1);
    pages[0]!.resolve({ entries: [offered(1), offered(2)], nextCursor: 'c1' });
    await flush();
    explore.more('other');
    explore.more(NEWEST_MORE_ID);
    explore.more(NEWEST_MORE_ID);
    expect(pages.map(({ cursor }) => cursor)).toEqual([undefined, 'c1']);
    // While it is read the folder says so and asks for nothing more.
    expect(explore.sources()?.newest).toMatchObject({ loading: true });
    expect(explore.sources()?.newest?.moreId).toBeUndefined();
    const relists = relist.mock.calls.length;
    // A release that moved onto the next page is listed once.
    pages[1]!.resolve({ entries: [offered(2), offered(3)] });
    await flush();
    expect(relist.mock.calls.length).toBe(relists + 1);
    expect(ids('newest')).toEqual(['01', '02', '03']);
    expect(explore.sources()?.newest).toEqual(expect.objectContaining({ loading: false }));
    expect(explore.sources()?.newest?.moreId).toBeUndefined();
    explore.more(NEWEST_MORE_ID);
    expect(pages).toHaveLength(2);
  });

  test('asks again for a page that could not be read only after a while', async () => {
    const { explore, pages, flush, wait } = harness();
    explore.start();
    pages[0]!.resolve({ entries: [offered(1)], nextCursor: 'c1' });
    await flush();
    explore.more(NEWEST_MORE_ID);
    pages[1]!.reject(new Error('down'));
    await flush();
    expect(explore.sources()?.newest).toMatchObject({ loading: false, moreId: NEWEST_MORE_ID });
    explore.more(NEWEST_MORE_ID);
    expect(pages).toHaveLength(2);
    wait(NEWEST_RETRY_MS);
    explore.more(NEWEST_MORE_ID);
    expect(pages.map(({ cursor }) => cursor)).toEqual([undefined, 'c1', 'c1']);
  });

  test('lists nothing and reads nothing outside a page', () => {
    const { explore, pages } = harness({ origin: undefined });
    explore.start();
    explore.more(NEWEST_MORE_ID);
    expect(explore.sources()).toBeUndefined();
    expect(pages).toHaveLength(0);
  });
});
