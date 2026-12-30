import type { CatalogEntry } from '@be-music/registry-schema';
import { describe, expect, test, vi } from 'vite-plus/test';
import { RetryLaterError } from './paged-list.ts';
import {
  fetchChartOffers,
  fetchChartSummaries,
  fetchNearCharts,
  fetchOvertaken,
  fetchRivalCharts,
  fetchRivals,
  NotARivalError,
  rankedRuleset,
} from './scoreboard-lists.ts';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const issuer = 'https://registry.example';
const uuid = (n: number) => `018bcfe5-6800-7000-8000-${String(n).padStart(12, '0')}`;
const fingerprint = (n: number) => `bmfp0:${String(n).padStart(64, '0')}`;
const entry = (n: number): CatalogEntry => ({
  releaseId: uuid(1),
  distributionId: uuid(2),
  trackId: uuid(3),
  publisher: { id: uuid(4), name: 'Publisher', kind: 'artist' },
  title: 'Song',
  artist: 'Artist',
  manifestURL: `${issuer}/v0/releases/${uuid(1)}/manifest`,
  manifestDigest: 'a'.repeat(64),
  charts: [
    {
      chartId: uuid(100 + n),
      format: 'bms',
      title: `Chart ${n}`,
      sourcePath: `song/${n}.bms`,
      sha256: 'a'.repeat(64),
      md5: 'b'.repeat(32),
      chartFingerprint: fingerprint(n),
      mode: '7',
      requiredCapabilities: ['bms'],
    },
  ],
});

describe('rankedRuleset', () => {
  test('is a ruleset the Scoreboard ranks', () => {
    expect(['lr2', 'beatoraja', 'dx', 'plugout'].map(rankedRuleset)).toEqual(['lr2', 'beatoraja', 'dx', undefined]);
  });
});

describe('fetchRivals', () => {
  test("lists the rivals in the player's order", async () => {
    const fetch = vi.fn(async () =>
      json({ rivals: [{ handle: 'b', displayName: 'Bee' }, { displayName: 'nobody' }, { handle: 'a' }] }),
    );
    expect(await fetchRivals({ fetch })).toEqual([
      { handle: 'b', displayName: 'Bee' },
      { handle: 'a', displayName: '' },
    ]);
  });

  test('renews a session that ended and asks again', async () => {
    let renewed = false;
    const fetch = vi.fn(async (url: RequestInfo | URL) => {
      if (url === '/api/v0/me/rivals') return renewed ? json({ rivals: [] }) : json({ error: 'unauthorized' }, 401);
      return json(renewed ? { user: {} } : null, 200, { 'be-music-sign-in': 'available' });
    });
    const renewSession = vi.fn(async () => void (renewed = true));
    expect(await fetchRivals({ fetch, renewSession })).toEqual([]);
    expect(renewSession).toHaveBeenCalledTimes(1);
  });
});

describe('fetchRivalCharts', () => {
  const query = { handle: 'a b', view: 'behind', ruleset: 'lr2', cursor: 'c1' } as const;
  const item = {
    chartFingerprint: fingerprint(1),
    title: 'Song',
    noteCount: 100,
    mine: null,
    rival: { handle: 'a', displayName: 'A', exScore: 150, clearLamp: 4, missCount: 3 },
  };

  test('reads a page, leaving out what says too little', async () => {
    const fetch = vi.fn(async () => json({ items: [item, { ...item, rival: null }], nextCursor: 'c2' }));
    expect(await fetchRivalCharts(query, { fetch })).toEqual({
      items: [
        {
          chartFingerprint: fingerprint(1),
          title: 'Song',
          noteCount: 100,
          judgmentCount: 100,
          mine: null,
          rival: { exScore: 150, clearLamp: 4, displayName: 'A' },
        },
      ],
      nextCursor: 'c2',
    });
    expect(fetch).toHaveBeenCalledWith(
      '/api/v0/me/rivals/a%20b/charts?view=behind&ruleset=lr2&limit=50&cursor=c1',
      expect.anything(),
    );
  });

  test('tells a wait asked for, and a player who is no rival, from other failures', async () => {
    const wait = fetchRivalCharts(query, { fetch: async () => json({}, 429, { 'retry-after': '30' }) });
    await expect(wait).rejects.toMatchObject({ retryAfterMs: 30_000 });
    await expect(wait).rejects.toBeInstanceOf(RetryLaterError);
    await expect(fetchRivalCharts(query, { fetch: async () => json({}, 404) })).rejects.toBeInstanceOf(NotARivalError);
    await expect(fetchRivalCharts(query, { fetch: async () => json({}, 500) })).rejects.toThrow('HTTP 500');
  });
});

describe('fetchOvertaken', () => {
  test('reads who passed the player and when', async () => {
    const item = {
      chartFingerprint: fingerprint(1),
      title: 'Song',
      noteCount: 100,
      judgmentCount: 120,
      mine: { exScore: 140, clearLamp: 4, missCount: 3 },
      rival: { handle: 'a', displayName: 'A', exScore: 150, clearLamp: 4, missCount: 3 },
      at: 5,
    };
    const fetch = vi.fn(async () => json({ items: [item], nextCursor: null }));
    const { items } = await fetchOvertaken({ ruleset: 'lr2', cursor: undefined }, { fetch });
    expect(items).toMatchObject([
      { judgmentCount: 120, mine: { exScore: 140 }, rival: { displayName: 'A', exScore: 150 }, at: 5 },
    ]);
    expect(fetch).toHaveBeenCalledWith('/api/v0/me/overtaken?ruleset=lr2&limit=50', expect.anything());
  });
});

describe('fetchNearCharts', () => {
  test('reads the goal of each chart, and leaves out one it does not know', async () => {
    const item = (n: number, near: unknown) => ({
      chartFingerprint: fingerprint(n),
      title: null,
      noteCount: 100,
      mine: { exScore: 140, clearLamp: 1, missCount: 3 },
      near,
    });
    const items = [
      item(1, { kind: 'clear', gauge: 4 }),
      item(2, { kind: 'rank', rank: 11, points: 8 }),
      item(3, { kind: 'later', points: 8 }),
      item(4, { kind: 'rank', points: 8 }),
    ];
    const fetch = vi.fn(async () => json({ items, nextCursor: 'next' }));
    const page = await fetchNearCharts({ ruleset: 'lr2', cursor: 'c' }, { fetch });
    expect(page.nextCursor).toBe('next');
    expect(page.items.map(({ near }) => near)).toEqual([
      { kind: 'clear', gauge: 4 },
      { kind: 'rank', rank: 11, points: 8 },
    ]);
    expect(fetch).toHaveBeenCalledWith('/api/v0/me/near?ruleset=lr2&limit=50&cursor=c', expect.anything());
  });
});

describe('fetchChartOffers', () => {
  test('checks each entry on its own, two charts of one release included', async () => {
    const offers = {
      [fingerprint(1)]: { issuer, entry: entry(1) },
      [fingerprint(2)]: { issuer, entry: entry(2) },
      // Another chart than the one asked for, and no catalog entry.
      [fingerprint(3)]: { issuer, entry: entry(4) },
      [fingerprint(5)]: { issuer, entry: { title: 'Song' } },
    };
    const asked = [1, 2, 3, 5, 6].map(fingerprint);
    const found = await fetchChartOffers(asked, { fetch: async () => json({ available: true, offers }) });
    expect([...found!.keys()]).toEqual([fingerprint(1), fingerprint(2)]);
  });

  test('asks for 200 at a time, and says when the Registry could not be asked', async () => {
    const fetch = vi.fn(async () => json({ available: true, offers: {} }));
    await fetchChartOffers(
      Array.from({ length: 201 }, (_, n) => fingerprint(n)),
      { fetch },
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    const down = async () => json({ available: false, offers: {} });
    expect(await fetchChartOffers([fingerprint(1)], { fetch: down })).toBeUndefined();
  });
});

describe('fetchChartSummaries', () => {
  test('asks for two hundred charts at a time and keeps what it understands', async () => {
    const asked = Array.from({ length: 201 }, (_, index) => fingerprint(index));
    const fetch = vi.fn(async (_path: unknown, init?: RequestInit) => {
      const { ruleset, chartFingerprints } = JSON.parse(init?.body as string);
      expect(ruleset).toBe('lr2');
      return json({
        charts: chartFingerprints.includes(fingerprint(0))
          ? {
              [fingerprint(0)]: {
                players: 3,
                clearedPlayers: 2,
                fullComboPlayers: 1,
                myRank: 2,
                rivals: [{ handle: 'a', displayName: 'Ann', exScore: 9, clearLamp: 4, missCount: 0 }, { handle: 'b' }],
              },
              [fingerprint(1)]: { players: 1, clearedPlayers: 0, fullComboPlayers: 0 },
              [fingerprint(2)]: { players: 'many' },
            }
          : {},
      });
    });
    const summaries = await fetchChartSummaries({ ruleset: 'lr2', chartFingerprints: asked }, { fetch });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect([...summaries]).toEqual([
      [
        fingerprint(0),
        {
          players: 3,
          clearedPlayers: 2,
          fullComboPlayers: 1,
          myRank: 2,
          rivals: [{ handle: 'a', displayName: 'Ann', exScore: 9, clearLamp: 4 }],
        },
      ],
      [fingerprint(1), { players: 1, clearedPlayers: 0, fullComboPlayers: 0, rivals: [] }],
    ]);
  });
});

describe('an answer of which nothing can be read', () => {
  const fetch = (body: unknown) => async () => json(body);
  const page = { ruleset: 'lr2', cursor: undefined } as const;

  test('is an error, not an empty list', async () => {
    const rows = { items: [{ fingerprint: fingerprint(1) }], nextCursor: null };
    await expect(fetchRivals({ fetch: fetch({ rivals: [{ name: 'a' }] }) })).rejects.toThrow('The rivals');
    await expect(fetchOvertaken(page, { fetch: fetch(rows) })).rejects.toThrow('The charts');
    await expect(fetchNearCharts(page, { fetch: fetch(rows) })).rejects.toThrow('The charts');
    const asked = { ruleset: 'lr2', chartFingerprints: [fingerprint(1)] } as const;
    const charts = { [fingerprint(1)]: { playerCount: 3 } };
    await expect(fetchChartSummaries(asked, { fetch: fetch({ charts }) })).rejects.toThrow('The summaries');
    await expect(fetchChartSummaries(asked, { fetch: fetch({ summaries: charts }) })).rejects.toThrow('The summaries');
    const offers = { [fingerprint(1)]: { origin: issuer, entry: entry(1) } };
    const offered = fetch({ available: true, offers });
    await expect(fetchChartOffers([fingerprint(1)], { fetch: offered })).rejects.toThrow('The offers');
  });

  test('is an empty list when it is empty', async () => {
    expect(await fetchRivals({ fetch: fetch({ rivals: [] }) })).toEqual([]);
    expect(await fetchOvertaken(page, { fetch: fetch({ items: [], nextCursor: null }) })).toEqual({ items: [] });
    const asked = { ruleset: 'lr2', chartFingerprints: [fingerprint(1)] } as const;
    expect(await fetchChartSummaries(asked, { fetch: fetch({ charts: {} }) })).toEqual(new Map());
  });
});
