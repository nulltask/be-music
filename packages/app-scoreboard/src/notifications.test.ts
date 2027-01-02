import { listNotifications } from '@be-music/service-notifications';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { describeNotification, kindLabels, NOTIFICATION_KINDS, tellOvertaken } from './notifications.ts';
import { playFixtures, type Play, type Player } from './test-support/plays.ts';
import { makeChart, makeReplay, ORIGIN, startTestBindings, submissionBody } from './test-support/support.ts';

const NOW = Date.UTC(2027, 0, 1);
let env: Env;
let dispose: () => Promise<void>;
let now = NOW;
const app = createApp({ chartsetLookup: async () => undefined, now: () => now });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
const { signIn, follow, addChart, addPlay } = playFixtures(() => env, fetchApp);

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);
afterAll(async () => dispose());

const told = async (player: Player) =>
  (await listNotifications(env.DB, player.userId)).notifications.map(({ kind, items }) => [
    kind,
    items.map(({ key, title }) => title ?? key),
  ]);
/** Stores a play as a submission would, and tells of it. */
async function submit(player: Player, chart: string, play: Play) {
  await tellOvertaken(env.DB, await addPlay(player, chart, play), NOW);
}

describe('a rival passing a player’s best', () => {
  test('tells the players who have them as a rival, once per best passed', async () => {
    const [me, rival, behind, stranger] = [await signIn(), await signIn(), await signIn(), await signIn()];
    await follow(me, rival);
    await follow(behind, rival);
    const charts = [await addChart('passed-a', 100), await addChart('passed-b', 100, 'provisional')];
    for (const chart of charts) {
      await addPlay(me, chart, { ex: 100 });
      await addPlay(behind, chart, { ex: 160 });
      await addPlay(stranger, chart, { ex: 10 });
    }
    await submit(rival, charts[0]!, { ex: 100 });
    expect(await told(me)).toEqual([]);
    await submit(rival, charts[0]!, { ex: 120 });
    // Further ahead is no news.
    await submit(rival, charts[0]!, { ex: 130 });
    await submit(rival, charts[1]!, { ex: 120 });
    expect(await told(me)).toEqual([['overtaken', ['passed-a', 'passed-b']]]);
    expect([await told(behind), await told(stranger)]).toEqual([[], []]);
    expect((await told(rival)).map(([kind]) => kind)).not.toContain('overtaken');
  });

  test('tells again after the player took the lead back', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart('passed-again', 100);
    await addPlay(me, chart, { ex: 100 });
    await submit(rival, chart, { ex: 120 });
    await env.DB.prepare('update notification set push_after = null').run();
    await addPlay(me, chart, { ex: 130 });
    await submit(rival, chart, { ex: 140 });
    expect(await told(me)).toEqual([
      ['overtaken', ['passed-again']],
      ['overtaken', ['passed-again']],
    ]);
  });

  test.each<[string, Play]>([
    ['assisted', { ex: 150, assisted: true }],
    ['hidden', { ex: 150, hidden: true }],
    ['unranked', { ex: 150, unranked: 'reused' }],
    ['truncated', { ex: 150, outcome: 'truncated' }],
    ['under another ruleset', { ex: 150, ruleset: 'beatoraja' }],
  ])('says nothing of a play that is %s', async (name, play) => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const chart = await addChart(`quiet-${name}`, 100);
    await addPlay(me, chart, { ex: 100 });
    await submit(rival, chart, play);
    expect(await told(me)).toEqual([]);
  });

  test('is told of by the submission itself', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(me, rival);
    const chart = makeChart(['#TITLE Submitted', '#00111:01010101', '#00211:01010101']);
    const send = (player: Player, hits: number) =>
      fetchApp('/api/v0/scores', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          cookie: player.cookie,
          origin: ORIGIN,
        },
        body: submissionBody(makeReplay(chart, { noteCount: 8, hits }), chart.playDocument, chart.chartDocument),
      });
    for (const [player, hits] of [
      [me, 4],
      [rival, 8],
    ] as const) {
      const response = await send(player, hits);
      expect([response.status, await response.text()]).toEqual([201, expect.any(String)]);
    }
    expect((await told(me)).map(([kind]) => kind)).toEqual(['overtaken']);
  });
});

test('a new rival is told of once in a while, however often they are added again', async () => {
  const [me, rival] = [await signIn(), await signIn()];
  const unfollow = () =>
    fetchApp(`/api/v0/me/rivals/${rival.handle}`, {
      method: 'DELETE',
      headers: { cookie: me.cookie, origin: ORIGIN },
    });
  expect((await follow(me, rival)).status).toBe(201);
  expect((await follow(me, rival)).status).toBe(200);
  expect(await told(rival)).toEqual([['rival-added', [me.userId]]]);
  await env.DB.prepare('update notification set push_after = null').run();
  await unfollow();
  await follow(me, rival);
  expect(await told(rival)).toHaveLength(1);
  now = NOW + 31 * 24 * 60 * 60 * 1000;
  await unfollow();
  await follow(me, rival);
  now = NOW;
  expect(await told(rival)).toHaveLength(2);
  expect(await told(me)).toEqual([]);
});

describe('the bell and the push settings', () => {
  test('the bell lists what it counts and the page holds the settings, for the signed-in player only', async () => {
    const [me, rival] = [await signIn(), await signIn()];
    await follow(rival, me);
    const headers = { cookie: me.cookie };
    expect(await (await fetchApp('/', { headers })).text()).toContain('aria-label="Notifications (1 unread)"');
    const page = await (await fetchApp('/notifications', { headers })).text();
    expect(page).toContain('Push notifications</h1>');
    expect(page).not.toContain('added you as a rival');
    // Opening the settings reads nothing.
    expect(page).toContain('aria-label="Notifications (1 unread)"');
    const recent = await (await fetchApp('/notifications/recent', { headers })).json();
    expect(recent).toMatchObject({ notifications: [{ href: `/players/${rival.handle}`, read: false }] });
    const signedOut = await (await fetchApp('/notifications')).text();
    expect(signedOut).not.toContain('notifications-menu');
    expect(signedOut).toContain('data-account-action="open-sign-in"');
  });

  test('takes changes from its own pages and a signed-in player only', async () => {
    const me = await signIn();
    const send = (headers: Record<string, string>) =>
      fetchApp('/notifications/read', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': '13', ...headers },
        body: '{"through":1}',
      });
    expect((await send({ cookie: me.cookie, origin: 'https://example.com' })).status).toBe(403);
    expect((await send({ origin: ORIGIN })).status).toBe(401);
    expect((await send({ cookie: me.cookie, origin: ORIGIN })).status).toBe(204);
  });

  test('has its service worker at the root', async () => {
    const response = await fetchApp('/sw.js');
    expect(response.headers.get('content-type')).toContain('text/javascript');
    expect(response.headers.get('cache-control')).toBe('no-cache');
  });
});

test('describeNotification links one chart to its page and several to the rival’s', () => {
  const item = (chart: string, title: string, ruleset = 'lr2') => ({
    key: `${chart}:${ruleset}`,
    chart,
    title,
    handle: 'bob',
    player: 'Bob',
  });
  expect(describeNotification('overtaken', [item('bmfp0:a', 'A'), item('bmfp0:a', 'A', 'dx')], 'en')).toEqual({
    title: 'Bob passed your score on “A”',
    href: '/charts/bmfp0%3Aa',
  });
  expect(describeNotification('overtaken', [item('bmfp0:a', 'A'), item('bmfp0:b', '')], 'ja')).toEqual({
    title: 'Bob さんに 2 譜面のスコアを抜かれました',
    body: 'A、無題の譜面',
    href: '/players/bob',
  });
  expect(describeNotification('rival-added', [{ key: 'u', handle: 'bob', player: 'Bob' }], 'ja')).toEqual({
    title: 'Bob さんがあなたをライバルに追加しました',
    href: '/players/bob',
  });
  expect(kindLabels('en').map(({ kind }) => kind)).toEqual([...NOTIFICATION_KINDS]);
});
