import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { OVERTAKEN_DAYS } from './overtaken.ts';
import { playFixtures, type Player } from './test-support/plays.ts';
import { ORIGIN, startTestBindings } from './test-support/support.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20);
/** `days` before the request. */
const ago = (days: number): number => NOW - days * DAY;

let env: Env;
let dispose: () => Promise<void>;
let now = NOW;
const app = createApp({ chartsetLookup: async () => undefined, now: () => now });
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
  items: { title: string; mine: object; rival: { handle: string; exScore: number }; at: number }[];
  nextCursor: string | null;
}

const read = (me: Player | undefined, query = '') =>
  fetchApp(`/api/v0/me/overtaken?ruleset=lr2${query}`, { headers: me === undefined ? {} : { cookie: me.cookie } });

async function page(me: Player, query = ''): Promise<Page> {
  const response = await read(me, query);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return (await response.json()) as Page;
}

const titles = async (me: Player) => (await page(me)).items.map(({ title }) => title);

describe('GET /me/overtaken', () => {
  test('lists where a rival passed the player, not where they led all along, until the player leads again', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const passed = await addChart('passed', 100);
    const always = await addChart('always-behind', 100);
    const tied = await addChart('tied', 100);
    await addPlay(me, passed, { ex: 100, at: ago(10) });
    await addPlay(rival, passed, { ex: 90, at: ago(12) });
    await addPlay(rival, passed, { ex: 110, at: ago(5) });
    await addPlay(rival, passed, { ex: 120, at: ago(1) });
    // The rival led before the player's best, and has only raised the lead since.
    await addPlay(rival, always, { ex: 110, at: ago(12) });
    await addPlay(me, always, { ex: 100, at: ago(10) });
    await addPlay(rival, always, { ex: 130, at: ago(2) });
    await addPlay(me, tied, { ex: 100, at: ago(10) });
    await addPlay(rival, tied, { ex: 100, at: ago(2) });

    const { items, nextCursor } = await page(me);
    expect(nextCursor).toBeNull();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'passed',
      mine: { exScore: 100 },
      rival: { handle: rival.handle, exScore: 120 },
      // When they first passed, not when they last raised it.
      at: ago(5),
    });
    // Following is one way.
    expect(await titles(rival)).toEqual([]);

    await addPlay(me, passed, { ex: 121, at: ago(0) });
    expect(await titles(me)).toEqual([]);
  });

  test('keeps a chart for 30 days', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('month', 100);
    await addPlay(me, chart, { ex: 100, at: ago(60) });
    await addPlay(rival, chart, { ex: 110, at: ago(OVERTAKEN_DAYS - 1) });
    expect(await titles(me)).toEqual(['month']);
    // Raising the lead later does not start the 30 days again.
    await addPlay(rival, chart, { ex: 120, at: ago(1) });
    now = NOW + DAY;
    try {
      expect(await titles(me)).toEqual([]);
    } finally {
      now = NOW;
    }
  });

  test('lists a chart once, with the best of those who passed and the latest passing', async () => {
    const me = await signIn();
    const [first, second, earlier] = [await signIn(), await signIn(), await signIn()];
    for (const rival of [first, second, earlier]) await follow(me, rival);
    const shared = await addChart('shared', 100);
    const other = await addChart('other', 100);
    await addPlay(earlier, shared, { ex: 190, at: ago(20) });
    await addPlay(me, shared, { ex: 100, at: ago(10) });
    await addPlay(first, shared, { ex: 120, at: ago(6) });
    await addPlay(second, shared, { ex: 110, at: ago(2) });
    await addPlay(me, other, { ex: 100, at: ago(10) });
    await addPlay(first, other, { ex: 101, at: ago(4) });
    const { items } = await page(me);
    expect(items.map(({ title, rival, at }) => [title, rival.handle, at])).toEqual([
      ['shared', first.handle, ago(2)],
      ['other', first.handle, ago(4)],
    ]);
  });

  test('counts no play that others do not see', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('unseen', 100);
    await addPlay(me, chart, { ex: 100, at: ago(10) });
    await addPlay(rival, chart, { ex: 150, at: ago(9), hidden: true });
    await addPlay(rival, chart, { ex: 150, at: ago(8), unranked: 'tempo' });
    await addPlay(rival, chart, { ex: 150, at: ago(7), assisted: true });
    await addPlay(rival, chart, { ex: 150, at: ago(6), ruleset: 'beatoraja' });
    expect(await titles(me)).toEqual([]);
    await addPlay(rival, chart, { ex: 110, at: ago(3) });
    expect((await page(me)).items.map(({ at }) => at)).toEqual([ago(3)]);
  });

  test('pages without repeating or skipping a chart, ties included', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    for (const [index, days] of [3, 3, 1, 7, 3].entries()) {
      const chart = await addChart(`overtaken-${index}`, 100);
      await addPlay(me, chart, { ex: 100, at: ago(10) });
      await addPlay(rival, chart, { ex: 110, at: ago(days) });
    }
    const listed: string[] = [];
    let cursor: string | null = '';
    for (let reads = 0; cursor !== null && reads < 10; reads += 1) {
      const next: Page = await page(me, `&limit=2${cursor === '' ? '' : `&cursor=${encodeURIComponent(cursor)}`}`);
      listed.push(...next.items.map(({ title }) => title));
      cursor = next.nextCursor;
    }
    expect(listed).toEqual(['overtaken-2', 'overtaken-0', 'overtaken-1', 'overtaken-4', 'overtaken-3']);
  });

  test('refuses a signed-out reader and a broken query', async () => {
    const me = await signIn();
    expect((await read(undefined)).status).toBe(401);
    expect((await read(me, '&cursor=nope')).status).toBe(400);
    expect((await read(me, '&limit=0')).status).toBe(400);
  });
});
