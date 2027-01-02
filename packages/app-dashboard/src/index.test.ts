import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import { readdir, readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import {
  SIGNED_OUT,
  sharedSignInCookieName,
  sharedSignInFingerprint,
} from '@be-music/service-auth-client/shared-sign-in';
import { SERVICE_CSS, SERVICE_STYLESHEET_PATH } from '@be-music/service-web-theme';
import worker, { type Env } from './index.ts';

let env: Env;
let mf: Miniflare;
const SESSION_COOKIE = '__Host-be-music-accounts.session_token';
const cookies = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
const cookieNamed = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';')[0];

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
  for (const file of (await readdir(new URL('../migrations/', import.meta.url))).sort()) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint'))
      if (statement.trim()) await DB.prepare(statement).run();
  }
  env = {
    DB,
    BLOBS: (await mf.getR2Bucket('BLOBS')) as unknown as R2Bucket,
    AUTH_ORIGIN: 'https://dashboard.example',
    PASSKEY_RP_ID: 'dashboard.example',
    API_AUDIENCE: 'https://scoreboard.example',
    BETTER_AUTH_SECRET: 'test-provider-secret-with-at-least-32-characters',
    OIDC_CLIENTS: JSON.stringify({ play: 'https://play.example' }),
    PLAY_ORIGIN: 'https://play.example/',
    SCOREBOARD_ORIGIN: 'https://scoreboard.example/',
    DONATE_ORIGIN: 'https://donate.example/',
  };
});
afterAll(async () => {
  await mf.dispose();
});

async function signInAsGuest(): Promise<Response> {
  const response = await worker.fetch(
    new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
      method: 'POST',
      headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
      body: '{}',
    }),
    env,
  );
  expect(response.status, await response.clone().text()).toBe(200);
  return response;
}

/** `env` with a database whose queries of profiles fail with `reason` when they run, as they do while D1 is down. */
function withoutProfiles(reason: Error): typeof env {
  const fail = () => Promise.reject(reason);
  const failing = { bind: () => failing, all: fail, first: fail, raw: fail, run: fail };
  return {
    ...env,
    DB: new Proxy(env.DB, {
      get(target, key) {
        if (key === 'prepare') return (sql: string) => (/profile/i.test(sql) ? failing : target.prepare(sql));
        const value: unknown = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }),
  };
}

describe('top page', () => {
  test('introduces Be-Music to signed-out visitors', async () => {
    const response = await worker.fetch(
      new Request(env.AUTH_ORIGIN, {
        headers: { 'accept-language': 'ja,en;q=0.5', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0)' },
      }),
      env,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    // The page runs only its own script and reads no other origin.
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    const html = await response.text();
    expect(html).toContain('<html lang="ja">');
    expect(html).toContain('BMS を、ブラウザで。');
    expect(html).toContain('data-browser-frame="windows"');
    expect(html).toContain('href="https://play.example/"');
    expect(html.match(/<script[^>]*>/g)).toEqual(['<script type="module" src="/assets/introduction.js">']);
  });

  test('stays open to a new account, which the Dashboard would welcome first', async () => {
    const cookie = cookies(await signInAsGuest());
    const response = await worker.fetch(new Request(env.AUTH_ORIGIN, { headers: { cookie } }), env);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('id="account-menu"');
    expect(html).toMatch(/href="\/dashboard"\s+data-account-menu="dashboard"/);
  });

  test('leaves the account out of the header when the profile cannot be read', async () => {
    const cookie = cookies(await signInAsGuest());
    const unavailable = new Error('D1 unavailable');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = withoutProfiles(unavailable);
    const page = await worker.fetch(new Request(env.AUTH_ORIGIN, { headers: { cookie } }), broken);
    expect(page.status).toBe(200);
    expect(await page.text()).not.toContain('id="account-menu"');
    const dashboard = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/dashboard`, { headers: { cookie } }), broken);
    expect(dashboard.status).toBe(503);
    // Each page logged why, without what the query asked for.
    const logged = log.mock.calls.map(([error]) => error as Error & { params?: unknown });
    log.mockRestore();
    expect(logged).toHaveLength(2);
    for (const error of logged) {
      expect(error.cause).toBe(unavailable);
      expect(error.message).not.toContain('params:');
      expect(error.params).toBeUndefined();
    }
  });

  test('throws a failed query on without its parameters, for Cloudflare to report', async () => {
    const cookie = cookies(await signInAsGuest());
    const broken = withoutProfiles(new Error('D1 unavailable'));
    const failed = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/account`, { headers: { cookie } }), broken).then(
      () => undefined,
      (error: unknown) => error as Error & { params?: unknown },
    );
    expect(failed?.message).toMatch(/^Failed query: /);
    expect(failed?.message).not.toContain('params:');
    expect(failed?.params).toBeUndefined();
  });

  test('answers HEAD as it answers GET, without the body', async () => {
    for (const path of ['/', '/dashboard', SERVICE_STYLESHEET_PATH]) {
      const head = await worker.fetch(new Request(`${env.AUTH_ORIGIN}${path}`, { method: 'HEAD' }), env);
      const get = await worker.fetch(new Request(`${env.AUTH_ORIGIN}${path}`), env);
      expect(head.status).toBe(200);
      expect(head.headers.get('content-type')).toBe(get.headers.get('content-type'));
      expect(await head.text()).toBe('');
    }
  });

  test('falls back to the default language when the language cookie is malformed', async () => {
    const response = await worker.fetch(new Request(env.AUTH_ORIGIN, { headers: { cookie: 'be-music-lang=%' } }), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<html lang="en"');
  });

  test('knows no profile at an address with a malformed escape', async () => {
    const response = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/api/profiles/%`), env);
    expect(response.status).toBe(404);
  });

  test('keeps the language a visitor chooses', async () => {
    const response = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/?lang=ja`), env);
    expect(response.headers.getSetCookie().some((cookie) => cookie.includes('=ja'))).toBe(true);
    expect(await response.text()).toContain('<html lang="ja">');
  });

  test('serves the images its pages name, for good', async () => {
    const html = await (await worker.fetch(new Request(env.AUTH_ORIGIN), env)).text();
    const paths = new Set(html.match(/\/assets\/[\w.]+\.(?:webp|svg)/g));
    expect(paths.size).toBe(3);
    for (const path of paths) {
      const response = await worker.fetch(new Request(`${env.AUTH_ORIGIN}${path}`), env);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('content-type')).toBe(path.endsWith('.svg') ? 'image/svg+xml' : 'image/webp');
      expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      const bytes = new Uint8Array(await response.arrayBuffer());
      const head = new TextDecoder('latin1').decode(bytes.subarray(0, 12));
      expect(head).toMatch(path.endsWith('.svg') ? /^<svg/ : /^RIFF.{4}WEBP$/s);
    }
    expect((await worker.fetch(new Request(`${env.AUTH_ORIGIN}/assets/play960.0.webp`), env)).status).toBe(404);
  });
});

describe('Dashboard host', () => {
  test('shows the dashboard to signed-out visitors', async () => {
    const response = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/dashboard`), env);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('data-state="signed-out"');
    expect(html).toContain('href="/sign-in"');
    expect(response.headers.get('content-security-policy')).toContain("img-src 'self'");
    // Nobody is signed in, so there is no summary to read.
    expect(html).not.toContain('data-registry-summary');
    expect(html).not.toContain('data-scoreboard-summary');
    expect(html).not.toContain('/assets/dashboard.js');
  });

  test('welcomes a new account before showing the Dashboard', async () => {
    const cookie = cookies(await signInAsGuest());
    const response = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/dashboard`, { headers: { cookie } }), env);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/welcome?next=%2Fdashboard');
  });

  test('serves the script of the top page, which its policy allows', async () => {
    const response = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/`), env);
    expect(await response.text()).toContain('<script type="module" src="/assets/introduction.js"></script>');
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self';");
    const script = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/assets/introduction.js`), env);
    expect(script.headers.get('content-type')).toBe('text/javascript');
  });

  test('reads the Accounts session directly and shows the profile', async () => {
    const cookie = cookies(await signInAsGuest());
    // Past the welcome a new account sees first.
    await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/profile/onboarded`, {
        method: 'POST',
        headers: { cookie, origin: env.AUTH_ORIGIN },
      }),
      env,
    );
    const response = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/dashboard`, { headers: { cookie } }), env);
    const html = await response.text();
    expect(html).toContain('data-state="anonymous"');
    expect(html).toContain('href="/account"');
    expect(html).toContain('<form method="post" action="/sign-out">');
    expect(html).toMatch(/src="https:\/\/dashboard\.example\/profiles\/[a-z0-9_]+\/avatar\?v=g0"/);
    // The Registry card reads the summary of this account from the Registry.
    expect(html).toMatch(/data-account-id="[^"]+"/);
    expect(html).toContain('<script type="module" src="/assets/dashboard.js"></script>');
    // So does the Scoreboard card from the Scoreboard; the page may call those two origins only.
    expect(html).toContain('data-scoreboard-origin="https://scoreboard.example/"');
    expect(response.headers.get('content-security-policy')).toMatch(
      /script-src 'self'; connect-src https:\/\/registry\.[^ ;]+ https:\/\/scoreboard\.example;/,
    );
    const script = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/assets/dashboard.js`), env);
    expect(script.headers.get('content-type')).toBe('text/javascript');
    // The stylesheet is a file of its own that browsers keep, not 240 KB inlined into every page.
    expect(html).toContain(`<link rel="stylesheet" href="${SERVICE_STYLESHEET_PATH}" />`);
    expect(html).not.toContain('<style>');
    const stylesheet = await worker.fetch(new Request(`${env.AUTH_ORIGIN}${SERVICE_STYLESHEET_PATH}`), env);
    expect(stylesheet.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(stylesheet.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await stylesheet.text()).toBe(SERVICE_CSS);
  });

  test('sets only host-only Accounts cookies', async () => {
    const setCookies = (await signInAsGuest()).headers.getSetCookie();
    expect(setCookies.some((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))).toBe(true);
    for (const cookie of setCookies) {
      expect(cookie.startsWith('__Host-be-music-accounts.'), cookie).toBe(true);
      const attributes = cookie
        .split(';')
        .slice(1)
        .map((attribute) => attribute.trim().toLowerCase());
      expect(attributes, cookie).toContain('path=/');
      expect(attributes, cookie).toContain('secure');
      expect(
        attributes.some((attribute) => attribute.startsWith('domain')),
        cookie,
      ).toBe(false);
    }
  });

  test('signs out through Better Auth only for a same-origin form', async () => {
    const cookie = cookies(await signInAsGuest());
    // The Account page posts its header's sign-out form with the page's origin: `no-referrer` would send `null`.
    await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/profile/onboarded`, {
        method: 'POST',
        headers: { cookie, origin: env.AUTH_ORIGIN },
      }),
      env,
    );
    const accountPage = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/account`, { headers: { cookie } }), env);
    expect(accountPage.headers.get('referrer-policy')).toBe('same-origin');
    expect(await accountPage.text()).toContain('action="/sign-out"');
    const forged = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/sign-out`, {
        method: 'POST',
        headers: { cookie, origin: 'https://evil.example' },
      }),
      env,
    );
    expect(forged.status).toBe(403);
    const response = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/sign-out`, { method: 'POST', headers: { cookie, origin: env.AUTH_ORIGIN } }),
      env,
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/');
    expect(cookieNamed(response, SESSION_COOKIE)).toBe(`${SESSION_COOKIE}=`);
  });

  test('serves the issuer at the Dashboard origin', async () => {
    const response = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/.well-known/openid-configuration`),
      env,
    );
    expect(((await response.json()) as { issuer: string }).issuer).toBe(`${env.AUTH_ORIGIN}/api/auth`);
  });

  test('rejects unknown hosts', async () => {
    expect((await worker.fetch(new Request('https://other.example/'), env)).status).toBe(400);
  });
});

describe('shared sign-in state', () => {
  const SHARED = sharedSignInCookieName('dashboard.example');
  const shared = () => ({ ...env, SHARED_SIGN_IN_DOMAIN: 'dashboard.example' });
  const guest = async () => {
    const response = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
        method: 'POST',
        headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      }),
      shared(),
    );
    expect(response.status).toBe(200);
    return response;
  };
  const sessionOf = async (cookie: string) =>
    (await (
      await worker.fetch(new Request(`${env.AUTH_ORIGIN}/api/auth/get-session`, { headers: { cookie } }), env)
    ).json()) as { user: { id: string } } | null;

  test('tells the services about a sign-in here', async () => {
    const response = await guest();
    const session = cookieNamed(response, SESSION_COOKIE)!.slice(SESSION_COOKIE.length + 1);
    const written = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${SHARED}=`))!;
    expect(written).toContain(`${SHARED}=${await sharedSignInFingerprint(session)};`);
    expect(written).toContain('Domain=dashboard.example');
  });

  test('tells the services about a session from before the shared cookie, or one they lost track of', async () => {
    const cookie = cookies(await signInAsGuest());
    const session = cookie.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`))![1]!;
    const response = await worker.fetch(new Request(env.AUTH_ORIGIN, { headers: { cookie } }), shared());
    expect(cookieNamed(response, SHARED)).toBe(`${SHARED}=${await sharedSignInFingerprint(session)}`);
  });

  test('tells the services about a sign-out here', async () => {
    const cookie = cookies(await guest());
    const response = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/sign-out`, { method: 'POST', headers: { cookie, origin: env.AUTH_ORIGIN } }),
      shared(),
    );
    expect(cookieNamed(response, SHARED)).toBe(`${SHARED}=${SIGNED_OUT}`);
  });

  test('ends its own session after a sign-out on a service', async () => {
    const signedIn = cookies(await guest());
    expect(await sessionOf(signedIn)).not.toBeNull();
    const accountsCookies = signedIn
      .split('; ')
      .filter((pair) => !pair.startsWith(`${SHARED}=`))
      .join('; ');
    const response = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/get-session`, {
        headers: { cookie: `${accountsCookies}; ${SHARED}=${SIGNED_OUT}` },
      }),
      shared(),
    );
    expect(await response.json()).toBeNull();
    expect(cookieNamed(response, SESSION_COOKIE)).toBe(`${SESSION_COOKIE}=`);
    // The session is gone, not only its cookie.
    expect(await sessionOf(accountsCookies)).toBeNull();
  });

  test('keeps a sign-in made by the request that ends the old session', async () => {
    const old = cookies(await guest())
      .split('; ')
      .filter((pair) => !pair.startsWith(`${SHARED}=`))
      .join('; ');
    const response = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
        method: 'POST',
        headers: {
          origin: env.AUTH_ORIGIN,
          'content-type': 'application/json',
          cookie: `${old}; ${SHARED}=${SIGNED_OUT}`,
        },
        body: '{}',
      }),
      shared(),
    );
    const written = response.headers.getSetCookie().filter((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
    expect(written).toHaveLength(1);
    const pair = written[0]!.split(';')[0]!;
    expect(await sessionOf(pair)).not.toBeNull();
    expect(cookieNamed(response, SHARED)).toBe(
      `${SHARED}=${await sharedSignInFingerprint(pair.slice(SESSION_COOKIE.length + 1))}`,
    );
    expect(await sessionOf(old)).toBeNull();
  });

  test('writes nothing for a visitor who never signed in', async () => {
    const response = await worker.fetch(new Request(env.AUTH_ORIGIN), shared());
    expect(cookieNamed(response, SHARED)).toBeUndefined();
  });
});
