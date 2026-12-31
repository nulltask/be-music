import type { PublicProfile } from '@be-music/service-auth-client';
import { startTestAccounts } from '@be-music/service-auth-client/test-support';
import { describe, expect, it } from 'vite-plus/test';
import { createApp } from './app.ts';
import { accountAvatarURL, fetchAccountProfile, localDeveloper } from './auth.ts';
import type { Env } from './env.ts';

describe('localDeveloper', () => {
  const env = { DEV_ACCOUNT_SUB: 'local-dev' };

  it('signs in the developer on a loopback host', () => {
    for (const url of ['http://localhost:8788/', 'http://127.0.0.1:8788/v0/drafts', 'http://[::1]:8788/admin']) {
      expect(localDeveloper(new Request(url), env)).toEqual({ sub: 'local-dev', anonymous: false });
    }
  });

  it('signs in nobody on any other host', () => {
    for (const url of [
      'https://registry.be-music.app/',
      'https://localhost.example.com/',
      'http://192.168.0.2:8788/',
    ]) {
      expect(localDeveloper(new Request(url), env)).toBeNull();
    }
  });

  it('signs in nobody without the variable', () => {
    const request = new Request('http://localhost:8788/');
    expect(localDeveloper(request, {})).toBeNull();
    expect(localDeveloper(request, { DEV_ACCOUNT_SUB: '  ' })).toBeNull();
  });
});

describe('fetchAccountProfile', () => {
  it('answers for the local developer without Accounts', async () => {
    const env = { DEV_ACCOUNT_SUB: 'local-dev' } as Env;
    expect(await fetchAccountProfile(env, 'local-dev')).toEqual({
      handle: 'local-dev',
      displayName: 'Local developer',
    });
    await expect(fetchAccountProfile(env, 'someone-else')).rejects.toMatchObject({ status: 503 });
  });
});

describe('fetchAccountProfile from Accounts', () => {
  it('reads every field Accounts answers, by the type both ends share', async () => {
    const service = {
      origin: 'https://registry.example',
      clientId: 'registry',
      audience: 'https://registry.example/v0',
    };
    const { env } = await startTestAccounts({} as Env, service);
    expect(await fetchAccountProfile(env, 'dj-taro')).toEqual({
      handle: 'dj_taro',
      displayName: 'dj-taro',
      avatarURL: `${new URL(env.AUTH_ISSUER).origin}/profiles/dj_taro/avatar?v=g`,
    } satisfies PublicProfile);
  });
});

describe('accountAvatarURL', () => {
  const issuer = 'https://be-music.app/api/auth';

  it('keeps an avatar on the Accounts origin', () => {
    expect(accountAvatarURL('https://be-music.app/profiles/dj_taro/avatar?v=g', issuer)).toBe(
      'https://be-music.app/profiles/dj_taro/avatar?v=g',
    );
  });

  it('drops any other address', () => {
    expect(accountAvatarURL('https://elsewhere.example/profiles/dj_taro/avatar', issuer)).toBeUndefined();
    expect(accountAvatarURL('https://be-music.app/account', issuer)).toBeUndefined();
    expect(accountAvatarURL('/profiles/dj_taro/avatar', issuer)).toBeUndefined();
    expect(accountAvatarURL(undefined, issuer)).toBeUndefined();
  });
});

describe('silent sign-in', () => {
  const issuer = 'https://accounts.example/api/auth';
  const origin = 'https://registry.example';
  const env = {
    DB: {} as D1Database,
    AUTH_ISSUER: issuer,
    PUBLIC_ORIGIN: origin,
    OIDC_CLIENT_ID: 'registry',
    SESSION_SECRET: 'test-secret-with-more-than-32-characters',
    API_AUDIENCE: `${origin}/v0`,
    ACCOUNTS: {
      fetch: async () =>
        Response.json({
          issuer,
          authorization_endpoint: `${issuer}/oauth2/authorize`,
          token_endpoint: `${issuer}/oauth2/token`,
          jwks_uri: `${issuer}/jwks`,
        }),
    },
  } as unknown as Env;
  const navigation = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
  const open = (path: string, headers: Record<string, string>) =>
    Promise.resolve(createApp().request(`${origin}${path}`, { headers }, env));

  it('signs the author in again when an author page is opened without a session', async () => {
    const response = await open('/drafts?page=2', navigation);
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get('location')!);
    expect(location.origin + location.pathname).toBe(`${issuer}/oauth2/authorize`);
    expect(location.searchParams.get('prompt')).toBe('none');
    // The attempt keeps its own transaction and sets no pause: only a failed attempt pauses the next ones.
    const cookies = response.headers.getSetCookie();
    expect(cookies).toContainEqual(
      expect.stringContaining(`__Host-be-music.oidc.${location.searchParams.get('state')}=`),
    );
    expect(cookies.some((value) => value.startsWith('__Host-be-music.sso-check='))).toBe(false);
  });

  it('never redirects a fetch, the API, a preview, or a browser that just tried', async () => {
    for (const [path, headers] of [
      ['/drafts', { ...navigation, 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }],
      ['/v0/me/artist', navigation],
      ['/preview/token/manifest.json', navigation],
      ['/drafts', { ...navigation, cookie: '__Host-be-music.sso-check=checked' }],
    ] as [string, Record<string, string>][]) {
      const response = await open(path, headers);
      expect(response.headers.get('location'), path).toBeNull();
    }
  });
});
