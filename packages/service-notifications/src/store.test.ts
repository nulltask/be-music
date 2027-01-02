import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';
import {
  countUnread,
  KEPT_MS,
  listMutedKinds,
  listNotifications,
  markRead,
  MAX_ITEMS,
  MAX_SUBSCRIPTIONS,
  noticeStatement,
  pruneNotifications,
  refreshSubscription,
  removeSubscription,
  saveSubscription,
  setPushedKinds,
  type Notice,
} from './store.ts';
import { readMigrations, startTestDatabase, subscriptionOf } from './test-support/database.ts';
import { parsePushTarget } from './web-push.ts';

let DB: D1Database;
let dispose: () => Promise<void>;
beforeAll(async () => {
  ({ DB, dispose } = await startTestDatabase());
}, 30_000);
afterAll(() => dispose());
beforeEach(async () => {
  await DB.batch(['notification', 'push_subscription', 'push_mute'].map((table) => DB.prepare(`delete from ${table}`)));
});

const NOW = 1_000_000_000_000;
const tell = (key: string, notice: Partial<Notice> = {}) =>
  noticeStatement(DB, {
    kind: 'kind',
    groupKey: 'group',
    item: { key },
    recipients: 'ann',
    now: NOW,
    ...notice,
  }).run();
const keysOf = async (accountId = 'ann') =>
  (await listNotifications(DB, accountId)).notifications.map(({ items }) => items.map(({ key }) => key));
const pushed = () => DB.prepare('update notification set push_after = null').run();

test('both services create the same tables', async () => {
  const [registry, scoreboard] = await readMigrations();
  expect(scoreboard).toBe(registry);
});

describe('a notice', () => {
  test('joins the one of its group that waits for its push, once per event', async () => {
    await tell('a');
    await tell('b', { now: NOW + 1 });
    await tell('a', { now: NOW + 2 });
    await tell('c', { groupKey: 'other', now: NOW + 3 });
    expect(await keysOf()).toEqual([['c'], ['a', 'b']]);
    const { notifications } = await listNotifications(DB, 'ann');
    expect(notifications[1]!.createdAt).toBe(NOW + 1);
    await pushed();
    await tell('d', { now: NOW + 4 });
    expect(await keysOf()).toEqual([['d'], ['c'], ['a', 'b']]);
  });

  test('keeps the time of its push when an event joins it', async () => {
    await tell('a', { delayMs: 500 });
    await tell('b', { now: NOW + 100, delayMs: 500 });
    expect(await keysOf()).toEqual([['a', 'b']]);
    expect(await DB.prepare('select push_after from notification').first('push_after')).toBe(NOW + 500);
  });

  test('does not join one that was read before its push, which is not pushed any more', async () => {
    await tell('a', { delayMs: 500 });
    await markRead(DB, 'ann', NOW, NOW);
    expect(await countUnread(DB, 'ann')).toBe(0);
    await tell('b', { now: NOW + 100, delayMs: 500 });
    expect(await keysOf()).toEqual([['b'], ['a']]);
    expect(await countUnread(DB, 'ann')).toBe(1);
    const { results } = await DB.prepare('select push_after from notification order by created_at').all();
    expect(results).toEqual([{ push_after: null }, { push_after: NOW + 600 }]);
  });

  test('holds no more events than it can tell of', async () => {
    for (let index = 0; index < MAX_ITEMS + 2; index += 1) await tell(`event-${index}`);
    expect((await keysOf())[0]).toHaveLength(MAX_ITEMS);
  });

  test('goes to every account its query selects, and to nobody where its condition fails', async () => {
    const recipients = { sql: 'select value as account_id from json_each(?)', params: ['["ann","bob"]'] };
    await tell('a', { recipients });
    expect([await keysOf('ann'), await keysOf('bob')]).toEqual([[['a']], [['a']]]);
    const notice = { kind: 'kind', groupKey: 'when', item: { key: 'x' }, recipients: 'ann', now: NOW };
    await noticeStatement(DB, notice, { sql: '? = ?', params: [1, 2] }).run();
    await noticeStatement(DB, { ...notice, recipients: { sql: recipients.sql, params: ['[]'] } }).run();
    expect(await keysOf('ann')).toEqual([['a']]);
  });

  test('stays quiet where the account was told of its group lately', async () => {
    await tell('a', { quietMs: 1000 });
    await pushed();
    await tell('a', { now: NOW + 999, quietMs: 1000 });
    expect(await keysOf()).toEqual([['a']]);
    await tell('a', { now: NOW + 1000, quietMs: 1000 });
    expect(await keysOf()).toEqual([['a'], ['a']]);
  });
});

describe('the list', () => {
  test('comes a page at a time, and a cursor that is none starts it over', async () => {
    for (let index = 0; index < 35; index += 1) await tell(String(index), { groupKey: `g${index}`, now: NOW + index });
    const first = await listNotifications(DB, 'ann');
    expect(first.notifications).toHaveLength(30);
    const second = await listNotifications(DB, 'ann', first.next);
    expect(second.notifications.map(({ items }) => items[0]!.key)).toEqual(['4', '3', '2', '1', '0']);
    expect(second.next).toBeUndefined();
    expect((await listNotifications(DB, 'ann', "' or 1")).notifications).toHaveLength(30);
  });

  test('is read up to what was shown, by its account alone', async () => {
    await tell('a');
    await tell('b', { groupKey: 'later', now: NOW + 1 });
    await tell('c', { recipients: 'bob' });
    await markRead(DB, 'ann', NOW, NOW + 5);
    expect([await countUnread(DB, 'ann'), await countUnread(DB, 'bob')]).toEqual([1, 1]);
  });

  test('forgets what is older than it keeps', async () => {
    await tell('old');
    await tell('new', { groupKey: 'new', now: NOW + 1 });
    await pruneNotifications(DB, NOW + 1 + KEPT_MS);
    expect(await keysOf()).toEqual([['new']]);
  });
});

describe('a browser’s subscription', () => {
  const target = (name: string) => parsePushTarget(subscriptionOf(name))!;
  const endpointsOf = async (accountId: string) =>
    (
      await DB.prepare('select endpoint from push_subscription where account_id = ? order by created_at')
        .bind(accountId)
        .all<{ endpoint: string }>()
    ).results.map(({ endpoint }) => endpoint.split('/').at(-1));

  test('serves the account that turned it on last', async () => {
    await saveSubscription(DB, 'ann', target('shared'), 'en', NOW);
    await saveSubscription(DB, 'bob', target('shared'), 'ja', NOW + 1);
    expect([await endpointsOf('ann'), await endpointsOf('bob')]).toEqual([[], ['shared']]);
    expect(await refreshSubscription(DB, 'ann', target('shared').endpoint, 'en')).toBe(false);
    expect(await refreshSubscription(DB, 'bob', target('shared').endpoint, 'en')).toBe(true);
    await removeSubscription(DB, 'ann', target('shared').endpoint);
    expect(await endpointsOf('bob')).toEqual(['shared']);
    await removeSubscription(DB, 'bob', target('shared').endpoint);
    expect(await endpointsOf('bob')).toEqual([]);
  });

  test('pushes the oldest out past the limit', async () => {
    for (let index = 0; index <= MAX_SUBSCRIPTIONS; index += 1)
      await saveSubscription(DB, 'ann', target(`b${index}`), 'en', NOW + index);
    const endpoints = await endpointsOf('ann');
    expect(endpoints).toHaveLength(MAX_SUBSCRIPTIONS);
    expect(endpoints).not.toContain('b0');
  });
});

test('the kinds turned off are the offered ones not chosen', async () => {
  await setPushedKinds(DB, 'ann', ['a', 'b', 'c'], new Set(['b', 'unknown']));
  expect(await listMutedKinds(DB, 'ann')).toEqual(new Set(['a', 'c']));
  await setPushedKinds(DB, 'ann', ['a', 'b'], new Set(['a', 'b']));
  expect(await listMutedKinds(DB, 'ann')).toEqual(new Set(['c']));
  expect(await listMutedKinds(DB, 'bob')).toEqual(new Set());
});
