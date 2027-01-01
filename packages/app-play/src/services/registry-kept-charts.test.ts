import type { CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { FetchNetworkError, FetchStatusError } from './bemuse-fetch.ts';
import { RegistryReleaseError } from './registry-releases.ts';
import { FAVORITES_STORAGE_KEY } from './favorites-storage.ts';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { RecentPlay, RecentPlayStore } from './recent-plays.ts';
import { parseRegistryChartRowId, RegistryCatalogCharts, registryChartRowId } from './registry-catalog-charts.ts';
import {
  KEPT_REGISTRY_CHARTS_STORAGE_KEY,
  parseKeptRegistryCharts,
  RegistryKeptCharts,
  releaseChartRowIds,
  withLinkedChartKey,
  resolveRegistryChart,
  WITHDRAWN_REGISTRY_CHARTS_STORAGE_KEY,
} from './registry-kept-charts.ts';
import type { OfferedEntry } from './registry-offer.ts';

// Without Web Locks a change is stored at once: these tests follow what one tab reads of another, not whose turn it is.
beforeEach(() => vi.stubGlobal('navigator', {}));
afterEach(() => void vi.unstubAllGlobals());

const origin = 'https://registry.example.com';
const uuid = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const summary = (n: number): CatalogChart => ({
  chartId: uuid(100 + n),
  format: 'bms',
  title: `Chart ${n}`,
  sourcePath: `song${n}/a.bms`,
  sha256: 'a'.repeat(64),
  md5: 'b'.repeat(32),
  chartFingerprint: `bmfp0:${'c'.repeat(64)}`,
  mode: '7',
  requiredCapabilities: ['bms'],
});
const entryOf = (n: number, charts = [summary(n)]): CatalogEntry => ({
  releaseId: uuid(n),
  distributionId: uuid(200 + n),
  trackId: uuid(300 + n),
  publisher: { id: uuid(400), name: 'Artist', kind: 'artist' },
  title: `Song ${n}`,
  artist: 'Artist',
  manifestURL: `${origin}/v0/releases/${uuid(n)}/manifest`,
  manifestDigest: 'a'.repeat(64),
  charts,
});
const offered = (n: number, issuer = origin): OfferedEntry => ({ issuer, entry: entryOf(n) });
const rowId = (n: number, issuer = origin) => registryChartRowId(issuer, uuid(n), uuid(100 + n));

function memoryStorage(values: Record<string, string> = {}) {
  const map = new Map(Object.entries(values));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    map,
  };
}

/** A store of recent plays in memory, holding `plays` from an earlier visit. */
function memoryRecentStore(plays: RecentPlay[] = []) {
  const saved = new Map(plays.map((play) => [play.id, play]));
  const store: RecentPlayStore = {
    readAll: async () => [...saved.values()].sort((a, b) => b.playedAt - a.playedAt),
    save: async (play, dropped) => {
      for (const id of dropped) saved.delete(id);
      saved.set(play.id, play);
    },
  };
  return { store, saved };
}

const localChart = (id: string, title = id): LibraryChart =>
  ({ id, title, chartPath: `Pack/${id}.bms`, directoryLabel: 'Pack', artist: 'Someone', playLevel: 5 }) as LibraryChart;

function kept(
  storage = memoryStorage(),
  resolve = vi.fn(async (_id: string) => undefined as OfferedEntry | undefined),
  recent = memoryRecentStore(),
  probe = vi.fn(async (_url: string): Promise<unknown> => undefined),
) {
  const charts = new RegistryCatalogCharts();
  const relist = vi.fn();
  let clock = 1000;
  let timer: (() => void) | undefined;
  const keeper = new RegistryKeptCharts(charts, relist, {
    storage,
    origin: () => origin,
    resolve,
    probe,
    setTimeout: (run) => (timer = run),
    clearTimeout: () => (timer = undefined),
    recentStore: recent.store,
    now: () => (clock += 1),
    warn: () => undefined,
  });
  /** The cursor rests on the chart checked last. */
  const rest = () => timer?.();
  return { charts, relist, keeper, storage, resolve, recent, probe, rest };
}

describe('row ids', () => {
  test('names the issuer, release and chart of a catalog row', () => {
    expect(parseRegistryChartRowId(rowId(1))).toEqual({ issuer: origin, releaseId: uuid(1), chartId: uuid(101) });
    expect(parseRegistryChartRowId('local-a')).toBeUndefined();
    expect(parseRegistryChartRowId('registry:x:y:z')).toBeUndefined();
  });
});

describe('parseKeptRegistryCharts', () => {
  test('keeps valid entries of one chart each, once per chart', () => {
    const two = { issuer: origin, entry: entryOf(3, [summary(3), summary(4)]) };
    const raw = JSON.stringify([offered(1), offered(1), offered(2), two, { issuer: 3, entry: entryOf(5) }, null]);
    expect(parseKeptRegistryCharts(raw).map(({ entry }) => entry.releaseId)).toEqual([uuid(1), uuid(2)]);
    expect(parseKeptRegistryCharts('not json')).toEqual([]);
    expect(parseKeptRegistryCharts(null)).toEqual([]);
  });
});

describe('RegistryKeptCharts', () => {
  test('keeps a favourite of the offer listed once the offer moves on, and across visits', () => {
    const { charts, keeper, storage, relist } = kept();
    charts.offer({ packages: new Map(), newest: [offered(1), offered(2)] });
    keeper.noteFavorites({ music: [], charts: [rowId(2)] });
    charts.offer({ packages: new Map(), newest: [offered(3)] });
    expect(keeper.sources().kept.map(({ id }) => id)).toEqual([rowId(2)]);
    // Kept, the chart is still not the library's.
    expect(charts.charts).toEqual([]);
    expect(relist).toHaveBeenCalled();
    const stored = parseKeptRegistryCharts(storage.map.get(KEPT_REGISTRY_CHARTS_STORAGE_KEY));
    expect(stored).toEqual([{ issuer: origin, entry: entryOf(2) }]);

    // The next visit lists it from what was kept, before the Registry is asked.
    const next = kept(memoryStorage({ [KEPT_REGISTRY_CHARTS_STORAGE_KEY]: JSON.stringify(stored) }));
    expect(next.keeper.sources().kept.map(({ id }) => id)).toEqual([rowId(2)]);

    keeper.noteFavorites({ music: [], charts: [] });
    expect(keeper.sources().kept).toEqual([]);
    expect(storage.map.get(KEPT_REGISTRY_CHARTS_STORAGE_KEY)).toBe('[]');
  });

  test('leaves the charts another tab kept, and takes one favourited there without asking the Registry', () => {
    const storage = memoryStorage();
    const one = kept(storage);
    const other = kept(storage);
    for (const { charts } of [one, other])
      charts.offer({ packages: new Map(), newest: [offered(1), offered(2), offered(3)] });
    const stored = () =>
      parseKeptRegistryCharts(storage.map.get(KEPT_REGISTRY_CHARTS_STORAGE_KEY)).map(({ entry }) => entry.releaseId);
    one.keeper.noteFavorites({ music: [], charts: [rowId(1)] });
    other.keeper.noteFavorites({ music: [], charts: [rowId(2)] });
    expect(stored()).toEqual([uuid(1), uuid(2)]);
    // A chart this tab no longer keeps goes, and only that one.
    one.keeper.noteFavorites({ music: [], charts: [rowId(3)] });
    expect(stored()).toEqual([uuid(2), uuid(3)]);

    const third = kept(storage);
    third.keeper.noteFavorites({ music: [], charts: [] });
    expect(stored()).toEqual([]);
    other.keeper.noteFavorites({ music: [], charts: [rowId(2), rowId(1)] });
    third.keeper.start();
    third.keeper.noteFavorites({ music: [], charts: [rowId(1)] });
    expect(third.keeper.sources().kept.map(({ id }) => id)).toEqual([rowId(1)]);
    expect(third.resolve).not.toHaveBeenCalled();
  });

  test('leaves the withdrawn charts another tab found', async () => {
    const storage = memoryStorage();
    const gone = vi.fn(async (): Promise<unknown> => {
      throw new RegistryReleaseError('taken-down', 'gone');
    });
    const tabs = [1, 2].map((n) => {
      const tab = kept(storage, undefined, undefined, gone);
      tab.charts.offer({ packages: new Map(), newest: [offered(n)] });
      tab.keeper.noteFavorites({ music: [], charts: [rowId(n)] });
      return { ...tab, n };
    });
    const withdrawn = () =>
      Object.keys(JSON.parse(storage.map.get(WITHDRAWN_REGISTRY_CHARTS_STORAGE_KEY) ?? '{}') as object);
    for (const { keeper, charts, rest, n } of tabs) {
      keeper.check(charts.rowOf(rowId(n)));
      rest();
      await vi.waitFor(() => expect(withdrawn()).toContain(rowId(n)));
    }
    expect(withdrawn()).toEqual([rowId(1), rowId(2)]);
  });

  test('notes the charts played, newest first, with what their rows showed, and keeps the Registry ones', async () => {
    const { charts, keeper, recent } = kept();
    await keeper.loaded;
    charts.offer({ packages: new Map([['p1', [offered(1)]]]), newest: [] });
    const local = localChart('local-a', 'Local A');
    keeper.noteRecent(local);
    keeper.noteRecent(charts.rowOf(rowId(1))!);
    expect(keeper.sources().recentChartIds).toEqual([rowId(1), 'local-a']);
    expect(recent.saved.get('local-a')).toMatchObject({ title: 'Local A', artist: 'Someone', playLevel: 5 });
    expect(keeper.sources().kept.map(({ id }) => id)).toEqual([rowId(1)]);
    // While it is loaded, Recent lists the chart itself.
    expect(keeper.sources().recentPlays[1]).toBe(local);
  });

  test('notes charts opened together in their order, on later visits too', async () => {
    const { keeper, recent } = kept();
    await keeper.loaded;
    keeper.noteRecentCharts(['b', 'a', 'c'].map((id) => ({ chart: localChart(id), id })));
    expect(keeper.sources().recentChartIds).toEqual(['b', 'a', 'c']);
    const later = kept(memoryStorage(), undefined, recent).keeper;
    await later.loaded;
    expect(later.sources().recentChartIds).toEqual(['b', 'a', 'c']);
  });

  test('lists a chart opened by its link as loaded until the Registry gives its row', async () => {
    let answer = (_entry: OfferedEntry | undefined): void => undefined;
    const resolve = vi.fn((_id: string) => new Promise<OfferedEntry | undefined>((done) => (answer = done)));
    const { keeper, relist } = kept(memoryStorage(), resolve);
    await keeper.loaded;
    keeper.start();
    const loaded = localChart('loaded', 'Linked');
    keeper.noteRecent(loaded, rowId(1));
    // The ids name the rows, so the select screen finds the chart it is opened on.
    expect(keeper.sources()).toMatchObject({ recentChartIds: ['loaded'], recentPlays: [{ id: 'loaded' }] });
    answer(offered(1));
    await vi.waitFor(() => expect(relist).toHaveBeenCalled());
    expect(keeper.sources().recentChartIds).toEqual([rowId(1)]);

    // Another Registry's chart is not looked up: it stays as loaded.
    const elsewhere = rowId(2).replace(origin, 'https://elsewhere.example');
    keeper.noteRecent(localChart('other'), elsewhere);
    expect(keeper.sources().recentChartIds).toEqual(['other', rowId(1)]);
  });

  test('lists a chart played on an earlier visit by what was kept of it, until it is played again', async () => {
    const earlier = memoryRecentStore([
      { id: 'gone', playedAt: 5, title: 'Gone Song', artist: 'Someone', playLevel: 7, directoryLabel: 'Pack' },
    ]);
    const { keeper, relist } = kept(memoryStorage(), undefined, earlier);
    // A chart noted while the earlier plays are read stays first.
    keeper.noteRecent(localChart('now'));
    await keeper.loaded;
    expect(relist).toHaveBeenCalled();
    expect(keeper.sources().recentChartIds).toEqual(['now', 'gone']);
    const row = keeper.sources().recentPlays[1]!;
    expect(row).toMatchObject({ id: 'gone', title: 'Gone Song', availability: 'unavailable', playLevel: 7 });
    // The same row stands for it each time, so the list does not change under the cursor.
    expect(keeper.sources().recentPlays[1]).toBe(row);
  });

  test('says a chart is looked up until the Registry answers, then that it is out of reach', async () => {
    let answer = (_entry: OfferedEntry | undefined): void => undefined;
    const resolve = vi.fn((_id: string) => new Promise<OfferedEntry | undefined>((done) => (answer = done)));
    const earlier = memoryRecentStore([
      { id: rowId(1), playedAt: 5, title: 'Linked' },
      { id: 'local', playedAt: 4, title: 'Local' },
    ]);
    const { keeper, relist } = kept(memoryStorage(), resolve, earlier);
    await keeper.loaded;
    const states = () => keeper.sources().recentPlays.map(({ availability }) => availability);
    // A chart of a folder is asked for nowhere.
    expect(states()).toEqual(['looking', 'unavailable']);
    keeper.start();
    expect(states()).toEqual(['looking', 'unavailable']);
    relist.mockClear();
    answer(undefined);
    await vi.waitFor(() => expect(relist).toHaveBeenCalled());
    expect(states()).toEqual(['unavailable', 'unavailable']);
    expect(keeper.sources().recentPlays.map((row) => row.unavailableReason)).toEqual(['not-found', 'not-loaded']);
  });

  test('looks a chart up again when it is started after the Registry was out of reach', async () => {
    const resolve = vi.fn(async (_id: string): Promise<OfferedEntry | undefined> => {
      throw new FetchNetworkError('offline');
    });
    const earlier = memoryRecentStore([{ id: rowId(1), playedAt: 5, title: 'Linked' }]);
    const { keeper, charts } = kept(memoryStorage(), resolve, earlier);
    await keeper.loaded;
    keeper.start();
    const row = () => keeper.sources().recentPlays[0]!;
    await vi.waitFor(() =>
      expect(row()).toMatchObject({ availability: 'unavailable', unavailableReason: 'unreachable' }),
    );
    resolve.mockResolvedValue(offered(1));
    expect(keeper.retry(row())).toBe(false);
    expect(row().availability).toBe('looking');
    await vi.waitFor(() => expect(charts.rowOf(rowId(1))?.availability).toBe('trial'));
  });

  describe('a kept chart the cursor rests on', () => {
    const withKept = (probe: (url: string) => Promise<unknown>, storage = memoryStorage()) => {
      const h = kept(storage, undefined, undefined, vi.fn(probe));
      h.charts.offer({ packages: new Map([['p1', [offered(1)]]]), newest: [] });
      h.keeper.noteFavorites({ music: [], charts: [rowId(1)] });
      h.charts.offer({ packages: new Map(), newest: [] });
      const row = () => h.charts.rowOf(rowId(1))!;
      const focus = () => {
        h.keeper.check(row());
        h.rest();
      };
      return { ...h, row, focus };
    };

    test('a delayed successful check cannot undo a newer withdrawal', async () => {
      let done!: () => void;
      const pending = new Promise<void>((resolve) => {
        done = resolve;
      });
      const h = withKept(() => pending);
      h.focus();
      h.keeper.noteLoadFailure(h.row(), new RegistryReleaseError('taken-down', 'Web playback disabled'));
      done();
      await pending;
      expect(h.row().unavailableReason).toBe('taken-down');
    });

    test('becomes unavailable when its release is taken down, across visits, until it is delivered again', async () => {
      const h = withKept(() => Promise.reject(new FetchStatusError('gone', 410)));
      expect(h.row().availability).toBe('trial');
      // Moving on before the cursor rests asks nothing.
      h.keeper.check(h.row());
      h.keeper.check(undefined);
      h.rest();
      expect(h.probe).not.toHaveBeenCalled();
      h.focus();
      await vi.waitFor(() => expect(h.row().availability).toBe('unavailable'));
      expect(h.row().unavailableReason).toBe('taken-down');
      expect(h.probe).toHaveBeenCalledWith(`${origin}/v0/releases/${uuid(1)}/manifest`, rowId(1));
      h.focus();
      expect(h.probe).toHaveBeenCalledTimes(1);

      const charts = new RegistryCatalogCharts();
      let run = (): void => undefined;
      const next = new RegistryKeptCharts(charts, vi.fn(), {
        storage: h.storage,
        origin: () => origin,
        recentStore: memoryRecentStore().store,
        probe: async () => undefined,
        setTimeout: (action) => (run = action),
        clearTimeout: () => undefined,
      });
      expect(charts.rowOf(rowId(1))?.availability).toBe('unavailable');
      next.check(charts.rowOf(rowId(1)));
      run();
      await vi.waitFor(() => expect(charts.rowOf(rowId(1))?.availability).toBe('trial'));
    });

    test('stays a trial while the Registry is out of reach, and is asked again', async () => {
      const h = withKept(() => Promise.reject(new FetchNetworkError('offline')));
      h.focus();
      await vi.waitFor(() => {
        h.focus();
        expect(h.probe).toHaveBeenCalledTimes(2);
      });
      expect(h.row().availability).toBe('trial');
    });

    test('says why playing it failed, and can be tried again when only the server was out of reach', () => {
      const h = withKept(async () => undefined);
      h.keeper.noteLoadFailure(h.row(), new Error('odd'));
      expect(h.row().availability).toBe('trial');
      h.keeper.noteLoadFailure(h.row(), new FetchNetworkError('offline'));
      expect(h.row()).toMatchObject({ availability: 'unavailable', unavailableReason: 'unreachable' });
      expect(h.keeper.retry(h.row())).toBe(true);
      expect(h.row().availability).toBe('trial');
      h.keeper.noteLoadFailure(h.row(), new RegistryReleaseError('unsupported', 'needs audio-opus'));
      expect(h.row().availability).toBe('unsupported');
      h.keeper.noteLoadFailure(h.row(), new FetchStatusError('missing', 404));
      expect(h.row().availability).toBe('unavailable');
    });
  });

  test("notes a linked release's chart as the Registry chart it was loaded from", () => {
    const release = {
      folder: 'registry/r1',
      manifest: {
        issuer: origin,
        releaseId: uuid(1),
        charts: [{ chartId: uuid(101), sourcePath: 'song1/a.bms' }, { sourcePath: 'song1/b.bms' }],
      },
    };
    const ids = releaseChartRowIds(release, [
      { id: 'path-a', chartPath: 'registry/r1/song1/a.bms' },
      { id: 'path-b', chartPath: 'registry/r1/song1/b.bms' },
    ]);
    // A chart without a Chart ID keeps its own id.
    expect([...ids]).toEqual([['path-a', rowId(1)]]);
    // So does one listed by its Registry id already.
    expect(releaseChartRowIds(release, [{ id: rowId(1), chartPath: 'registry/r1/song1/a.bms' }]).size).toBe(0);
  });

  test('looks up a favourite from another device on the Registry once the library is read, and only there', async () => {
    const favorites = { music: [], charts: [rowId(5), rowId(6, 'https://elsewhere.example')] };
    const resolve = vi.fn(async (id: string) => (id === rowId(5) ? offered(5) : undefined));
    const { keeper, relist } = kept(memoryStorage({ [FAVORITES_STORAGE_KEY]: JSON.stringify(favorites) }), resolve);
    keeper.noteFavorites(favorites);
    expect(resolve).not.toHaveBeenCalled();
    keeper.start();
    keeper.start();
    await vi.waitFor(() => expect(keeper.sources().kept.map(({ id }) => id)).toEqual([rowId(5)]));
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(relist).toHaveBeenCalled();
    // Asked once a session, found or not.
    keeper.noteFavorites({ music: [], charts: [rowId(5), rowId(7)] });
    keeper.noteFavorites({ music: [], charts: [rowId(5), rowId(7)] });
    expect(resolve.mock.calls.map(([id]) => id)).toEqual([rowId(5), rowId(7)]);
  });
});

describe('resolveRegistryChart', () => {
  test("reads the release's track from its manifest, then the release's entry from the track's catalog", async () => {
    const manifest = {
      schemaVersion: '0.0.0',
      issuer: origin,
      distributionId: uuid(201),
      trackId: uuid(301),
      releaseId: uuid(1),
      revision: 1,
      publishedAt: '2026-12-07T00:00:00Z',
      publisher: { id: uuid(400), kind: 'artist', name: 'Artist' },
      track: { title: 'Song 1', artist: 'Artist', credits: [] },
      rights: { webPlayback: true, originalDownload: true, derivatives: true, bemuseDistribution: false },
      sourceFiles: [
        { path: 'song1/a.bms', role: 'chart', sha256: 'a'.repeat(64), size: 10, mediaType: 'text/plain', url: 'f/a' },
      ],
      charts: [
        {
          chartId: uuid(101),
          format: 'bms',
          sourcePath: 'song1/a.bms',
          sha256: 'a'.repeat(64),
          md5: 'b'.repeat(32),
          chartFingerprint: `bmfp0:${'c'.repeat(64)}`,
          encoding: 'shift_jis',
          mode: '7',
          title: 'Chart 1',
          features: [],
          requiredCapabilities: ['bms'],
          assetRefs: [],
          resolutionComplete: true,
        },
      ],
      profiles: [
        { id: 'native-original', kind: 'original', chartIds: [uuid(101)], requiredCapabilities: ['bms'], assets: [] },
      ],
    };
    const catalog = {
      schemaVersion: '0.0.0',
      issuer: origin,
      target: { type: 'track', id: uuid(301), name: 'Song 1' },
      revision: 1,
      updatedAt: '2026-12-01T00:00:00.000Z',
      entries: [entryOf(1, [summary(1), { ...summary(1), chartId: uuid(109), sourcePath: 'song1/b.bms' }])],
    };
    const doFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url === `${origin}/v0/releases/${uuid(1)}/manifest`) return new Response(JSON.stringify(manifest));
      if (url === `${origin}/v0/catalogs/track/${uuid(301)}`) return new Response(JSON.stringify(catalog));
      return new Response('', { status: 404 });
    });
    await expect(resolveRegistryChart(rowId(1), { fetch: doFetch })).resolves.toEqual({
      issuer: origin,
      entry: { ...entryOf(1), charts: [summary(1)] },
    });
    // The track's catalog lists public releases only: one reached by its link is given as its manifest describes it.
    const listed = catalog.entries;
    catalog.entries = [entryOf(2)];
    const fromManifest = await resolveRegistryChart(rowId(1), { fetch: doFetch });
    expect(fromManifest).toEqual({
      issuer: origin,
      entry: { ...entryOf(1), manifestDigest: expect.stringMatching(/^[0-9a-f]{64}$/), charts: [summary(1)] },
    });
    expect(parseKeptRegistryCharts(JSON.stringify([fromManifest]))).toEqual([fromManifest]);
    // A chart no profile delivers cannot be played.
    const delivered = manifest.profiles[0]!.chartIds;
    manifest.profiles[0]!.chartIds = [];
    await expect(resolveRegistryChart(rowId(1), { fetch: doFetch })).resolves.toBeUndefined();
    manifest.profiles[0]!.chartIds = delivered;
    catalog.entries = listed;
    // Another row's id, or an entry that is not the manifest's, finds nothing.
    await expect(
      resolveRegistryChart(registryChartRowId(origin, uuid(1), uuid(999)), { fetch: doFetch }),
    ).resolves.toBeUndefined();
    for (const wrong of [
      { trackId: uuid(302) },
      { distributionId: uuid(202) },
      { charts: [{ ...summary(1), sha256: 'd'.repeat(64) }] },
    ]) {
      catalog.entries = [{ ...entryOf(1), ...wrong }];
      await expect(resolveRegistryChart(rowId(1), { fetch: doFetch })).resolves.toBeUndefined();
    }
    catalog.entries = [entryOf(1)];
    manifest.releaseId = uuid(2);
    await expect(resolveRegistryChart(rowId(1), { fetch: doFetch })).resolves.toBeUndefined();
    manifest.releaseId = uuid(1);
    catalog.issuer = 'https://another.example';
    await expect(resolveRegistryChart(rowId(1), { fetch: doFetch })).resolves.toBeUndefined();
    await expect(resolveRegistryChart('local-a', { fetch: doFetch })).resolves.toBeUndefined();
  });
});

test('a linked chart keeps the other key a screen may list it by, whichever the cursor is on', () => {
  const ids = new Map([['loaded', 'registry:row']]);
  const at = (focusKey: string) => ({ folderPath: ['Recent'], cursors: [0, 0], focusKey });
  expect(withLinkedChartKey(at('chart:loaded'), ids).otherFocusKey).toBe('chart:registry:row');
  expect(withLinkedChartKey(at('chart:registry:row'), ids).otherFocusKey).toBe('chart:loaded');
  const other = at('chart:another');
  expect(withLinkedChartKey(other, ids)).toBe(other);
});
