import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import type { LibraryChart, LibraryFolderOrder, ScoreboardSort } from '@be-music/player-scene-model';
import { RetryLaterError } from './paged-list.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';
import type { ChartSummary, fetchChartSummaries } from './scoreboard-lists.ts';
import { SORT_FRESH_MS, ScoreboardSorts, scoreboardSortKey } from './scoreboard-sorts.ts';

const rival = (exScore: number) => ({ handle: 'r', displayName: 'R', exScore, clearLamp: 3 });
const summary = (partial: Partial<ChartSummary> = {}): ChartSummary => ({
  players: 4,
  clearedPlayers: 1,
  rivals: [],
  ...partial,
});
const chart = (id: string) => ({ id }) as unknown as LibraryChart;

describe('scoreboardSortKey', () => {
  test('puts the charts trailed most on, the best place and the highest clear rate first', () => {
    expect(scoreboardSortKey('RIVAL_DIFF', summary({ rivals: [rival(900)] }), 700)).toBe(-200);
    expect(scoreboardSortKey('RANK', summary({ myRank: 3 }), undefined)).toBe(3);
    expect(scoreboardSortKey('CLEAR_RATE', summary(), undefined)).toBe(-0.25);
  });

  test('has none for a chart it lacks the information of', () => {
    expect(scoreboardSortKey('RIVAL_DIFF', summary(), 700)).toBeUndefined();
    expect(scoreboardSortKey('RIVAL_DIFF', summary({ rivals: [rival(900)] }), undefined)).toBeUndefined();
    expect(scoreboardSortKey('RANK', summary(), 700)).toBeUndefined();
    expect(scoreboardSortKey('CLEAR_RATE', summary({ players: 0 }), 700)).toBeUndefined();
    expect(scoreboardSortKey('CLEAR_RATE', undefined, 700)).toBeUndefined();
  });
});

describe('ScoreboardSorts', () => {
  const orders: (LibraryFolderOrder | undefined)[] = [];
  const say = vi.fn();
  const warn = vi.fn();
  const read = vi.fn<typeof fetchChartSummaries>();
  let now = 0;
  let ruleset = 'lr2';

  beforeEach(() => {
    orders.length = 0;
    say.mockReset();
    warn.mockReset();
    read.mockReset();
    read.mockImplementation(async ({ chartFingerprints }) => {
      return new Map(chartFingerprints.map((name) => [name, summary({ myRank: Number(name.slice(1)) })]));
    });
    now = 0;
    ruleset = 'lr2';
  });

  const service = (player: string | undefined = 'me') => {
    const sorts = new ScoreboardSorts({
      caches: new ScoreboardCaches(),
      ruleset: () => ruleset,
      ownEXScore: () => 100,
      order: (order) => orders.push(order),
      say,
      warn,
      now: () => now,
      pause: () => Promise.resolve(),
      fingerprintOf: ({ id }) => (id === 'lost' ? undefined : `f${id}`),
      read,
    });
    sorts.setPlayer(player);
    orders.length = 0;
    return sorts;
  };
  const request = (ids: readonly string[], sort: ScoreboardSort = 'RANK', folder = 'pack') => ({
    sort,
    folder,
    charts: ids.map(chart),
  });
  const settle = () => vi.waitFor(() => expect(orders).toHaveLength(1));

  test('offers the clear rate to anyone, the rest signed in, and none under a ruleset that is not ranked', () => {
    expect(service().available()).toEqual(['RIVAL_DIFF', 'RANK', 'CLEAR_RATE']);
    const signedOut = new ScoreboardSorts({
      caches: new ScoreboardCaches(),
      ruleset: () => ruleset,
      ownEXScore: () => 0,
      order: () => {},
      say,
      warn,
    });
    expect(signedOut.available()).toEqual([]);
    signedOut.setPlayer(undefined);
    expect(signedOut.available()).toEqual(['CLEAR_RATE']);
    ruleset = 'plugout';
    expect(signedOut.available()).toEqual([]);
  });

  test('reads the folder 200 charts at a time, two requests at once, and gives its order once', async () => {
    const ids = Array.from({ length: 450 }, (_, index) => String(index + 1));
    let running = 0;
    let most = 0;
    read.mockImplementation(async ({ chartFingerprints }) => {
      running += 1;
      most = Math.max(most, running);
      await Promise.resolve();
      running -= 1;
      return new Map(chartFingerprints.map((name) => [name, summary({ myRank: 1 })]));
    });
    service().wanted(request([...ids, 'lost']));
    await settle();
    expect(read.mock.calls.map(([query]) => query.chartFingerprints.length)).toEqual([200, 200, 50]);
    expect(most).toBe(2);
    expect(orders[0]).toMatchObject({ sort: 'RANK', folder: 'pack' });
    expect(orders[0]!.keys.size).toBe(450);
    expect(orders[0]!.keys.has('lost')).toBe(false);
  });

  test('keeps what it read for the folder’s other sorts, until it is old, a play was sent or a chart was added', async () => {
    const sorts = service();
    sorts.wanted(request(['1', '2']));
    await settle();
    sorts.wanted(request(['1', '2'], 'CLEAR_RATE'));
    expect(orders).toHaveLength(2);
    expect(read).toHaveBeenCalledTimes(1);
    sorts.wanted(request(['1', '2', '3']));
    await vi.waitFor(() => expect(orders).toHaveLength(3));
    expect(read).toHaveBeenCalledTimes(2);
    now = SORT_FRESH_MS;
    sorts.wanted(request(['1', '2', '3']));
    await vi.waitFor(() => expect(orders).toHaveLength(4));
    expect(read).toHaveBeenCalledTimes(3);
    sorts.submitted();
    expect(orders).toHaveLength(4);
    sorts.wanted(request(['1', '2', '3']));
    await vi.waitFor(() => expect(orders).toHaveLength(5));
    expect(read).toHaveBeenCalledTimes(4);
  });

  test('gives the order it was reading as a play was sent, and reads the folder again next time', async () => {
    const sorts = service();
    sorts.wanted(request(['1']));
    sorts.submitted();
    await settle();
    sorts.wanted(request(['1'], 'CLEAR_RATE'));
    await vi.waitFor(() => expect(orders).toHaveLength(2));
    expect(read).toHaveBeenCalledTimes(2);
  });

  test('drops an answer for a folder the player has left for another', async () => {
    const sorts = service();
    sorts.wanted(request(['1'], 'RANK', 'first'));
    sorts.wanted(request(['2'], 'RANK', 'second'));
    await settle();
    await Promise.resolve();
    expect(orders.map((order) => order?.folder)).toEqual(['second']);
  });

  test('leaves the order alone when it cannot read, and waits as long as it is told to', async () => {
    read.mockRejectedValueOnce(new RetryLaterError(90_000));
    const sorts = service();
    sorts.wanted(request(['1']));
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(orders).toEqual([]);
    now = 89_000;
    sorts.wanted(request(['1']));
    expect(read).toHaveBeenCalledTimes(1);
    now = 90_000;
    sorts.wanted(request(['1']));
    await settle();
  });

  test('forgets the order with the player and the ruleset it was for', async () => {
    const sorts = service();
    sorts.wanted(request(['1']));
    await settle();
    sorts.rulesetChanged();
    expect(orders.at(-1)).toBeUndefined();
    sorts.setPlayer('me');
    expect(orders).toHaveLength(2);
    sorts.setPlayer(undefined);
    expect(orders).toHaveLength(3);
    sorts.wanted(request(['1']));
    expect(read).toHaveBeenCalledTimes(1);
  });
});
