import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import type { NearTarget } from './near.ts';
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

const { signIn, addChart, addPlay } = playFixtures(() => env, fetchApp);

interface Page {
  items: { title: string; mine: { exScore: number }; near: NearTarget }[];
  nextCursor: string | null;
}

const read = (me: Player | undefined, query = '') =>
  fetchApp(`/api/v0/me/near?ruleset=lr2${query}`, { headers: me === undefined ? {} : { cookie: me.cookie } });

async function page(me: Player, query = ''): Promise<Page> {
  const response = await read(me, query);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return (await response.json()) as Page;
}

const goals = async (me: Player) => (await page(me)).items.map(({ title, near }) => [title, near]);

describe('GET /me/near', () => {
  test('lists failed plays that ended close to the clear border of their gauge, by the nearest play', async () => {
    const me = await signIn();
    const near = await addChart('near-clear', 100);
    await addPlay(me, near, { ex: 100, gaugeFinal: 72 });
    await addPlay(me, near, { ex: 90, gaugeFinal: 76 });
    await addPlay(me, await addChart('edge', 100), { ex: 100, gaugeFinal: 70 });
    await addPlay(me, await addChart('too-far', 100), { ex: 100, gaugeFinal: 69 });
    // Another source's gauge keeps its own border: ASSIST EASY clears at 60.
    await addPlay(me, await addChart('borrowed', 100), {
      ex: 100,
      gaugePick: 'beatoraja:ASSIST-EASY',
      gaugeType: 'ASSIST-EASY',
      gaugeFinal: 54,
    });

    expect(await goals(me)).toEqual([
      ['near-clear', { kind: 'clear', gauge: 4 }],
      ['borrowed', { kind: 'clear', gauge: 6 }],
      ['edge', { kind: 'clear', gauge: 10 }],
    ]);
  });

  test('leaves out plays that tell nothing of a clear, and charts already cleared', async () => {
    const me = await signIn();
    await addPlay(me, await addChart('given-up', 100), { ex: 100, gaugeFinal: 78, givenUp: true });
    await addPlay(me, await addChart('survival', 100), { ex: 100, gaugeType: 'HARD', gaugeFinal: 0 });
    await addPlay(me, await addChart('hidden', 100), { ex: 100, gaugeFinal: 78, hidden: true });
    await addPlay(me, await addChart('assisted', 100), { ex: 100, gaugeFinal: 78, assisted: true });
    await addPlay(me, await addChart('unknown-gauge', 100), { ex: 100 });
    const cleared = await addChart('cleared', 100);
    await addPlay(me, cleared, { ex: 100, gaugeFinal: 78 });
    await addPlay(me, cleared, { ex: 90, lamp: 'EASY', gaugeFinal: 82 });

    expect(await goals(me)).toEqual([]);
  });

  test('lists the place above when it is within 1% of the maximum, on public charts', async () => {
    const [me, first, second, third] = [await signIn(), await signIn(), await signIn(), await signIn()];
    const ranked = await addChart('ranked', 1000);
    await addPlay(me, ranked, { ex: 1000, lamp: 'NORMAL' });
    await addPlay(first, ranked, { ex: 1500, lamp: 'NORMAL' });
    await addPlay(second, ranked, { ex: 1008, lamp: 'NORMAL' });
    await addPlay(third, ranked, { ex: 1008, lamp: 'NORMAL' });
    const far = await addChart('far', 1000);
    await addPlay(me, far, { ex: 1000, lamp: 'NORMAL' });
    await addPlay(first, far, { ex: 1021, lamp: 'NORMAL' });
    const secret = await addChart('secret', 1000, 'provisional');
    await addPlay(me, secret, { ex: 1000, lamp: 'NORMAL' });
    await addPlay(first, secret, { ex: 1001, lamp: 'NORMAL' });

    expect(await goals(me)).toEqual([['ranked', { kind: 'rank', rank: 2, points: 8 }]]);
    expect((await page(me)).items[0]!.mine.exScore).toBe(1000);
  });

  test('measures the place above by the judgments of the chart, which its charge notes add to', async () => {
    const [me, first] = [await signIn(), await signIn()];
    // 100 notes, 60 of them charge notes: 1% of the maximum is 3.2 points rather than 2.
    const charged = await addChart('charged', 100);
    await addPlay(me, charged, { ex: 200, lamp: 'NORMAL', judgments: 160 });
    await addPlay(first, charged, { ex: 203, lamp: 'NORMAL', judgments: 160 });

    expect(await goals(me)).toEqual([['charged', { kind: 'rank', rank: 1, points: 3 }]]);
    expect((await page(me)).items[0]).toMatchObject({ noteCount: 100, judgmentCount: 160 });
  });

  test('lists a chart once, as a clear, and orders the kinds together by how near they are', async () => {
    const [me, other] = [await signIn(), await signIn()];
    const both = await addChart('both', 1000);
    await addPlay(me, both, { ex: 1000, gaugeFinal: 72 });
    await addPlay(other, both, { ex: 1001 });
    const closer = await addChart('closer-rank', 1000);
    await addPlay(me, closer, { ex: 1000, lamp: 'NORMAL' });
    await addPlay(other, closer, { ex: 1010, lamp: 'NORMAL' });

    expect(await goals(me)).toEqual([
      ['closer-rank', { kind: 'rank', rank: 1, points: 10 }],
      ['both', { kind: 'clear', gauge: 8 }],
    ]);
  });

  test('reads page by page, without repeating or skipping a chart', async () => {
    const me = await signIn();
    const names = ['page-a', 'page-b', 'page-c', 'page-d', 'page-e'];
    // The last three end alike, so the fingerprint orders them.
    for (const [index, name] of names.entries()) {
      await addPlay(me, await addChart(name, 100), { ex: 100, gaugeFinal: 79.9 - Math.min(index, 2) * 1.3 });
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const read: Page = await page(me, `&limit=2${cursor === null ? '' : `&cursor=${cursor}`}`);
      seen.push(...read.items.map(({ title }) => title));
      cursor = read.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(names);
  });

  test('refuses a request without a session and one with a broken cursor', async () => {
    expect((await read(undefined)).status).toBe(401);
    expect((await read(await signIn(), '&cursor=nonsense')).status).toBe(400);
  });
});
