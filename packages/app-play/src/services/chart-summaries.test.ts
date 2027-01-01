import type { RankedRulesetId } from '@be-music/registry-schema';
import { createEmptyJSON } from '@be-music/chart-source';
import { clearLampRank } from '@be-music/player-engine/ruleset';
import type { LibraryChart } from '@be-music/player-scene-model';
import { describe, expect, test, vi } from 'vite-plus/test';
import { ChartSummaries, SUMMARIES_FRESH_MS, SUMMARY_REST_MS, type FolderOpponent } from './chart-summaries.ts';
import { LIST_RETRY_MS, RetryLaterError } from './paged-list.ts';
import { ScoreboardCaches } from './scoreboard-caches.ts';
import type { ChartSummary } from './scoreboard-lists.ts';

const chart = (id: string): LibraryChart => ({ id, title: id, chart: createEmptyJSON('bms') }) as LibraryChart;
const HARD = clearLampRank('HARD');
const summary = (players: number, rest: Partial<ChartSummary> = {}): ChartSummary => ({
  players,
  clearedPlayers: 1,
  rivals: [],
  ...rest,
});
type Query = { ruleset: RankedRulesetId; chartFingerprints: readonly string[] };

function setUp(answers: Record<string, ChartSummary> = {}) {
  let now = 1_000_000;
  let screenNow = 100;
  let ruleset = 'lr2';
  let opponent: FolderOpponent | undefined;
  const waits: { ms: number; go: () => void }[] = [];
  const redraw = vi.fn();
  const warn = vi.fn();
  const read = vi.fn(
    async ({ chartFingerprints }: Query) =>
      new Map(chartFingerprints.flatMap((id) => (answers[id] === undefined ? [] : [[id, answers[id]] as const]))),
  );
  const fingerprintOf = vi.fn((row: LibraryChart): string | undefined => row.id);
  const summaries = new ChartSummaries({
    caches: new ScoreboardCaches(),
    ruleset: () => ruleset,
    opponentIn: () => opponent,
    redraw,
    warn,
    read,
    fingerprintOf,
    now: () => now,
    screenNow: () => screenNow,
    wait: (ms) => new Promise((resolve) => waits.push({ ms, go: resolve })),
  });
  /** Lets every wait end, as the cursor rests, and what follows run. */
  const rest = async () => {
    do {
      for (const { go } of waits.splice(0)) go();
      await new Promise((resolve) => setTimeout(resolve));
    } while (waits.length > 0);
  };
  return {
    summaries,
    read,
    redraw,
    warn,
    rest,
    waits,
    fingerprintOf,
    asked: () => read.mock.calls.map(([query]) => query.chartFingerprints),
    pass: (ms: number) => (now += ms),
    setScreenNow: (ms: number) => (screenNow = ms),
    setRuleset: (next: string) => (ruleset = next),
    setOpponent: (next: FolderOpponent | undefined) => (opponent = next),
  };
}

describe('ChartSummaries.ranking', () => {
  test('is offline signed out, under an unranked ruleset too', async () => {
    const { summaries, rest, setRuleset } = setUp({ a: summary(12) });
    const a = chart('a');
    summaries.around([a], []);
    await rest();
    expect(summaries.ranking(a)).toEqual({ state: 'offline' });
    expect(summaries.ranking(undefined)).toEqual({ state: 'offline' });
    summaries.setPlayer('me');
    setRuleset('plugout');
    expect(summaries.ranking(a)).toEqual({ state: 'offline' });
  });

  test('goes from waiting through loading to loaded, each dated on the screens’ clock', async () => {
    const { summaries, read, rest, setScreenNow } = setUp();
    const [a, b] = [chart('a'), chart('b')];
    summaries.setPlayer('me');
    let answer!: (found: Map<string, ChartSummary>) => void;
    read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    summaries.around([a, b], []);
    expect(summaries.ranking(a)).toEqual({ state: 'waiting', sinceMs: 100 });
    setScreenNow(200);
    expect(summaries.ranking(a)).toEqual({ state: 'waiting', sinceMs: 100 });
    // Another bar waits anew.
    expect(summaries.ranking(b)).toEqual({ state: 'waiting', sinceMs: 200 });
    await rest();
    setScreenNow(300);
    expect(summaries.ranking(a)).toEqual({ state: 'loading', sinceMs: 300 });
    answer(
      new Map([
        [
          'a',
          summary(12, {
            clearedPlayers: 8,
            fullComboPlayers: 2,
            myRank: 3,
            rivals: [{ handle: 'ann', displayName: 'Ann', exScore: 900, clearLamp: HARD }],
          }),
        ],
      ]),
    );
    await rest();
    setScreenNow(400);
    expect(summaries.ranking(a)).toEqual({
      state: 'loaded',
      sinceMs: 400,
      players: 12,
      clearedPlayers: 8,
      fullComboPlayers: 2,
      myRank: 3,
      rival: { name: 'Ann', exScore: 900, lamp: 'HARD' },
    });
    // From one read chart to another, one without a record on the Scoreboard included, the state goes on.
    setScreenNow(500);
    expect(summaries.ranking(b)).toEqual({
      state: 'loaded',
      sinceMs: 400,
      players: 0,
      clearedPlayers: 0,
      fullComboPlayers: 0,
    });
  });

  test('has none for a folder, a course and a chart without a fingerprint', async () => {
    const { summaries, rest, fingerprintOf } = setUp();
    const a = chart('a');
    summaries.setPlayer('me');
    expect(summaries.ranking(undefined).state).toBe('none');
    fingerprintOf.mockReturnValueOnce(undefined);
    summaries.around([a], []);
    await rest();
    expect(summaries.ranking(a).state).toBe('none');
  });

  test('has failed until it is read again, and shows an old summary while that is read', async () => {
    const { summaries, read, rest, pass } = setUp({ a: summary(12) });
    const a = chart('a');
    summaries.setPlayer('me');
    read.mockRejectedValueOnce(new Error('down'));
    summaries.around([a], []);
    await rest();
    expect(summaries.ranking(a).state).toBe('failed');
    pass(LIST_RETRY_MS);
    summaries.around([a], []);
    await rest();
    expect(summaries.ranking(a)).toMatchObject({ state: 'loaded', players: 12 });
    read.mockImplementationOnce(() => new Promise(() => undefined));
    summaries.submitted();
    await rest();
    expect(summaries.ranking(a)).toMatchObject({ state: 'loaded', players: 12 });
  });
});

describe('ChartSummaries', () => {
  test('asks once the cursor rests, for the charts around where it stopped alone', async () => {
    const { summaries, read, asked, rest, waits, redraw } = setUp({ b: summary(12, { myRank: 3 }) });
    const [a, b, c] = ['a', 'b', 'c'].map(chart) as [LibraryChart, LibraryChart, LibraryChart];
    summaries.around([a], []);
    summaries.around([b, c], []);
    expect(waits.map(({ ms }) => ms)).toEqual([SUMMARY_REST_MS, SUMMARY_REST_MS]);
    expect(read).not.toHaveBeenCalled();
    expect(summaries.lookup(b)).toBeUndefined();
    await rest();
    expect(asked()).toEqual([['b', 'c']]);
    expect(summaries.lookup(b)).toEqual({ players: 12, clearedPlayers: 1, myRank: 3 });
    expect(summaries.lookup(c)).toBeUndefined();
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  test('asks for a screen that shows nothing signed out once somebody signs in', async () => {
    const { summaries, asked, rest } = setUp({ a: summary(12) });
    summaries.around([chart('a')], [], true);
    await rest();
    expect(asked()).toEqual([]);
    summaries.setPlayer('me');
    await rest();
    expect(asked()).toEqual([['a']]);
  });

  test('keeps an answer for a few minutes, a chart without records too', async () => {
    const { summaries, asked, rest, pass } = setUp({ a: summary(1) });
    const charts = [chart('a'), chart('b')];
    summaries.around(charts, []);
    await rest();
    summaries.around(charts, []);
    await rest();
    expect(asked()).toHaveLength(1);
    pass(SUMMARIES_FRESH_MS);
    summaries.around(charts, []);
    await rest();
    expect(asked()).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
  });

  test('does not ask twice for what is on its way', async () => {
    const { summaries, read, rest } = setUp();
    let answer!: (found: Map<string, ChartSummary>) => void;
    read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const [a, b] = [chart('a'), chart('b')];
    summaries.around([a], []);
    await rest();
    summaries.around([b, a], []);
    await rest();
    expect(read.mock.calls.map(([query]) => query.chartFingerprints)).toEqual([['a'], ['b']]);
    answer(new Map([['a', summary(2)]]));
    await rest();
    expect(summaries.lookup(a)?.players).toBe(2);
  });

  test('compares with the best rival, and in a rival’s folder with that rival', async () => {
    const { summaries, rest, setOpponent } = setUp({
      a: summary(3, {
        rivals: [
          { handle: 'ann', displayName: 'Ann', exScore: 900, clearLamp: HARD },
          { handle: 'bo', displayName: 'Bo', exScore: 800, clearLamp: HARD },
        ],
      }),
      b: summary(3, { rivals: [{ handle: 'ann', displayName: ' ', exScore: 1, clearLamp: HARD }] }),
    });
    const [a, b] = [chart('a'), chart('b')];
    summaries.around([a, b], []);
    await rest();
    expect(summaries.lookup(a)?.rival).toEqual({ name: 'Ann', exScore: 900, lamp: 'HARD' });
    expect(summaries.lookup(b)?.rival?.name).toBe('@ann');
    setOpponent({
      rival: { handle: 'cy', displayName: 'Cy' },
      bestOn: (id) => (id === 'a' ? { exScore: 5, clearLamp: HARD } : undefined),
    });
    summaries.around([a, b], []);
    expect(summaries.lookup(a)?.rival).toEqual({ name: 'Cy', exScore: 5, lamp: 'HARD' });
    expect(summaries.lookup(b)?.rival?.name).toBe('@ann');
  });

  test('shows and asks nothing under a ruleset the Scoreboard does not rank, and asks again under another', async () => {
    const { summaries, asked, rest, setRuleset, read } = setUp({ a: summary(1) });
    const a = chart('a');
    summaries.around([a], []);
    await rest();
    setRuleset('plugout');
    summaries.rulesetChanged();
    await rest();
    expect(summaries.lookup(a)).toBeUndefined();
    expect(asked()).toHaveLength(1);
    setRuleset('beatoraja');
    summaries.rulesetChanged();
    expect(summaries.lookup(a)).toBeUndefined();
    await rest();
    expect(read.mock.calls[1]![0].ruleset).toBe('beatoraja');
    expect(summaries.lookup(a)?.players).toBe(1);
  });

  test('forgets a player’s summaries when another signs in or they sign out, an answer on its way included', async () => {
    const { summaries, read, rest, asked } = setUp({ a: summary(1) });
    const a = chart('a');
    summaries.setPlayer('me');
    summaries.around([a], []);
    await rest();
    expect(summaries.lookup(a)).toBeDefined();
    let answer!: (found: Map<string, ChartSummary>) => void;
    summaries.submitted();
    read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await rest();
    summaries.setPlayer(undefined);
    expect(summaries.lookup(a)).toBeUndefined();
    answer(new Map([['a', summary(99)]]));
    await rest();
    expect(summaries.lookup(a)?.players).toBe(1);
    expect(asked()).toHaveLength(3);
  });

  test('asks again after a play is sent, showing what was known until the answer', async () => {
    const { summaries, asked, rest } = setUp({ a: summary(1) });
    const a = chart('a');
    summaries.around([a], []);
    await rest();
    summaries.submitted();
    expect(summaries.lookup(a)?.players).toBe(1);
    await rest();
    expect(asked()).toHaveLength(2);
  });

  test('leaves the Scoreboard alone for as long as it asks, and a while after a failure', async () => {
    const { summaries, read, rest, pass, warn } = setUp({ a: summary(1) });
    const a = chart('a');
    read.mockRejectedValueOnce(new RetryLaterError(60_000)).mockRejectedValueOnce(new Error('HTTP 500'));
    const move = async () => {
      summaries.around([a], []);
      await rest();
    };
    await move();
    pass(59_999);
    await move();
    expect(read).toHaveBeenCalledTimes(1);
    pass(1);
    await move();
    expect(read).toHaveBeenCalledTimes(2);
    await move();
    expect(read).toHaveBeenCalledTimes(2);
    pass(LIST_RETRY_MS);
    await move();
    expect(summaries.lookup(a)?.players).toBe(1);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  test('works out fingerprints in slices, and stops when the cursor moves on', async () => {
    const { summaries, fingerprintOf, rest, pass, asked } = setUp();
    fingerprintOf.mockImplementation((row) => {
      pass(10);
      return row.id;
    });
    const charts = ['a', 'b', 'c'].map(chart);
    summaries.around(charts, []);
    await rest();
    expect(asked()).toEqual([['a', 'b', 'c']]);
    fingerprintOf.mockClear();
    const next = ['d', 'e', 'f'].map(chart);
    fingerprintOf.mockImplementationOnce((row) => {
      pass(10);
      summaries.around([next[2]!], []);
      return row.id;
    });
    summaries.around(next, []);
    await rest();
    expect(fingerprintOf.mock.calls.map(([row]) => row.id)).toEqual(['d', 'f']);
    expect(asked()).toEqual([['a', 'b', 'c'], ['f']]);
  });
});
