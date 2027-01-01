import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  hideLoadingOverlay,
  offerLoadingCancel,
  showLoadingOverlay,
  type LoadingOverlayElements,
} from '../loading-overlay.ts';
import { FetchStatusError } from './bemuse-fetch.ts';
import {
  loadStartedChart,
  readListedReleases,
  readRegistryReleases,
  runRegistryLoad,
  unreadCatalogReleases,
  waitForLibrary,
  type RegistryLoad,
} from './registry-load.ts';
import type { RegistryReleaseFiles } from './registry-releases.ts';

vi.mock('../loading-overlay.ts', () => ({
  applyLoadProgress: vi.fn(),
  hideLoadingOverlay: vi.fn(),
  offerLoadingCancel: vi.fn(),
  showLoadingOverlay: vi.fn(),
}));

const elements = {} as LoadingOverlayElements;
const offered = () => vi.mocked(offerLoadingCancel).mock.lastCall?.[1];

function start<T>(work: (load: RegistryLoad) => Promise<T>) {
  const statuses: string[] = [];
  return {
    statuses,
    result: runRegistryLoad({ what: 'Release', elements, setStatus: (text) => statuses.push(text) }, work),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('runRegistryLoad', () => {
  test('returns what the work does, and takes the cancel button away once everything is read', async () => {
    const { result } = start(async ({ commit }) => {
      expect(offered()).toBeTypeOf('function');
      commit();
      expect(offered()).toBeUndefined();
      return 'loaded';
    });
    expect(await result).toBe('loaded');
    expect(showLoadingOverlay).toHaveBeenCalledOnce();
    expect(hideLoadingOverlay).toHaveBeenCalledOnce();
  });

  test('stops at once when the player cancels, and lets nothing be changed afterwards', async () => {
    let answer = (): void => {};
    let changed = false;
    let aborted = false;
    const { result, statuses } = start(async ({ signal, commit }) => {
      await new Promise<void>((resolve) => (answer = resolve));
      aborted = signal.aborted;
      commit();
      changed = true;
    });
    offered()!();
    expect(await result).toBeUndefined();
    expect(statuses).toEqual(['Release load cancelled']);
    expect(hideLoadingOverlay).toHaveBeenCalledOnce();
    // A read that does not listen to the signal answers later.
    answer();
    await new Promise((resolve) => setTimeout(resolve));
    expect({ aborted, changed }).toEqual({ aborted: true, changed: false });
  });

  test('tells why the work failed', async () => {
    const { result, statuses } = start(async () => {
      throw new FetchStatusError('HTTP 410', 410);
    });
    expect(await result).toEqual({ kind: 'taken-down', detail: 'HTTP 410' });
    expect(statuses).toEqual(['Release load failed: HTTP 410']);
    expect(offered()).toBeUndefined();
  });
});

/** A reader that answers when told to, in any order. */
function answered() {
  const waiting = new Map<string, { resolve: () => void; reject: (error: unknown) => void }>();
  const read = vi.fn(
    (url: string, options?: { signal?: AbortSignal }) =>
      new Promise<RegistryReleaseFiles>((resolve, reject) => {
        waiting.set(url, { resolve: () => resolve({ folder: url } as RegistryReleaseFiles), reject });
        options?.signal?.addEventListener('abort', () => reject(options.signal!.reason));
      }),
  );
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return {
    read,
    urls: () => read.mock.calls.map(([url]) => url),
    answer: async (url: string) => (waiting.get(url)!.resolve(), settle()),
    fail: async (url: string, error: unknown) => (waiting.get(url)!.reject(error), settle()),
  };
}

describe('readRegistryReleases', () => {
  test('reads a few at once and gives them in order, counting them as they arrive', async () => {
    const progress = vi.fn();
    const { read, urls, answer } = answered();
    const releases = readRegistryReleases(
      ['a', 'b', 'c', 'd', 'e'],
      { signal: new AbortController().signal, progress },
      read,
    );
    expect(urls()).toEqual(['a', 'b', 'c', 'd']);
    await answer('c');
    expect(urls()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(progress.mock.calls).toEqual([
      [0, 5],
      [1, 5],
    ]);
    for (const url of ['e', 'b', 'd', 'a']) await answer(url);
    expect((await releases).map(({ folder }) => folder)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(progress).toHaveBeenLastCalledWith(5, 5);
    expect(await readRegistryReleases([], { signal: new AbortController().signal, progress }, read)).toEqual([]);
  });

  test('stops the others when one cannot be read', async () => {
    const { read, urls, fail } = answered();
    const signal = new AbortController().signal;
    const releases = readRegistryReleases(['a', 'b', 'c', 'd', 'e'], { signal, progress: () => {} }, read);
    const failure = expect(releases).rejects.toThrow('HTTP 404');
    await fail('b', new FetchStatusError('HTTP 404', 404));
    await failure;
    expect(urls()).toEqual(['a', 'b', 'c', 'd']);
    expect(read.mock.calls.every(([, options]) => options?.signal?.aborted)).toBe(true);
    expect(signal.aborted).toBe(false);
  });

  test('reads a single release for the chart a link opens on', async () => {
    const read = vi.fn(async (url: string) => ({ folder: url }) as RegistryReleaseFiles);
    const load = { signal: new AbortController().signal, progress: () => {} };
    await readRegistryReleases(['a'], { ...load, opening: { chartId: 'c' } }, read);
    expect(read).toHaveBeenLastCalledWith('a', expect.objectContaining({ opening: { chartId: 'c' } }));
    await readRegistryReleases(['a'], load, read);
    expect(read).toHaveBeenLastCalledWith('a', expect.not.objectContaining({ opening: expect.anything() }));
  });

  test('counts the releases read, or the charts of a single one', async () => {
    const progress = vi.fn();
    const { signal } = new AbortController();
    const read = vi.fn(async (url: string, options?: { onChartRead?: (read: number, total: number) => void }) => {
      options?.onChartRead?.(1, 4);
      return { folder: url } as RegistryReleaseFiles;
    });
    expect(await readRegistryReleases(['a', 'b'], { signal, progress }, read)).toEqual([
      { folder: 'a' },
      { folder: 'b' },
    ]);
    expect(progress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
    progress.mockClear();
    await readRegistryReleases(['a'], { signal, progress }, read);
    expect(progress.mock.calls).toEqual([[1, 4]]);
  });
});

describe('waitForLibrary', () => {
  test('ends once the library is listed, or could not be', async () => {
    expect(await waitForLibrary(Promise.resolve(), Promise.resolve())).toBe(true);
    expect(await waitForLibrary(Promise.reject(new Error('unreadable')), Promise.resolve())).toBe(true);
  });

  test('does not wait longer than told', async () => {
    vi.useFakeTimers();
    try {
      const ended = vi.fn();
      void waitForLibrary(Promise.resolve(), new Promise(() => {}), 50).then(ended);
      await vi.advanceTimersByTimeAsync(49);
      expect(ended).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toHaveBeenCalledExactlyOnceWith(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('unreadCatalogReleases', () => {
  test('gives the entries without charts that are not read yet', () => {
    const entry = (releaseId: string, charts?: []) =>
      ({ releaseId, manifestURL: `https://r.example/${releaseId}`, manifestDigest: `d-${releaseId}`, charts }) as never;
    const listed = [entry('1'), entry('2', []), entry('3')].map((item) => ({ issuer: 'r', entry: item }));
    expect(unreadCatalogReleases(listed, new Set(['r:3']))).toEqual([
      {
        key: 'r:1',
        manifestURL: 'https://r.example/1',
        expectedRelease: { issuer: 'r', releaseId: '1', manifestDigest: 'd-1' },
      },
    ]);
  });
});

describe('readListedReleases', () => {
  const unread = (key: string, manifestURL = key) => ({ key, manifestURL });

  test('reads a few at once, each release once, and leaves out one that cannot be read', async () => {
    const warn = vi.fn();
    const { read, urls, answer, fail } = answered();
    const releases = readListedReleases(
      [unread('a'), unread('b'), unread('a', 'a2'), unread('c'), unread('d'), unread('e'), unread('b', 'b2')],
      { signal: new AbortController().signal, warn },
      read,
    );
    expect(urls()).toEqual(['a', 'b', 'c', 'd']);
    // The next catalog that lists the release may have it.
    await fail('b', new Error('x'));
    expect(urls().at(-1)).toBe('b2');
    await fail('c', new Error('y'));
    for (const url of ['b2', 'e', 'd', 'a']) await answer(url);
    const found = await releases;
    expect(Object.fromEntries([...found].map(([key, { folder }]) => [key, folder]))).toEqual({
      a: 'a',
      b: 'b2',
      d: 'd',
      e: 'e',
    });
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      'Library: b could not be read',
      'Library: c could not be read',
    ]);
  });

  test('stops where the load is interrupted, without a warning', async () => {
    const warn = vi.fn();
    const { read, urls } = answered();
    const controller = new AbortController();
    const releases = readListedReleases(
      ['a', 'b', 'c', 'd', 'e'].map((key) => unread(key)),
      { signal: controller.signal, warn },
      read,
    );
    controller.abort();
    await expect(releases).rejects.toMatchObject({ name: 'AbortError' });
    expect(urls()).toEqual(['a', 'b', 'c', 'd']);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('loadStartedChart', () => {
  const run = <T>(work: (load: RegistryLoad) => Promise<T>) =>
    runRegistryLoad({ what: 'Chart', elements, setStatus: () => {} }, work);

  test('tells a chart read from one that failed and one the player cancelled', async () => {
    expect(await loadStartedChart(async () => {}, run)).toBeUndefined();
    expect(await loadStartedChart(() => Promise.reject(new FetchStatusError('HTTP 404', 404)), run)).toEqual({
      kind: 'not-found',
      detail: 'HTTP 404',
    });
    let signal: AbortSignal | undefined;
    const cancelled = loadStartedChart((given) => {
      signal = given;
      return new Promise(() => {});
    }, run);
    offered()!();
    expect(await cancelled).toBe('cancelled');
    expect(signal!.aborted).toBe(true);
  });

  test('shows nothing for a chart read ahead', async () => {
    expect(await loadStartedChart(async () => {})).toBeUndefined();
    expect(await loadStartedChart(() => Promise.reject(new Error('x')))).toEqual({ kind: 'other', detail: 'x' });
    expect(showLoadingOverlay).not.toHaveBeenCalled();
  });
});
