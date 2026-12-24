import { chartMatchesKeysFilter, resolveLibraryChartKeyMode } from '@be-music/player-scene-model';
import { FetchStatusError } from './bemuse-fetch.ts';
import { catalogEntryRoute, registryRouteFolders, releaseFolderOf } from './registry-folders.ts';
import { computeChartFingerprint } from '@be-music/chart-model';
import { parseBMSBytes } from '@be-music/chart-parser/core';
import { md5HexOfBytes } from '@be-music/player-browser/collection';
import type { BMSReleaseManifestV0, CatalogChart, CatalogEntry } from '@be-music/registry-schema';
import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { expect, test, vi } from 'vite-plus/test';
import { libraryChartFingerprint } from './library-chart-fingerprint.ts';
import {
  RegistryCatalogCharts,
  registryChartPathKeyOf,
  registryDownloadRows,
  registryChartRowId,
  takeLoadedChart,
} from './registry-catalog-charts.ts';
import { libraryChartReplaySlotTarget } from './replay-slots.ts';
import { registryReleaseFolder, type RegistryReleaseFiles } from './registry-releases.ts';

const issuer = 'https://registry.example';
const bytes = new TextEncoder().encode('#TITLE One\n#WAV01 kick.wav\n#00111:01');
const summary: CatalogChart = {
  chartId: '018bcfe5-6800-7000-8000-000000000006',
  format: 'bms',
  title: 'One',
  sourcePath: 'song/a.bms',
  sha256: sha256HexOfBytes(bytes),
  md5: md5HexOfBytes(bytes),
  chartFingerprint: computeChartFingerprint(parseBMSBytes(bytes), { chartPath: 'song/a.bms' }),
  mode: '7',
  requiredCapabilities: ['bms'],
};
const entry: CatalogEntry = {
  releaseId: '018bcfe5-6800-7000-8000-000000000001',
  distributionId: '018bcfe5-6800-7000-8000-000000000002',
  trackId: '018bcfe5-6800-7000-8000-000000000003',
  publisher: { id: '018bcfe5-6800-7000-8000-000000000004', name: 'Artist', kind: 'artist' },
  title: 'One',
  artist: 'Artist',
  manifestURL: `${issuer}/release/manifest`,
  manifestDigest: 'a'.repeat(64),
  charts: [summary],
};

function releaseReader() {
  const folder = registryReleaseFolder({ releaseId: entry.releaseId, track: entry });
  const file = new File([bytes], 'a.bms');
  Object.defineProperty(file, 'webkitRelativePath', { value: `${folder}/${summary.sourcePath}` });
  const read = vi.fn(async () => ({
    manifest: { charts: [summary] } as BMSReleaseManifestV0,
    manifestDigest: entry.manifestDigest,
    folder,
    files: [file],
    profileId: 'web',
    chartFingerprints: new Map<string, string>(),
    skipped: [],
    warnings: [],
  }));
  return read;
}

const backup = { ...entry, manifestURL: issuer + '/other/manifest' };

test('two current memberships share a row and retry a temporary outage once with the same release checks', async () => {
  const read = releaseReader().mockRejectedValueOnce(new FetchStatusError('busy', 503));
  const store = new RegistryCatalogCharts(read);
  store.replace([
    { issuer, entry },
    { issuer, entry: backup },
  ]);
  expect(store.charts).toHaveLength(1);
  await store.load(store.charts[0]!);
  expect(read.mock.calls).toEqual([
    [entry.manifestURL, expect.anything()],
    [
      backup.manifestURL,
      expect.objectContaining({
        expectedRelease: { issuer, releaseId: entry.releaseId, manifestDigest: entry.manifestDigest },
      }),
    ],
  ]);
});

test('a refreshed URL replaces the old location without changing the selected row', async () => {
  const read = releaseReader();
  const store = new RegistryCatalogCharts(read);
  store.replace([{ issuer, entry }]);
  const row = store.charts[0]!;
  store.replace([{ issuer, entry: backup }]);
  await store.load(row);
  expect(read).toHaveBeenCalledExactlyOnceWith(backup.manifestURL, expect.anything());
});

test.each([401, 403, 404, 410])('does not retry HTTP %i through another package', async (status) => {
  const read = releaseReader().mockRejectedValueOnce(new FetchStatusError('denied', status));
  const store = new RegistryCatalogCharts(read);
  store.replace([
    { issuer, entry },
    { issuer, entry: backup },
  ]);
  await expect(store.load(store.charts[0]!)).rejects.toThrow('denied');
  expect(read).toHaveBeenCalledTimes(1);
});

test.each([
  { ...backup, manifestURL: 'https://other.example/manifest' },
  { ...backup, manifestDigest: 'b'.repeat(64) },
  { ...backup, trackId: 'different' },
  { ...backup, charts: [{ ...summary, sha256: 'f'.repeat(64) }] },
])('never substitutes a different issuer, edition or chart', async (other) => {
  const read = releaseReader().mockRejectedValueOnce(new FetchStatusError('busy', 503));
  const store = new RegistryCatalogCharts(read);
  store.replace([
    { issuer, entry },
    { issuer, entry: other },
  ]);
  await expect(store.load(store.charts[0]!)).rejects.toThrow('busy');
  expect(read).toHaveBeenCalledTimes(1);
});

test('a successful read arriving after withdrawal cannot install a playable source', async () => {
  const store = new RegistryCatalogCharts(releaseReader());
  store.replace([{ issuer, entry }]);
  const row = store.charts[0]!;
  const pending = store.load(row);
  store.withdraw(new Map([[row.id, 'taken-down']]));
  await expect(pending).rejects.toThrow('unavailable');
  expect(store.needsLoading(row)).toBe(true);
  expect(row.unavailableReason).toBe('taken-down');
});

test('a withdrawal during a request prevents retry and subsequent reads', async () => {
  const read = releaseReader().mockRejectedValueOnce(new FetchStatusError('busy', 503));
  const store = new RegistryCatalogCharts(read);
  store.replace([
    { issuer, entry },
    { issuer, entry: backup },
  ]);
  const row = store.charts[0]!;
  const pending = store.load(row);
  store.withdraw(new Map([[row.id, 'taken-down']]));
  await expect(pending).rejects.toThrow('busy');
  await expect(store.load(row)).rejects.toThrow('unavailable');
  expect(read).toHaveBeenCalledTimes(1);
});

test('lists chart summaries without downloading and loads only the activated chart once', async () => {
  const read = releaseReader();
  const store = new RegistryCatalogCharts(read);
  expect(store.replace([{ issuer, entry }])).toBe(true);
  const chart = store.charts[0]!;
  expect(chart.title).toBe('One');
  expect(store.needsLoading(chart)).toBe(true);
  expect(read).not.toHaveBeenCalled();
  // Before it is read, the listed chart goes by the catalog's fingerprint, not its empty placeholder's.
  expect(libraryChartFingerprint(chart)).toBe(summary.chartFingerprint);
  expect(libraryChartReplaySlotTarget(chart)).toEqual({ kind: 'chart', id: summary.chartFingerprint });

  await Promise.all([store.load(chart), store.load(chart)]);
  expect(read).toHaveBeenCalledExactlyOnceWith(entry.manifestURL, {
    chartIds: [summary.chartId],
    expectedRelease: { issuer, releaseId: entry.releaseId, manifestDigest: entry.manifestDigest },
    signal: expect.any(AbortSignal),
  });
  expect(store.withCollection({ charts: [], sources: [], errors: [] }).sources[0]?.id).toBe(chart.sourceId);
  expect(store.needsLoading(chart)).toBe(false);
  expect(store.charts[0]?.chart.events).toHaveLength(1);
  // Once read, it goes by its own content, which the catalog names alike.
  expect(libraryChartFingerprint(chart)).toBe(summary.chartFingerprint);

  store.replace([]);
  expect(store.charts).toEqual([]);
  await expect(store.load(chart)).rejects.toThrow('no longer listed');
});

test('a cancelled load stops for every caller, leaves the row unread, and is read anew at once', async () => {
  const signals: AbortSignal[] = [];
  const store = new RegistryCatalogCharts((_url, options) => {
    signals.push(options!.signal!);
    return new Promise((_, reject) => {
      // As a fetch that tells an abort as a network failure.
      options!.signal!.addEventListener('abort', () => reject(new Error('network')), { once: true });
    });
  });
  store.replace([{ issuer, entry }]);
  const chart = store.charts[0]!;
  const ahead = store.load(chart);
  const cancel = new AbortController();
  const started = store.load(chart, cancel.signal);
  expect(signals).toHaveLength(1);
  cancel.abort();
  const again = store.load(chart);
  expect(signals).toHaveLength(2);
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  await expect(ahead).rejects.toMatchObject({ name: 'AbortError' });
  await expect(started).rejects.toMatchObject({ name: 'AbortError' });
  expect(store.needsLoading(chart)).toBe(true);
  // The new load still stands for whoever waits for it.
  const joined = store.load(chart);
  expect(signals).toHaveLength(2);
  store.replace([]);
  void Promise.allSettled([again, joined]);
});

test('shows what the chart file says once it is read, and logs where the catalog differs', async () => {
  const song = new TextEncoder().encode(
    '#TITLE Real\n#GENRE Trance\n#PLAYLEVEL 7\n#BPM 150\n#WAV01 a.wav\n#00111:01010101',
  );
  const listed: CatalogChart = {
    ...summary,
    title: 'Listed',
    artist: 'Catalog Artist',
    level: 5,
    durationMs: 1000,
    noteCount: { value: 9, algorithm: 'test' },
    bpm: { initial: 120, min: 120, max: 120 },
    sha256: sha256HexOfBytes(song),
    md5: md5HexOfBytes(song),
    chartFingerprint: computeChartFingerprint(parseBMSBytes(song), { chartPath: 'song/a.bms' }),
  };
  const songEntry = { ...entry, charts: [listed] };
  const folder = registryReleaseFolder({ releaseId: entry.releaseId, track: entry });
  const file = new File([song], 'a.bms');
  Object.defineProperty(file, 'webkitRelativePath', { value: `${folder}/${listed.sourcePath}` });
  const store = new RegistryCatalogCharts(async () => ({
    manifest: { charts: [listed] } as BMSReleaseManifestV0,
    manifestDigest: entry.manifestDigest,
    folder,
    files: [file],
    profileId: 'web',
    chartFingerprints: new Map<string, string>(),
    skipped: [],
    warnings: [],
  }));
  store.replace([{ issuer, entry: songEntry }]);
  const row = store.charts[0]!;
  const id = row.id;
  expect(row).toMatchObject({ title: 'Listed', playLevel: 5, bpm: 120, totalNotes: 9 });

  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await store.load(row);
    expect(JSON.stringify(warn.mock.calls)).toContain('noteCount 9, read 4');
  } finally {
    warn.mockRestore();
  }
  const read = { id, title: 'Real', artist: 'Catalog Artist', genre: 'Trance', bpm: 150, totalNotes: 4 };
  expect(row).toMatchObject(read);
  expect(String(row.playLevel)).toBe('7');
  expect(row.catalogStats).toBeUndefined();

  // Reading the catalog again does not put its values back.
  expect(store.replace([{ issuer, entry: songEntry }])).toBe(false);
  expect(row).toMatchObject(read);
  expect(row.catalogStats).toBeUndefined();
});

test('finds no difference where the catalog gives no value or the same one', () => {
  const chart = parseBMSBytes(new TextEncoder().encode('#TITLE One\n#BPM 150\n#WAV01 a.wav\n#00111:01'));
  const row = new RegistryCatalogCharts(vi.fn());
  row.replace([{ issuer, entry: { ...entry, charts: [{ ...summary, mode: '5' }] } }]);
  const loaded = { ...row.charts[0]!, chart, title: 'One', bpm: 150, totalNotes: 1, playLevel: undefined };
  expect(takeLoadedChart(row.charts[0]!, loaded, summary)).toEqual([]);
});

test('keeps optional selection metadata and refreshes it without downloading the chart', () => {
  const read = vi.fn<typeof import('./registry-releases.ts').readRegistryReleaseFiles>();
  const store = new RegistryCatalogCharts(read);
  store.replace([{ issuer, entry }]);
  const row = store.charts[0]!;
  expect(row.catalogStats).toEqual({ noteCount: undefined, durationMs: undefined, bpm: undefined });

  const bpm = { initial: 138, min: 120, max: 160 };
  const updated = {
    issuer,
    entry: {
      ...entry,
      charts: [{ ...summary, durationMs: 98_913, noteCount: { value: 444, algorithm: 'test' }, bpm }],
    },
  };
  expect(store.replace([updated])).toBe(true);
  expect(store.charts[0]).toBe(row);
  expect(row.catalogStats).toEqual({ noteCount: 444, durationMs: 98_913, bpm });
  expect(row).toMatchObject({ totalNotes: 444, bpm: 138 });
  expect(store.replace([updated])).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

test('does not install a download from a removed catalog row that was later listed again', async () => {
  const folder = registryReleaseFolder({ releaseId: entry.releaseId, track: entry });
  const file = new File([bytes], 'a.bms');
  Object.defineProperty(file, 'webkitRelativePath', { value: `${folder}/${summary.sourcePath}` });
  let resolve!: (release: RegistryReleaseFiles) => void;
  const promise = new Promise<RegistryReleaseFiles>((done) => {
    resolve = done;
  });
  const store = new RegistryCatalogCharts(() => promise);
  store.replace([{ issuer, entry }]);
  const removed = store.charts[0]!;
  const pending = store.load(removed);
  store.replace([]);
  store.replace([{ issuer, entry }]);
  resolve({
    manifest: { charts: [summary] } as BMSReleaseManifestV0,
    manifestDigest: entry.manifestDigest,
    folder,
    files: [file],
    profileId: 'web',
    chartFingerprints: new Map(),
    skipped: [],
    warnings: [],
  });
  await expect(pending).rejects.toThrow('no longer listed');
  expect(removed.chart.events).toEqual([]);
  expect(store.needsLoading(store.charts[0]!)).toBe(true);
});

test('can read preview audio independently of the selected chart', async () => {
  const media = {
    url: 'https://cdn.example.com/preview.wav',
    mediaType: 'audio/wav',
    size: bytes.length,
    sha256: summary.sha256,
  };
  const read = vi.fn<typeof import('./registry-releases.ts').readRegistryReleaseFiles>();
  const fetchMock = vi.fn(async () => new Response(bytes));
  vi.stubGlobal('fetch', fetchMock);
  try {
    const store = new RegistryCatalogCharts(read);
    store.replace([{ issuer, entry: { ...entry, charts: [{ ...summary, presentation: { preview: media } }] } }]);
    const collection = store.withCollection({ charts: [], sources: [], errors: [] });
    const preview = collection.sources[0]?.files.values().next().value;
    expect(fetchMock).not.toHaveBeenCalled();
    expect(preview).toBeDefined();
    expect(await (preview as File).text()).toContain('#TITLE One');
    expect(fetchMock).toHaveBeenCalledWith(media.url, {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    expect(read).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('keeps a row id across manifest updates and lists a chart a release loaded in full once', () => {
  const store = new RegistryCatalogCharts(vi.fn());
  store.replace([{ issuer, entry }]);
  const row = store.charts[0]!;
  expect(row.id).toBe(`registry:${issuer}:${entry.releaseId}:${summary.chartId}`);
  expect(row.trackId).toBe(entry.trackId);
  // A new manifest lists the chart afresh, under the same id.
  store.replace([{ issuer, entry: { ...entry, manifestDigest: 'b'.repeat(64) } }]);
  expect(store.charts[0]).not.toBe(row);
  expect(store.charts[0]?.id).toBe(row.id);

  const folder = registryReleaseFolder({ releaseId: entry.releaseId, track: entry });
  const loaded = { ...row, id: 'files:0:loaded', sourceId: 'files:0', chartPath: `${folder}/${summary.sourcePath}` };
  const other = { ...row, id: 'files:0:other', sourceId: 'files:0', chartPath: `${folder}/song/b.bms` };
  const local = { ...row, id: 'dir:local', sourceId: 'dir', chartPath: 'Pack/song/a.bms' };
  const release = { folder, manifest: { issuer, releaseId: entry.releaseId, charts: [summary] } };
  const collision = { folder, manifest: { ...release.manifest, releaseId: '118bcfe5-6800-7000-8000-000000000001' } };
  const otherIssuer = { folder, manifest: { ...release.manifest, issuer: 'https://other.example' } };
  expect(store.listedRowOf(loaded)).toBeUndefined();
  for (const batch of [[collision], [otherIssuer], [release, collision]]) {
    store.bindDownloads([loaded], ['files:0'], registryDownloadRows(batch));
    expect(store.listedRowOf(loaded)).toBeUndefined();
  }
  store.bindDownloads([loaded, other, local], ['files:0'], registryDownloadRows([release]));
  expect(store.listedRowOf(loaded)).toBe(store.charts[0]);
  expect(store.listedRowOf(other)).toBeUndefined();
  expect(store.listedRowOf(local)).toBeUndefined();
  const collection = store.withCollection({ charts: [loaded, other, local], sources: [], errors: [] });
  expect(collection.charts.map(({ id }) => id)).toEqual(['files:0:other', 'dir:local', row.id]);
});

test('reads a Registry chart path as its release and path', () => {
  expect(registryChartPathKeyOf('Be-Music Registry/Ann - Song [00000001]/song/a.bms')).toBe('00000001/song/a.bms');
  expect(registryChartPathKeyOf('Pack/song/a.bms')).toBeUndefined();
  expect(registryChartRowId('https://r.example', 'rel', 'chart')).toBe('registry:https://r.example:rel:chart');
});

test("lists the Registry's offer apart from the library, and a subscribed chart as the library's row", async () => {
  const read = vi.fn<typeof import('./registry-releases.ts').readRegistryReleaseFiles>();
  const store = new RegistryCatalogCharts(read);
  const other = { ...entry, releaseId: '018bcfe5-6800-7000-8000-000000000011', title: 'Two' };
  const rowId = (releaseId: string) => registryChartRowId(issuer, releaseId, summary.chartId);
  expect(
    store.offer({
      packages: new Map([['p1', [{ issuer, entry }]]]),
      newest: [
        { issuer, entry: other },
        { issuer, entry },
      ],
    }),
  ).toBe(true);
  // Offered rows are not the library's, but are listed, in order, and played as any catalog row.
  expect(store.charts).toEqual([]);
  const offered = store.offeredCharts();
  expect(offered.packages.get('p1')?.map(({ id }) => id)).toEqual([rowId(entry.releaseId)]);
  expect(offered.newest.map(({ id }) => id)).toEqual([rowId(other.releaseId), rowId(entry.releaseId)]);
  expect(offered.newest[1]).toBe(offered.packages.get('p1')?.[0]);
  expect(store.needsLoading(offered.newest[0]!)).toBe(true);
  // A chart only offered does not stand in for one a release loaded in full.
  const folder = registryReleaseFolder({ releaseId: other.releaseId, track: other });
  expect(store.listedRowOf({ chartPath: `${folder}/${summary.sourcePath}` })).toBeUndefined();

  // Subscribing lists it in the library, as the same row; the offer still lists it.
  expect(store.replace([{ issuer, entry }])).toBe(true);
  expect(store.charts.map(({ id }) => id)).toEqual([rowId(entry.releaseId)]);
  expect(store.offeredCharts().packages.get('p1')?.[0]).toBe(store.charts[0]);
  expect(store.replace([{ issuer, entry }])).toBe(false);
});

test("marks a row outside the library as tried, and lists a table's chart by its id", () => {
  const store = new RegistryCatalogCharts(vi.fn());
  const id = registryChartRowId(issuer, entry.releaseId, summary.chartId);
  expect(store.listTableCharts([{ issuer, entry }])).toBe(true);
  expect(store.charts).toEqual([]);
  expect(store.rowOf(id)).toMatchObject({ id, availability: 'trial' });
  // Once the library lists it, the same row is no longer a trial.
  expect(store.replace([{ issuer, entry }])).toBe(true);
  expect(store.rowOf(id)?.availability).toBe('online');
  expect(store.charts[0]).toBe(store.rowOf(id));
  expect(store.rowOf('registry:none')).toBeUndefined();
});

test("lists the Registry search's charts in its order, as trials unless the library lists them", () => {
  const store = new RegistryCatalogCharts(vi.fn());
  const id = registryChartRowId(issuer, entry.releaseId, summary.chartId);
  const found = store.listSearchCharts([{ issuer, entry }]);
  expect(found.map((row) => row.id)).toEqual([id]);
  expect(found[0]).toMatchObject({ availability: 'trial' });
  expect(store.charts).toEqual([]);
  // A chart the library lists is the library's row.
  store.replace([{ issuer, entry }]);
  const again = store.listSearchCharts([{ issuer, entry }]);
  expect(again[0]).toBe(store.charts[0]);
  expect(again[0]?.availability).toBe('online');
  expect(store.listSearchCharts([])).toEqual([]);
});

test('says why a chart could not be loaded, in the library or not, until it loads or its release is updated', () => {
  const store = new RegistryCatalogCharts(vi.fn());
  const id = registryChartRowId(issuer, entry.releaseId, summary.chartId);
  store.replace([{ issuer, entry }]);
  expect(store.fail(id, 'unreachable')).toBe(true);
  expect(store.rowOf(id)).toMatchObject({ availability: 'unavailable', unavailableReason: 'unreachable' });
  expect(store.fail(id, 'unreachable')).toBe(false);
  expect(store.fail(id, undefined)).toBe(true);
  expect(store.rowOf(id)?.availability).toBe('online');
  expect(store.rowOf(id)).not.toHaveProperty('unavailableReason');
  store.fail(id, 'unsupported');
  expect(store.rowOf(id)?.availability).toBe('unsupported');
  store.replace([{ issuer, entry: { ...entry, manifestDigest: 'f'.repeat(64) } }]);
  expect(store.rowOf(id)?.availability).toBe('online');
});

test('marks a chart that needs what this player lacks as not supported', () => {
  const store = new RegistryCatalogCharts(vi.fn());
  const charts = [{ ...summary, requiredCapabilities: ['bms', 'holography'] }];
  store.replace([{ issuer, entry: { ...entry, charts } }]);
  expect(store.charts[0]?.availability).toBe('unsupported');
});

test('offline catalog rows recover their trial or subscribed state without reviving a withdrawn release', () => {
  const charts = new RegistryCatalogCharts(vi.fn());
  charts.offer({ packages: new Map(), newest: [{ issuer, entry }] });
  const row = charts.offeredCharts().newest[0]!;
  charts.setOffline(true);
  expect(row).toMatchObject({ availability: 'unavailable', unavailableReason: 'offline' });
  charts.withdraw(new Map([[row.id, 'taken-down']]));
  expect(row.unavailableReason).toBe('taken-down');
  charts.setOffline(false);
  expect(row.unavailableReason).toBe('taken-down');
  charts.withdraw(new Map());
  expect(row.availability).toBe('trial');
  charts.replace([{ issuer, entry }]);
  charts.withdraw(new Map([[row.id, 'taken-down']]));
  expect(row.unavailableReason).toBe('taken-down');
  charts.withdraw(new Map());
  charts.setOffline(true);
  expect(row.unavailableReason).toBe('offline');
  charts.setOffline(false);
  expect(row.availability).toBe('online');
  expect(row.unavailableReason).toBeUndefined();
});

test('keeps a fixed package edition and the same chart in a newer artist release distinct', () => {
  const store = new RegistryCatalogCharts(vi.fn());
  const current = { ...entry, releaseId: '118bcfe5-6800-7000-8000-000000000001', manifestDigest: 'b'.repeat(64) };
  store.replace([
    { issuer, entry },
    { issuer, entry: current },
    { issuer, entry },
  ]);
  const [old, newer] = store.charts;
  expect(store.charts).toHaveLength(2);
  expect(old!.id).not.toBe(newer!.id);
  const folder = releaseFolderOf(old!)!;
  expect(releaseFolderOf(newer!)).toBe(folder);
  const routes = new Map([
    [
      folder,
      [
        catalogEntryRoute({ type: 'package', name: 'Edition' }, issuer + ':' + entry.releaseId, entry, undefined),
        catalogEntryRoute({ type: 'artist', name: 'Ann' }, issuer + ':' + current.releaseId, current, undefined),
      ],
    ],
  ]);
  expect(registryRouteFolders(store.charts, routes, 'package')[0]?.charts).toEqual([old]);
  expect(registryRouteFolders(store.charts, routes, 'artist')[0]?.charts).toEqual([newer]);
});

test.each([
  ['24', 24],
  ['48', 48],
  ['generic-6', 6],
  ['generic-70', 70],
] as const)('keeps the declared key count for %s before loading the Registry chart', (mode, count) => {
  const store = new RegistryCatalogCharts(vi.fn());
  store.replace([{ issuer, entry: { ...entry, charts: [{ ...summary, format: 'bmson', mode }] } }]);
  const row = store.charts[0]!;
  expect(resolveLibraryChartKeyMode(row)).toBe(count);
  expect(chartMatchesKeysFilter(row, `KEYS_${count}`)).toBe(true);
  expect(chartMatchesKeysFilter(row, 'KEYS_24')).toBe(count === 24);
  expect(chartMatchesKeysFilter(row, 'KEYS_48')).toBe(count === 48);
  expect(chartMatchesKeysFilter(row, 'ALL')).toBe(true);
});
