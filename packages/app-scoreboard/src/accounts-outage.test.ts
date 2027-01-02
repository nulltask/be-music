import { ISSUER_TIMEOUT_MS } from '@be-music/service-auth-client';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import { createApp } from './app.ts';
import { en } from './pages/i18n/en.ts';
import { SERVICE_ORIGIN, startTestAccounts } from './test-support/accounts.ts';
import { playFixtures, type Player } from './test-support/plays.ts';
import { startTestBindings } from './test-support/support.ts';

let accounts: Awaited<ReturnType<typeof startTestAccounts>>;
let dispose: () => Promise<void>;
let player: Player;
let other: Player;
let chart: string;
let play: string;

const app = createApp();
const fetchApp = async (path: string, init?: RequestInit, env = accounts.env) =>
  app.request(`${SERVICE_ORIGIN}${path}`, init, env);

beforeAll(async () => {
  const bindings = await startTestBindings();
  dispose = bindings.dispose;
  accounts = await startTestAccounts(bindings.env);
  const { addChart, addPlay } = playFixtures(() => accounts.env, fetchApp);
  const signIn = async (sub: string): Promise<Player> => {
    const cookie = await accounts.cookie(sub);
    const me = await fetchApp('/api/v0/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    const { handle } = (await me.json()) as { handle: string };
    const row = await accounts.env.DB.prepare('select user_id from profile where handle = ?')
      .bind(handle)
      .first<{ user_id: string }>();
    return { cookie, handle, userId: row!.user_id };
  };
  player = await signIn('ann');
  other = await signIn('bob');
  chart = await addChart('outage', 100);
  play = await addPlay(player, chart, { ex: 150 });
  await addPlay(other, chart, { ex: 120 });
});
afterAll(async () => {
  await dispose();
});
afterEach(() => {
  accounts.resume();
});

const outages: Array<[string, (request: Request) => Promise<Response>]> = [
  ['refuses the connection', async () => Promise.reject(new TypeError('fetch failed'))],
  ['answers 503', async () => new Response('unavailable', { status: 503 })],
  ['answers with a page', async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })],
  ['answers with no profile', async () => Response.json(null)],
];

/** What a signed-out visitor reads. */
const publicReads = () => [
  '/',
  '/about',
  '/help',
  `/charts/${encodeURIComponent(chart)}`,
  `/scores/${play}`,
  `/players/${other.handle}`,
  '/api/v0/tables',
  `/api/v0/scores/${play}`,
  `/api/v0/charts/${encodeURIComponent(chart)}/scoreboard?ruleset=lr2`,
];

const statusOf = async (path: string, init?: RequestInit, env?: typeof accounts.env) =>
  (await fetchApp(path, init, env)).status;

describe.each(outages)('while Accounts %s', (_, how) => {
  test('a signed-in player reads the public pages and API as anyone signed out does', async () => {
    accounts.stop(how);
    for (const path of publicReads())
      expect([path, await statusOf(path, { headers: { cookie: player.cookie } })]).toEqual([path, 200]);
    const page = await (await fetchApp('/', { headers: { cookie: player.cookie } })).text();
    expect(page).not.toContain('data-account-action="sign-out"');
  });

  test('what shows or changes the player’s own data says that Accounts is unavailable', async () => {
    accounts.stop(how);
    const headers = { cookie: player.cookie, origin: SERVICE_ORIGIN, 'content-type': 'application/json' };
    const refused = async (path: string, init: RequestInit = {}) => {
      const response = await fetchApp(path, { ...init, headers });
      expect([path, response.status, await response.json()]).toEqual([path, 503, { error: 'accounts-unavailable' }]);
    };
    await refused('/api/v0/me');
    await refused('/api/v0/me/rivals');
    await refused(`/api/v0/charts/${encodeURIComponent(chart)}/scoreboard/me?ruleset=lr2`);
    await refused(`/api/v0/me/rivals/${other.handle}`, { method: 'PUT' });
    await refused(`/api/v0/scores/${play}`, { method: 'PATCH', body: JSON.stringify({ hidden: true }) });
    for (const path of ['/settings', '/rivals', '/events', '/moderation', '/notifications']) {
      const response = await fetchApp(path, { headers }, { ...accounts.env, SHOW_EVENTS: 'true' });
      expect([path, response.status]).toEqual([path, 503]);
      expect(await response.text()).toContain(en.accountsUnavailable.title);
    }
    const report = await fetchApp(`/scores/${play}/report`, {
      method: 'POST',
      headers: { cookie: other.cookie, origin: SERVICE_ORIGIN },
      body: new URLSearchParams({ reason: 'wrong' }),
    });
    expect(report.status).toBe(503);
    const { DB } = accounts.env;
    expect(await DB.prepare('select count(*) as n from rival').first('n')).toBe(0);
    expect(await DB.prepare('select count(*) as n from score_report').first('n')).toBe(0);
    expect(await DB.prepare('select hidden from score where id = ?').bind(play).first('hidden')).toBe(0);
  });
});

test('gives up on Accounts when it does not answer in time', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
  try {
    accounts.stop(async (request) => {
      request.signal.throwIfAborted();
      return new Promise((_, reject) => request.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    expect(await statusOf('/', { headers: { cookie: player.cookie } })).toBe(200);
    expect(await statusOf('/api/v0/me', { headers: { cookie: player.cookie } })).toBe(503);
    expect(timeout).toHaveBeenCalledWith(ISSUER_TIMEOUT_MS);
  } finally {
    timeout.mockRestore();
  }
});

test('the player is signed in again as soon as Accounts answers', async () => {
  accounts.stop(outages[0]![1]);
  expect(await statusOf('/api/v0/me', { headers: { cookie: player.cookie } })).toBe(503);
  accounts.resume();
  expect(await statusOf('/api/v0/me', { headers: { cookie: player.cookie } })).toBe(200);
});

test('an access token is refused with a 503 while its issuer cannot be asked, and with a 401 when it is not valid', async () => {
  const bearer = { authorization: await accounts.bearer('ann') };
  expect(await statusOf('/api/v0/me', { headers: bearer })).toBe(200);
  accounts.stop(outages[1]![1]);
  expect(await statusOf('/api/v0/me', { headers: bearer })).toBe(503);
  accounts.resume();

  // A Scoreboard that has not asked this issuer anything yet: it has no keys to verify the token with.
  const fresh = await startTestAccounts(accounts.env);
  const token = { authorization: await fresh.bearer('ann') };
  fresh.stop(outages[1]![1]);
  expect(await statusOf('/api/v0/tables', { headers: token }, fresh.env)).toBe(200);
  expect(await statusOf('/api/v0/me', { headers: token }, fresh.env)).toBe(503);
  expect(await statusOf(`/api/v0/me/rivals/${other.handle}`, { method: 'PUT', headers: token }, fresh.env)).toBe(503);
  fresh.resume();
  expect(await statusOf('/api/v0/me', { headers: token }, fresh.env)).toBe(200);
  // Signed by another issuer.
  expect(await statusOf('/api/v0/me', { headers: bearer }, fresh.env)).toBe(401);
});

test('a session that is not one is signed out, whether Accounts answers or not', async () => {
  const forged = { cookie: await accounts.cookie('ann', 'another-secret-with-at-least-32-characters') };
  for (const how of [undefined, outages[0]![1]]) {
    if (how !== undefined) accounts.stop(how);
    accounts.asked.length = 0;
    expect(await statusOf('/api/v0/me', { headers: forged })).toBe(401);
    expect(await statusOf('/', { headers: forged })).toBe(200);
    expect(await (await fetchApp('/settings', { headers: forged })).text()).toContain(en.settings.signInTitle);
    expect(accounts.asked).toEqual([]);
  }
});

test('the Dashboard can read that the summary is unavailable', async () => {
  accounts.stop(outages[0]![1]);
  const origin = new URL(accounts.env.AUTH_ISSUER!).origin;
  const response = await fetchApp('/api/v0/me/summary', { headers: { cookie: player.cookie, origin } });
  expect(response.status).toBe(503);
  expect(response.headers.get('access-control-allow-origin')).toBe(origin);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
});

test('every route answers a player Accounts cannot confirm as anyone signed out, or says that it is unavailable', async () => {
  const values: Record<string, string> = {
    chartFingerprint: encodeURIComponent(chart),
    handle: other.handle,
    id: play,
    ruleset: 'lr2',
    locale: 'en',
    type: 'chart',
  };
  const env = { ...accounts.env, SHOW_EVENTS: 'true' };
  const routes = new Map(
    createApp()
      .routes.filter(({ method, path }) => method !== 'ALL' && !path.startsWith('/api/auth/') && !path.includes('*'))
      .map(({ method, path }) => [`${method} ${path}`, { method, path }]),
  );
  expect(routes.size).toBeGreaterThan(60);
  const answers = async (cookie: string) => {
    const statuses: Record<string, number> = {};
    for (const [route, { method, path }] of routes)
      statuses[route] = await statusOf(
        path.replaceAll(/:(\w+)/g, (_, name: string) => values[name] ?? 'unknown'),
        {
          method,
          headers: { cookie, origin: SERVICE_ORIGIN, 'content-type': 'application/json' },
          ...(method === 'GET' ? {} : { body: '{}' }),
        },
        env,
      );
    return statuses;
  };
  const signedOut = await answers('');
  accounts.stop(outages[0]![1]);
  const unconfirmed = await answers(player.cookie);
  const own = new Set(['GET /settings', 'GET /rivals', 'GET /events', 'GET /moderation', 'GET /notifications']);
  const isPagePost = (route: string) => !route.startsWith('GET ') && !route.includes(' /api/');
  const expected = Object.fromEntries(
    Object.entries(signedOut).map(([route, status]) => [
      route,
      status === 401 || own.has(route) || isPagePost(route) ? 503 : status,
    ]),
  );
  expect(unconfirmed).toEqual(expected);
});
