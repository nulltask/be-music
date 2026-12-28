import { Hono } from 'hono';
import { describe, expect, test } from 'vite-plus/test';
import type { AppEnv } from './app.ts';
import type { Env } from './env.ts';
import { mountLibraryRoutes, type LibrarySubscription, type RegistryLibraryBinding } from './library.ts';

const ID = '018bcfe5-6800-7000-8000-000000000010';

/** A Registry that keeps subscriptions in memory, as the real one does in D1. */
function fakeRegistry() {
  const store = new Map<string, LibrarySubscription>();
  const calls: string[] = [];
  const registry: RegistryLibraryBinding = {
    async subscriptions(sub) {
      calls.push(`list ${sub}`);
      return { ok: true, value: [...store.values()] };
    },
    async subscribe(sub, type, id) {
      calls.push(`put ${sub} ${type} ${id}`);
      if (type !== 'artist') return { ok: false, status: 404, code: 'not-found', detail: 'No such target.' };
      const created = !store.has(id);
      const subscription: LibrarySubscription = {
        type: 'artist',
        id,
        name: 'Ann',
        catalogURL: `https://registry.example/v0/catalogs/artist/${id}`,
        subscribedAt: '2026-12-07T00:00:00.000Z',
      };
      store.set(id, subscription);
      return { ok: true, value: { subscription, created } };
    },
    async unsubscribe(sub, _type, id) {
      calls.push(`delete ${sub} ${id}`);
      store.delete(id);
      return { ok: true, value: null };
    },
    async libraryReasons(sub, type, id) {
      calls.push(`contains ${sub} ${type} ${id}`);
      if (type !== 'chart') return { ok: false, status: 404, code: 'not-found', detail: 'No such target.' };
      return { ok: true, value: [...store.values()].map((item) => ({ kind: item.type, id: item.id, name: 'Ann' })) };
    },
  };
  return { registry, calls };
}

function app(account: AppEnv['Variables']['account'], registry?: RegistryLibraryBinding) {
  const v0 = new Hono<AppEnv>();
  v0.use('*', async (c, next) => {
    c.set('account', account);
    await next();
  });
  mountLibraryRoutes(v0);
  const env = { REGISTRY: registry } as unknown as Env;
  return (path: string, method = 'GET', headers?: Record<string, string>) => v0.request(path, { method, headers }, env);
}

describe('library subscriptions', () => {
  test('passes the revision to the Registry and reports concurrent changes', async () => {
    const { registry } = fakeRegistry();
    registry.subscriptionRevision = async () => ({ ok: true, value: 5 });
    registry.subscribe = async (_sub, _kind, _id, expected) => {
      expect(expected).toBe('5');
      return { ok: false, status: 409, code: 'conflict', detail: 'Changed' };
    };
    const request = app({ sub: 'acct-1', anonymous: false }, registry);
    const path = '/library/subscriptions/artist/' + ID;
    expect(await (await request(path)).json()).toEqual({ revision: 5 });
    expect((await request(path, 'PUT', { 'be-music-subscription-revision': '5' })).status).toBe(409);
  });
  test('forward to the Registry with the signed-in Account', async () => {
    const { registry, calls } = fakeRegistry();
    const request = app({ sub: 'acct-1', anonymous: false }, registry);
    expect((await request(`/library/subscriptions/artist/${ID}`, 'PUT')).status).toBe(201);
    const again = await request(`/library/subscriptions/artist/${ID}`, 'PUT');
    expect(again.status).toBe(200);
    expect(again.headers.get('cache-control')).toBe('private, no-store');
    const list = (await (await request('/library/subscriptions')).json()) as { items: LibrarySubscription[] };
    expect(list.items.map((item) => item.id)).toEqual([ID]);
    const missing = await request(`/library/subscriptions/track/${ID}`, 'PUT');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'not-found', detail: 'No such target.' });
    expect((await request(`/library/subscriptions/artist/${ID}`, 'DELETE')).status).toBe(204);
    expect(calls).toEqual([
      `put acct-1 artist ${ID}`,
      `put acct-1 artist ${ID}`,
      'list acct-1',
      `put acct-1 track ${ID}`,
      `delete acct-1 ${ID}`,
    ]);
  });

  test('need a signed-in, non-guest Account and the Registry', async () => {
    const { registry, calls } = fakeRegistry();
    expect((await app(undefined, registry)('/library/subscriptions')).status).toBe(401);
    expect((await app({ sub: 'guest', anonymous: true }, registry)('/library/subscriptions')).status).toBe(403);
    expect((await app({ sub: 'acct-1', anonymous: false })('/library/subscriptions')).status).toBe(503);
    expect(calls).toEqual([]);
  });

  test('ask the Registry why a chart is in the library', async () => {
    const { registry, calls } = fakeRegistry();
    const request = app({ sub: 'acct-1', anonymous: false }, registry);
    await request(`/library/subscriptions/artist/${ID}`, 'PUT');
    const contains = await request(`/library/contains?type=chart&id=${ID}`);
    expect(contains.status).toBe(200);
    expect(contains.headers.get('cache-control')).toBe('private, no-store');
    expect(await contains.json()).toEqual({ reasons: [{ kind: 'artist', id: ID, name: 'Ann' }] });
    expect((await request(`/library/contains?type=user&id=${ID}`)).status).toBe(404);
    expect(calls.slice(1)).toEqual([`contains acct-1 chart ${ID}`, `contains acct-1 user ${ID}`]);
  });
});
