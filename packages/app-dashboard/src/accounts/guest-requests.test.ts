import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { readdir, readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { handleAuth, readSession, type OIDCEnv } from '@be-music/service-auth-client';
import { sharedSignInCookieName } from '@be-music/service-auth-client/shared-sign-in';
import worker, { type Env } from '../index.ts';
import { createAuth } from './auth.ts';
import { withGuestSession } from './guest-requests.ts';
import { openDatabase } from './db/client.ts';
import { repeatOAuthRequestPath } from './oauth-query.ts';

const SITE = 'site.example';
const ACCOUNTS = `https://${SITE}`;
const SHARED = sharedSignInCookieName(SITE);
const REGISTRY = `https://registry.${SITE}`;
const REGISTRATION_OPTIONS = '/api/auth/passkey/generate-register-options';
let mf: Miniflare;
let env: Env;
let service: OIDCEnv;

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      compatibilityDate: '2026-10-01',
      d1Databases: ['DB'],
      r2Buckets: ['BLOBS'],
    }),
  );
  const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
  for (const file of (await readdir(new URL('../../migrations/', import.meta.url))).sort()) {
    const sql = await readFile(new URL(`../../migrations/${file}`, import.meta.url), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint'))
      if (statement.trim()) await DB.prepare(statement).run();
  }
  env = {
    DB,
    BLOBS: (await mf.getR2Bucket('BLOBS')) as unknown as R2Bucket,
    AUTH_ORIGIN: ACCOUNTS,
    PASSKEY_RP_ID: SITE,
    SHARED_SIGN_IN_DOMAIN: SITE,
    OIDC_CLIENTS: JSON.stringify({ registry: REGISTRY }),
    API_AUDIENCE: `https://scoreboard.${SITE}`,
    REGISTRY_API_AUDIENCE: REGISTRY,
    BETTER_AUTH_SECRET: 'test-guest-secret-with-at-least-32-characters',
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    PLAY_ORIGIN: `https://play.${SITE}`,
    SCOREBOARD_ORIGIN: `https://scoreboard.${SITE}`,
    DONATE_ORIGIN: `https://donate.${SITE}`,
  };
  service = {
    AUTH_ISSUER: `${ACCOUNTS}/api/auth`,
    PUBLIC_ORIGIN: REGISTRY,
    API_AUDIENCE: REGISTRY,
    OIDC_CLIENT_ID: 'registry',
    SESSION_SECRET: 'registry-session-secret-with-32-characters',
    SHARED_SIGN_IN_DOMAIN: SITE,
    ACCOUNTS: { fetch: (request) => worker.fetch(request, env) },
  };
});
afterAll(async () => {
  await mf.dispose();
});

/** One browser: the cookies of Accounts and of the service, and the one they share. */
class Browser {
  readonly accounts = new Map<string, string>();
  readonly service = new Map<string, string>();
  readonly shared = new Map<string, string>();

  header(host: Map<string, string>): string {
    return [...host, ...this.shared].map(([name, value]) => `${name}=${value}`).join('; ');
  }
  keep(response: Response, host: Map<string, string>): Response {
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]!;
      const name = pair.slice(0, pair.indexOf('='));
      const jar = name === SHARED ? this.shared : host;
      if (/max-age=0/i.test(cookie)) jar.delete(name);
      else jar.set(name, pair.slice(name.length + 1));
    }
    return response;
  }
  accountsRequest(path: string, init: RequestInit = {}): Request {
    const headers = { origin: ACCOUNTS, 'content-type': 'application/json', cookie: this.header(this.accounts) };
    return new Request(new URL(path, ACCOUNTS), { ...init, headers });
  }
  async atAccounts(path: string, init?: RequestInit): Promise<Response> {
    return this.keep(await worker.fetch(this.accountsRequest(path, init), env), this.accounts);
  }
  /** A page visit to the service: undefined when it shows the page, or the redirect or answer of its sign-in. */
  async atService(path: string): Promise<Response | undefined> {
    const headers = {
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'document',
      accept: 'text/html',
      cookie: this.header(this.service),
    };
    const response = await handleAuth(new Request(new URL(path, REGISTRY), { headers }), service);
    return response === null ? undefined : this.keep(response, this.service);
  }
  async identity() {
    const request = new Request(REGISTRY, { headers: { cookie: this.header(this.service) } });
    return (await readSession(request, service))?.identity;
  }
  /** Follows the service's redirects through Accounts; the address it stops at. */
  async visit(path: string): Promise<string> {
    const start = await this.atService(path);
    if (start === undefined) return path;
    const answer = await this.atAccounts(start.headers.get('location')!);
    const location = answer.headers.get('location')!;
    if (!location.startsWith(REGISTRY)) return location;
    return (await this.atService(location))!.headers.get('location')!;
  }
  async guest(): Promise<string> {
    const response = await this.atAccounts('/api/auth/sign-in/anonymous', { method: 'POST', body: '{}' });
    expect(response.status).toBe(200);
    return ((await response.json()) as { user: { id: string } }).user.id;
  }
  async session() {
    return (await (await this.atAccounts('/api/auth/get-session')).json()) as { user: { isAnonymous: boolean } } | null;
  }
}

/** Runs an Accounts request whose Better Auth answer is `answer`, for the steps that need an authenticator or Google. */
async function answered(browser: Browser, path: string, answer: () => Promise<Response>): Promise<Response> {
  const request = browser.accountsRequest(path, { method: 'POST', body: '{}' });
  return browser.keep(await withGuestSession(request, createAuth(env), openDatabase(env.DB), answer), browser.accounts);
}

let browser: Browser;
let guestId: string;
beforeEach(async () => {
  browser = new Browser();
  guestId = await browser.guest();
});

describe('a guest who keeps the account', () => {
  const linkGoogle = async () => {
    const context = await createAuth(env).$context;
    await context.internalAdapter.linkAccount({ userId: guestId, providerId: 'google', accountId: `g-${guestId}` });
    return new Response(null, { status: 302, headers: { location: '/account' } });
  };

  test.each([
    ['a passkey', '/api/auth/passkey/verify-registration', async () => Response.json({})],
    ['Google', '/api/auth/callback/google', linkGoogle],
  ])('is no longer a guest on a service visited before %s', async (_method, path, answer) => {
    await browser.visit('/');
    expect((await browser.identity())?.anonymous).toBe(true);
    const before = new Map(browser.accounts);

    const response = await answered(browser, path, answer);
    expect(response.headers.getSetCookie()).not.toEqual([]);
    expect((await browser.session())?.user.isAnonymous).toBe(false);

    // The session the service made for the guest stops counting, and its next page signs in again.
    expect(await browser.identity()).toBeUndefined();
    await browser.visit('/');
    expect(await browser.identity()).toMatchObject({ sub: guestId, anonymous: false });

    // The guest's own session is gone, not only its cookie.
    browser.accounts.clear();
    for (const [name, value] of before) browser.accounts.set(name, value);
    expect(await browser.session()).toBeNull();
  });

  test('keeps the session when registering or linking failed', async () => {
    const failed = async () => new Response(null, { status: 400 });
    for (const path of ['/api/auth/passkey/verify-registration', '/api/auth/callback/google']) {
      expect((await answered(browser, path, failed)).headers.getSetCookie()).toEqual([]);
      expect((await browser.session())?.user.isAnonymous).toBe(true);
    }
  });

  test('leaves the new session alone when the guest signed in to another account', async () => {
    const signedIn = async () => {
      await env.DB.prepare('delete from user where id = ?').bind(guestId).run();
      return new Response(null, { status: 302, headers: { 'set-cookie': 'session=other; Path=/' } });
    };
    const response = await answered(browser, '/api/auth/callback/google', signedIn);
    expect(response.headers.getSetCookie()).toEqual(['session=other; Path=/']);
  });
});

test('a guest can register a passkey after a day; a kept account still has to sign in again', async () => {
  const age = () =>
    env.DB.prepare('update session set created_at = created_at - 172800000 where user_id = ?').bind(guestId).run();
  await age();
  expect((await browser.atAccounts(REGISTRATION_OPTIONS)).status).toBe(200);
  await env.DB.prepare('update user set is_anonymous = 0 where id = ?').bind(guestId).run();
  await age();
  expect((await browser.atAccounts(REGISTRATION_OPTIONS)).status).toBe(403);
});

describe('a guest who signs in to another account', () => {
  const CHOOSE = '/api/auth/sign-in?method=google&returnTo=/tracks&choose_account=1';

  test('gets the sign-in page with the provider asked for, and can still go on as the guest', async () => {
    const login = new URL(await browser.visit(CHOOSE), ACCOUNTS);
    expect(login.pathname).toBe('/sign-in');
    expect(login.searchParams.get('sign_in_method')).toBe('google');
    const page = await (await browser.atAccounts(login.pathname + login.search)).text();
    expect(page).toContain('data-auth-action="google"');
    expect(page).not.toContain('data-auth-action="link-google"');
    expect(page).toContain('data-auth-action="passkey"');

    const continued = await browser.atAccounts('/api/auth/oauth2/continue', {
      method: 'POST',
      body: JSON.stringify({ selected: true, oauth_query: login.search.slice(1) }),
    });
    const { url } = (await continued.json()) as { url: string };
    expect(url).toContain(`${REGISTRY}/api/auth/callback?code=`);
  });

  test('finishes the sign-in after its request ended, by making it again', async () => {
    const login = new URL(await browser.visit(CHOOSE), ACCOUNTS);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 30 * 60_000 });
    try {
      const continued = await browser.atAccounts('/api/auth/oauth2/continue', {
        method: 'POST',
        body: JSON.stringify({ selected: true, oauth_query: login.search.slice(1) }),
      });
      expect(continued.status).toBe(400);
      const again = await browser.atAccounts(repeatOAuthRequestPath(login.search.slice(1), { signedIn: true }));
      const finish = await browser.atService(again.headers.get('location')!);
      expect(finish?.headers.get('location')).toBe('/tracks');
      expect((await browser.identity())?.sub).toBe(guestId);
    } finally {
      vi.useRealTimers();
    }
  });

  test('starts Google from there, for the same sign-in request', async () => {
    const login = new URL(await browser.visit(CHOOSE), ACCOUNTS);
    const social = await browser.atAccounts('/api/auth/sign-in/social', {
      method: 'POST',
      body: JSON.stringify({ provider: 'google', callbackURL: '/account', oauth_query: login.search.slice(1) }),
    });
    expect(new URL(((await social.json()) as { url: string }).url).host).toBe('accounts.google.com');
  });

  test('returns at once without asking to choose, or with a kept account', async () => {
    expect(await browser.visit('/api/auth/sign-in?method=google&returnTo=/tracks')).toBe('/tracks');
    await env.DB.prepare('update user set is_anonymous = 0 where id = ?').bind(guestId).run();
    expect(await browser.visit(CHOOSE)).toBe('/tracks');
  });
});

test('passes every other request through without reading the session', async () => {
  const auth = createAuth(env);
  const read = vi.spyOn(auth.api, 'getSession');
  const request = browser.accountsRequest('/api/auth/get-session');
  const handle = vi.fn(async () => new Response('ok'));
  await withGuestSession(request, auth, openDatabase(env.DB), handle);
  expect(handle).toHaveBeenCalledWith(request);
  expect(read).not.toHaveBeenCalled();
  read.mockRestore();
});
