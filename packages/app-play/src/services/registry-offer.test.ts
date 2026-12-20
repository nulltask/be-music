import type { CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { describe, expect, test, vi } from 'vite-plus/test';
import { RegistryCatalogCharts } from './registry-catalog-charts.ts';
import {
  NEWEST_MORE_ID,
  newestPage,
  PACKAGE_MORE_PREFIX,
  packageLabels,
  PACKAGES_MORE_ID,
  packagesPage,
  readNewestPage,
  readPackageEntries,
  readPackagesPage,
  RegistryExplore,
  type OfferedEntry,
  type OfferedPackage,
} from './registry-offer.ts';
import { LIST_RETRY_MS, type ListPage } from './paged-list.ts';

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
  test('lists the Packages of a page with their catalogs, resolved against the page', () => {
    const item = {
      id: packageId,
      title: 'Pack',
      owner: { name: 'Crew' },
      catalogURL: `/v0/catalogs/package/${packageId}`,
    };
    expect(
      packagesPage(
        { items: [item, { ...item, catalogURL: null }, { title: 'x' }, null], nextCursor: packageId },
        `${origin}/v0/discover/packages`,
      ),
    ).toEqual({
      items: [
        { id: packageId, title: 'Pack', owner: 'Crew', catalogURL: `${origin}/v0/catalogs/package/${packageId}` },
      ],
      nextCursor: packageId,
    });
    expect(packagesPage({ items: [], nextCursor: null }, origin)).toEqual({ items: [] });
    expect(() => packagesPage({}, origin)).toThrow('not a list');
  });

  test('labels each Package by its title, and one whose title is taken by its owner or a number', () => {
    const pack = (title: string, owner: string) => ({ title, owner });
    expect(
      packageLabels([pack('Pack', 'Ann'), pack('Other', 'Ann'), pack('Pack', 'Ben'), pack('Pack', 'Ben')]),
    ).toEqual(['Pack', 'Other', 'Pack (Ben)', 'Pack (Ben) (2)']);
    expect(packageLabels([pack('Pack', ''), pack('Pack', '')])).toEqual(['Pack', 'Pack (2)']);
  });

  test('validates a page of the newest releases and resolves its URLs', () => {
    const page = newestPage({ issuer: origin, entries: [entryOf(1)], nextCursor: 'c1' }, `${origin}/v0/discover/new`);
    expect(page.nextCursor).toBe('c1');
    expect(page.items[0]?.entry.manifestURL).toBe(`${origin}${entryOf(1).manifestURL}`);
    expect(newestPage({ issuer: origin, entries: [], nextCursor: null }, origin)).toEqual({ items: [] });
    expect(() => newestPage({ issuer: origin, entries: [{ title: 'x' }] }, origin)).toThrow('invalid');
    expect(() => newestPage({ entries: [] }, origin)).toThrow('issuer');
  });

  test('reads a page of the Packages and of the newest releases by its cursor, and a Package’s catalog', async () => {
    const catalog = {
      schemaVersion: '0.0.0',
      issuer: origin,
      target: { type: 'package', id: packageId, name: 'Pack' },
      revision: 1,
      updatedAt: '2026-12-01T00:00:00.000Z',
      entries: [{ ...entryOf(1), position: 0 }],
    };
    const doFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${origin}/v0/discover/packages?limit=50`) return json({ items: [], nextCursor: null });
      if (url === `${origin}/v0/catalogs/package/${packageId}`) return json(catalog);
      if (url === `${origin}/v0/discover/new?limit=50&cursor=c1`) return json({ issuer: origin, entries: [] });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const entries = await readPackageEntries(`${origin}/v0/catalogs/package/${packageId}`, { fetch: doFetch });
    expect(entries.map(({ entry }) => entry.releaseId)).toEqual([releaseId(1)]);
    expect(await readPackagesPage(origin, undefined, { fetch: doFetch })).toEqual({ items: [] });
    expect(await readNewestPage(origin, 'c1', { fetch: doFetch })).toEqual({ items: [] });
    await expect(readNewestPage(origin, undefined, { fetch: doFetch })).rejects.toThrow('HTTP 404');
    expect(doFetch).toHaveBeenCalledWith(`${origin}/v0/discover/packages?limit=50`, { credentials: 'omit' });
  });
});

describe('RegistryExplore', () => {
  interface Read<T> {
    cursor: string | undefined;
    resolve: (page: ListPage<T>) => void;
    reject: (error: Error) => void;
  }
  const pack = (n: number): OfferedPackage => ({
    id: `p${n}`,
    title: `Pack ${n}`,
    owner: 'Crew',
    catalogURL: `${origin}/p${n}`,
  });

  /** A reader whose reads the test settles. */
  function harness(options: { origin?: string | undefined } = {}) {
    const pages: Read<OfferedEntry>[] = [];
    const packages: Read<OfferedPackage>[] = [];
    const opened: { url: string; resolve: (entries: OfferedEntry[]) => void; reject: (error: Error) => void }[] = [];
    let now = 0;
    const relist = vi.fn();
    const charts = new RegistryCatalogCharts(vi.fn());
    const explore = new RegistryExplore(charts, relist, {
      origin: () => ('origin' in options ? options.origin : origin),
      readPackages: (_origin, cursor) => new Promise((resolve, reject) => packages.push({ cursor, resolve, reject })),
      readPackage: (url) => new Promise((resolve, reject) => opened.push({ url, resolve, reject })),
      readNewest: (_origin, cursor) => new Promise((resolve, reject) => pages.push({ cursor, resolve, reject })),
      now: () => now,
      warn: vi.fn(),
    });
    const idsOf = (listed: readonly { id: string }[] | undefined) =>
      listed?.map((chart) => chart.id.split(':').at(-2)?.slice(-2));
    return {
      explore,
      charts,
      relist,
      pages,
      packages,
      opened,
      flush: () => new Promise((resolve) => setTimeout(resolve, 0)),
      wait: (ms: number) => (now += ms),
      newest: () => idsOf(explore.sources()?.newest?.charts),
      folder: (index: number) => explore.sources()?.packages?.packages[index],
      chartsIn: (index: number) => idsOf(explore.sources()?.packages?.packages[index]?.charts),
    };
  }

  test('lists both parts as read from the start, and each as it arrives', async () => {
    const { explore, relist, pages, packages, flush, newest } = harness();
    expect(explore.sources()).toEqual({
      packages: { packages: [], loading: true },
      newest: { charts: [], loading: true },
    });
    explore.start();
    explore.start();
    expect(pages).toHaveLength(1);
    expect(packages).toHaveLength(1);
    pages[0]!.resolve({ items: [offered(1), offered(2)], nextCursor: 'c1' });
    await flush();
    expect(explore.sources()?.newest).toMatchObject({ loading: false, moreId: NEWEST_MORE_ID });
    expect(newest()).toEqual(['01', '02']);
    expect(explore.sources()?.packages?.loading).toBe(true);
    packages[0]!.reject(new Error('down'));
    await flush();
    // Packages that could not be read are left empty, and no longer read.
    expect(explore.sources()?.packages).toEqual({ packages: [], loading: false });
    expect(relist).toHaveBeenCalledTimes(2);
  });

  test("reads a Package's charts once its folder is opened, once, and not before", async () => {
    const { explore, charts, packages, opened, flush, folder, chartsIn } = harness();
    explore.start();
    packages[0]!.resolve({ items: [pack(1), pack(2)] });
    await flush();
    expect(opened).toHaveLength(0);
    const moreId = `${PACKAGE_MORE_PREFIX}p2`;
    expect(folder(1)).toEqual({ label: 'Pack 2', charts: [], loading: false, moreId });
    explore.more(moreId);
    explore.more(moreId);
    expect(opened.map(({ url }) => url)).toEqual([`${origin}/p2`]);
    expect(folder(1)).toMatchObject({ loading: true });
    opened[0]!.resolve([offered(2), offered(1)]);
    await flush();
    expect(chartsIn(1)).toEqual(['02', '01']);
    expect(folder(1)).toMatchObject({ loading: false });
    expect(folder(1)).not.toHaveProperty('moreId');
    expect(chartsIn(0)).toEqual([]);
    // To try, not in the library.
    expect(charts.charts).toEqual([]);
    explore.more(moreId);
    explore.more(`${PACKAGE_MORE_PREFIX}unknown`);
    expect(opened).toHaveLength(1);
  });

  test('asks again for a Package that could not be read only after a while', async () => {
    const { explore, packages, opened, flush, wait, folder } = harness();
    explore.start();
    packages[0]!.resolve({ items: [pack(1)] });
    await flush();
    const moreId = `${PACKAGE_MORE_PREFIX}p1`;
    explore.more(moreId);
    opened[0]!.reject(new Error('down'));
    await flush();
    expect(folder(0)).toMatchObject({ loading: false, moreId });
    explore.more(moreId);
    expect(opened).toHaveLength(1);
    wait(LIST_RETRY_MS);
    explore.more(moreId);
    expect(opened).toHaveLength(2);
  });

  test('reads the next page of the Packages on asking', async () => {
    const { explore, packages, flush } = harness();
    explore.start();
    packages[0]!.resolve({ items: [pack(1)], nextCursor: 'p1' });
    await flush();
    expect(explore.sources()?.packages).toMatchObject({ loading: false, moreId: PACKAGES_MORE_ID });
    explore.more(PACKAGES_MORE_ID);
    expect(packages.map(({ cursor }) => cursor)).toEqual([undefined, 'p1']);
    expect(explore.sources()?.packages).toMatchObject({ loading: true });
    packages[1]!.resolve({ items: [pack(1), pack(2)] });
    await flush();
    expect(explore.sources()?.packages?.packages.map(({ label }) => label)).toEqual(['Pack 1', 'Pack 2']);
    expect(explore.sources()?.packages).not.toHaveProperty('moreId');
  });

  test('reads the next page of the newest releases on asking, once at a time, until the last', async () => {
    const { explore, relist, pages, flush, newest } = harness();
    explore.start();
    explore.more(NEWEST_MORE_ID);
    // The first page is read still.
    expect(pages).toHaveLength(1);
    pages[0]!.resolve({ items: [offered(1), offered(2)], nextCursor: 'c1' });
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
    pages[1]!.resolve({ items: [offered(2), offered(3)] });
    await flush();
    expect(relist.mock.calls.length).toBe(relists + 1);
    expect(newest()).toEqual(['01', '02', '03']);
    expect(explore.sources()?.newest).toEqual(expect.objectContaining({ loading: false }));
    expect(explore.sources()?.newest?.moreId).toBeUndefined();
    explore.more(NEWEST_MORE_ID);
    expect(pages).toHaveLength(2);
  });

  test('asks again for a page that could not be read only after a while', async () => {
    const { explore, pages, flush, wait } = harness();
    explore.start();
    pages[0]!.resolve({ items: [offered(1)], nextCursor: 'c1' });
    await flush();
    explore.more(NEWEST_MORE_ID);
    pages[1]!.reject(new Error('down'));
    await flush();
    expect(explore.sources()?.newest).toMatchObject({ loading: false, moreId: NEWEST_MORE_ID });
    explore.more(NEWEST_MORE_ID);
    expect(pages).toHaveLength(2);
    wait(LIST_RETRY_MS);
    explore.more(NEWEST_MORE_ID);
    expect(pages.map(({ cursor }) => cursor)).toEqual([undefined, 'c1', 'c1']);
  });

  test('lists nothing and reads nothing outside a page', () => {
    const { explore, pages, packages } = harness({ origin: undefined });
    explore.start();
    explore.more(NEWEST_MORE_ID);
    expect(explore.sources()).toBeUndefined();
    expect(pages).toHaveLength(0);
    expect(packages).toHaveLength(0);
  });
});
