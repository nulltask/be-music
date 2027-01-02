import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vite-plus/test';
import { deliverPushes } from './deliver.ts';
import { listNotifications, markRead, noticeStatement, saveSubscription, setPushedKinds } from './store.ts';
import { createVapidSecret, startTestDatabase, subscriptionOf } from './test-support/database.ts';
import { parsePushTarget } from './web-push.ts';

const NOW = 1_000_000_000_000;
let DB: D1Database;
let dispose: () => Promise<void>;
let vapidKey: string;
let clock = NOW;
/** What the push service answers each browser, 201 unless given. */
const statuses = new Map<string, number>();
const sent: string[] = [];

beforeAll(async () => {
  ({ DB, dispose } = await startTestDatabase());
  vapidKey = await createVapidSecret();
}, 30_000);
afterAll(() => dispose());
beforeEach(async () => {
  await DB.batch(['notification', 'push_subscription', 'push_mute'].map((table) => DB.prepare(`delete from ${table}`)));
  clock = NOW;
  statuses.clear();
  sent.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const describeNotification = vi.fn(() => ({ title: 'Title', href: '/somewhere' }));
const deliver = (key: string | undefined = vapidKey) =>
  deliverPushes({
    DB,
    vapidKey: key,
    origin: 'https://registry.example',
    describe: describeNotification,
    now: () => clock,
    fetch: async (input) => {
      const name = new Request(input).url.split('/').at(-1)!;
      sent.push(name);
      return new Response(null, { status: statuses.get(name) ?? 201 });
    },
  });
const tell = (delayMs = 0, kind = 'kind') =>
  noticeStatement(DB, { kind, groupKey: kind, item: { key: 'a' }, recipients: 'ann', now: clock, delayMs }).run();
const subscribe = (name: string, locale: 'en' | 'ja' = 'en') =>
  saveSubscription(DB, 'ann', parsePushTarget(subscriptionOf(name))!, locale, clock);
const waiting = () =>
  DB.prepare('select count(*) as n from notification where push_after is not null').first<number>('n');

test('pushes a notification once its time has come, to every browser in its language, and only once', async () => {
  await subscribe('one');
  await subscribe('two', 'ja');
  await tell(1000);
  expect(await deliver()).toBe(0);
  clock += 1000;
  describeNotification.mockClear();
  expect(await deliver()).toBe(1);
  expect(sent).toHaveLength(2);
  expect(new Set(sent)).toEqual(new Set(['one', 'two']));
  expect(new Set(describeNotification.mock.calls.map((call: unknown[]) => call[2]))).toEqual(new Set(['en', 'ja']));
  expect(await deliver()).toBe(0);
  expect(sent).toHaveLength(2);
});

test('two runs at once push it once', async () => {
  await subscribe('one');
  await tell();
  await Promise.all([deliver(), deliver()]);
  expect(sent).toEqual(['one']);
});

test('pushes no kind the account turned off, whose notification is still listed as unread', async () => {
  await subscribe('one');
  await setPushedKinds(DB, 'ann', ['off', 'on'], new Set(['on']));
  await tell(0, 'off');
  await tell(0, 'on');
  await deliver();
  expect(sent).toHaveLength(1);
  const { notifications } = await listNotifications(DB, 'ann');
  expect(Object.fromEntries(notifications.map(({ kind, read }) => [kind, read]))).toEqual(
    Object.fromEntries([
      ['off', false],
      ['on', false],
    ]),
  );
  expect(await waiting()).toBe(0);
});

test('pushes nothing that was read, is a day old or has no key to be signed with', async () => {
  await subscribe('one');
  await tell();
  await markRead(DB, 'ann', clock, clock);
  await deliver();
  await tell();
  clock += 24 * 60 * 60 * 1000;
  await deliver();
  await tell();
  await deliverPushes({
    DB,
    vapidKey: undefined,
    origin: 'https://registry.example',
    describe: describeNotification,
    now: () => clock,
  });
  expect(sent).toEqual([]);
  expect(await waiting()).toBe(0);
});

test('tries again later while no browser was reached, three times at most', async () => {
  await subscribe('down');
  statuses.set('down', 503);
  await tell();
  for (let run = 0; run < 5; run += 1) {
    await deliver();
    clock += 5 * 60 * 1000;
  }
  expect(sent).toHaveLength(3);
  expect(await waiting()).toBe(0);
});

test('does not show it again where it arrived because another browser was not reached', async () => {
  await subscribe('up');
  await subscribe('down');
  statuses.set('down', 503);
  await tell();
  await deliver();
  clock += 5 * 60 * 1000;
  await deliver();
  expect(sent).toHaveLength(2);
  expect(new Set(sent)).toEqual(new Set(['down', 'up']));
});

test('forgets a browser that takes no pushes any more, and keeps one that refused a push', async () => {
  await subscribe('gone');
  await subscribe('refuses');
  statuses.set('gone', 410).set('refuses', 400);
  await tell();
  await deliver();
  const { results } = await DB.prepare('select endpoint from push_subscription').all<{ endpoint: string }>();
  expect(results.map(({ endpoint }) => endpoint)).toEqual([subscriptionOf('refuses').endpoint]);
});
