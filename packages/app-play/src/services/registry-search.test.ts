import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import type { OfferedEntry } from './registry-offer.ts';
import {
  REGISTRY_SEARCH_LIMIT,
  RegistrySearch,
  registryTrackHits,
  searchesRegistry,
  type RegistrySearchDeps,
} from './registry-search.ts';

const ORIGIN = 'https://registry.example';

const hit = (n: number) => ({
  id: `t${n}`,
  title: `Track ${n}`,
  distributionId: `d${n}`,
  release: { id: `r${n}`, revision: 1 },
});

const entryOf = (n: number, distribution = `d${n}`) =>
  ({
    issuer: ORIGIN,
    entry: { trackId: `t${n}`, releaseId: `r${n}`, distributionId: distribution },
  }) as unknown as OfferedEntry;

function setUp(answer: (url: string) => Promise<Response>, tracks: Record<string, readonly OfferedEntry[]> = {}) {
  const timers: (() => void)[] = [];
  const relist = vi.fn();
  const list = vi.fn((entries: readonly OfferedEntry[]) =>
    entries.map((entry) => ({ id: entry.entry.releaseId }) as LibraryChart),
  );
  const readTrack = vi.fn(async (_origin: string, trackId: string) => {
    const entries = tracks[trackId];
    if (entries === undefined) throw new Error('HTTP 404');
    return entries;
  });
  const fetch = vi.fn((url: string) => answer(url));
  const deps: Partial<RegistrySearchDeps> & Pick<RegistrySearchDeps, 'origin' | 'list' | 'relist'> = {
    origin: () => ORIGIN,
    list,
    relist,
    readTrack,
    fetch: fetch as unknown as typeof globalThis.fetch,
    setTimeout: (run) => timers.push(run),
    clearTimeout: () => {},
    warn: () => {},
  };
  const search = new RegistrySearch(deps);
  /** Runs the searches waiting on the typing pause, and lets their answers come. */
  const flush = async () => {
    for (const run of timers.splice(0)) run();
    await vi.waitFor(() => expect(search.current()?.state).not.toBe('searching'));
  };
  return { search, relist, list, readTrack, fetch, flush };
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('Registry search', () => {
  test('reads the tracks a search found, leaving out anything malformed', () => {
    expect(registryTrackHits({ items: [hit(1), { id: 't2' }, null] })).toEqual([
      { trackId: 't1', distributionId: 'd1', releaseId: 'r1' },
    ]);
    expect(() => registryTrackHits({})).toThrow();
  });

  test('sends a text search, not an empty one or a chart filter expression', () => {
    expect(searchesRegistry(' freedom ')).toBe(true);
    expect(searchesRegistry('  ')).toBe(false);
    expect(searchesRegistry('?level > 10')).toBe(false);
  });

  test('says it runs, then lists the charts of the releases it found, in the order found', async () => {
    const { search, flush, list, fetch, readTrack } = setUp(
      () => json({ items: [hit(2), hit(1)] }),
      // A track's catalog lists other Distributions too: only the one the search named is listed.
      {
        t1: [
          entryOf(1),
          entryOf(1, 'other'),
          { ...entryOf(1), issuer: 'https://other.example' },
          { ...entryOf(1), entry: { ...entryOf(1).entry, trackId: 'another' } },
        ],
        t2: [entryOf(2)],
      },
    );
    search.search('freedom');
    expect(search.current()).toEqual({ query: 'freedom', state: 'searching', charts: [] });
    await flush();
    expect(fetch.mock.calls[0]![0]).toBe(`${ORIGIN}/v0/tracks?q=freedom&limit=${REGISTRY_SEARCH_LIMIT}`);
    expect(list).toHaveBeenLastCalledWith([entryOf(2), entryOf(1)]);
    expect(search.current()).toMatchObject({ query: 'freedom', state: 'done' });
    expect(search.current()!.charts.map((chart) => chart.id)).toEqual(['r2', 'r1']);
    // A track's catalog is read once a session.
    search.search('freedom 2');
    await flush();
    expect(readTrack).toHaveBeenCalledTimes(2);
  });

  test('says when the Registry failed, and lists a track whose catalog failed as nothing', async () => {
    const failed = setUp(() => json({}, 503));
    failed.search.search('freedom');
    await failed.flush();
    expect(failed.search.current()).toEqual({ query: 'freedom', state: 'failed', charts: [] });

    const partly = setUp(() => json({ items: [hit(1), hit(2)] }), { t2: [entryOf(2)] });
    partly.search.search('freedom');
    await partly.flush();
    expect(partly.search.current()!.charts.map((chart) => chart.id)).toEqual(['r2']);
  });

  test.each(['end', 'failure', 'cycle'])('pages once per cursor and keeps completed rows on %s', async (mode) => {
    const token = '1.00000000-0000-0000-0000-000000000001';
    const { search, flush, fetch } = setUp(
      (url) =>
        new URL(url).searchParams.get('cursor') === token
          ? mode === 'failure'
            ? json({}, 503)
            : json({ items: [hit(2)], nextCursor: mode === 'cycle' ? token : null })
          : json({ items: [hit(1)], nextCursor: token }),
      { t1: [entryOf(1)], t2: [entryOf(2)] },
    );
    search.search('first');
    await flush();
    const id = search.current()!.moreId!;
    expect(id).toBe('registry-search:' + token);
    search.more('unrelated');
    search.more(id);
    search.more(id);
    expect(search.current()!.charts.map((row) => row.id)).toEqual(['r1']);
    await vi.waitFor(() => expect(search.current()?.state).toBe(mode === 'end' ? 'done' : 'failed'));
    expect(search.current()!.charts.map((row) => row.id)).toEqual(mode === 'end' ? ['r1', 'r2'] : ['r1']);
    expect(search.current()?.moreId).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('never substitutes another revision of the same distribution', async () => {
    const { search, flush } = setUp(() => json({ items: [hit(1)] }), { t1: [entryOf(2, 'd1')] });
    search.search('freedom');
    await flush();
    expect(search.current()?.charts).toEqual([]);
  });

  test('times out a stalled catalog and retries the same track', async () => {
    vi.useFakeTimers();
    try {
      const readTrack = vi
        .fn<RegistrySearchDeps['readTrack']>()
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockResolvedValue([entryOf(1)]);
      const search = new RegistrySearch({
        origin: () => ORIGIN,
        list: () => [],
        relist: vi.fn(),
        fetch: () => json({ items: [hit(1)] }),
        readTrack,
      });
      search.search('one');
      await vi.advanceTimersByTimeAsync(16000);
      expect(search.current()?.state).toBe('failed');
      expect(readTrack.mock.calls[0]![2].aborted).toBe(true);
      search.search('one');
      await vi.advanceTimersByTimeAsync(16000);
      expect(search.current()?.state).toBe('done');
      expect(readTrack).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('drops a search a newer text replaced, and clears for an empty text', async () => {
    const { search, flush, relist, list } = setUp(() => json({ items: [hit(1)] }), { t1: [entryOf(1)] });
    search.search('free');
    search.search('freedom');
    await flush();
    expect(search.current()?.query).toBe('freedom');
    search.search('');
    expect(search.current()).toBeUndefined();
    expect(list).toHaveBeenLastCalledWith([]);
    const calls = relist.mock.calls.length;
    // Clearing again changes nothing.
    search.search('?level > 3');
    expect(relist).toHaveBeenCalledTimes(calls);
  });
});
