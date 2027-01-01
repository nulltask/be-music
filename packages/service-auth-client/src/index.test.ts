import { describe, expect, test, vi } from 'vite-plus/test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  handleAuth,
  IssuerUnavailableError,
  readAccess,
  readLinkedGuests,
  readSession,
  returnPath,
  type OIDCEnv,
} from './index.ts';
import { startTestAccounts } from './test-support/accounts.ts';
const env: OIDCEnv = {
  AUTH_ISSUER: 'https://accounts.example/api/auth',
  PUBLIC_ORIGIN: 'https://app.example',
  API_AUDIENCE: 'https://api.example',
  OIDC_CLIENT_ID: 'app',
  SESSION_SECRET: 'test-secret-with-more-than-32-characters',
};
describe('relying-party boundaries', () => {
  test('limits return destinations to local paths', () => {
    for (const value of [null, '//attacker.example', 'https://attacker.example', '/\\attacker.example', '/\nheader'])
      expect(returnPath(value)).toBe('/');
    expect(returnPath('/scores/1?mode=lr2')).toBe('/scores/1?mode=lr2');
    expect(returnPath('/日本語')).toBe('/%E6%97%A5%E6%9C%AC%E8%AA%9E');
  });
  test('never returns to a protocol-relative path, whatever the parser resolves', () => {
    for (const value of ['/.//attacker.example', '/scores/..//attacker.example', '/%2e//attacker.example'])
      expect(returnPath(value)).toBe('/');
    expect(returnPath('/scores/../courses')).toBe('/courses');
  });
  test('invalid or missing cookies and bearer tokens never authenticate', async () => {
    for (const cookie of ['', '__Host-be-music.session=forged'])
      expect(await readSession(new Request(env.PUBLIC_ORIGIN, { headers: { cookie } }), env)).toBeNull();
    expect(await readAccess(new Request(env.API_AUDIENCE), env)).toBeNull();
  });
  test('rejects missing transactions, unknown hosts and cross-origin sign-out', async () => {
    expect(
      (await handleAuth(new Request(`${env.PUBLIC_ORIGIN}/api/auth/callback?code=stolen&state=x`), env))?.status,
    ).toBe(400);
    expect((await handleAuth(new Request('https://attacker.example/api/auth/get-session'), env))?.status).toBe(400);
    expect(
      (
        await handleAuth(
          new Request(`${env.PUBLIC_ORIGIN}/api/auth/sign-out`, {
            method: 'POST',
            headers: { origin: 'https://attacker.example' },
          }),
          env,
        )
      )?.status,
    ).toBe(403);
    const response = await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/api/auth/sign-out`, { method: 'POST', headers: { origin: env.PUBLIC_ORIGIN } }),
      env,
    );
    expect(response?.headers.getSetCookie()).toHaveLength(2);
    expect(response?.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(await response?.json()).toEqual({ success: true });
  });

  test.each([
    ['/', '/'],
    ['/scores?mode=lr2', '/scores?mode=lr2'],
    ['https://attacker.example', '/'],
    ['//attacker.example', '/'],
  ])('returns native sign-out forms to a safe local page: %s', async (returnTo, destination) => {
    const url = new URL('/api/auth/sign-out', env.PUBLIC_ORIGIN);
    url.searchParams.set('returnTo', returnTo);
    const response = await handleAuth(
      new Request(url, {
        method: 'POST',
        headers: {
          origin: env.PUBLIC_ORIGIN,
          'content-type': 'application/x-www-form-urlencoded',
          cookie: '__Host-be-music.oidc.a=x',
        },
      }),
      env,
    );
    expect(response?.status).toBe(303);
    expect(response?.headers.get('location')).toBe(destination);
    const cookies = response!.headers.getSetCookie();
    expect(cookies).toContainEqual(expect.stringContaining('__Host-be-music.session=;'));
    expect(cookies).toContainEqual(expect.stringContaining('__Host-be-music.oidc.a=;'));
    expect(cookies).toContainEqual(expect.stringContaining('__Host-be-music.sso-check=signed-out;'));
    const cookie = cookies.map((value) => value.split(';')[0]).join('; ');
    const signedOut = new Request(new URL(destination, env.PUBLIC_ORIGIN), {
      headers: { cookie, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' },
    });
    expect(await readSession(signedOut, env)).toBeNull();
    expect(await handleAuth(signedOut, env)).toBeNull();
  });

  test.each([undefined, 'https://attacker.example'])('rejects sign-out forms from origin %s', async (origin) => {
    const response = await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/api/auth/sign-out?returnTo=/`, {
        method: 'POST',
        headers: origin ? { origin } : {},
      }),
      env,
    );
    expect(response?.status).toBe(403);
    expect(response?.headers.getSetCookie()).toEqual([]);
    expect(response?.headers.get('location')).toBeNull();
  });
});

test('never starts automatic SSO for APIs, assets, embeds, prefetches or non-GET requests', async () => {
  const navigation = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  try {
    for (const [path, init] of [
      ['/api/v0/me', { headers: navigation }],
      ['/style.css', { headers: { ...navigation, 'sec-fetch-dest': 'style' } }],
      ['/', { headers: { ...navigation, 'sec-fetch-dest': 'iframe' } }],
      ['/', { method: 'POST', headers: navigation }],
      ['/', {}],
    ] as [string, RequestInit][]) {
      expect(await handleAuth(new Request(env.PUBLIC_ORIGIN + path, init), env)).toBeNull();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('speculative loads', () => {
  const navigation = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
  const sharedEnv: OIDCEnv = {
    ...env,
    PUBLIC_ORIGIN: 'https://app.be-music.test',
    SHARED_SIGN_IN_DOMAIN: 'be-music.test',
  };
  const cookieName = '__Secure-be-music.signed-in.be-music.test';

  test.each<Record<string, string>>([
    { 'sec-purpose': 'prefetch' },
    { 'sec-purpose': 'prefetch;prerender' },
    { purpose: 'prefetch' },
  ])('decline a page that would start a silent sign-in (%o), without starting one', async (purpose) => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const response = await handleAuth(
        new Request(`${env.PUBLIC_ORIGIN}/`, { headers: { ...navigation, ...purpose } }),
        env,
      );
      // Not a 5xx, which Workers Issues would report as a fault.
      expect(response?.status).toBe(403);
      expect(response?.headers.get('cache-control')).toBe('no-store');
      expect(response?.headers.getSetCookie()).toEqual([]);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('serve the page while silent sign-in has nothing to pick up', async () => {
    for (const cookie of [`${cookieName}=signed-out`, '__Host-be-music.sso-check=checked']) {
      const request = new Request(`${sharedEnv.PUBLIC_ORIGIN}/`, {
        headers: { ...navigation, 'sec-purpose': 'prefetch;prerender', cookie },
      });
      expect(await handleAuth(request, sharedEnv)).toBeNull();
    }
  });
});

test('reaches the issuer through its Service Binding when one is bound', async () => {
  const issuer = 'https://bound-accounts.example/api/auth';
  const binding = vi.fn(async (request: Request) => {
    expect(request.url).toBe(`${issuer}/.well-known/openid-configuration`);
    return Response.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth2/authorize`,
      token_endpoint: `${issuer}/oauth2/token`,
      jwks_uri: `${issuer}/jwks`,
    });
  });
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  try {
    const response = await handleAuth(new Request(`${env.PUBLIC_ORIGIN}/api/auth/sign-in`), {
      ...env,
      AUTH_ISSUER: issuer,
      ACCOUNTS: { fetch: binding },
    });
    expect(response?.status).toBe(302);
    expect(new URL(response!.headers.get('location')!).href).toMatch(`${issuer}/oauth2/authorize?`);
    expect(binding).toHaveBeenCalledOnce();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('sign-ins at once', () => {
  const issuer = 'https://bound-accounts.example/api/auth';
  const bound: OIDCEnv = {
    ...env,
    AUTH_ISSUER: issuer,
    ACCOUNTS: {
      fetch: async () =>
        Response.json({
          issuer,
          authorization_endpoint: `${issuer}/oauth2/authorize`,
          token_endpoint: `${issuer}/oauth2/token`,
          jwks_uri: `${issuer}/jwks`,
        }),
    },
  };
  const navigation = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
  const pairs = (response: Response) => response.headers.getSetCookie().map((value) => value.split(';')[0]!);
  /** Starts a sign-in and returns its state and the cookie pair that holds it. */
  async function start(query: string, cookie = '') {
    const response = (await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/api/auth/sign-in?${query}`, { headers: { cookie } }),
      bound,
    ))!;
    const state = new URL(response.headers.get('location')!).searchParams.get('state')!;
    const transaction = pairs(response).find((pair) => pair.startsWith(`__Host-be-music.oidc.${state}=`))!;
    return { response, state, transaction };
  }

  test('gives each sign-in its own transaction cookie and no pause while it runs', async () => {
    const first = await start('automatic=1&returnTo=/a');
    const second = await start('automatic=1&returnTo=/b', first.transaction);
    expect(first.state).not.toBe(second.state);
    expect(first.transaction).toBeDefined();
    expect(second.transaction).toBeDefined();
    for (const { response } of [first, second])
      expect(pairs(response).some((pair) => pair.startsWith('__Host-be-music.sso-check='))).toBe(false);
    // A navigation while both run starts a third silent sign-in instead of showing the page signed out.
    const page = await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/drafts`, {
        headers: { ...navigation, cookie: `${first.transaction}; ${second.transaction}` },
      }),
      bound,
    );
    expect(page?.status).toBe(302);
    expect(new URL(page!.headers.get('location')!).searchParams.get('prompt')).toBe('none');
  });

  test('finishes a silent sign-in with its own transaction when another one started later', async () => {
    const first = await start('automatic=1&returnTo=/drafts?page=2');
    const second = await start('automatic=1&returnTo=/courses', first.transaction);
    const callback = new URL('/api/auth/callback', env.PUBLIC_ORIGIN);
    callback.searchParams.set('error', 'login_required');
    callback.searchParams.set('state', first.state);
    const response = (await handleAuth(
      new Request(callback, { headers: { cookie: `${first.transaction}; ${second.transaction}` } }),
      bound,
    ))!;
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/drafts?page=2');
    expect(pairs(response)).toEqual([`__Host-be-music.oidc.${first.state}=`, '__Host-be-music.sso-check=checked']);
  });

  test('shows the page after a silent sign-in the provider failed, and pauses the next ones', async () => {
    const callback = (state: string) => {
      const url = new URL('/api/auth/callback', env.PUBLIC_ORIGIN);
      url.searchParams.set('error', 'server_error');
      url.searchParams.set('state', state);
      return url;
    };
    const silent = await start('automatic=1&returnTo=/tracks');
    const response = (await handleAuth(
      new Request(callback(silent.state), { headers: { cookie: silent.transaction } }),
      bound,
    ))!;
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/tracks');
    expect(pairs(response)).toContain('__Host-be-music.sso-check=checked');
    // One the user started still says that it failed.
    const manual = await start('returnTo=/tracks');
    const failed = await handleAuth(
      new Request(callback(manual.state), { headers: { cookie: manual.transaction } }),
      bound,
    );
    expect(failed?.status).toBe(400);
  });

  test('pauses silent sign-ins after a callback it cannot verify', async () => {
    const response = (await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/api/auth/callback?code=x&state=unknown`),
      bound,
    ))!;
    expect(response.status).toBe(400);
    expect(pairs(response)).toContain('__Host-be-music.sso-check=checked');
  });

  test('ends the pause when the user signs in by hand, but not when a silent attempt starts', async () => {
    for (const value of ['checked', 'signed-out']) {
      const manual = await start('returnTo=/', `__Host-be-music.sso-check=${value}`);
      expect(pairs(manual.response)).toContain('__Host-be-music.sso-check=');
      const silent = await start('automatic=1&returnTo=/', `__Host-be-music.sso-check=${value}`);
      expect(pairs(silent.response).some((pair) => pair.startsWith('__Host-be-music.sso-check='))).toBe(false);
    }
  });

  test('drops abandoned transactions past a few at once', async () => {
    const open = ['a', 'b', 'c', 'd'].map((state) => `__Host-be-music.oidc.${state}=sealed`);
    const { response, transaction } = await start('returnTo=/', open.join('; '));
    expect(pairs(response)).toEqual(
      expect.arrayContaining(['a', 'b', 'c', 'd'].map((s) => `__Host-be-music.oidc.${s}=`)),
    );
    expect(transaction).toBeDefined();
  });

  test('comes back to the page it can, where the address is too long for a cookie', async () => {
    const returnTo = `/tracks?q=${'x'.repeat(4000)}`;
    // Nobody asked for this sign-in: the page is shown as it is, and the next ones wait.
    const silent = (await handleAuth(new Request(env.PUBLIC_ORIGIN + returnTo, { headers: navigation }), bound))!;
    expect(silent.headers.get('location')).toBe(returnTo);
    expect(pairs(silent)).toEqual(['__Host-be-music.sso-check=checked']);
    const paused = { ...navigation, cookie: pairs(silent)[0]! };
    expect(await handleAuth(new Request(env.PUBLIC_ORIGIN + returnTo, { headers: paused }), bound)).toBeNull();
    const manual = await start(new URLSearchParams({ returnTo }).toString());
    expect(manual.transaction.length).toBeLessThan(4096);
    expect(new URL(manual.response.headers.get('location')!).searchParams.get('prompt')).toBeNull();
  });

  test('clears every transaction on sign-out', async () => {
    const response = (await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/api/auth/sign-out`, {
        method: 'POST',
        headers: { origin: env.PUBLIC_ORIGIN, cookie: '__Host-be-music.oidc.a=x; __Host-be-music.oidc.b=y' },
      }),
      bound,
    ))!;
    expect(pairs(response)).toEqual(expect.arrayContaining(['__Host-be-music.oidc.a=', '__Host-be-music.oidc.b=']));
  });
});

describe('access tokens', () => {
  let issuers = 0;
  /** An issuer nobody has asked anything yet, whose metadata and keys each test may take away. */
  async function startIssuer() {
    const issuer = `https://token-accounts-${(issuers += 1)}.example/api/auth`;
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const metadata = {
      issuer,
      authorization_endpoint: `${issuer}/oauth2/authorize`,
      token_endpoint: `${issuer}/oauth2/token`,
      jwks_uri: `${issuer}/jwks`,
    };
    const answers = {
      metadata: async () => Response.json(metadata),
      keys: async () => Response.json({ keys: [{ ...(await exportJWK(publicKey)), kid: 'key', use: 'sig' }] }),
    };
    const settings: OIDCEnv = {
      ...env,
      AUTH_ISSUER: issuer,
      ACCOUNTS: { fetch: async ({ url }) => (url.endsWith('/jwks') ? answers.keys() : answers.metadata()) },
    };
    const request = async (audience = env.API_AUDIENCE) => {
      const token = await new SignJWT({ client_id: 'play', scope: 'be-music:api', name: 'Ann' })
        .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt', kid: 'key' })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject('ann')
        .setJti('token')
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(privateKey);
      return new Request(env.API_AUDIENCE, { headers: { authorization: `Bearer ${token}` } });
    };
    return { answers, settings, request };
  }
  const unavailable: Array<[string, () => Promise<Response>]> = [
    ['cannot be reached', async () => Promise.reject(new TypeError('fetch failed'))],
    ['answers 503', async () => new Response(null, { status: 503 })],
  ];

  test('name their account', async () => {
    const { settings, request } = await startIssuer();
    expect(await readAccess(await request(), settings)).toMatchObject({ sub: 'ann', name: 'Ann', anonymous: false });
  });

  test('that are not valid name nobody', async () => {
    const { settings, request } = await startIssuer();
    const other = await startIssuer();
    for (const refused of [
      new Request(env.API_AUDIENCE),
      new Request(env.API_AUDIENCE, { headers: { authorization: 'Bearer forged' } }),
      await request('https://elsewhere.example'),
      await other.request(),
    ])
      expect(await readAccess(refused, settings)).toBeNull();
  });

  test.each(unavailable)('cannot be verified while the issuer %s, which is not an invalid token', async (_, answer) => {
    for (const part of ['metadata', 'keys'] as const) {
      const { answers, settings, request } = await startIssuer();
      const working = answers[part];
      answers[part] = answer;
      await expect(readAccess(await request(), settings)).rejects.toThrow(IssuerUnavailableError);
      answers[part] = working;
      expect(await readAccess(await request(), settings)).toMatchObject({ sub: 'ann' });
    }
  });
});

describe('the guests merged into an account', () => {
  const start = () => startTestAccounts({}, { origin: env.PUBLIC_ORIGIN, clientId: 'app', audience: env.API_AUDIENCE });

  test('are counted in the session and the access token, and named by the issuer', async () => {
    const accounts = await start();
    accounts.link('ann', 'guest-1', 'guest-2');
    const cookie = await accounts.cookie('ann');
    const session = (await readSession(new Request(env.PUBLIC_ORIGIN, { headers: { cookie } }), accounts.env))!;
    expect(session.identity).toMatchObject({ sub: 'ann', linkedGuestCount: 2 });
    const authorization = `Bearer ${session.accessToken}`;
    const access = await readAccess(new Request(env.API_AUDIENCE, { headers: { authorization } }), accounts.env);
    expect(access).toMatchObject({ sub: 'ann', linkedGuestCount: 2 });
    expect(await readLinkedGuests(session.accessToken, accounts.env)).toEqual(['guest-1', 'guest-2']);
  });

  test('stay unknown to a token the issuer refuses, and while the issuer does not say', async () => {
    const accounts = await start();
    const answerWith = async (answer: () => Promise<Response>) => {
      accounts.stop(answer);
      return readLinkedGuests('token', accounts.env);
    };
    expect(await readLinkedGuests('token', accounts.env)).toBeUndefined();
    expect(await answerWith(async () => Response.json({ error: 'invalid_token' }, { status: 401 }))).toBeUndefined();
    for (const answer of [
      async () => Promise.reject(new TypeError('fetch failed')),
      async () => new Response(null, { status: 503 }),
      async () => new Response('<!doctype html>'),
      async () => Response.json({ sub: 'ann' }),
    ])
      await expect(answerWith(answer)).rejects.toThrow(IssuerUnavailableError);
  });
});
