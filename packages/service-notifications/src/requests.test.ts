import { renderHTML } from '@be-music/service-web-theme/server';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { pushSettingsPage } from './page.ts';
import { answerNotificationRequest } from './requests.ts';
import { SERVICE_WORKER_JS } from './service-worker.ts';
import { countUnread, listMutedKinds, noticeStatement } from './store.ts';
import { createVapidSecret, startTestDatabase, subscriptionOf } from './test-support/database.ts';

const NOW = 1_000_000_000_000;
let DB: D1Database;
let dispose: () => Promise<void>;
beforeAll(async () => {
  ({ DB, dispose } = await startTestDatabase());
}, 30_000);
afterAll(() => dispose());

const send = (method: string, path: string, body: string | URLSearchParams, length?: string) => {
  const text = String(body);
  return answerNotificationRequest(
    new Request(`https://registry.example${path}`, {
      method,
      body: text,
      headers: {
        'content-type': typeof body === 'string' ? 'application/json' : 'application/x-www-form-urlencoded',
        'content-length': length ?? String(text.length),
      },
    }),
    { DB, accountId: 'ann', locale: 'en', kinds: ['a', 'b'], describe, vapidKey: undefined, now: NOW },
  );
};
const describe = (kind: string, items: readonly { key: string }[]) => ({
  title: `<${kind}>`,
  body: items[0]!.key,
  href: '/there',
});
const pageOf = async (options: { vapidKey?: string; locale?: 'en' | 'ja' } = {}) =>
  String(
    renderHTML(
      await pushSettingsPage({
        DB,
        accountId: 'ann',
        locale: options.locale ?? 'en',
        kinds: [
          { kind: 'a', label: 'Kind A' },
          { kind: 'b', label: 'Kind B' },
        ],
        vapidKey: options.vapidKey,
      }),
    ),
  );

test('subscribes a browser, tells whether it is and ends it', async () => {
  const subscription = subscriptionOf('one');
  const endpoint = JSON.stringify({ endpoint: subscription.endpoint });
  const subscribed = async () => (await send('POST', '/notifications/push/status', endpoint))!.json();
  expect(await subscribed()).toEqual({ subscribed: false });
  expect((await send('PUT', '/notifications/push', JSON.stringify(subscription)))!.status).toBe(204);
  expect(await subscribed()).toEqual({ subscribed: true });
  expect((await send('DELETE', '/notifications/push', endpoint))!.status).toBe(204);
  expect(await subscribed()).toEqual({ subscribed: false });
});

test('refuses what it cannot read, and leaves other requests to the service', async () => {
  const wrong = JSON.stringify({ ...subscriptionOf('one'), endpoint: 'https://example.com/' });
  expect((await send('PUT', '/notifications/push', wrong))!.status).toBe(400);
  expect((await send('PUT', '/notifications/push', 'no JSON'))!.status).toBe(400);
  expect((await send('DELETE', '/notifications/push', 'null'))!.status).toBe(400);
  expect((await send('POST', '/notifications/read', '{"through":"1"}'))!.status).toBe(400);
  expect((await send('POST', '/notifications/read', '{"through":1}', '20000'))!.status).toBe(413);
  expect(await send('POST', '/notifications/else', '{}')).toBeUndefined();
  expect(await send('DELETE', '/notifications/read', '{}')).toBeUndefined();
});

test('the bell lists a notification, and what it showed can be marked as read', async () => {
  const notice = { kind: 'a', groupKey: 'a', item: { key: 'details' }, recipients: 'ann', now: NOW };
  await noticeStatement(DB, notice).run();
  const recent = async () =>
    (await answerNotificationRequest(new Request('https://registry.example/notifications/recent'), {
      DB,
      accountId: 'ann',
      locale: 'en',
      kinds: [],
      describe,
      vapidKey: undefined,
      now: NOW,
    }))!.json();
  const shown = { title: '<a>', body: 'details', href: '/there', createdAt: NOW };
  expect(await recent()).toEqual({ notifications: [{ ...shown, read: false }], pushes: false });
  // The page holds the push settings alone.
  expect(await pageOf({ vapidKey: await createVapidSecret() })).not.toContain('details');
  expect((await send('POST', '/notifications/read', JSON.stringify({ through: NOW })))!.status).toBe(204);
  expect(await countUnread(DB, 'ann')).toBe(0);
  expect(await recent()).toEqual({ notifications: [{ ...shown, read: true }], pushes: false });
});

test('the bell reads on from where its list ended', async () => {
  const read = async (query: string) =>
    (await (await answerNotificationRequest(new Request(`https://registry.example/notifications/recent${query}`), {
      DB,
      accountId: 'cleo',
      locale: 'en',
      kinds: [],
      describe,
      vapidKey: undefined,
      now: NOW,
    }))!.json()) as { notifications: { body: string }[]; next?: string };
  for (let index = 0; index < 32; index += 1) {
    const key = String(index);
    await noticeStatement(DB, { kind: 'a', groupKey: key, item: { key }, recipients: 'cleo', now: NOW + index }).run();
  }
  const first = await read('');
  expect(first.notifications).toHaveLength(30);
  const second = await read(`?cursor=${first.next}`);
  expect(second.notifications.map(({ body }) => body)).toEqual(['1', '0']);
  expect(second).not.toHaveProperty('next');
});

test('a clicked push marks its own notification as read, and only for its account', async () => {
  const unread = async () =>
    (
      await DB.prepare('select id from notification where account_id = ? and read_at is null order by created_at')
        .bind('ann')
        .all<{ id: string }>()
    ).results.map(({ id }) => id);
  for (const [group, recipients] of [
    ['c1', 'ann'],
    ['c2', 'ann'],
    ['c3', 'bob'],
  ] as const)
    await noticeStatement(DB, { kind: 'a', groupKey: group, item: { key: group }, recipients, now: NOW }).run();
  const [first, second] = await unread();
  const read = async (id: string) => (await send('POST', '/notifications/read', JSON.stringify({ id })))!.status;
  expect(await read(second!)).toBe(204);
  expect(await unread()).toEqual([first]);
  const other = await DB.prepare("select id from notification where account_id = 'bob'").first<string>('id');
  expect(await read(other!)).toBe(204);
  expect(await countUnread(DB, 'bob')).toBe(1);
  expect(await read(first!)).toBe(204);
  expect(await countUnread(DB, 'ann')).toBe(0);
});

test('only pushes are turned off by kind, and only where the service can push', async () => {
  expect(await pageOf()).not.toContain('name="kind"');
  expect(await pageOf()).toContain('not available here');
  const vapidKey = await createVapidSecret();
  const page = await pageOf({ vapidKey, locale: 'ja' });
  expect(page).toMatch(/<h1[^>]*>Push 通知<\/h1>/);
  expect(page).toContain('通知の種類を保存');
  const checked = async () =>
    [...(await pageOf({ vapidKey })).matchAll(/<input[^>]*name="kind"[^>]*>/g)].map(([input]) => [
      /value="([^"]*)"/.exec(input)![1],
      /\schecked/.test(input),
    ]);
  expect(await checked()).toEqual([
    ['a', true],
    ['b', true],
  ]);
  const saved = await send('POST', '/notifications/push/kinds', new URLSearchParams({ kind: 'b' }));
  expect([saved!.status, saved!.headers.get('location')]).toEqual([303, '/notifications']);
  expect(await listMutedKinds(DB, 'ann')).toEqual(new Set(['a']));
  expect(await checked()).toEqual([
    ['a', false],
    ['b', true],
  ]);
  // The secret stays on the server: the page carries the public key alone.
  expect(await pageOf({ vapidKey })).not.toContain((JSON.parse(vapidKey) as { d: string }).d);
});

test('the service worker shows a push, and a click marks it as read and opens a page of the service only', async () => {
  const handlers = new Map<string, (event: unknown) => void>();
  const shown: unknown[] = [];
  const did: string[] = [];
  const worker = {
    location: { origin: 'https://registry.example' },
    addEventListener: (type: string, handler: (event: unknown) => void) => handlers.set(type, handler),
    registration: { showNotification: async (...input: unknown[]) => void shown.push(input) },
    clients: { matchAll: async () => [], openWindow: async (url: string) => void did.push(url) },
  };
  // oxlint-disable-next-line no-new-func, typescript/no-implied-eval -- The script a browser would run.
  new Function('self', 'fetch', SERVICE_WORKER_JS)(
    worker,
    async (path: string, { method, body }: { method: string; body: string }) => {
      did.push(`${method} ${path} ${body}`);
      throw new Error('offline');
    },
  );
  const run = async (type: string, event: object) => {
    const work: Promise<unknown>[] = [];
    handlers.get(type)!({ ...event, waitUntil: (promise: Promise<unknown>) => work.push(promise) });
    await Promise.all(work);
  };
  await run('push', { data: { json: () => ({ title: 'T', body: 'B', tag: 'id', href: '/there' }) } });
  expect(shown).toEqual([['T', { body: 'B', tag: 'id', data: { href: '/there', id: 'id' } }]]);
  for (const href of ['/there', 'https://example.com/'])
    await run('notificationclick', { notification: { close: () => {}, data: { href, id: 'id' } } });
  // The page opens whether or not the service could be told.
  expect(did).toEqual(['POST /notifications/read {"id":"id"}', 'https://registry.example/there']);
  // The sample notification is none of the list's.
  await run('notificationclick', { notification: { close: () => {}, data: { href: '/notifications' } } });
  expect(did.slice(2)).toEqual(['https://registry.example/notifications']);
});

test('subscription and account preferences change together, including an empty selection', async () => {
  const subscription = subscriptionOf('combined');
  const put = async (kinds?: string[]) =>
    (await send('PUT', '/notifications/push', JSON.stringify({ ...subscription, kinds })))!.status;
  const before = await listMutedKinds(DB, 'ann');
  expect(await put(['unknown'])).toBe(400);
  expect(await listMutedKinds(DB, 'ann')).toEqual(before);
  expect(
    await (await send(
      'POST',
      '/notifications/push/status',
      JSON.stringify({ endpoint: subscription.endpoint }),
    ))!.json(),
  ).toEqual({ subscribed: false });
  expect(await put(['a'])).toBe(204);
  expect(await listMutedKinds(DB, 'ann')).toEqual(new Set(['b']));
  expect(await put()).toBe(204);
  expect(await listMutedKinds(DB, 'ann')).toEqual(new Set(['b']));
  expect(await put([])).toBe(204);
  expect(await listMutedKinds(DB, 'ann')).toEqual(new Set(['a', 'b']));
});
