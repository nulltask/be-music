import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  hideLoadingOverlay,
  offerLoadingCancel,
  showLoadingOverlay,
  type LoadingOverlayElements,
} from '../loading-overlay.ts';
import { FetchStatusError } from './bemuse-fetch.ts';
import { loadStartedChart, readRegistryReleases, runRegistryLoad, type RegistryLoad } from './registry-load.ts';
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

describe('readRegistryReleases', () => {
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
    ]);
    progress.mockClear();
    await readRegistryReleases(['a'], { signal, progress }, read);
    expect(progress.mock.calls).toEqual([[1, 4]]);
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
