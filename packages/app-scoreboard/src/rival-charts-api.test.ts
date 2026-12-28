import type { RegistryChartEntry, RegistryLibraryAPI } from '@be-music/registry-schema';
import { clearLampRank } from '@be-music/player-engine/ruleset';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { decodeChartCursor, encodeChartCursor } from './rival-charts.ts';
import { playFixtures, type Player } from './test-support/plays.ts';
import { ORIGIN, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);

afterAll(async () => {
  await dispose();
});

const { signIn, follow, addChart, addPlay } = playFixtures(() => env, fetchApp);

interface Page {
  items: { title: string; mine: object | null; rival: object; at?: number }[];
  nextCursor: string | null;
}

const read = (me: Player | undefined, rival: Player, query: string) =>
  fetchApp(`/api/v0/me/rivals/${rival.handle}/charts?ruleset=lr2&${query}`, {
    headers: me === undefined ? {} : { cookie: me.cookie },
  });

async function page(me: Player, rival: Player, query: string): Promise<Page> {
  const response = await read(me, rival, query);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return (await response.json()) as Page;
}

const titles = async (me: Player, rival: Player, view: string) =>
  (await page(me, rival, `view=${view}`)).items.map(({ title }) => title);

describe('GET /me/rivals/{handle}/charts', () => {
  test('lists where the rival leads, by the gap as a share of the maximum', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    // 20 of 2,000 is a smaller share than 10 of 200.
    const long = await addChart('behind-long', 1000);
    const short = await addChart('behind-short', 100);
    const ahead = await addChart('behind-ahead', 100);
    const tied = await addChart('behind-tied', 100);
    const unplayed = await addChart('behind-unplayed', 100);
    await addPlay(me, long, { ex: 1000 });
    await addPlay(rival, long, { ex: 1020, lamp: 'HARD' });
    await addPlay(me, short, { ex: 100 });
    await addPlay(rival, short, { ex: 110 });
    await addPlay(me, ahead, { ex: 100 });
    await addPlay(rival, ahead, { ex: 99 });
    await addPlay(me, tied, { ex: 100 });
    await addPlay(rival, tied, { ex: 100 });
    await addPlay(rival, unplayed, { ex: 100 });

    const { items, nextCursor } = await page(me, rival, 'view=behind');
    expect(nextCursor).toBeNull();
    expect(items.map(({ title }) => title)).toEqual(['behind-long', 'behind-short']);
    expect(items[0]).toMatchObject({
      chartFingerprint: long,
      noteCount: 1000,
      mine: { exScore: 1000, clearLamp: clearLampRank('FAILED'), missCount: 5 },
      rival: { handle: rival.handle, exScore: 1020, clearLamp: clearLampRank('HARD'), missCount: 5 },
    });
    // Close takes the ones within 1%, led, tied and lost, and not the others.
    expect(await titles(me, rival, 'close')).toEqual(['behind-tied', 'behind-ahead', 'behind-long']);
  });

  test('measures a gap by the judgments of the chart, which its charge notes add to', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    // 100 notes, 60 of them charge notes: 3 points are within 1% of 320, and over 1% of 200.
    const charged = await addChart('charged', 100);
    await addPlay(me, charged, { ex: 200, judgments: 160 });
    await addPlay(rival, charged, { ex: 203, judgments: 160 });
    // 3 of 320 is a smaller share than 2 of 200.
    const plain = await addChart('charged-not', 100);
    await addPlay(me, plain, { ex: 100 });
    await addPlay(rival, plain, { ex: 102 });

    expect(await titles(me, rival, 'close')).toEqual(['charged', 'charged-not']);
    const { items } = await page(me, rival, 'view=behind');
    expect(items.map(({ title }) => title)).toEqual(['charged', 'charged-not']);
    expect(items).toMatchObject([
      { noteCount: 100, judgmentCount: 160 },
      { noteCount: 100, judgmentCount: 100 },
    ]);
  });

  test('takes the judgments of the best score where plays of one chart were given different counts', async () => {
    const [me, rival, best] = [await signIn(), await signIn(), await signIn()];
    await follow(me, rival);
    const mixed = await addChart('mixed', 100);
    await addPlay(me, mixed, { ex: 100, judgments: 100 });
    await addPlay(rival, mixed, { ex: 110, judgments: 160 });
    await addPlay(best, mixed, { ex: 250, judgments: 130 });

    expect((await page(me, rival, 'view=behind')).items).toMatchObject([{ noteCount: 100, judgmentCount: 130 }]);
  });

  test('puts a lost chart before a won one at the same gap', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const won = await addChart('gap-a-won', 100);
    const lost = await addChart('gap-b-lost', 100);
    await addPlay(me, won, { ex: 101 });
    await addPlay(rival, won, { ex: 100 });
    await addPlay(me, lost, { ex: 100 });
    await addPlay(rival, lost, { ex: 101 });
    expect(await titles(me, rival, 'close')).toEqual(['gap-b-lost', 'gap-a-won']);
  });

  test('lists what only the rival cleared, newest lamp first', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const failed = await addChart('clear-failed', 100);
    const unplayed = await addChart('clear-unplayed', 100);
    const both = await addChart('clear-both', 100);
    const neither = await addChart('clear-neither', 100);
    await addPlay(me, failed, { ex: 1 });
    await addPlay(rival, failed, { ex: 1, lamp: 'EASY', at: 10 });
    await addPlay(rival, unplayed, { ex: 1, lamp: 'NORMAL', at: 20 });
    // LIGHT ASSIST EASY is a clear whatever its stored rank's number.
    await addPlay(me, both, { ex: 1, lamp: 'LIGHT_ASSIST_EASY' });
    await addPlay(rival, both, { ex: 1, lamp: 'HARD', at: 30 });
    await addPlay(rival, neither, { ex: 1, at: 40 });
    const { items } = await page(me, rival, 'view=rival-cleared');
    expect(items.map(({ title, at }) => [title, at])).toEqual([
      ['clear-unplayed', 20],
      ['clear-failed', 10],
    ]);
    expect(items[0]!.mine).toBeNull();
  });

  test('lists the rival’s latest plays once a chart, without the plays nobody sees', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const first = await addChart('recent-first', 100);
    const second = await addChart('recent-second', 100);
    const other = await addChart('recent-beatoraja', 100);
    const assisted = await addChart('recent-assisted', 100);
    const hidden = await addChart('recent-hidden', 100);
    await addPlay(rival, first, { ex: 1, at: 10 });
    await addPlay(rival, second, { ex: 1, at: 20 });
    await addPlay(rival, first, { ex: 2, at: 30 });
    await addPlay(rival, second, { ex: 2, at: 90, hidden: true });
    await addPlay(rival, second, { ex: 2, at: 91, unranked: 'tempo' });
    await addPlay(rival, other, { ex: 1, at: 50, ruleset: 'beatoraja' });
    await addPlay(rival, assisted, { ex: 1, at: 60, assisted: true });
    await addPlay(rival, hidden, { ex: 1, at: 70, hidden: true });
    const { items } = await page(me, rival, 'view=recent');
    expect(items.map(({ title, at }) => [title, at])).toEqual([
      ['recent-first', 30],
      ['recent-second', 20],
    ]);
  });

  test('keeps a provisional chart to those who played it', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const theirs = await addChart('provisional-theirs', 100, 'provisional');
    const shared = await addChart('provisional-shared', 100, 'provisional');
    await addPlay(rival, theirs, { ex: 1, lamp: 'HARD' });
    await addPlay(rival, shared, { ex: 1, lamp: 'HARD' });
    await addPlay(me, shared, { ex: 0 });
    expect(await titles(me, rival, 'recent')).toEqual(['provisional-shared']);
    expect(await titles(me, rival, 'rival-cleared')).toEqual(['provisional-shared']);
  });

  test('pages without repeating or skipping a chart, ties included', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    for (const [index, gap] of [3, 3, 1, 7, 3].entries()) {
      const chart = await addChart(`page-${index}`, 300);
      await addPlay(me, chart, { ex: 100 });
      await addPlay(rival, chart, { ex: 100 + gap });
    }
    const listed: string[] = [];
    let cursor: string | null = '';
    for (let reads = 0; cursor !== null && reads < 10; reads += 1) {
      const next: Page = await page(
        me,
        rival,
        `view=behind&limit=2${cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
      );
      listed.push(...next.items.map(({ title }) => title));
      cursor = next.nextCursor;
    }
    expect(listed).toEqual(['page-2', 'page-0', 'page-1', 'page-4', 'page-3']);
  });

  test('refuses a signed-out reader, a player who is no rival, and a broken query', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    expect((await read(undefined, rival, 'view=behind')).status).toBe(401);
    expect((await read(me, rival, 'view=behind')).status).toBe(404);
    await follow(me, rival);
    expect((await read(me, rival, 'view=behind&cursor=nope')).status).toBe(400);
    expect((await read(me, rival, 'view=everything')).status).toBe(400);
    // Not the other way round: following is one way.
    expect((await read(rival, me, 'view=behind')).status).toBe(404);
    // A block ends it, and reads like a rival never added.
    await fetchApp(`/api/v0/me/blocks/${me.handle}`, {
      method: 'PUT',
      headers: { cookie: rival.cookie, origin: ORIGIN },
    });
    expect((await read(me, rival, 'view=behind')).status).toBe(404);
  });

  test('limits reads apart from submissions', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const keys: string[] = [];
    env.LIST_LIMITER = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: false };
      },
    } as RateLimit;
    try {
      const response = await read(me, rival, 'view=behind');
      expect([response.status, response.headers.get('retry-after')]).toEqual([429, '60']);
      expect(keys).toEqual([me.userId]);
    } finally {
      delete env.LIST_LIMITER;
    }
  });
});

describe('chart cursors', () => {
  test('read back what they were made of, and nothing else', () => {
    const cursor = [1 / 3, 0, 'bmfp0:a+/='] as const;
    expect(encodeChartCursor(cursor)).toMatch(/^[\w-]+$/);
    expect(decodeChartCursor(encodeChartCursor(cursor))).toEqual(cursor);
    expect(decodeChartCursor('***')).toBeUndefined();
    expect(decodeChartCursor(btoa('["a",0,"b"]'))).toBeUndefined();
    expect(decodeChartCursor(btoa('[1,2]'))).toBeUndefined();
  });
});

describe('POST /charts/offers', () => {
  const ask = (chartFingerprints: unknown) =>
    fetchApp('/api/v0/charts/offers', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ chartFingerprints }),
    });

  test('passes on what the Registry delivers, to anyone', async () => {
    const offer = { issuer: 'https://registry.test', entry: { releaseId: 'r' } } as unknown as RegistryChartEntry;
    env.REGISTRY = {
      chartEntries: async (fingerprints: string[]) => ({ [fingerprints[0]!]: offer }),
    } as unknown as RegistryLibraryAPI;
    try {
      const response = await ask(['bmfp0:a', 'bmfp0:b']);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ available: true, offers: { 'bmfp0:a': offer } });
    } finally {
      delete env.REGISTRY;
    }
  });

  test('says when the Registry cannot answer, and refuses too many charts', async () => {
    expect(await (await ask(['bmfp0:a'])).json()).toEqual({ available: false, offers: {} });
    expect((await ask(Array.from({ length: 201 }, (_, index) => `bmfp0:${index}`))).status).toBe(400);
    expect((await ask('bmfp0:a')).status).toBe(400);
  });
});
