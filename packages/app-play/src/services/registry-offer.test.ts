import type { CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { LibraryMembership } from './library-membership.ts';
import { RegistryCatalogCharts, registryChartRowId } from './registry-catalog-charts.ts';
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

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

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
    const genres = { [releaseId(1)]: 'TRANCE', [releaseId(2)]: 1 };
    expect(
      newestPage({ issuer: origin, entries: [entryOf(1), entryOf(2)], genres }, origin).items.map(({ genre }) => genre),
    ).toEqual(['TRANCE', undefined]);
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
    const doFetch = vi.fn(async (input: string | URL) => {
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
    snapshotId?: string | undefined;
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
    const signals: (AbortSignal | undefined)[] = [];
    const pages: Read<OfferedEntry>[] = [];
    const packages: Read<OfferedPackage>[] = [];
    const opened: { url: string; resolve: (entries: OfferedEntry[]) => void; reject: (error: Error) => void }[] = [];
    let now = 0;
    const relist = vi.fn();
    const charts = new RegistryCatalogCharts(vi.fn());
    const explore = new RegistryExplore(charts, relist, {
      origin: () => ('origin' in options ? options.origin : origin),
      readPackages: (_origin, cursor, opts) => {
        signals.push(opts?.signal);
        return new Promise((resolve, reject) =>
          packages.push({ cursor, snapshotId: opts?.snapshotId, resolve, reject }),
        );
      },
      readPackage: (url, opts) => {
        signals.push(opts?.signal);
        return new Promise((resolve, reject) => opened.push({ url, resolve, reject }));
      },
      readNewest: (_origin, cursor, opts) => {
        signals.push(opts?.signal);
        return new Promise((resolve, reject) => pages.push({ cursor, snapshotId: opts?.snapshotId, resolve, reject }));
      },
      now: () => now,
      warn: vi.fn(),
    });
    const idsOf = (listed: readonly { id: string }[] | undefined) =>
      listed?.map((chart) => chart.id.split(':').at(-2)?.slice(-2));
    return {
      explore,
      charts,
      relist,
      signals,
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

  test('extends sparse discovery groups a page at a time without draining either feed', async () => {
    const { explore, pages, packages, flush } = harness();
    explore.start();
    explore.setLevelRange([12, 13]);
    packages[0]!.resolve({ items: [pack(1)], nextCursor: 'next' });
    pages[0]!.resolve({ items: [offered(1)], nextCursor: 'more' });
    await flush();
    const next = explore.extendDiscovery();
    expect(await explore.extendDiscovery()).toBe('failed');
    packages[1]!.resolve({ items: [{ ...pack(2), event: true }] });
    pages[1]!.resolve({
      items: [
        { issuer: origin, entry: { ...entryOf(2), charts: [{ ...summary, level: 12.5 }] }, publicationYear: 2024 },
      ],
      nextCursor: 'last',
    });
    expect(await next).toBe('more');
    const folder = (label: string) => explore.sources()?.folders?.find((f) => f.label === label);
    expect(explore.sources()?.events?.folders?.[0]?.label).toBe('Pack 2');
    expect(folder('Your Level')?.charts.map((item) => item.playLevel)).toContain(12.5);
    expect(folder('Registry publication year')?.folders?.map((item) => item.label)).toContain('2024');
    expect(pages).toHaveLength(2);
    const last = explore.extendDiscovery();
    pages[2]!.resolve({ items: [offered(3)] });
    expect(await last).toBe('complete');
    expect(packages).toHaveLength(2);
    expect(await explore.extendDiscovery()).toBe('complete');
    expect(pages).toHaveLength(3);
  });

  test('groups event packages and years only in Discover', async () => {
    const { explore, pages, packages, flush, charts } = harness();
    explore.start();
    const entries = [1, 2, 3].map((n) => ({ ...entryOf(n), charts: [{ ...summary, level: n + 12 }] }));
    const page = newestPage(
      {
        issuer: origin,
        entries,
        publicationYears: { [releaseId(1)]: 2025, [releaseId(2)]: 2026, [releaseId(3)]: 'unknown' },
        filesModifiedYears: { [releaseId(1)]: 2008, [releaseId(3)]: 2012 },
      },
      origin,
    );
    pages[0]!.resolve(page);
    packages[0]!.resolve({ items: [{ ...pack(1), event: true }, pack(2)] });
    await flush();
    const groups = () => explore.sources()?.folders ?? [];
    const folder = (label: string) => groups().find((f) => f.label === label);
    expect(explore.sources()?.events?.folders?.map((f) => f.label)).toEqual(['Pack 1']);
    expect(folder('Registry publication year')?.folders?.map((f) => f.label)).toEqual(['2026', '2025', 'Unknown']);
    // A work made years before it came to the Registry is found by the year it was made, too.
    expect(folder('By year made')?.folders?.map((f) => [f.label, f.charts.map((c) => c.playLevel)])).toEqual([
      ['2012', [15]],
      ['2008', [13]],
      ['Unknown', [14]],
    ]);
    expect(folder('By level')?.folders?.map((f) => f.label)).toEqual(['13', '14', '15']);
    expect(explore.setLevelRange([13.5, 15])).toBe(true);
    expect(folder('Your Level')?.charts.map((c) => c.playLevel)).toEqual([14, 15]);
    expect(explore.setLevelRange([20, 10])).toBe(false);
    expect(explore.setLevelRange([NaN, 10])).toBe(false);
    expect(explore.levelRange).toEqual([13.5, 15]);
    expect(charts.charts).toHaveLength(0);
    explore.setHidden(folder('Registry publication year')!.folders![1]!.charts[0]!.id, true);
    expect(folder('Registry publication year')?.folders?.map((f) => f.label)).toEqual(['2026', 'Unknown']);
    explore.setLevelRange(undefined);
    expect(folder('By level')?.folders).toHaveLength(2);
  });

  test('groups the newest releases as the library is, and reads the rest while a view is open', async () => {
    const { explore, pages, packages, flush, charts } = harness();
    explore.start();
    packages[0]!.resolve({ items: [] });
    const release = (n: number, title: string, genre: string | undefined, initial: number): OfferedEntry => ({
      issuer: origin,
      entry: { ...entryOf(n), charts: [{ ...summary, title, bpm: { min: initial, max: initial, initial } }] },
      publicationYear: 2026,
      ...(genre === undefined ? {} : { genre }),
    });
    pages[0]!.resolve({ items: [release(1, 'Beta', 'TRANCE', 150)], nextCursor: 'more' });
    await flush();
    const folders = () => explore.sources()?.folders ?? [];
    const grouped = () => folders().filter((folder) => folder.folders !== undefined);
    const groups = () => grouped().map(({ label, folders }) => [label, folders?.map((group) => group.label)]);
    expect(groups()).toEqual([
      ['By level', ['Other']],
      ['By genre', ['TRANCE']],
      ['By BPM', ['140–159']],
      ['By artist', ['Artist']],
      ['By creator', ['Artist']],
      ['By title', ['B']],
      ['By year made', ['Unknown']],
      ['Registry publication year', ['2026']],
    ]);
    // Each view and each group in it asks for the rest: a release not read yet may belong in any of them.
    const everyFolder = () => folders().flatMap((folder) => [folder, ...(folder.folders ?? [])]);
    for (const folder of everyFolder()) expect(folder).toMatchObject({ moreId: NEWEST_MORE_ID, readWhole: true });
    explore.more(NEWEST_MORE_ID);
    for (const folder of everyFolder()) expect(folder.loading).toBeDefined();
    pages[1]!.resolve({ items: [release(2, 'Alpha', 'HOUSE', 128), release(3, 'Gamma', undefined, 128)] });
    await flush();
    expect(groups().slice(1, 6)).toEqual([
      ['By genre', ['HOUSE', 'TRANCE', 'Unknown']],
      ['By BPM', ['120–139', '140–159']],
      ['By artist', ['Artist']],
      ['By creator', ['Artist']],
      ['By title', ['A', 'B', 'G']],
    ]);
    for (const folder of everyFolder()) expect([folder.moreId, folder.loading]).toEqual([undefined, undefined]);
    expect(charts.charts).toHaveLength(0);
    explore.setLevelRange([1, 2]);
    expect(folders()[1]).toMatchObject({ label: 'Your Level', charts: [] });
  });

  test('hiding discovery cancels initial reads and ignores their late results after reopening', async () => {
    const { explore, signals, packages, pages, flush, newest, folder } = harness();
    explore.start();
    explore.setVisible(false);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true]);
    explore.setVisible(true);
    packages[1]!.resolve({ items: [pack(2)] });
    pages[1]!.resolve({ items: [offered(2)] });
    await flush();
    packages[0]!.resolve({ items: [pack(1)] });
    pages[0]!.resolve({ items: [offered(1)] });
    await flush();
    expect(newest()).toEqual(['02']);
    expect(folder(0)?.label).toBe('Pack 2');
    expect(folder(1)).toBeUndefined();
  });

  test('resumes the same cursor and package without a late read clearing the new loading state', async () => {
    const { explore, signals, packages, pages, opened, flush, newest, folder, chartsIn } = harness();
    explore.start();
    packages[0]!.resolve({ items: [pack(1)] });
    pages[0]!.resolve({ items: [offered(1)], nextCursor: 'next' });
    await flush();
    const id = PACKAGE_MORE_PREFIX + 'p1';
    explore.more(id);
    explore.more(NEWEST_MORE_ID);
    explore.setVisible(false);
    expect(signals.slice(2).map((signal) => signal?.aborted)).toEqual([true, true]);
    explore.setVisible(true);
    explore.more(id);
    explore.more(NEWEST_MORE_ID);
    expect(pages.map((page) => page.cursor)).toEqual([undefined, 'next', 'next']);
    expect(packages).toHaveLength(1);
    opened[0]!.reject(new Error('cancelled'));
    pages[1]!.resolve({ items: [offered(2)] });
    await flush();
    expect(folder(0)?.loading).toBe(true);
    expect(explore.sources()?.newest?.loading).toBe(true);
    opened[1]!.resolve([offered(4)]);
    pages[2]!.resolve({ items: [offered(3)] });
    await flush();
    expect(newest()).toEqual(['01', '03']);
    expect(chartsIn(0)).toEqual(['04']);
  });

  test('an interrupted refresh cannot overwrite a newer refresh', async () => {
    const { explore, packages, pages, flush, newest, folder } = harness();
    explore.start();
    packages[0]!.resolve({ items: [] });
    pages[0]!.resolve({ items: [] });
    await flush();
    const interrupted = explore.refresh();
    explore.setVisible(false);
    explore.setVisible(true);
    const current = explore.refresh();
    packages[2]!.resolve({ items: [pack(3)] });
    pages[2]!.resolve({ items: [offered(3)] });
    expect(await current).toBe(true);
    packages[1]!.resolve({ items: [pack(2)] });
    pages[1]!.resolve({ items: [offered(2)] });
    expect(await interrupted).toBe(false);
    expect(newest()).toEqual(['03']);
    expect(folder(0)?.label).toBe('Pack 3');
  });

  test('isolates feed snapshots, and refreshes both from a fresh generation', async () => {
    const { explore, packages, pages, newest, folder, flush } = harness();
    explore.start();
    packages[0]!.resolve({ items: [pack(1)], snapshotId: 'packs', nextCursor: 'p' });
    pages[0]!.resolve({ items: [offered(1)], snapshotId: 'releases', nextCursor: 'r' });
    await flush();
    explore.more(PACKAGES_MORE_ID);
    explore.more(NEWEST_MORE_ID);
    expect(packages[1]).toMatchObject({ cursor: 'p', snapshotId: 'packs' });
    expect(pages[1]).toMatchObject({ cursor: 'r', snapshotId: 'releases' });
    packages[1]!.resolve({ items: [pack(2)], snapshotId: 'packs' });
    pages[1]!.resolve({ items: [offered(2)], snapshotId: 'changed' });
    await flush();
    expect(newest()).toEqual(['01']);
    expect(folder(1)?.label).toBe('Pack 2');
    const refresh = explore.refresh();
    expect(pages[2]?.snapshotId).toBeUndefined();
    expect(packages[2]?.snapshotId).toBeUndefined();
    packages[2]!.resolve({ items: [pack(3)], snapshotId: 'next-packs' });
    pages[2]!.resolve({ items: [offered(3)], snapshotId: 'changed' });
    expect(await refresh).toBe(true);
    expect(explore.needsRefresh).toBe(false);
    expect(newest()).toEqual(['03']);
  });

  test('keeps both lists after a failed refresh and replaces them together on retry', async () => {
    const { explore, pages, packages, flush, newest, folder } = harness();
    explore.start();
    pages[0]!.resolve({ items: [offered(1)] });
    packages[0]!.resolve({ items: [pack(1)] });
    await flush();
    const failed = explore.refresh();
    expect(await explore.refresh()).toBe(false);
    pages[1]!.resolve({ items: [offered(2)] });
    packages[1]!.reject(new Error('offline'));
    expect(await failed).toBe(false);
    expect(newest()).toEqual(['01']);
    expect(folder(0)?.label).toBe('Pack 1');
    const refreshed = explore.refresh();
    pages[2]!.resolve({ items: [offered(3)] });
    packages[2]!.resolve({ items: [pack(3)] });
    expect(await refreshed).toBe(true);
    expect(newest()).toEqual(['03']);
    expect(folder(0)?.label).toBe('Pack 3');
    explore.setVisible(false);
    expect(await explore.refresh()).toBe(false);
  });

  test('hides one chart from New while leaving search and Packages intact', async () => {
    const { explore, charts, pages, packages, opened, flush, newest, chartsIn } = harness();
    explore.start();
    pages[0]!.resolve({ items: [offered(1), offered(2)] });
    packages[0]!.resolve({ items: [pack(1)] });
    await flush();
    explore.more(PACKAGE_MORE_PREFIX + 'p1');
    opened[0]!.resolve([offered(1)]);
    await flush();
    const id = charts.offeredCharts().newest[0]!.id;
    explore.setHidden(id, true);
    expect(newest()).toEqual(['02']);
    expect(chartsIn(0)).toEqual(['01']);
    expect(charts.listSearchCharts([offered(1)])[0]?.id).toBe(id);
    explore.setHidden(id, false);
    expect(newest()).toEqual(['01', '02']);
    explore.setHidden(id, true);
    explore.restoreAll();
    expect(explore.isHidden(id)).toBe(false);
  });

  test('two open tabs keep the releases each hid, and follow the other when it turns discovery off or on', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    try {
      const first = harness();
      const second = harness();
      first.explore.start();
      second.explore.start();
      first.explore.setHidden('a', true);
      second.explore.setHidden('b', true);
      const later = harness();
      expect([later.explore.isHidden('a'), later.explore.isHidden('b')]).toEqual([true, true]);
      first.explore.setVisible(false);
      second.explore.setHidden('a', false);
      expect(second.explore.visible).toBe(false);
      expect(second.explore.sources()).toBeUndefined();
      expect(harness().explore.visible).toBe(false);
      const asked = second.pages.length;
      first.explore.setVisible(true);
      second.explore.setHidden('b', false);
      expect(second.explore.visible).toBe(true);
      expect(second.pages).toHaveLength(asked + 1);
      expect(harness().explore.isHidden('a')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('keeps discovery off across visits and resumes paging only when enabled', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key),
      setItem: (key: string, value: string) => store.set(key, value),
    });
    try {
      const first = harness();
      first.explore.setHidden('row', true);
      first.explore.setLevelRange([1, 14]);
      first.explore.setVisible(false);
      const { explore, pages, packages, flush } = harness();
      explore.start();
      expect(explore.levelRange).toEqual([1, 14]);
      expect(explore.sources()).toBeUndefined();
      expect(explore.isHidden('row')).toBe(true);
      expect(pages).toHaveLength(0);
      expect(packages).toHaveLength(0);
      explore.setVisible(true);
      expect(packages).toHaveLength(1);
      explore.setVisible(false);
      pages[0]!.resolve({ items: [offered(1)], nextCursor: 'more' });
      await flush();
      explore.more(NEWEST_MORE_ID);
      expect(pages).toHaveLength(1);
      expect(explore.sources()).toBeUndefined();
      explore.setVisible(true);
      explore.more(NEWEST_MORE_ID);
      expect(pages).toHaveLength(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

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

  test('goes on by itself after the Registry changed the list', async () => {
    const { explore, pages, packages, flush, newest } = harness();
    explore.start();
    packages[0]!.resolve({ items: [] });
    pages[0]!.resolve({ items: [offered(3), offered(2)], snapshotId: 'old', nextCursor: 'old-1' });
    await flush();
    explore.more(NEWEST_MORE_ID);
    pages[1]!.reject(
      await readNewestPage(origin, 'old-1', { fetch: async () => new Response(null, { status: 409 }) }).then(
        () => new Error('read'),
        (error: Error) => error,
      ),
    );
    await flush();
    // The rows stay under the player, and the folder still says that there is more.
    expect(newest()).toEqual(['03', '02']);
    expect(explore.needsRefresh).toBe(false);
    expect(explore.sources()?.newest).toMatchObject({ loading: false, moreId: NEWEST_MORE_ID });
    explore.more(NEWEST_MORE_ID);
    expect(pages[2]).toMatchObject({ cursor: undefined, snapshotId: undefined });
    pages[2]!.resolve({ items: [offered(4), offered(3)], snapshotId: 'new', nextCursor: 'new-1' });
    await flush();
    expect(newest()).toEqual(['04', '03', '02']);
    explore.more(NEWEST_MORE_ID);
    expect(pages[3]).toMatchObject({ cursor: 'new-1', snapshotId: 'new' });
    pages[3]!.resolve({ items: [offered(2), offered(1)], snapshotId: 'new' });
    await flush();
    expect(newest()).toEqual(['04', '03', '02', '01']);
    expect(explore.sources()?.newest?.moreId).toBeUndefined();
    expect(packages).toHaveLength(1);
  });

  test('keeps an opened Package open while the Packages are read again', async () => {
    const { explore, packages, pages, opened, flush, chartsIn, folder } = harness();
    explore.start();
    pages[0]!.resolve({ items: [] });
    packages[0]!.resolve({ items: [pack(2)], snapshotId: 'old', nextCursor: 'old-1' });
    await flush();
    explore.more(`${PACKAGE_MORE_PREFIX}p2`);
    opened[0]!.resolve([offered(7)]);
    await flush();
    explore.more(PACKAGES_MORE_ID);
    packages[1]!.resolve({ items: [pack(1)], snapshotId: 'new' });
    await flush();
    explore.more(PACKAGES_MORE_ID);
    packages[2]!.resolve({ items: [pack(3), pack(2)], snapshotId: 'new' });
    await flush();
    expect(folder(1)?.label).toBe('Pack 2');
    expect(chartsIn(1)).toEqual(['07']);
    expect(opened).toHaveLength(1);
  });

  test('reports a list that starts over as one with more to read', async () => {
    const { explore, pages, packages, flush } = harness();
    explore.start();
    packages[0]!.resolve({ items: [] });
    pages[0]!.resolve({ items: [offered(1)], snapshotId: 'old', nextCursor: 'old-1' });
    await flush();
    const extended = explore.extendDiscovery();
    pages[1]!.resolve({ items: [offered(2)], snapshotId: 'new' });
    expect(await extended).toBe('more');
  });

  test('waits for an explicit refresh when a page names one read before as the next', async () => {
    const { explore, pages, packages, flush, newest, wait } = harness();
    explore.start();
    pages[0]!.resolve({ items: [offered(1)], nextCursor: 'old' });
    packages[0]!.resolve({ items: [] });
    await flush();
    explore.more(NEWEST_MORE_ID);
    pages[1]!.resolve({ items: [offered(2)], nextCursor: 'old' });
    await flush();
    expect(explore.needsRefresh).toBe(true);
    expect(newest()).toEqual(['01']);
    expect(explore.sources()?.newest?.moreId).toBeUndefined();
    wait(LIST_RETRY_MS);
    explore.more(NEWEST_MORE_ID);
    expect(pages).toHaveLength(2);
    const refreshed = explore.refresh();
    pages[2]!.resolve({ items: [offered(2)] });
    packages[1]!.resolve({ items: [] });
    expect(await refreshed).toBe(true);
    expect(explore.needsRefresh).toBe(false);
    expect(newest()).toEqual(['02']);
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

test('a folder-only package respects other subscriptions, exact releases and individual exclusions', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
  });
  try {
    const pack = { type: 'package', id: packageId } as const;
    const source = { name: 'Pack', type: 'package' } as const;
    const catalog = { issuer: origin, name: 'Pack', source, subscription: pack, entries: [entryOf(1), entryOf(2)] };
    const membership = new LibraryMembership(vi.fn());
    const first = registryChartRowId(origin, releaseId(1), summary.chartId);
    const second = registryChartRowId(origin, releaseId(2), summary.chartId);
    membership.list([catalog]);
    expect(membership.outside().size).toBe(0);
    membership.setFolderOnly(pack, true);
    expect(membership.outside()).toEqual(new Set([first, second]));
    const other = { ...catalog, subscription: { type: 'artist', id: 'a' } as const, entries: [entryOf(1)] };
    membership.list([catalog, other]);
    expect(membership.outside()).toEqual(new Set([second]));
    expect(membership.canExclude(first)).toBe(true);
    membership.setExcluded(first, true);
    const next = new LibraryMembership(vi.fn());
    next.list([catalog, other]);
    expect(next.isExcluded(first)).toBe(true);
    expect(next.outside()).toEqual(new Set([first, second]));
    next.setExcluded(first, false);
    expect(next.outside()).toEqual(new Set([second]));
    next.setFolderOnly(pack, false);
    expect(next.outside().size).toBe(0);
    next.setTrackExcluded(first, true);
    expect(next.outside()).toEqual(new Set([first, second]));
    next.setExcluded(second, false);
    expect(next.outside()).toEqual(new Set([first]));
    const direct = { ...catalog, subscription: { type: 'chart', id: summary.chartId } as const, entries: [entryOf(1)] };
    next.list([catalog, direct]);
    expect(next.outside().size).toBe(0);
    next.setExcluded(second, true);
    next.setTrackExcluded(first, false);
    expect(next.outside()).toEqual(new Set([second]));
  } finally {
    vi.unstubAllGlobals();
  }
});

test('passes the expected snapshot to both discovery feeds and reads it on the final page', async () => {
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    expect(url.searchParams.get('snapshotId')).toBe('current');
    expect(url.searchParams.get('cursor')).toBe('c1');
    return json(
      url.pathname.endsWith('/new')
        ? { issuer: origin, entries: [], snapshotId: 'current' }
        : { items: [], snapshotId: 'current' },
    );
  };
  for (const read of [readNewestPage, readPackagesPage]) {
    expect(await read(origin, 'c1', { fetch, snapshotId: 'current' })).toEqual({ items: [], snapshotId: 'current' });
  }
  expect(() => packagesPage({ items: [], snapshotId: 42 }, origin)).toThrow('Invalid discovery snapshot');
});
