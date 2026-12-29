import { zipSync } from 'fflate';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  BrowserChartCollectionStore,
  loadChartCollectionFromFiles,
  resolveChartAsset,
  resolveChartAudioAsset,
  resolveChartAudioAssetCandidates,
  resolveChartBGAAsset,
  resolveChartImageAsset,
} from './collection.ts';
import { resolveChart } from '@be-music/chart-model';
import { parseChart } from '@be-music/chart-parser';
import { preparePlaybackChart } from '@be-music/player-engine';
import { DeferredDroppedFile } from './dropped-file.ts';
import type { BrowserAssetEntry, BrowserAssetSource, LoadProgress } from './types.ts';
import type { ParseChartTaskResult } from '../compute/tasks.ts';
import type { ParsedChartCache } from './parsed-chart-cache.ts';
import { computeSHA256Hex, seededChartFileHashes } from './chart-hash.ts';
import { md5HexOfBytes } from './md5.ts';

/**
 * The drag-drop loader fires `LoadProgress` events as it walks the `reading` and `parsing` phases so the host UI can
 * show a determinate progress bar. Without progress, a thousand-file folder drop looks indistinguishable from a frozen
 * page. These tests pin the contract: every file produces a reading event, every chart produces a parsing event, and
 * the totals stay in sync with the actual work.
 *
 * The fixture `File`s are minimal stubs — `arrayBuffer()` returns a tiny but valid BMS chart so
 * `loadChartCollectionFromFiles` actually parses them and we exercise the parsing-phase emitter end-to-end.
 */

function makeFile(path: string, contents = ''): File {
  // Browsers in node's vitest environment expose the global `File` class; the chart parser only consults `name`,
  // `webkitRelativePath`, and `arrayBuffer()`, so a thin stub is enough — no need to spin up a real Blob.
  const bytes = new TextEncoder().encode(contents);
  const stub: Partial<File> = {
    name: path.split('/').at(-1) ?? path,
    webkitRelativePath: path,
    arrayBuffer: () => Promise.resolve(bytes.buffer),
  };
  return stub as File;
}

function makeZipFile(name: string, entries: Record<string, string>): File {
  const zipped = zipSync(
    Object.fromEntries(Object.entries(entries).map(([path, contents]) => [path, new TextEncoder().encode(contents)])),
  );
  const buffer = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength);
  return {
    name,
    webkitRelativePath: '',
    size: zipped.byteLength,
    arrayBuffer: () => Promise.resolve(buffer),
  } as File;
}

const MINIMAL_BMS = ['#TITLE Test', '#BPM 120', '#PLAYER 1', '#00111:0F'].join('\n');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadChartCollectionFromFiles with deferred drop handles', () => {
  test('parses unopened charts in path order and leaves assets unopened', async () => {
    const opened: string[] = [];
    const deferred = (path: string, contents = '') =>
      new DeferredDroppedFile(
        {
          name: path.split('/').at(-1)!,
          file: (resolve) => {
            opened.push(path);
            resolve(new File([contents], path.split('/').at(-1)!));
          },
        },
        path,
      );
    const charts = Array.from({ length: 12 }, (_, index) =>
      deferred(`Pack/S${String(index).padStart(2, '0')}/main.bms`, MINIMAL_BMS.replace('Test', `Song ${index}`)),
    );
    const collection = await loadChartCollectionFromFiles([...charts].reverse().concat(deferred('Pack/S00/kick.wav')));
    expect(collection.errors).toEqual([]);
    expect(collection.charts.map((chartEntry) => chartEntry.title)).toEqual(charts.map((_, index) => `Song ${index}`));
    expect(opened).not.toContain('Pack/S00/kick.wav');
  });
});

describe('loadChartCollectionFromFiles with the chart keys a host kept', () => {
  /** A cache in memory that notes how it is read, and a folder's files that note which are opened. */
  function fixture() {
    const entries = new Map<string, ParseChartTaskResult>();
    const lookups: string[][] = [];
    const cache: ParsedChartCache = {
      get: async (key) => entries.get(key),
      getMany: async (keys) => {
        lookups.push([...keys]);
        return keys.map((key) => entries.get(key));
      },
      set: async (key, value) => {
        entries.set(key, structuredClone(value));
      },
    };
    const opened: string[] = [];
    const file = (path: string, contents: string) =>
      new DeferredDroppedFile(
        {
          name: path.split('/').at(-1)!,
          file: (resolve) => {
            opened.push(path);
            resolve(new File([contents], path.split('/').at(-1)!));
          },
        },
        path,
      );
    const chart = (title: string) => MINIMAL_BMS.replace('Test', title);
    const files = () => [
      file('Pack/a.bms', chart('Alpha')),
      file('Pack/b.bms', chart('Beta')),
      file('Pack/kick.wav', ''),
    ];
    return { cache, entries, lookups, opened, files };
  }

  test('reports the key of every chart file it reads', async () => {
    const { cache, entries, files } = fixture();
    const learned = new Map<string, string>();
    const collection = await loadChartCollectionFromFiles(files(), {
      parsedChartCache: cache,
      chartKeys: { known: () => undefined, learned: (path, key) => learned.set(path, key) },
    });
    expect(collection.charts.map((chartEntry) => chartEntry.title)).toEqual(['Alpha', 'Beta']);
    // The files are read concurrently, so the keys arrive in the order the reads finish.
    expect([...learned.keys()].sort()).toEqual(['Pack/a.bms', 'Pack/b.bms']);
    expect([...learned.values()].sort()).toEqual([...entries.keys()].sort());
  });

  test('lists a chart whose key the host kept from the cache, in one lookup, without opening its file', async () => {
    const { cache, lookups, opened, files } = fixture();
    const keys = new Map<string, string>();
    const book = {
      known: (path: string) => keys.get(path),
      learned: (path: string, key: string) => keys.set(path, key),
    };
    const first = await loadChartCollectionFromFiles(files(), { parsedChartCache: cache, chartKeys: book });
    expect(opened.sort()).toEqual(['Pack/a.bms', 'Pack/b.bms']);
    opened.length = 0;
    const second = await loadChartCollectionFromFiles(files(), { parsedChartCache: cache, chartKeys: book });
    expect(opened).toEqual([]);
    expect(lookups).toEqual([[keys.get('Pack/a.bms'), keys.get('Pack/b.bms')]]);
    expect(second.errors).toEqual([]);
    expect(second.charts.map((chartEntry) => [chartEntry.id, chartEntry.title, chartEntry.totalNotes])).toEqual(
      first.charts.map((chartEntry) => [chartEntry.id, chartEntry.title, chartEntry.totalNotes]),
    );
    // The chart keeps its notes: they unpack from the cached columns.
    expect(second.charts[0]!.chart.events.length).toBe(first.charts[0]!.chart.events.length);
  });

  test('reports cache misses without opening their chart files during cache-only loading', async () => {
    const { cache, entries, opened, files } = fixture();
    const keys = new Map<string, string>();
    const chartKeys = {
      known: (path: string) => keys.get(path),
      learned: (path: string, key: string) => keys.set(path, key),
    };
    await loadChartCollectionFromFiles(files(), { parsedChartCache: cache, chartKeys });
    entries.delete(keys.get('Pack/a.bms')!);
    opened.length = 0;
    const miss = vi.fn();
    const cached = await loadChartCollectionFromFiles(files(), {
      parsedChartCache: cache,
      chartKeys,
      onChartCacheMiss: miss,
    });
    expect(miss).toHaveBeenCalledExactlyOnceWith('Pack/a.bms');
    expect(opened).toEqual([]);
    expect(cached.charts.map(({ title }) => title)).toEqual(['Beta']);
  });

  test('reads a chart the cache no longer has, and keeps the path order', async () => {
    const { cache, entries, opened, files } = fixture();
    const keys = new Map<string, string>();
    const book = {
      known: (path: string) => keys.get(path),
      learned: (path: string, key: string) => keys.set(path, key),
    };
    await loadChartCollectionFromFiles(files(), { parsedChartCache: cache, chartKeys: book });
    entries.delete(keys.get('Pack/a.bms')!);
    opened.length = 0;
    const collection = await loadChartCollectionFromFiles(files(), { parsedChartCache: cache, chartKeys: book });
    expect(opened).toEqual(['Pack/a.bms']);
    expect(collection.charts.map((chartEntry) => chartEntry.title)).toEqual(['Alpha', 'Beta']);
    expect(entries.has(keys.get('Pack/a.bms')!)).toBe(true);
  });

  test('lists the same charts from the parses it kept as from the files', async () => {
    const { cache, entries, files } = fixture();
    const first = await loadChartCollectionFromFiles(files(), { parsedChartCache: cache });
    expect(entries.size).toBe(2);
    const second = await loadChartCollectionFromFiles(files(), { parsedChartCache: cache });
    const read = (collection: typeof first) =>
      collection.charts.map((chartEntry) => [chartEntry.title, chartEntry.totalNotes, chartEntry.chart.events.length]);
    expect(read(second)).toEqual(read(first));
    expect(second.charts[0]!.chart.resources).toEqual(first.charts[0]!.chart.resources);
  });

  test("keeps each chart's file hashes with it, read from the file or come back with the cached parse", async () => {
    const { cache, opened, files } = fixture();
    const keys = new Map<string, string>();
    const book = {
      known: (path: string) => keys.get(path),
      learned: (path: string, key: string) => keys.set(path, key),
    };
    const expected = {
      sha256: await computeSHA256Hex(new TextEncoder().encode(MINIMAL_BMS.replace('Test', 'Alpha'))),
      md5: md5HexOfBytes(new TextEncoder().encode(MINIMAL_BMS.replace('Test', 'Alpha'))),
    };
    const first = await loadChartCollectionFromFiles(files(), { parsedChartCache: cache, chartKeys: book });
    expect(seededChartFileHashes(first.charts[0]!.chart)).toEqual(expected);
    opened.length = 0;
    const second = await loadChartCollectionFromFiles(files(), { parsedChartCache: cache, chartKeys: book });
    expect(opened).toEqual([]);
    expect(seededChartFileHashes(second.charts[0]!.chart)).toEqual(expected);
    // Without a cache no file is hashed, and no hash is kept.
    const plain = await loadChartCollectionFromFiles(files());
    expect(seededChartFileHashes(plain.charts[0]!.chart)).toBeUndefined();
  });

  test('takes no key without a cache, nor for a chart in an archive', async () => {
    const { cache, opened, files } = fixture();
    const known = vi.fn(() => 'stale');
    await loadChartCollectionFromFiles(files(), { chartKeys: { known, learned: () => {} } });
    expect(known).not.toHaveBeenCalled();
    expect(opened.sort()).toEqual(['Pack/a.bms', 'Pack/b.bms']);
    const collection = await loadChartCollectionFromFiles([makeZipFile('Pack.zip', { 'Song/main.bms': MINIMAL_BMS })], {
      parsedChartCache: cache,
      chartKeys: { known, learned: () => {} },
    });
    expect(known).not.toHaveBeenCalled();
    expect(collection.charts.map((chartEntry) => chartEntry.title)).toEqual(['Test']);
  });
});

describe('loadChartCollectionFromFiles note counts', () => {
  const engineScorableNotes = (path: string, text: string): number =>
    preparePlaybackChart(resolveChart(parseChart(text, path), { chartPath: path, inferBmsLNTypeWhenMissing: true }))
      .scorableNotes.length;

  test.each([
    {
      name: 'a FREE ZONE (channel 17 under 7 KEY) is not a scored note',
      path: 'Song/free-zone.bms',
      text: ['#BPM 120', '#00111:01', '#00116:01', '#00117:01', '#00118:01'].join('\n'),
      expected: 3,
    },
    {
      name: 'channel 17 is the 7th button of a .pms chart',
      path: 'Song/nine.pms',
      text: ['#BPM 120', '#00111:01', '#00117:01', '#00122:01'].join('\n'),
      expected: 3,
    },
    {
      name: 'mines and invisible notes are not scored, a long note counts once',
      path: 'Song/mixed.bms',
      text: ['#BPM 120', '#00111:01', '#001D2:01', '#00133:01', '#00154:0101'].join('\n'),
      expected: 2,
    },
  ])('$name', async ({ path, text, expected }) => {
    const collection = await loadChartCollectionFromFiles([makeFile(path, text)]);
    expect(collection.charts[0]!.totalNotes).toBe(expected);
    expect(engineScorableNotes(path, text)).toBe(expected);
  });
});

describe('loadChartCollectionFromFiles progress events', () => {
  test('reports the reading phase with a monotonic current and a guaranteed terminal event', async () => {
    const events: LoadProgress[] = [];
    await loadChartCollectionFromFiles(
      [makeFile('Song/main.bms', MINIMAL_BMS), makeFile('Song/kick.wav'), makeFile('Song/snare.wav')],
      { onProgress: (event) => events.push(event) },
    );
    const reading = events.filter((event) => event.phase === 'reading');
    // Reads are pooled in parallel and per-file progress is throttled to ~30 fps so a 4000-file drop doesn't generate a
    // 4000-call storm. The contract is therefore relaxed: - At least an initial 0/N + a terminal N/N event must fire. -
    // `current` must never go backwards. - The last event hits 100% (drives the host's "load done" transition).
    expect(reading.length).toBeGreaterThanOrEqual(2);
    expect(reading[0]).toMatchObject({ current: 0, total: 3 });
    expect(reading.at(-1)).toMatchObject({ current: 3, total: 3 });
    const currents = reading.map((event) => event.current);
    for (let i = 1; i < currents.length; i += 1) {
      expect(currents[i]!).toBeGreaterThanOrEqual(currents[i - 1]!);
    }
  });

  test('reports a parsing event per chart file (skipping non-charts)', async () => {
    const events: LoadProgress[] = [];
    await loadChartCollectionFromFiles(
      [
        makeFile('Pack/A/main.bms', MINIMAL_BMS),
        makeFile('Pack/A/kick.wav'),
        makeFile('Pack/B/extra.bms', MINIMAL_BMS),
      ],
      { onProgress: (event) => events.push(event) },
    );
    const parsing = events.filter((event) => event.phase === 'parsing');
    // Two BMS charts → "0 / 2" prelude + per-chart events == 3 events.
    expect(parsing.length).toBe(3);
    expect(parsing[0]).toMatchObject({ current: 0, total: 2 });
    expect(parsing.at(-1)).toMatchObject({ current: 2, total: 2 });
  });

  test('omits the parsing prelude when no chart files are present', async () => {
    // A theme-only / no-chart drop must NOT emit a "0 / 0" parsing event — the UI would otherwise flash a determinate
    // "Parsing 0 / 0" before disappearing, which is jarring.
    const events: LoadProgress[] = [];
    await loadChartCollectionFromFiles([makeFile('Theme/cover.png')], {
      onProgress: (event) => events.push(event),
    });
    expect(events.some((event) => event.phase === 'parsing')).toBe(false);
  });

  test('survives without an onProgress callback (calls are guarded)', async () => {
    // The progress hook is optional; supplying no options must not throw. Acts as a safety net so existing callers (and
    // tests) that haven't migrated keep working.
    const collection = await loadChartCollectionFromFiles([makeFile('Song/main.bms', MINIMAL_BMS)]);
    expect(collection.charts.length).toBe(1);
  });

  test('calls scheduler.yield with the scheduler receiver during large parse batches', async () => {
    const scheduler = {
      yield: vi.fn(function (this: typeof scheduler) {
        if (this !== scheduler) {
          throw new TypeError('Illegal invocation');
        }
        return Promise.resolve();
      }),
    };
    vi.stubGlobal('scheduler', scheduler);

    const files = Array.from({ length: 32 }, (_, index) =>
      makeFile(`Pack/${String(index).padStart(2, '0')}.bms`, MINIMAL_BMS),
    );

    const collection = await loadChartCollectionFromFiles(files);

    expect(collection.charts).toHaveLength(32);
    // One yield after the 32-chart batch, plus one before each chart's local (worker-less) parse.
    expect(scheduler.yield).toHaveBeenCalledTimes(33);
  });

  test('loads charts from zip archives', async () => {
    const collection = await loadChartCollectionFromFiles([makeZipFile('Pack.zip', { 'Song/main.bms': MINIMAL_BMS })]);

    expect(collection.sources).toHaveLength(1);
    expect(collection.sources[0]?.kind).toBe('zip');
    expect(collection.charts.map((chartEntry) => chartEntry.chartPath)).toEqual(['Song/main.bms']);
  });

  test('rejects oversized zip archives before reading their bytes', async () => {
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
    const oversized = {
      name: 'Huge.zip',
      webkitRelativePath: '',
      size: Number.MAX_SAFE_INTEGER,
      arrayBuffer,
    } as unknown as File;

    const collection = await loadChartCollectionFromFiles([oversized]);

    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(collection.sources).toHaveLength(0);
    expect(collection.errors[0]).toMatchObject({
      sourceId: 'zip:Huge.zip',
    });
    expect(collection.errors[0]?.message).toContain('ZIP archive is too large');
  });
});

describe('BrowserChartCollectionStore', () => {
  test('keeps the previous collection when a background read is cancelled', async () => {
    const store = new BrowserChartCollectionStore();
    const original = await store.appendFromFiles([makeFile('Pack/a.bms', MINIMAL_BMS)]);
    const controller = new AbortController();
    const file = new DeferredDroppedFile(
      {
        name: 'b.bms',
        file: (resolve) => {
          controller.abort();
          resolve(new File([MINIMAL_BMS], 'b.bms'));
        },
      },
      'Pack/b.bms',
    );
    await expect(
      store.appendFromFiles([file], { replaceSourceIds: [original.sources[0]!.id], signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(store.collection).toBe(original);
  });

  test('replaces one source without changing its chart IDs or touching other sources', async () => {
    const store = new BrowserChartCollectionStore();
    const initial = await store.appendFromFiles([makeFile('Pack/a.bms', MINIMAL_BMS)]);
    const original = initial.charts[0]!;
    const separate = await store.appendFromFiles([makeFile('Else/a.bms', MINIMAL_BMS)]);
    const result = await store.appendFromFiles(
      [makeFile('Pack/a.bms', MINIMAL_BMS.replace('Test', 'Updated')), makeFile('Pack/b.bms', MINIMAL_BMS)],
      { replaceSourceIds: [original.sourceId] },
    );
    expect(result.charts).toHaveLength(3);
    expect(result.charts.find(({ id }) => id === original.id)?.title).toBe('Updated');
    expect(result.charts.find(({ id }) => id === separate.charts[1]?.id)).toBe(separate.charts[1]);
    const removed = await store.appendFromFiles([], { replaceSourceIds: [original.sourceId] });
    expect(removed.charts).toEqual([separate.charts[1]]);
  });

  test('appendFromFiles accumulates drops with collision-safe source and song ids', async () => {
    const store = new BrowserChartCollectionStore();

    const first = await store.appendFromFiles([makeFile('PackA/main.bms', MINIMAL_BMS)]);
    expect(first).toBe(store.collection);
    expect(first.sources).toHaveLength(1);
    expect(first.charts).toHaveLength(1);
    expect(first.sources[0]?.id).toMatch(/^drop1-/u);
    expect(first.charts[0]?.id).toMatch(/^drop1-/u);
    expect(first.charts[0]?.sourceId).toBe(first.sources[0]?.id);

    const second = await store.appendFromFiles([makeFile('PackB/main.bms', MINIMAL_BMS)]);
    expect(second).toBe(store.collection);
    expect(second.sources).toHaveLength(2);
    expect(second.charts).toHaveLength(2);
    expect(second.sources.map((source) => source.id)).toEqual(['drop1-files:0', 'drop2-files:0']);
    expect(second.charts.map((chartEntry) => chartEntry.sourceId)).toEqual(['drop1-files:0', 'drop2-files:0']);
  });

  test('loadFromFiles replaces the collection and resets the next append prefix', async () => {
    const store = new BrowserChartCollectionStore();
    await store.appendFromFiles([makeFile('PackA/main.bms', MINIMAL_BMS)]);

    const replaced = await store.loadFromFiles([makeFile('PackB/main.bms', MINIMAL_BMS)]);
    expect(replaced).toBe(store.collection);
    expect(replaced.sources.map((source) => source.id)).toEqual(['files:0']);
    expect(replaced.charts.map((chartEntry) => chartEntry.sourceId)).toEqual(['files:0']);

    const appended = await store.appendFromFiles([makeFile('PackC/main.bms', MINIMAL_BMS)]);
    expect(appended.sources.map((source) => source.id)).toEqual(['files:0', 'drop1-files:0']);
    expect(appended.charts.map((chartEntry) => chartEntry.sourceId)).toEqual(['files:0', 'drop1-files:0']);
  });

  test('loadFromDrop replaces the collection from DataTransfer files', async () => {
    const store = new BrowserChartCollectionStore();
    await store.appendFromFiles([makeFile('PackA/main.bms', MINIMAL_BMS)]);

    const loaded = await store.loadFromDrop({
      files: [makeFile('PackB/main.bms', MINIMAL_BMS)],
    } as unknown as DataTransfer);
    expect(loaded).toBe(store.collection);
    expect(loaded.sources.map((source) => source.id)).toEqual(['files:0']);
    expect(loaded.charts.map((chartEntry) => chartEntry.sourceId)).toEqual(['files:0']);
  });
});

/**
 * Builds a tiny in-memory song source for testing the chart-asset resolver. The `files` map keys are relative paths
 * (matching how `loadChartCollectionFromFiles` populates the source); the chart path is fixed so each test only varies
 * the asset-side bytes.
 */
function makeAssetSource(files: Record<string, Uint8Array>): BrowserAssetSource {
  const map = new Map<string, BrowserAssetEntry>();
  for (const [key, value] of Object.entries(files)) {
    map.set(key, value);
  }
  // Only `files` is read by `resolveChartImageAsset`; the identity / label fields are required by the structural type
  // but never consulted here. Keep them tagged with the kind that drag-drop loaders produce so any future code path
  // that does branch on `kind` still gets a plausible value.
  return {
    id: 'test-source',
    kind: 'directory',
    label: 'test',
    files: map,
  };
}

describe('resolveChartImageAsset', () => {
  test('walks image-codec fallbacks (.png → .jpg → ...) for a `#BMPxx` declared as `.bmp`', () => {
    // Classic case the resolver was designed for: chart says `_logo.bmp` but the song folder ships `_logo.png`. We
    // expect the PNG bytes back.
    const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const source = makeAssetSource({ 'Song/_logo.png': PNG_BYTES });
    const entry = resolveChartImageAsset(source, 'Song/main.bms', '_logo.bmp');
    expect(entry).toBe(PNG_BYTES);
  });

  test('returns the image the chart names, even with same-stem files of other formats beside it', () => {
    // A same-stem file is not guaranteed to be the same picture: the named file wins, as LR2 looks it up.
    const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const BMP_BYTES = new Uint8Array([0x42, 0x4d]);
    const source = makeAssetSource({
      'Song/_logo.webp': WEBP_BYTES,
      'Song/_logo.png': PNG_BYTES,
      'Song/_logo.bmp': BMP_BYTES,
    });
    expect(resolveChartImageAsset(source, 'Song/main.bms', '_logo.bmp')).toBe(BMP_BYTES);
    expect(resolveChartImageAsset(source, 'Song/main.bms', '_logo.png')).toBe(PNG_BYTES);
    expect(resolveChartImageAsset(source, 'Song/main.bms', '_LOGO.PNG')).toBe(PNG_BYTES);
    expect(resolveChartBGAAsset(source, 'Song/main.bms', '_logo.bmp')).toMatchObject({ path: '_logo.bmp' });
  });

  test('a missing named image falls back to `.webp` first, then the other formats', () => {
    // A pack re-encoded to WebP to save space resolves through the fallback; the order is Be-Music's own.
    const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const JPG_BYTES = new Uint8Array([0xff, 0xd8]);
    const source = makeAssetSource({ 'Song/_logo.webp': WEBP_BYTES, 'Song/_logo.png': PNG_BYTES });
    expect(resolveChartImageAsset(source, 'Song/main.bms', '_logo.bmp')).toBe(WEBP_BYTES);
    expect(resolveChartBGAAsset(source, 'Song/main.bms', '_logo.bmp')).toMatchObject({ path: '_logo.webp' });
    const withoutWebP = makeAssetSource({ 'Song/_logo.jpg': JPG_BYTES, 'Song/_logo.png': PNG_BYTES });
    expect(resolveChartImageAsset(withoutWebP, 'Song/main.bms', '_logo.bmp')).toBe(PNG_BYTES);
    expect(resolveChartImageAsset(withoutWebP, 'Song/main.bms', '_logo.gif')).toBe(PNG_BYTES);
  });

  test('the chart folder is searched under every extension before the parent folder', () => {
    const PARENT_BMP = new Uint8Array([0x42, 0x4d]);
    const CHILD_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const source = makeAssetSource({ 'Song/_logo.bmp': PARENT_BMP, 'Song/sabun/_logo.png': CHILD_PNG });
    expect(resolveChartImageAsset(source, 'Song/sabun/main.bms', '_logo.bmp')).toBe(CHILD_PNG);
    expect(
      resolveChartImageAsset(makeAssetSource({ 'Song/_logo.bmp': PARENT_BMP }), 'Song/sabun/main.bms', '_logo.bmp'),
    ).toBe(PARENT_BMP);
    expect(resolveChartImageAsset(source, 'Song/sabun/main.bms', '_missing.bmp')).toBeUndefined();
  });

  test('falls back past a missing `.webp` to the other formats', () => {
    const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const source = makeAssetSource({ 'Song/_logo.png': PNG_BYTES });
    expect(resolveChartImageAsset(source, 'Song/main.bms', '_logo.webp')).toBe(PNG_BYTES);
  });

  test('does NOT fall back to a same-basename `.png` when the chart referenced a video file', () => {
    // Regression: BMS charts often ship a still cover frame as `_scualee.png` alongside the actual `_scualee.mpg`.
    // Walking image candidates first would resolve `_scualee.mpg` to the PNG bytes, which then go through the video
    // pipeline (the BGA loader keys off the declared path's extension, not the resolved bytes), causing ffmpeg.wasm to
    // detect `png_pipe` and emit a frozen 1-frame MP4. We must short-circuit on video extensions and only return the
    // verbatim path.
    const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const MPG_BYTES = new Uint8Array([0x00, 0x00, 0x01, 0xb3]);
    const source = makeAssetSource({
      'Song/_scualee.png': PNG_BYTES,
      'Song/_scualee.mpg': MPG_BYTES,
    });
    const entry = resolveChartImageAsset(source, 'Song/main.bms', '_scualee.mpg');
    expect(entry).toBe(MPG_BYTES);
  });

  test('falls back to a PNG for a missing video', () => {
    const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const source = makeAssetSource({ 'Song/_scualee.png': PNG_BYTES });
    const entry = resolveChartImageAsset(source, 'Song/main.bms', '_scualee.mpg');
    expect(entry).toBe(PNG_BYTES);
  });

  test('handles every supported video extension with a still fallback', () => {
    const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const VIDEO_EXTENSIONS = ['mpg', 'mpeg', 'm1v', 'm2v', 'mp4', 'm4v', 'avi', 'mov', 'wmv', 'webm', 'mkv'];
    for (const ext of VIDEO_EXTENSIONS) {
      const source = makeAssetSource({ 'Song/clip.png': PNG_BYTES });
      expect(resolveChartImageAsset(source, 'Song/main.bms', `clip.${ext}`)).toBe(PNG_BYTES);
    }
  });
});

describe('resolveChartBGAAsset', () => {
  test('finds a video re-encoded under another video extension, and names it', () => {
    const MP4_BYTES = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70]);
    const source = makeAssetSource({ 'Song/_bga.mp4': MP4_BYTES });
    expect(resolveChartBGAAsset(source, 'Song/main.bms', '_bga.mpg')).toEqual({
      entry: MP4_BYTES,
      path: '_bga.mp4',
      key: 'Song/_bga.mp4',
    });
    expect(resolveChartBGAAsset(source, 'Song/main.bms', '_bga.wmv')?.path).toBe('_bga.mp4');
  });

  test('prefers a browser-native file of the same name to a declared container the browser cannot play', () => {
    const MPG = new Uint8Array([1]);
    const MP4 = new Uint8Array([2]);
    const WMV = new Uint8Array([3]);
    const WEBM = new Uint8Array([4]);
    const both = makeAssetSource({ 'Song/m.mpg': MPG, 'Song/m.mp4': MP4 });
    expect(resolveChartBGAAsset(both, 'Song/main.bms', 'm.mpg')?.path).toBe('m.mp4');
    const webm = makeAssetSource({ 'Song/m.wmv': WMV, 'Song/m.webm': WEBM });
    expect(resolveChartBGAAsset(webm, 'Song/main.bms', 'm.wmv')?.path).toBe('m.webm');
    const legacy = makeAssetSource({ 'Song/m.wmv': WMV, 'Song/m.mp4': MP4 });
    expect(resolveChartBGAAsset(legacy, 'Song/main.bms', 'm.avi')?.path).toBe('m.mp4');
  });

  test('keeps the declared file when it is browser-native or nothing native sits beside it', () => {
    const MPG = new Uint8Array([1]);
    const MP4 = new Uint8Array([2]);
    const WEBM = new Uint8Array([4]);
    const WMV = new Uint8Array([3]);
    const natives = makeAssetSource({ 'Song/m.webm': WEBM, 'Song/m.mp4': MP4 });
    expect(resolveChartBGAAsset(natives, 'Song/main.bms', 'm.webm')?.path).toBe('m.webm');
    const legacyOnly = makeAssetSource({ 'Song/m.mpg': MPG, 'Song/m.wmv': WMV });
    expect(resolveChartBGAAsset(legacyOnly, 'Song/main.bms', 'm.mpg')?.path).toBe('m.mpg');
    expect(resolveChartBGAAsset(legacyOnly, 'Song/main.bms', 'm.avi')?.path).toBe('m.mpg');
  });

  test('takes a native file in the chart’s folder before the declared one in its parent', () => {
    const source = makeAssetSource({ 'Song/m.mpg': new Uint8Array([1]), 'Song/sub/m.mp4': new Uint8Array([2]) });
    expect(resolveChartBGAAsset(source, 'Song/sub/main.bms', 'm.mpg')?.key).toBe('Song/sub/m.mp4');
  });

  test('names the key the file is stored under, whatever case the chart wrote it in', () => {
    const PNG = new Uint8Array([0x89]);
    const source = makeAssetSource({ 'Song/Images/BG.PNG': PNG });
    expect(resolveChartBGAAsset(source, 'Song/main.bms', 'images/bg.png')).toEqual({
      entry: PNG,
      path: 'images/bg.png',
      key: 'Song/Images/BG.PNG',
    });
  });

  test('uses a still only after exhausting videos, including in the parent', () => {
    const source = makeAssetSource({ 'Song/m.png': new Uint8Array([0x89]) });
    expect(resolveChartBGAAsset(source, 'Song/main.bms', 'm.mpg')?.path).toBe('m.png');
    const parentVideo = makeAssetSource({ 'Song/sub/m.png': new Uint8Array([1]), 'Song/m.mp4': new Uint8Array([2]) });
    expect(resolveChartBGAAsset(parentVideo, 'Song/sub/main.bms', 'm.mpg')?.key).toBe('Song/m.mp4');
  });
});

describe('parent-folder retry (LR2)', () => {
  const OGG = new Uint8Array([0x4f, 0x67]);
  const WAV = new Uint8Array([0x52, 0x49]);
  const MP4 = new Uint8Array([0, 0, 0, 0x18]);
  const PNG = new Uint8Array([0x89, 0x50]);

  test('a 差分 chart in a sub-folder finds keysounds, videos and images one folder up', () => {
    const source = makeAssetSource({
      'Pack/Song/kick.ogg': OGG,
      'Pack/Song/_bga.mp4': MP4,
      'Pack/Song/stage.png': PNG,
    });
    const chart = 'Pack/Song/差分用/hard.bms';
    expect(resolveChartAudioAsset(source, chart, 'kick.wav')).toBe(OGG);
    expect(resolveChartBGAAsset(source, chart, '_bga.mpg')).toEqual({
      entry: MP4,
      path: '_bga.mp4',
      key: 'Pack/Song/_bga.mp4',
    });
    expect(resolveChartImageAsset(source, chart, 'stage.bmp')).toBe(PNG);
    expect(resolveChartAsset(source, chart, 'stage.png')).toBe(PNG);
  });

  test("every extension in the chart's own folder comes before the parent", () => {
    const source = makeAssetSource({ 'Pack/Song/sub/kick.ogg': OGG, 'Pack/Song/kick.wav': WAV });
    expect(resolveChartAudioAsset(source, 'Pack/Song/sub/hard.bms', 'kick.wav')).toBe(OGG);
  });

  test('goes up one folder only', () => {
    const source = makeAssetSource({ 'Pack/kick.ogg': OGG });
    expect(resolveChartAudioAsset(source, 'Pack/Song/sub/hard.bms', 'kick.wav')).toBeUndefined();
    expect(resolveChartAudioAsset(source, 'Pack/Song/hard.bms', 'kick.wav')).toBe(OGG);
  });
});

describe('resolveChartAudioAssetCandidates', () => {
  test('lists every file the resolver falls back to, best first, each with its key', () => {
    const PREFIXED = new Uint8Array([1]);
    const BARE = new Uint8Array([2]);
    const PARENT = new Uint8Array([3]);
    const source = makeAssetSource({
      'Song/sub/audio/KICK.opus': PREFIXED,
      'Song/sub/kick.ogg': BARE,
      'Song/kick.wav': PARENT,
    });
    const found = resolveChartAudioAssetCandidates(source, 'Song/sub/main.bms', 'kick.wav', { pathPrefix: 'audio/' });
    expect(found).toEqual([
      { entry: PREFIXED, key: 'Song/sub/audio/KICK.opus' },
      { entry: BARE, key: 'Song/sub/kick.ogg' },
      { entry: PARENT, key: 'Song/kick.wav' },
    ]);
    // The same files, in the same order, as the resolver gives them one decode failure at a time.
    const excludedEntries = new Set<BrowserAssetEntry>();
    for (const { entry } of found) {
      expect(
        resolveChartAudioAsset(source, 'Song/sub/main.bms', 'kick.wav', { pathPrefix: 'audio/', excludedEntries }),
      ).toBe(entry);
      excludedEntries.add(entry);
    }
    expect(
      resolveChartAudioAsset(source, 'Song/sub/main.bms', 'kick.wav', { pathPrefix: 'audio/', excludedEntries }),
    ).toBeUndefined();
  });

  test("gives a composite source's own fallbacks without keys, and nothing for a missing or malicious path", () => {
    const A = new Uint8Array([1]);
    const B = new Uint8Array([2]);
    const composite: BrowserAssetSource = {
      ...makeAssetSource({ 's0/kick.ogg': A }),
      audioFallbacks: new Map([['s0/kick.ogg', [A, B, A]]]),
    };
    expect(resolveChartAudioAssetCandidates(composite, 'nonstop.bms', 's0/kick.ogg')).toEqual([
      { entry: A, key: undefined },
      { entry: B, key: undefined },
    ]);
    const plain = makeAssetSource({ 'Song/kick.wav': A });
    expect(resolveChartAudioAssetCandidates(plain, 'Song/main.bms', 'snare.wav')).toEqual([]);
    expect(resolveChartAudioAssetCandidates(plain, 'Song/main.bms', '../kick.wav')).toEqual([]);
  });
});

describe('resolveChartAudioAsset', () => {
  test('falls back through codec extensions when the chart-declared `.wav` is absent', () => {
    // Classic case the resolver was designed for: chart says `kick.wav` but the song folder ships `kick.ogg`. The codec
    // walk should pick up the OGG bytes.
    const OGG_BYTES = new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
    const source = makeAssetSource({ 'Song/kick.ogg': OGG_BYTES });
    const entry = resolveChartAudioAsset(source, 'Song/main.bms', 'kick.wav');
    expect(entry).toBe(OGG_BYTES);
  });

  test('appends extensions when the chart-declared name has no extension at all', () => {
    // bmson 1.0.0 spec: "A file extension may be omitted. […] Try piano.wav, piano.ogg, piano.m4a, …". Without this
    // fallback path, `name: "piano"` would never resolve to `piano.wav` on disk.
    const WAV_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const source = makeAssetSource({ 'Song/piano.wav': WAV_BYTES });
    const entry = resolveChartAudioAsset(source, 'Song/main.bms', 'piano');
    expect(entry).toBe(WAV_BYTES);
  });

  test.each([
    ['snare.WAV', ['wav', 'opus', 'ogg', 'mp3', 'm4a']],
    ['snare.ogg', ['ogg', 'opus', 'mp3', 'wav', 'm4a']],
    ['snare.opus', ['opus', 'ogg', 'mp3', 'wav', 'm4a']],
  ])('tries %s first and each alternate extension once', (authored, extensions) => {
    const files = ['opus', 'ogg', 'mp3', 'wav', 'm4a'].map(
      (ext, index) => [`Song/snare.${ext}`, new Uint8Array([index])] as const,
    );
    const source = makeAssetSource(Object.fromEntries(files));
    const expected = extensions.map((ext) => `Song/snare.${ext}`);
    expect(resolveChartAudioAssetCandidates(source, 'Song/main.bms', authored).map(({ key }) => key)).toEqual(expected);
    const excludedEntries = new Set<BrowserAssetEntry>();
    for (const key of expected) {
      const entry = source.files.get(key)!;
      expect(resolveChartAudioAsset(source, 'Song/main.bms', authored, { excludedEntries })).toBe(entry);
      excludedEntries.add(entry);
    }
    expect(resolveChartAudioAsset(source, 'Song/main.bms', authored, { excludedEntries })).toBeUndefined();
  });

  test('honors the BMS #PATH_WAV prefix when supplied by the caller', () => {
    // Spec — `#PATH_WAV wav/` + `#WAV01 kick.wav` should resolve to `wav/kick.wav` on disk. The prefixed form is tried
    // first; the bare name is the fallback.
    const PREFIXED_BYTES = new Uint8Array([1, 2, 3]);
    const source = makeAssetSource({ 'Song/wav/kick.wav': PREFIXED_BYTES });
    expect(resolveChartAudioAsset(source, 'Song/main.bms', 'kick.wav', { pathPrefix: 'wav/' })).toBe(PREFIXED_BYTES);
  });

  test('falls back to the bare path when the #PATH_WAV-prefixed form is absent', () => {
    const BARE_BYTES = new Uint8Array([7, 8, 9]);
    const source = makeAssetSource({ 'Song/kick.wav': BARE_BYTES });
    // Prefix-joined `wav/kick.wav` doesn't exist; resolver should fall through to `kick.wav`.
    expect(resolveChartAudioAsset(source, 'Song/main.bms', 'kick.wav', { pathPrefix: 'wav/' })).toBe(BARE_BYTES);
  });

  test('does NOT double-prefix when the sample path already includes the #PATH_WAV directory', () => {
    // `wav/kick.wav` with `#PATH_WAV wav/` should NOT produce a `wav/wav/kick.wav` candidate; the resolver picks up the
    // bare-path candidate (which already includes `wav/`).
    const PREFIXED_BYTES = new Uint8Array([5, 6, 7]);
    const source = makeAssetSource({ 'Song/wav/kick.wav': PREFIXED_BYTES });
    expect(resolveChartAudioAsset(source, 'Song/main.bms', 'wav/kick.wav', { pathPrefix: 'wav/' })).toBe(
      PREFIXED_BYTES,
    );
  });

  test('falls back to .m4a when only AAC ships', () => {
    // The bmson spec example explicitly mentions `.m4a` as a valid codec; this exercises the new entry in the candidate
    // list.
    const M4A_BYTES = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]);
    const source = makeAssetSource({ 'Song/voice.m4a': M4A_BYTES });
    expect(resolveChartAudioAsset(source, 'Song/main.bms', 'voice.wav')).toBe(M4A_BYTES);
    expect(resolveChartAudioAsset(source, 'Song/main.bms', 'voice')).toBe(M4A_BYTES);
  });
});

test.each([false, true])('TARGETHASH locates one original chart for missing patch assets (ZIP %s)', async (zip) => {
  const original = '#BPM 120\n#00111:01';
  const hash = await computeSHA256Hex(new TextEncoder().encode(original));
  const files: Record<string, string> = {
    'Pack/Base/song.bms': original,
    'Pack/Base/kick.ogg': 'audio',
    'Pack/Base/bg.png': 'bg',
    'Pack/Base/own.wav': 'other',
    'Pack/Patch/own.wav': 'own',
    'Pack/Patch/hard.bmc': '#TARGETHASH ' + hash.toUpperCase() + '\n#00112:01',
  };
  const load = () =>
    loadChartCollectionFromFiles(
      zip ? [makeZipFile('pack.zip', files)] : Object.entries(files).map(([path, value]) => makeFile(path, value)),
    );
  for (const duplicate of [false, true]) {
    if (duplicate) files['Pack/Copy/copy.bms'] = original;
    const { charts, sources } = await load();
    const patch = charts.find((c) => c.chartPath.endsWith('hard.bmc'))!;
    const source = sources.find((s) => s.id === patch.sourceId)!;
    const path = patch.chartPath;
    expect(resolveChartAudioAsset(source, path, 'own.wav')).toBe(source.files.get('Pack/Patch/own.wav'));
    const sound = resolveChartAudioAsset(source, path, 'kick.wav');
    expect(sound !== undefined).toBe(!duplicate);
    expect(resolveChartAudioAssetCandidates(source, path, 'kick.wav')[0]?.entry).toBe(sound);
    expect(resolveChartBGAAsset(source, path, 'bg.png')?.key).toBe(duplicate ? undefined : 'Pack/Base/bg.png');
    expect(resolveChartAsset(source, path, 'bg.png') !== undefined).toBe(!duplicate);
  }
});

test.each([
  ['added', {}],
  ['taking the place of a source', { replaceSourceIds: ['added'] }],
])('a difficulty patch keeps its TARGETHASH target in a drop %s', async (_case, options) => {
  const original = '#BPM 120\n#00111:01';
  const hash = await computeSHA256Hex(new TextEncoder().encode(original));
  const store = new BrowserChartCollectionStore();
  const { charts, sources } = await store.appendFromFiles(
    [
      makeFile('Pack/Base/song.bms', original),
      makeFile('Pack/Base/kick.ogg', 'audio'),
      makeFile('Pack/Patch/hard.bmc', `#TARGETHASH ${hash}\n#00112:01`),
    ],
    options,
  );
  const patch = charts.find((chart) => chart.chartPath.endsWith('hard.bmc'))!;
  const source = sources.find(({ id }) => id === patch.sourceId)!;
  expect(resolveChartAudioAsset(source, patch.chartPath, 'kick.wav')).toBe(source.files.get('Pack/Base/kick.ogg'));
});

test('finding the patches of a collection leaves the deferred fields of its charts unread', async () => {
  const original = '#BPM 120\n#00111:01';
  const hash = await computeSHA256Hex(new TextEncoder().encode(original));
  const { charts } = await loadChartCollectionFromFiles([
    makeFile('Pack/Base/song.bms', original),
    makeFile('Pack/Patch/hard.bms', `#TARGETHASH ${hash}\n#00112:01`),
    makeFile('Other/song.bms', MINIMAL_BMS),
  ]);
  expect(charts).toHaveLength(3);
  // Still the accessors `restoreDeferredChartFields` put there: the first read parses every field.
  for (const { chart } of charts) expect(Object.getOwnPropertyDescriptor(chart, 'bms')?.get).toBeTypeOf('function');
});

test.each([false, true])(
  'BMC and BMD preserve source identity and SoundFont slots across local loads (ZIP %s)',
  async (zip) => {
    const body = [
      '#TITLE Synth',
      '#BPM 150',
      '#SOUNDFONT Fonts/Piano.sf2',
      '#WAV01 P0 N60 V100 G48',
      '#WAV02 P0 N60 V100 G96 A32',
      '#WAV03 D N38 V127',
      '#WAV0a kick.wav',
      '#WAV0A snare.wav',
      '#00111:010a0A00',
    ].join('\n');
    const files = { 'song/a.bmc': '#TITLE Extended\n#BPM 150\n#WAV01 kick.wav\n#00111:01', 'song/b.BMD': body };
    const { charts, errors } = await loadChartCollectionFromFiles(
      zip ? [makeZipFile('charts.zip', files)] : Object.entries(files).map(([path, text]) => makeFile(path, text)),
    );
    expect(errors).toEqual([]);
    expect(charts.map((c) => [c.title, c.totalNotes])).toEqual([
      ['Extended', 1],
      ['Synth', 3],
    ]);
    const chart = charts[1]!.chart;
    expect(chart).toMatchObject({ idBase: 62, bms: { bmd: true, soundFont: 'Fonts/Piano.sf2' } });
    expect(chart.resources.wav).toMatchObject({ '01': 'P0 N60 V100 G48', '0a': 'kick.wav', '0A': 'snare.wav' });
    expect(resolveChart(chart).notes.map((note) => note.sampleKey)).toEqual(['01', '0a', '0A']);
    expect(charts[0]!.chart.bms.bmd).toBeUndefined();
  },
);
