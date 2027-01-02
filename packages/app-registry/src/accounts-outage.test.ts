import { ISSUER_TIMEOUT_MS } from '@be-music/service-auth-client';
import { startTestAccounts } from '@be-music/service-auth-client/test-support';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import { createApp } from './app.ts';
import type { Env } from './env.ts';
import { startTestBindings } from './test-support/support.ts';

const ORIGIN = 'https://registry.example';

let bindings: Awaited<ReturnType<typeof startTestBindings>>;
const app = createApp();

beforeAll(async () => {
  bindings = await startTestBindings();
}, 60_000);
afterAll(async () => {
  await bindings.dispose();
});

/** An Accounts of its own for each test: the Registry has asked it nothing yet, so it has no keys to verify a token. */
const startAccounts = () =>
  startTestAccounts(bindings.env, { origin: ORIGIN, clientId: 'registry', audience: `${ORIGIN}/v0` });

const send = async (env: Env, path: string, headers: Record<string, string>, method = 'GET', body?: unknown) =>
  app.request(
    `${ORIGIN}${path}`,
    {
      method,
      headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    },
    env,
  );
const answerOf = async (...request: Parameters<typeof send>) => {
  const response = await send(...request);
  const { code } = (await response.json()) as { code?: string };
  return code === undefined ? [response.status] : [response.status, code];
};

const outages: Array<[string, (request: Request) => Promise<Response>]> = [
  ['refuses the connection', async () => Promise.reject(new TypeError('fetch failed'))],
  ['answers 503', async () => new Response('unavailable', { status: 503 })],
  ['answers with a page', async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })],
];

describe.each(outages)('while Accounts %s', (_, how) => {
  test('an access token is refused as one that could not be checked, and accepted once Accounts answers', async () => {
    const accounts = await startAccounts();
    const token = { authorization: await accounts.bearer('ann') };
    const team = { slug: 'outage', displayName: 'Outage' };
    accounts.stop(how);
    for (const path of ['/v0/me/artist', '/v0/me/publishers', '/v0/me/summary', '/v0/drafts'])
      expect([path, ...(await answerOf(accounts.env, path, token))]).toEqual([path, 503, 'accounts-unavailable']);
    const create = () =>
      answerOf(accounts.env, '/v0/teams', { ...token, 'idempotency-key': 'outage-team' }, 'POST', team);
    expect(await create()).toEqual([503, 'accounts-unavailable']);
    expect(await bindings.env.DB.prepare("select count(*) as n from publishers where kind = 'team'").first('n')).toBe(
      0,
    );
    // It may be a moderator's, so the admin API does not call itself missing either.
    expect(await answerOf(accounts.env, '/v0/admin/reports', token)).toEqual([503, 'accounts-unavailable']);
    // What anyone may read stays readable.
    expect(await answerOf(accounts.env, '/v0/artists', token)).toEqual([200]);

    accounts.resume();
    expect(await answerOf(accounts.env, '/v0/me/artist', token)).toEqual([200]);
  });

  test('an Account new to the Registry is told that its profile could not be read', async () => {
    const accounts = await startAccounts();
    const session = { cookie: await accounts.cookie('new-account') };
    accounts.stop(how);
    expect(await answerOf(accounts.env, '/v0/me/artist', session)).toEqual([503, 'accounts-unavailable']);
    expect((await send(accounts.env, '/', session)).status).toBe(200);
  });
});

test('gives up on a profile when Accounts does not answer in time', async () => {
  const accounts = await startAccounts();
  const session = { cookie: await accounts.cookie('slow-account') };
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
  try {
    accounts.stop(async (request) => {
      request.signal.throwIfAborted();
      return Response.json({ handle: 'late', displayName: 'Late' });
    });
    expect(await answerOf(accounts.env, '/v0/me/artist', session)).toEqual([503, 'accounts-unavailable']);
    expect(timeout).toHaveBeenCalledWith(ISSUER_TIMEOUT_MS);
  } finally {
    timeout.mockRestore();
  }
});

test('a token that is not valid is still a missing sign-in', async () => {
  const [accounts, other] = [await startAccounts(), await startAccounts()];
  const token = { authorization: await other.bearer('ann') };
  expect(await answerOf(accounts.env, '/v0/me/artist', token)).toEqual([401, 'sign-in-required']);
  expect(await answerOf(accounts.env, '/v0/me/artist', {})).toEqual([401, 'sign-in-required']);
});

test('the Dashboard can read that the summary is unavailable', async () => {
  const accounts = await startAccounts();
  const { origin } = new URL(accounts.env.AUTH_ISSUER);
  accounts.stop(outages[0]![1]);
  const response = await send(accounts.env, '/v0/me/summary', {
    authorization: await accounts.bearer('ann'),
    origin,
  });
  expect(response.status).toBe(503);
  expect(response.headers.get('access-control-allow-origin')).toBe(origin);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
});

test('every route answers a token Accounts cannot confirm as anyone signed out, or says that it is unavailable', async () => {
  const accounts = await startAccounts();
  accounts.stop(outages[0]![1]);
  const routes = new Map(
    app.routes
      .filter(({ method, path }) => method !== 'ALL' && !path.startsWith('/api/auth/') && !path.includes('*'))
      .map(({ method, path }) => [`${method} ${path}`, { method, path }]),
  );
  expect(routes.size).toBeGreaterThan(100);
  const id = '019b0000-0000-7000-8000-000000000000';
  const answers = async (headers: Record<string, string>) => {
    const statuses: Record<string, number> = {};
    for (const [route, { method, path }] of routes)
      statuses[route] = (await send(accounts.env, path.replaceAll(/:\w+(?:\{[^}]*\})?/g, id), headers, method)).status;
    return statuses;
  };
  const signedOut = await answers({});
  const unconfirmed = await answers({ authorization: await accounts.bearer('ann') });
  expect(Object.values(signedOut).filter((status) => status === 401).length).toBeGreaterThan(50);
  // The moderators' routes hide from a visitor behind a 404, but the sign-in may be a moderator's.
  const needsSignIn = (route: string, status: number) =>
    status === 401 || (status === 404 && /^\w+ (?:\/v0)?\/admin\//.test(route));
  expect(unconfirmed).toEqual(
    Object.fromEntries(
      Object.entries(signedOut).map(([route, status]) => [route, needsSignIn(route, status) ? 503 : status]),
    ),
  );
});
