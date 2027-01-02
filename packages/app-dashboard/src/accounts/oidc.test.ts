import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import { readdir, readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { handleAuth, readAccess, readLinkedGuests, readSession, type OIDCEnv } from '@be-music/service-auth-client';
import { handleAccounts } from './handler.ts';
import type { Env } from './auth.ts';

const worker = { fetch: handleAccounts };

let env: Env;
let mf: Miniflare;
const app: OIDCEnv = {
  AUTH_ISSUER: 'https://accounts.example.com/api/auth',
  PUBLIC_ORIGIN: 'https://player.other.net',
  API_AUDIENCE: 'https://api.third.org',
  OIDC_CLIENT_ID: 'play',
  SESSION_SECRET: 'test-session-secret-with-at-least-32-characters',
};
const cookies = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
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
    AUTH_ORIGIN: 'https://accounts.example.com',
    PASSKEY_RP_ID: 'example.com',
    API_AUDIENCE: app.API_AUDIENCE,
    BETTER_AUTH_SECRET: 'test-provider-secret-with-at-least-32-characters',
    OIDC_CLIENTS: JSON.stringify({ play: app.PUBLIC_ORIGIN, donate: 'https://support.another.net' }),
  };
  stubAccounts(env);
});
/** Route the services' back-channel requests (discovery, token, keys) to Accounts running with `accounts`. */
function stubAccounts(accounts: Env) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (new URL(request.url).origin !== accounts.AUTH_ORIGIN) throw new Error('Unexpected network request');
    return worker.fetch(request, accounts);
  });
}
afterAll(async () => {
  vi.unstubAllGlobals();
  await mf.dispose();
});

describe('Accounts OIDC across unrelated domains', () => {
  test('uses PKCE, resource-bound tokens and host-only sessions; SSO keeps the same subject', async () => {
    const signIn = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
        method: 'POST',
        headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      }),
      env,
    );
    expect(signIn.status, await signIn.clone().text()).toBe(200);
    const providerCookie = cookies(signIn);
    expect(signIn.headers.get('set-cookie')).not.toMatch(/Domain=/i);
    const signInBody = (await signIn.json()) as { user: { id: string } };
    async function login(config: OIDCEnv) {
      const start = (await handleAuth(
        new Request(`${config.PUBLIC_ORIGIN}/api/auth/sign-in?returnTo=/settings`),
        config,
      ))!;
      expect(start.status).toBe(302);
      expect(start.headers.get('set-cookie')).toContain('HttpOnly; SameSite=Lax');
      expect(start.headers.get('set-cookie')).not.toMatch(/Domain=/i);
      const authorize = new URL(start.headers.get('location')!);
      expect(authorize.searchParams.get('code_challenge_method')).toBe('S256');
      const authorization = await worker.fetch(new Request(authorize, { headers: { cookie: providerCookie } }), env);
      expect(authorization.status, await authorization.clone().text()).toBe(302);
      const callback = authorization.headers.get('location')!;
      expect(callback).toContain(`${config.PUBLIC_ORIGIN}/api/auth/callback`);
      const finish = (await handleAuth(new Request(callback, { headers: { cookie: cookies(start) } }), config))!;
      expect(finish.status, await finish.clone().text()).toBe(302);
      expect(finish.headers.get('location')).toBe('/settings');
      expect((await handleAuth(new Request(callback, { headers: { cookie: cookies(start) } }), config))?.status).toBe(
        400,
      );
      const session = await readSession(
        new Request(config.PUBLIC_ORIGIN, { headers: { cookie: cookies(finish) } }),
        config,
      );
      expect(session?.identity.sub).toBe(signInBody.user.id);
      expect(session?.identity.anonymous).toBe(true);
      const access = await readAccess(
        new Request(`${config.API_AUDIENCE}/api/v0/me`, {
          headers: { authorization: `Bearer ${session!.accessToken}` },
        }),
        config,
      );
      expect(access?.sub).toBe(signInBody.user.id);
      const lowerCaseBearer = await readAccess(
        new Request(`${config.API_AUDIENCE}/api/v0/me`, {
          headers: { authorization: `bearer ${session!.accessToken}` },
        }),
        config,
      );
      expect(lowerCaseBearer?.sub).toBe(signInBody.user.id);
      expect(
        await readAccess(
          new Request(`${config.API_AUDIENCE}/api/v0/me`, {
            headers: { authorization: `Bearer ${session!.accessToken}` },
          }),
          { ...config, API_AUDIENCE: 'https://wrong.example' },
        ),
      ).toBeNull();
      expect(
        await readSession(new Request(config.PUBLIC_ORIGIN, { headers: { cookie: cookies(finish) } }), {
          ...config,
          SESSION_SECRET: 'different-secret-with-at-least-32-characters',
        }),
      ).toBeNull();
      expect(
        await readSession(new Request('https://hostile.example', { headers: { cookie: cookies(finish) } }), config),
      ).toBeNull();
    }
    const mismatched = (await handleAuth(new Request(`${app.PUBLIC_ORIGIN}/api/auth/sign-in`), app))!;
    const wrongNonce = new URL(mismatched.headers.get('location')!);
    wrongNonce.searchParams.set('nonce', 'another-transaction');
    const wrongAuthorization = await worker.fetch(
      new Request(wrongNonce, { headers: { cookie: providerCookie } }),
      env,
    );
    const rejected = await handleAuth(
      new Request(wrongAuthorization.headers.get('location')!, { headers: { cookie: cookies(mismatched) } }),
      app,
    );
    expect(rejected?.status).toBe(400);
    expect(rejected?.headers.get('set-cookie')).not.toContain('__Host-be-music.session=');
    await login(app);
    await login({
      ...app,
      PUBLIC_ORIGIN: 'https://support.another.net',
      OIDC_CLIENT_ID: 'donate',
      SESSION_SECRET: 'donate-session-secret-with-at-least-32-characters',
    });
    // The services take signed access tokens and no refresh tokens, so Accounts stores neither. Both tables are looked up
    // by session and by authorization code, which takes an index each once they hold rows.
    for (const table of ['oauthAccessToken', 'oauthRefreshToken'])
      expect(await env.DB.prepare(`select count(*) as n from ${table}`).first('n'), table).toBe(0);
  });

  test.each([
    ['expired sign-in attempts', 'delete from verification where expires_at < ?', 'verification_expiry_idx'],
    [
      'the guests an account took in',
      'select from_user_id from identity_link where to_user_id = ?',
      'identity_link_to_user_idx',
    ],
  ])('finds %s through an index', async (_, sql, index) => {
    const plan = await env.DB.prepare(`explain query plan ${sql}`).bind(1).first<string>('detail');
    expect(plan).toContain(`USING INDEX ${index}`);
  });

  test('automatically signs in browser visits and falls back safely when Accounts is signed out', async () => {
    const navigation = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
    const entry = app.PUBLIC_ORIGIN + '/scores?mode=lr2';
    const start = (await handleAuth(new Request(entry, { headers: navigation }), app))!;
    const target = new URL(start.headers.get('location')!);
    expect(target.searchParams.get('prompt')).toBe('none');
    const anonymousAuthorization = await worker.fetch(new Request(target), env);
    const rejectedURL = new URL(anonymousAuthorization.headers.get('location')!);
    expect(rejectedURL.origin).toBe(app.PUBLIC_ORIGIN);
    expect(rejectedURL.searchParams.get('error')).toBe('login_required');
    // The isolated player's hidden frame is blocked on a redirect without it.
    expect(anonymousAuthorization.headers.get('cross-origin-resource-policy')).toBe('same-site');
    const fallback = (await handleAuth(new Request(rejectedURL, { headers: { cookie: cookies(start) } }), app))!;
    expect(fallback.status).toBe(302);
    expect(fallback.headers.get('location')).toBe('/scores?mode=lr2');
    expect(fallback.headers.get('set-cookie')).not.toContain('__Host-be-music.session=');
    // A navigation while the attempt runs tries too; only the failed attempt pauses the next ones.
    expect(
      (await handleAuth(new Request(entry, { headers: { ...navigation, cookie: cookies(start) } }), app))?.status,
    ).toBe(302);
    expect(
      await handleAuth(new Request(entry, { headers: { ...navigation, cookie: cookies(fallback) } }), app),
    ).toBeNull();
    rejectedURL.searchParams.set('state', 'wrong-state');
    expect((await handleAuth(new Request(rejectedURL, { headers: { cookie: cookies(start) } }), app))?.status).toBe(
      400,
    );

    const login = await worker.fetch(
      new Request(env.AUTH_ORIGIN + '/api/auth/sign-in/anonymous', {
        method: 'POST',
        headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      }),
      env,
    );
    const subject = ((await login.json()) as { user: { id: string } }).user.id;
    for (const client of [
      app,
      {
        ...app,
        PUBLIC_ORIGIN: 'https://support.another.net',
        OIDC_CLIENT_ID: 'donate',
        SESSION_SECRET: 'donate-session-secret-with-at-least-32-characters',
      },
    ]) {
      const begin = (await handleAuth(new Request(client.PUBLIC_ORIGIN + '/', { headers: navigation }), client))!;
      const authorization = await worker.fetch(
        new Request(begin.headers.get('location')!, {
          headers: { cookie: cookies(login) },
        }),
        env,
      );
      const finish = (await handleAuth(
        new Request(authorization.headers.get('location')!, {
          headers: { cookie: cookies(begin) },
        }),
        client,
      ))!;
      expect(finish.status, await finish.clone().text()).toBe(302);
      const request = new Request(client.PUBLIC_ORIGIN + '/', { headers: { ...navigation, cookie: cookies(finish) } });
      expect((await readSession(request, client))?.identity.sub).toBe(subject);
      expect(await handleAuth(request, client)).toBeNull();
      expect(finish.headers.get('set-cookie')).not.toMatch(/Domain=/i);
    }
    const logout = (await handleAuth(
      new Request(app.PUBLIC_ORIGIN + '/api/auth/sign-out', {
        method: 'POST',
        headers: { origin: app.PUBLIC_ORIGIN },
      }),
      app,
    ))!;
    expect(
      await handleAuth(
        new Request(entry, {
          headers: { ...navigation, cookie: cookies(logout) },
        }),
        app,
      ),
    ).toBeNull();
  });
  test('rejects unregistered redirect URIs and public client registration', async () => {
    const metadata = (await (
      await worker.fetch(new Request(`${env.AUTH_ORIGIN}/api/auth/.well-known/openid-configuration`), env)
    ).json()) as { authorization_endpoint: string };
    const url = new URL(metadata.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: 'play',
      redirect_uri: 'https://attacker.example/callback',
      response_type: 'code',
      scope: 'openid',
      code_challenge: 'a'.repeat(43),
      code_challenge_method: 'S256',
    }).toString();
    const response = await worker.fetch(new Request(url), env);
    expect(response.headers.get('location') ?? '').not.toContain('attacker.example');
    if (response.status === 302) {
      const destination = new URL(response.headers.get('location')!, env.AUTH_ORIGIN);
      expect(destination.origin).toBe(env.AUTH_ORIGIN);
      expect(destination.searchParams.has('code')).toBe(false);
    } else expect(response.status).toBeGreaterThanOrEqual(400);
    const register = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/oauth2/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ redirect_uris: ['https://attacker.example/callback'] }),
      }),
      env,
    );
    expect(register.status).toBeGreaterThanOrEqual(400);
  });
  test('disables clients removed from deployment configuration', async () => {
    const next = { ...env, OIDC_CLIENTS: JSON.stringify({ play: app.PUBLIC_ORIGIN }) };
    expect((await worker.fetch(new Request(`${env.AUTH_ORIGIN}/sign-in`), next)).status).toBe(200);
    const row = await env.DB.prepare('SELECT disabled FROM oauthClient WHERE clientId = ?')
      .bind('donate')
      .first<{ disabled: number }>();
    expect(row?.disabled).toBe(1);
  });
  test('issues a token for the Registry only when its audience is provisioned', async () => {
    const registry: OIDCEnv = {
      ...app,
      PUBLIC_ORIGIN: 'https://registry.fourth.dev',
      API_AUDIENCE: 'https://registry.fourth.dev',
      OIDC_CLIENT_ID: 'registry',
    };
    const clients = JSON.stringify({ play: app.PUBLIC_ORIGIN, registry: registry.PUBLIC_ORIGIN });
    const signIn = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
        method: 'POST',
        headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      }),
      env,
    );
    const providerCookie = cookies(signIn);
    async function authorize(config: OIDCEnv, accounts: Env) {
      const start = (await handleAuth(new Request(`${config.PUBLIC_ORIGIN}/api/auth/sign-in`), config))!;
      const answer = await worker.fetch(
        new Request(start.headers.get('location')!, { headers: { cookie: providerCookie } }),
        accounts,
      );
      return { start, callback: new URL(answer.headers.get('location')!) };
    }

    const without = await authorize(registry, { ...env, OIDC_CLIENTS: clients });
    expect(without.callback.searchParams.get('error')).toBe('invalid_target');

    const accounts = { ...env, OIDC_CLIENTS: clients, REGISTRY_API_AUDIENCE: registry.API_AUDIENCE };
    const { start, callback } = await authorize(registry, accounts);
    expect(callback.searchParams.get('error')).toBeNull();
    stubAccounts(accounts);
    const finish = (await handleAuth(new Request(callback, { headers: { cookie: cookies(start) } }), registry))!;
    expect(finish.status, await finish.clone().text()).toBe(302);
    const session = await readSession(
      new Request(registry.PUBLIC_ORIGIN, { headers: { cookie: cookies(finish) } }),
      registry,
    );
    const bearer = { headers: { authorization: `Bearer ${session!.accessToken}` } };
    expect((await readAccess(new Request(`${registry.API_AUDIENCE}/v0/me`, bearer), registry))?.sub).toBeTruthy();
    // The Scoreboard's audience does not accept the Registry's token.
    expect(await readAccess(new Request(`${app.API_AUDIENCE}/api/v0/me`, bearer), app)).toBeNull();
    // A client still gets a token for the Scoreboard's audience.
    expect((await authorize(app, accounts)).callback.searchParams.get('error')).toBeNull();
    stubAccounts(env);
  });
  test('moves the API resource to a changed audience', async () => {
    const next = { ...env, API_AUDIENCE: 'https://api.renamed.org' };
    expect((await worker.fetch(new Request(`${env.AUTH_ORIGIN}/sign-in`), next)).status).toBe(200);
    const resource = await env.DB.prepare('SELECT identifier FROM oauthResource WHERE id = ?')
      .bind('be-music-api')
      .first<{ identifier: string }>();
    expect(resource?.identifier).toBe('https://api.renamed.org');
    const client = await env.DB.prepare('SELECT resourceId FROM oauthClientResource WHERE clientId = ?')
      .bind('play')
      .first<{ resourceId: string }>();
    expect(client?.resourceId).toBe('https://api.renamed.org');
  });
  test('signs in on a database whose rows an earlier version wrote', async () => {
    const accounts = { ...env, REGISTRY_API_AUDIENCE: 'https://registry.fourth.dev' };
    const tables = ['oauthResource', 'oauthClient', 'oauthClientResource'];
    const visit = (deployment: Env) => worker.fetch(new Request(`${env.AUTH_ORIGIN}/sign-in`), deployment);
    const rowsOf = async (table: string) =>
      (await env.DB.prepare(`SELECT * FROM ${table} ORDER BY id`).all<Record<string, string | number | null>>())
        .results;
    for (const table of tables) await env.DB.prepare(`DELETE FROM ${table}`).run();
    expect((await visit(accounts)).status).toBe(200);
    const written: [string, Awaited<ReturnType<typeof rowsOf>>][] = [];
    for (const table of tables) written.push([table, await rowsOf(table)]);

    // Another value in every column the version now running writes: a shorter scope list and lifetime among them.
    for (const [table, rows] of written)
      for (const row of rows)
        for (const [column, value] of Object.entries(row)) {
          if (column === 'id' || column === 'clientId' || value === null) continue;
          const earlier =
            typeof value === 'number' ? (value > 1 ? 60 : 1 - value) : value.startsWith('[') ? '["openid"]' : row.id;
          await env.DB.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ?`).bind(earlier, row.id).run();
        }
    expect(await rowsOf('oauthResource')).toMatchObject([
      { identifier: 'be-music-api', allowedScopes: '["openid"]', accessTokenTtl: 60 },
      { identifier: 'be-music-registry-api', allowedScopes: '["openid"]', accessTokenTtl: 60 },
    ]);

    const deployed = { ...accounts };
    expect((await visit(deployed)).status).toBe(200);
    for (const [table, rows] of written) expect(await rowsOf(table), table).toEqual(rows);

    stubAccounts(deployed);
    const signIn = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
        method: 'POST',
        headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      }),
      deployed,
    );
    const start = (await handleAuth(new Request(`${app.PUBLIC_ORIGIN}/api/auth/sign-in`), app))!;
    const authorization = await worker.fetch(
      new Request(start.headers.get('location')!, { headers: { cookie: cookies(signIn) } }),
      deployed,
    );
    const callback = new URL(authorization.headers.get('location')!);
    expect(callback.searchParams.get('error')).toBeNull();
    const finish = (await handleAuth(new Request(callback, { headers: { cookie: cookies(start) } }), app))!;
    expect(finish.status, await finish.clone().text()).toBe(302);
    const session = await readSession(new Request(app.PUBLIC_ORIGIN, { headers: { cookie: cookies(finish) } }), app);
    const authorizationHeader = { authorization: `Bearer ${session!.accessToken}` };
    expect(
      await readAccess(new Request(`${app.API_AUDIENCE}/me`, { headers: authorizationHeader }), app),
    ).not.toBeNull();
    stubAccounts(env);
  });
});

describe('what an account has collected', () => {
  /** A browser with an account of its own, which keeps the cookies a real one would: none over 4096 bytes. */
  async function browser() {
    const jars = new Map<string, Map<string, string>>();
    const jar = (origin: string) => jars.get(origin) ?? jars.set(origin, new Map()).get(origin)!;
    const send = async (url: string, init: RequestInit = {}) => {
      const { origin } = new URL(url);
      const headers = new Headers(init.headers);
      headers.set('cookie', [...jar(origin)].map((pair) => pair.join('=')).join('; '));
      const request = new Request(url, { ...init, headers });
      const response = origin === env.AUTH_ORIGIN ? await worker.fetch(request, env) : await handleAuth(request, app);
      for (const line of response?.headers.getSetCookie() ?? []) {
        const [pair, ...attributes] = line.split('; ');
        const at = pair!.indexOf('=');
        const [name, value] = [pair!.slice(0, at), pair!.slice(at + 1)];
        if (attributes.includes('Max-Age=0')) jar(origin).delete(name);
        else if (name.length + value.length <= 4096) jar(origin).set(name, value);
      }
      return response;
    };
    const signedIn = await send(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
      method: 'POST',
      headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
      body: '{}',
    });
    return {
      subject: ((await signedIn!.json()) as { user: { id: string } }).user.id,
      /** Opens the player and answers its session, or null for the page of a signed-out visitor. */
      async open() {
        const page = `${app.PUBLIC_ORIGIN}/`;
        let url = page;
        for (let hop = 0; hop < 8; hop += 1) {
          const headers = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
          const response = await send(url, { headers });
          if (response === null) {
            const cookie = [...jar(app.PUBLIC_ORIGIN)].map((pair) => pair.join('=')).join('; ');
            return readSession(new Request(page, { headers: { cookie } }), app);
          }
          expect(response.status, await response.clone().text()).toBe(302);
          url = new URL(response.headers.get('location')!, url).href;
        }
        throw new Error('The browser was sent around in circles');
      },
    };
  }

  test('does not grow its session, and the services read which guests it took in', async () => {
    const { subject, open } = await browser();
    const guests = Array.from({ length: 200 }, (_, n) => `merged-guest-${String(n).padStart(20, '0')}`);
    for (const guest of guests)
      await env.DB.prepare('insert into identity_link (from_user_id, to_user_id) values (?, ?)')
        .bind(guest, subject)
        .run();
    const session = (await open())!;
    expect(session.identity).toMatchObject({ sub: subject, linkedGuestCount: guests.length });
    expect(new Set(await readLinkedGuests(session.accessToken, app))).toEqual(new Set(guests));
    // A sign-out from Accounts ends that too.
    await env.DB.prepare('delete from session where user_id = ?').bind(subject).run();
    expect(await readLinkedGuests(session.accessToken, app)).toBeUndefined();
  });

  test('shows the page signed out, not a redirect without end, once a session is too large for a cookie', async () => {
    const { subject, open } = await browser();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // Both tokens carry the display name, here one no form would take.
    await env.DB.prepare(
      `insert into profile (user_id, handle, display_name, created_at, updated_at) values (?1, 'large_name', ?2, 0, 0)
       on conflict (user_id) do update set display_name = ?2`,
    )
      .bind(subject, 'x'.repeat(2000))
      .run();
    expect(await open()).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(/^A sign-in could not be finished: The cookie .* is too large/),
    );
    vi.mocked(console.warn).mockRestore();
  });
});

describe('Accounts-owned profiles and avatars', () => {
  test('edits profiles and serves public avatars without downstream services', async () => {
    const signedIn = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
        method: 'POST',
        headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      }),
      env,
    );
    const cookie = cookies(signedIn);
    const subject = ((await signedIn.json()) as { user: { id: string } }).user.id;
    const profileEnv = env;
    const call = (path: string, init: RequestInit = {}) =>
      worker.fetch(
        new Request(`${env.AUTH_ORIGIN}${path}`, {
          ...init,
          headers: { cookie, origin: env.AUTH_ORIGIN, ...Object.fromEntries(new Headers(init.headers)) },
        }),
        profileEnv,
      );
    // Past the welcome a new account sees first, and kept: a guest cannot choose a handle.
    await call('/api/profile/onboarded', { method: 'POST' });
    const keepAccounts = () => env.DB.prepare('update user set is_anonymous = 0').run();
    await keepAccounts();
    const initial = await call('/api/profile');
    expect(initial.status).toBe(200);
    const formerHandle = ((await initial.json()) as { handle: string }).handle;
    const updated = await call('/api/profile', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handle: 'profile_owner', displayName: 'Profile Owner' }),
    });
    expect(updated.status).toBe(200);

    const publicResponse = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/api/profiles/${subject}`), profileEnv);
    const publicData = await publicResponse.json();
    expect(publicData).toEqual({
      handle: 'profile_owner',
      displayName: 'Profile Owner',
      avatarURL: `${env.AUTH_ORIGIN}/profiles/profile_owner/avatar?v=g0`,
    });
    const otherSignIn = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/auth/sign-in/anonymous`, {
        method: 'POST',
        headers: { origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      }),
      profileEnv,
    );
    await keepAccounts();
    const duplicate = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/profile`, {
        method: 'PATCH',
        headers: { cookie: cookies(otherSignIn), origin: env.AUTH_ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ handle: 'profile_owner' }),
      }),
      profileEnv,
    );
    expect(duplicate.status).toBe(409);
    const page = await call('/account');
    expect(await page.text()).toContain('id="profile-form"');
    const forbidden = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/api/profile`, {
        method: 'PATCH',
        headers: { cookie, origin: 'https://evil.example', 'content-type': 'application/json' },
        body: '{}',
      }),
      profileEnv,
    );
    expect(forbidden.status).toBe(403);
    const png = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
      (c) => c.charCodeAt(0),
    );
    expect((await call('/api/profile/avatar', { method: 'PUT', body: png })).status).toBe(200);
    const image = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/profiles/profile_owner/avatar`), profileEnv);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(image.headers.get('access-control-allow-origin')).toBe('*');
    expect(image.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    // The address a service read before the handle changed still leads to the picture.
    const moved = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/profiles/${formerHandle}/avatar?v=g`), profileEnv);
    expect(moved.status).toBe(301);
    expect(moved.headers.get('location')).toBe('/profiles/profile_owner/avatar?v=g');
    expect(moved.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    const unknown = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/profiles/nobody_here/avatar`), profileEnv);
    expect(unknown.status).toBe(404);
    const imageHead = await worker.fetch(
      new Request(`${env.AUTH_ORIGIN}/profiles/profile_owner/avatar`, { method: 'HEAD' }),
      profileEnv,
    );
    expect(imageHead.status).toBe(200);
    expect(await imageHead.text()).toBe('');
    expect(imageHead.headers.get('content-type')).toBe('image/png');
    const uploadedPage = await call('/account');
    expect(await uploadedPage.text()).toMatch(/src="\/profiles\/profile_owner\/avatar\?v=[a-f0-9]{16}"/);
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(png);
    expect((await call('/api/profile/avatar', { method: 'PUT', body: new Uint8Array(128 * 1024 + 1) })).status).toBe(
      413,
    );
    expect((await call('/api/profile/avatar', { method: 'PUT', body: '<svg></svg>' })).status).toBe(415);
    expect((await call('/api/profile/avatar', { method: 'DELETE' })).status).toBe(200);
    const outbox = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'profile_sync'",
    ).first();
    expect(outbox).toBeNull();
    const generated = await worker.fetch(new Request(`${env.AUTH_ORIGIN}/profiles/profile_owner/avatar`), profileEnv);
    expect(generated.headers.get('content-type')).toBe('image/svg+xml');
    expect(generated.headers.get('access-control-allow-origin')).toBe('*');
    expect(
      (await call('/api/profile', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{' }))
        .status,
    ).toBe(400);
    expect(
      (
        await call('/api/profile', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ handle: 'admin' }),
        })
      ).status,
    ).toBe(400);
    expect((await worker.fetch(new Request(`${env.AUTH_ORIGIN}/api/profile`), profileEnv)).status).toBe(401);
  });
});
