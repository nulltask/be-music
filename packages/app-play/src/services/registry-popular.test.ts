import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { LIST_RETRY_MS } from './paged-list.ts';
import { POPULAR_BATCH, POPULAR_MORE_ID, PopularCharts } from './registry-popular.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';
import type { ChartSummary } from './scoreboard-lists.ts';

const chart = (id: string) => ({ id }) as LibraryChart;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function harness(players: Record<string, number>) {
  let now = 1_000_000;
  const state = { ruleset: 'lr2', fails: false, players };
  const caches = new ScoreboardCaches();
  const relist = vi.fn();
  const read = vi.fn(async ({ chartFingerprints }: { chartFingerprints: readonly string[] }) => {
    if (state.fails) throw new Error('HTTP 500');
    return new Map(
      chartFingerprints
        .filter((id) => state.players[id] !== undefined)
        .map((id): [string, ChartSummary] => [id, { players: state.players[id]!, clearedPlayers: 0, rivals: [] }]),
    );
  });
  const popular = new PopularCharts({
    caches,
    ruleset: () => state.ruleset,
    relist,
    warn: vi.fn(),
    now: () => now,
    fingerprintOf: ({ id }) => (id === 'broken' ? undefined : id),
    read,
  });
  return { popular, caches, state, relist, read, wait: (ms: number) => (now += ms) };
}

describe('PopularCharts', () => {
  const charts = ['a', 'b', 'c', 'broken', 'd'].map(chart);

  test('lists the charts with a record by their players, once every release is listed', async () => {
    const { popular, caches, read } = harness({ a: 1, c: 7, d: 1 });
    expect(popular.folder(charts, {})).toBeUndefined();
    caches.setPlayer(undefined);
    // The releases are read first: the folder asks for them, not for records.
    expect(popular.folder(charts, { moreId: 'newest', readWhole: true })).toMatchObject({ moreId: 'newest' });
    expect(popular.folder(charts, {})).toMatchObject({ charts: [], moreId: POPULAR_MORE_ID, readWhole: true });
    expect(popular.more('newest')).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(popular.more(POPULAR_MORE_ID)).toBe(true);
    expect(popular.folder(charts, {})?.loading).toBeDefined();
    await flush();
    const folder = popular.folder(charts, {});
    expect(folder?.charts.map(({ id }) => id)).toEqual(['c', 'a', 'd']);
    expect(folder?.chartNotes?.get('c')).toBe('7 players');
    expect(folder?.chartNotes?.get('a')).toBe('1 player');
    expect(folder?.moreId).toBeUndefined();
  });

  test('asks a part at a time', async () => {
    const many = Array.from({ length: POPULAR_BATCH + 1 }, (_, n) => chart(`c${n}`));
    const { popular, caches, read } = harness({});
    caches.setPlayer('ann');
    popular.folder(many, {});
    popular.more(POPULAR_MORE_ID);
    popular.more(POPULAR_MORE_ID);
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    expect(popular.folder(many, {})?.moreId).toBe(POPULAR_MORE_ID);
    popular.more(POPULAR_MORE_ID);
    await flush();
    expect(read.mock.calls.map(([{ chartFingerprints }]) => chartFingerprints.length)).toEqual([POPULAR_BATCH, 1]);
    expect(popular.folder(many, {})).toMatchObject({ charts: [], emptyLabel: 'No matching charts' });
  });

  test('says when it could not be read, and asks again after a wait', async () => {
    const { popular, caches, state, read, wait } = harness({ a: 2 });
    caches.setPlayer('ann');
    popular.folder(charts, {});
    state.fails = true;
    popular.more(POPULAR_MORE_ID);
    await flush();
    expect(popular.folder(charts, {})).toMatchObject({ charts: [], emptyLabel: 'The Scoreboard could not be read' });
    state.fails = false;
    popular.more(POPULAR_MORE_ID);
    expect(read).toHaveBeenCalledTimes(1);
    wait(LIST_RETRY_MS);
    popular.more(POPULAR_MORE_ID);
    await flush();
    expect(popular.folder(charts, {})?.charts.map(({ id }) => id)).toEqual(['a']);
  });

  test('keeps the counts after a play until they are asked for again, and none of another player or ruleset', async () => {
    const { popular, caches, state } = harness({ a: 2 });
    caches.setPlayer('ann');
    popular.folder(charts, {});
    popular.more(POPULAR_MORE_ID);
    await flush();
    state.players = { a: 2, b: 3 };
    caches.submitted();
    expect(popular.folder(charts, {})).toMatchObject({ charts: [{ id: 'a' }], moreId: POPULAR_MORE_ID });
    popular.more(POPULAR_MORE_ID);
    await flush();
    expect(popular.folder(charts, {})?.charts.map(({ id }) => id)).toEqual(['b', 'a']);
    caches.setPlayer('ben');
    expect(popular.folder(charts, {})?.charts).toEqual([]);
    state.ruleset = 'unranked';
    expect(popular.folder(charts, {})).toBeUndefined();
  });
});
