import type { BestRecord } from '@be-music/player-engine/records';
import type { LibraryChart, LibraryFolder } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { playerText } from '../player-copy.ts';
import { LIST_RETRY_MS, RetryLaterError } from './paged-list.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';
import type { ChartSummary } from './scoreboard-lists.ts';
import {
  UNACHIEVED_BATCH,
  UNACHIEVED_FRESH_MS,
  UNACHIEVED_UNMOVED_READS,
  UnachievedCharts,
  unachievedStands,
  unachievedView,
} from './unachieved-charts.ts';

const summary = (players: number, clearedPlayers: number, fullComboPlayers?: number): ChartSummary => ({
  players,
  clearedPlayers,
  ...(fullComboPlayers === undefined ? {} : { fullComboPlayers }),
  rivals: [],
});

describe('unachievedView', () => {
  test('puts a chart in one folder at most, by the first thing nobody did', () => {
    expect(unachievedView(undefined)).toBe('no-record');
    expect(unachievedView(summary(3, 0, 0))).toBe('no-clear');
    expect(unachievedView(summary(3, 2, 0))).toBe('no-full-combo');
    expect(unachievedView(summary(3, 2, 1))).toBeUndefined();
    // Not told: nothing is claimed.
    expect(unachievedView(summary(3, 2))).toBeUndefined();
  });
});

describe('unachievedStands', () => {
  test("ends with the player's own record on this device", () => {
    const cleared: BestRecord = { lamp: 'EASY' };
    expect(unachievedStands('no-clear', undefined)).toBe(true);
    expect(unachievedStands('no-clear', { lamp: 'FAILED' })).toBe(true);
    expect(unachievedStands('no-clear', cleared)).toBe(false);
    expect(unachievedStands('no-full-combo', cleared)).toBe(true);
    expect(unachievedStands('no-full-combo', { lamp: 'FULL_COMBO' })).toBe(false);
    // The Scoreboard has no record, whatever this device has.
    expect(unachievedStands('no-record', cleared)).toBe(true);
  });
});

describe('UnachievedCharts', () => {
  interface Read {
    charts: readonly string[];
    resolve: (charts: Record<string, ChartSummary>) => void;
    reject: (error: Error) => void;
  }
  const chart = (id: string) => ({ id, title: id, totalNotes: 100 }) as LibraryChart;
  const [CLEAR, FULL_COMBO, RECORD] = [0, 1, 2];

  function harness(ids: readonly string[] = ['a', 'b', 'c', 'd']) {
    let now = 1_000_000;
    const state = { ruleset: 'lr2', library: ids.map(chart), records: {} as Record<string, BestRecord> };
    const reads: Read[] = [];
    const relist = vi.fn();
    const lists = new UnachievedCharts({
      caches: new ScoreboardCaches(),
      ruleset: () => state.ruleset,
      bestRecord: ({ id }) => state.records[id],
      relist,
      warn: vi.fn(),
      now: () => now,
      pause: async () => undefined,
      // The fake library's fingerprints are its ids; a copy of a chart has the same one.
      fingerprintOf: ({ id }) => (id === 'broken' ? undefined : id.replace('copy-of-', '')),
      read: ({ chartFingerprints }) =>
        new Promise((resolve, reject) =>
          reads.push({
            charts: chartFingerprints,
            resolve: (charts) => resolve(new Map(Object.entries(charts))),
            reject,
          }),
        ),
    });
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const view = (index: number): LibraryFolder => lists.folder(state.library)!.folders![index]!;
    lists.setPlayer(undefined);
    return {
      lists,
      state,
      reads,
      relist,
      flush,
      view,
      ids: (index: number) => view(index).charts.map(({ id }) => id),
      open: async (index: number) => {
        lists.focused({ kind: 'folder', folder: view(index) });
        const { moreId } = view(index);
        if (moreId !== undefined) lists.more(moreId);
        await flush();
      },
      wait: (ms: number) => (now += ms),
    };
  }

  test('is listed signed out too, once the Scoreboard answered, under a ruleset it ranks', () => {
    const h = harness();
    const copy = playerText().selectCategories;
    const folder = h.lists.folder(h.state.library)!;
    expect(folder.label).toBe(copy.notYetAchieved);
    expect(folder.folders!.map(({ label }) => label)).toEqual([
      copy.nobodyCleared,
      copy.nobodyFullCombo,
      copy.nobodyPlayed,
    ]);
    expect(h.reads).toHaveLength(0);
    expect(h.lists.folder([])).toBeUndefined();
    h.state.ruleset = 'plugout';
    expect(h.lists.folder(h.state.library)).toBeUndefined();
    const unreached = new UnachievedCharts({
      caches: new ScoreboardCaches(),
      ruleset: () => 'lr2',
      bestRecord: () => undefined,
      relist: vi.fn(),
      warn: vi.fn(),
    });
    expect(unreached.folder(h.state.library)).toBeUndefined();
  });

  test('sorts the library into three folders with one request, a chart held twice once', async () => {
    const h = harness(['a', 'b', 'broken', 'c', 'copy-of-a', 'd']);
    await h.open(CLEAR);
    expect(h.reads.map(({ charts }) => charts)).toEqual([['a', 'b', 'c', 'd']]);
    expect(h.view(RECORD).loading).toBeDefined();
    h.reads[0]!.resolve({ a: summary(2, 0, 0), b: summary(2, 1, 0), c: summary(2, 1, 1) });
    await h.flush();
    expect([h.ids(CLEAR), h.ids(FULL_COMBO), h.ids(RECORD)]).toEqual([['a'], ['b'], ['d']]);
    // Everything was asked about: no other folder reads again.
    for (const index of [CLEAR, FULL_COMBO, RECORD]) expect(h.view(index)).not.toHaveProperty('moreId');
    h.state.records.a = { lamp: 'EASY' };
    expect(h.ids(CLEAR)).toEqual([]);
    expect(h.view(CLEAR).emptyLabel).toBe(playerText().selectCategories.nothingListed);
  });

  test('reads a large library on two batches at a time, adding to the end in its order', async () => {
    const library = Array.from({ length: UNACHIEVED_BATCH * 3 }, (_, index) => `c${index}`);
    const h = harness(library);
    await h.open(RECORD);
    expect(h.reads.map(({ charts }) => charts.length)).toEqual([UNACHIEVED_BATCH, UNACHIEVED_BATCH]);
    h.reads[1]!.resolve({});
    await h.flush();
    expect(h.ids(RECORD)).toEqual([]);
    h.reads[0]!.resolve({});
    await h.flush();
    expect(h.ids(RECORD)).toEqual(library.slice(0, UNACHIEVED_BATCH * 2));
    expect(h.view(CLEAR).emptyLabel).toBe(playerText().selectCategories.nothingListedSoFar(UNACHIEVED_BATCH * 2));
    h.lists.more(h.view(RECORD).moreId!);
    await h.flush();
    expect(h.reads[2]!.charts).toEqual(library.slice(UNACHIEVED_BATCH * 2));
  });

  test('stops reading on while the cursor stays where it is', async () => {
    const h = harness(Array.from({ length: UNACHIEVED_BATCH * 2 * (UNACHIEVED_UNMOVED_READS + 2) }, (_, i) => `c${i}`));
    await h.open(CLEAR);
    for (let round = 0; round < UNACHIEVED_UNMOVED_READS + 2; round += 1) {
      for (const read of h.reads) read.resolve({});
      await h.flush();
      h.lists.more(h.view(CLEAR).moreId!);
      await h.flush();
    }
    expect(h.reads).toHaveLength(UNACHIEVED_UNMOVED_READS * 2);
    await h.open(FULL_COMBO);
    expect(h.reads.length).toBeGreaterThan(UNACHIEVED_UNMOVED_READS * 2);
  });

  test('asks about the same charts again after a failure, once its wait is over', async () => {
    const h = harness();
    await h.open(CLEAR);
    h.reads[0]!.reject(new RetryLaterError(LIST_RETRY_MS * 2));
    await h.flush();
    expect(h.view(CLEAR).emptyLabel).toBe(playerText().selectCategories.scoreboardUnread);
    h.wait(LIST_RETRY_MS);
    await h.open(CLEAR);
    expect(h.reads).toHaveLength(1);
    h.wait(LIST_RETRY_MS);
    await h.open(CLEAR);
    expect(h.reads[1]!.charts).toEqual(['a', 'b', 'c', 'd']);
    h.reads[1]!.resolve({});
    await h.flush();
    expect(h.ids(RECORD)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('asks about charts added to the library since, and forgets those gone', async () => {
    const h = harness(['a', 'b']);
    await h.open(RECORD);
    h.reads[0]!.resolve({});
    await h.flush();
    h.state.library = ['new', 'b'].map(chart);
    expect(h.ids(RECORD)).toEqual(['b']);
    await h.open(RECORD);
    expect(h.reads[1]!.charts).toEqual(['new']);
    h.reads[1]!.resolve({});
    await h.flush();
    // What was listed stays where it was.
    expect(h.ids(RECORD)).toEqual(['b', 'new']);
  });

  test('asks again after a while, after a play was sent, and for another player, never while a list is open', async () => {
    const h = harness();
    const read = async () => {
      await h.open(RECORD);
      h.reads.at(-1)!.resolve({});
      await h.flush();
    };
    await read();
    h.lists.submitted();
    h.lists.focused({ kind: 'chart', chart: h.state.library[0]! });
    expect(h.ids(RECORD)).toHaveLength(4);
    await read();
    expect(h.reads).toHaveLength(2);
    h.wait(UNACHIEVED_FRESH_MS);
    await read();
    expect(h.reads).toHaveLength(3);
    h.lists.setPlayer(undefined);
    expect(h.ids(RECORD)).toHaveLength(4);
    h.lists.setPlayer('me');
    expect(h.ids(RECORD)).toEqual([]);
  });

  test('drops an answer on its way for the player who signed out', async () => {
    const h = harness();
    h.lists.setPlayer('me');
    await h.open(RECORD);
    h.lists.setPlayer(undefined);
    h.reads[0]!.resolve({});
    await h.flush();
    expect(h.ids(RECORD)).toEqual([]);
    expect(h.view(RECORD).loading).toBeUndefined();
  });

  test('leaves other folders’ parts to their readers', () => {
    expect(harness().lists.more('registry-newest')).toBe(false);
  });
});
