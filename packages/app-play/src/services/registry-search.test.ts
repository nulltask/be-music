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
    entry: { releaseId: `r${n}-${distribution}`, distributionId: distribution },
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
      { t1: [entryOf(1), entryOf(1, 'other')], t2: [entryOf(2)] },
    );
    search.search('freedom');
    expect(search.current()).toEqual({ query: 'freedom', state: 'searching', charts: [] });
    await flush();
    expect(fetch.mock.calls[0]![0]).toBe(`${ORIGIN}/v0/tracks?q=freedom&limit=${REGISTRY_SEARCH_LIMIT}`);
    expect(list).toHaveBeenLastCalledWith([entryOf(2), entryOf(1)]);
    expect(search.current()).toMatchObject({ query: 'freedom', state: 'done' });
    expect(search.current()!.charts.map((chart) => chart.id)).toEqual(['r2-d2', 'r1-d1']);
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
    expect(partly.search.current()!.charts.map((chart) => chart.id)).toEqual(['r2-d2']);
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
