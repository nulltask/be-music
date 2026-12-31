import { EncryptJWT } from 'jose';
import { describe, expect, test } from 'vite-plus/test';
import { handleAuth, readSession, SILENT_SIGN_IN_HEADER, silentSignInPath, type OIDCEnv } from './index.ts';
import {
  isSharedSignInDomain,
  readSharedSignIn,
  SIGNED_OUT,
  sharedSignInCookieName,
  sharedSignInFingerprint,
  sharedSignInSetCookie,
} from './shared-sign-in.ts';

const DOMAIN = 'site.example';
const NAME = sharedSignInCookieName(DOMAIN);

describe('the shared cookie', () => {
  test('is named for its domain, so a production cookie never counts on the preview site under it', () => {
    expect(sharedSignInCookieName('be-music.app')).toBe('__Secure-be-music.signed-in.be-music.app');
    const both = `${sharedSignInCookieName('be-music.app')}=${SIGNED_OUT}; ${sharedSignInCookieName('preview.be-music.app')}=s.AAAAAAAAAAAAAAAAAAAAAA`;
    expect(readSharedSignIn(both, 'preview.be-music.app')).toEqual({
      state: 'signed-in',
      fingerprint: 's.AAAAAAAAAAAAAAAAAAAAAA',
    });
    expect(readSharedSignIn(both, 'be-music.app')).toEqual({ state: 'signed-out' });
  });

  test('reads nothing without a domain, a cookie or a value it knows', () => {
    expect(readSharedSignIn(`${NAME}=${SIGNED_OUT}`, undefined)).toBeUndefined();
    expect(readSharedSignIn(null, DOMAIN)).toBeUndefined();
    expect(readSharedSignIn(`${NAME}=forged`, DOMAIN)).toBeUndefined();
  });

  test('is written for the whole site, readable by no script', () => {
    expect(sharedSignInSetCookie(DOMAIN, SIGNED_OUT)).toBe(
      `${NAME}=signed-out; Domain=site.example; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000`,
    );
  });

  test('fingerprints a session cookie the same way every time, and two sessions apart', async () => {
    const one = await sharedSignInFingerprint('token.signature');
    expect(one).toMatch(/^s\.[\w-]{22}$/);
    expect(await sharedSignInFingerprint('token.signature')).toBe(one);
    expect(await sharedSignInFingerprint('other.signature')).not.toBe(one);
    expect(readSharedSignIn(`${NAME}=${one}`, DOMAIN)).toEqual({ state: 'signed-in', fingerprint: one });
  });

  test('takes only a bare domain name', () => {
    expect(isSharedSignInDomain('preview.be-music.app')).toBe(true);
    for (const domain of ['', 'localhost', '.be-music.app', 'be-music.app.', 'https://be-music.app'])
      expect(isSharedSignInDomain(domain), domain).toBe(false);
  });
});

describe('a service sharing the sign-in state', () => {
  const env: OIDCEnv = {
    AUTH_ISSUER: `https://${DOMAIN}/api/auth`,
    PUBLIC_ORIGIN: `https://app.${DOMAIN}`,
    API_AUDIENCE: 'https://api.example',
    OIDC_CLIENT_ID: 'app',
    SESSION_SECRET: 'test-secret-with-more-than-32-characters',
    SHARED_SIGN_IN_DOMAIN: DOMAIN,
    ACCOUNTS: {
      fetch: async () =>
        Response.json({
          issuer: `https://${DOMAIN}/api/auth`,
          authorization_endpoint: `https://${DOMAIN}/api/auth/oauth2/authorize`,
          token_endpoint: `https://${DOMAIN}/api/auth/oauth2/token`,
          jwks_uri: `https://${DOMAIN}/api/auth/jwks`,
        }),
    },
  };
  const navigation = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
  const fingerprint = 's.AAAAAAAAAAAAAAAAAAAAAA';

  /** A session cookie as the callback seals it. */
  async function session(signIn?: string, claims: Record<string, unknown> = {}) {
    const key = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.SESSION_SECRET)));
    const token = await new EncryptJWT({ subject: 'user-1', name: 'Ann', accessToken: 'token', signIn, ...claims })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
      .setIssuer(env.AUTH_ISSUER)
      .setAudience(`${env.PUBLIC_ORIGIN}:${env.OIDC_CLIENT_ID}`)
      .setIssuedAt()
      .setExpirationTime('600s')
      .encrypt(key);
    return `__Host-be-music.session=${token}`;
  }
  const read = (cookie: string) => readSession(new Request(env.PUBLIC_ORIGIN, { headers: { cookie } }), env);
  const visit = (cookie: string) =>
    handleAuth(new Request(`${env.PUBLIC_ORIGIN}/page`, { headers: { ...navigation, cookie } }), env);

  test('keeps its session while the shared cookie names the sign-in it was made under', async () => {
    expect((await read(`${await session(fingerprint)}; ${NAME}=${fingerprint}`))?.identity.sub).toBe('user-1');
    // Before any host wrote the shared cookie, the session stands on its own.
    expect((await read(await session()))?.identity.sub).toBe('user-1');
  });

  test('drops its session once another host signed out or someone signed in again', async () => {
    expect(await read(`${await session(fingerprint)}; ${NAME}=${SIGNED_OUT}`)).toBeNull();
    expect(await read(`${await session(fingerprint)}; ${NAME}=s.BBBBBBBBBBBBBBBBBBBBBB`)).toBeNull();
    expect(await read(`${await session()}; ${NAME}=${fingerprint}`)).toBeNull();
  });

  test('tries no silent sign-in after a sign-out on any host', async () => {
    expect(await visit(`${NAME}=${SIGNED_OUT}`)).toBeNull();
  });

  test('picks up a sign-in on another host despite its own sign-out or an earlier failed attempt', async () => {
    const shared = `${NAME}=${fingerprint}`;
    const start = async (cookie: string) => {
      const response = await visit(cookie);
      expect(response?.status, cookie).toBe(302);
      expect(new URL(response!.headers.get('location')!).searchParams.get('prompt')).toBe('none');
    };
    await start(`${shared}; __Host-be-music.sso-check=signed-out`);
    await start(`${shared}; __Host-be-music.sso-check=checked`);
    await start(`${shared}; __Host-be-music.sso-check=checked.s.BBBBBBBBBBBBBBBBBBBBBB`);
    // An attempt that failed under this very sign-in still pauses the next ones.
    expect(await visit(`${shared}; __Host-be-music.sso-check=checked.${fingerprint}`)).toBeNull();
  });

  test('a failed attempt pauses the next ones even where an explicit sign-out left its own pause', async () => {
    const before = `${NAME}=${fingerprint}; __Host-be-music.sso-check=signed-out`;
    const started = (await visit(before))!;
    const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
    const transaction = started.headers.getSetCookie().find((value) => value.includes(`.oidc.${state}=`))!;
    const answer = (await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/api/auth/callback?error=server_error&state=${state}`, {
        headers: { cookie: `${before}; ${transaction.split(';')[0]}` },
      }),
      env,
    ))!;
    expect(answer.headers.get('location')).toBe('/page');
    const pause = answer.headers.getSetCookie().find((value) => value.startsWith('__Host-be-music.sso-check='))!;
    expect(await visit(`${NAME}=${fingerprint}; ${pause.split(';')[0]}`)).toBeNull();
  });

  test('tells a page that skipped the Worker when a silent sign-in would pick up a sign-in elsewhere', async () => {
    const ask = async (cookie: string) =>
      (await handleAuth(
        new Request(`${env.PUBLIC_ORIGIN}/api/auth/get-session`, { headers: { cookie } }),
        env,
      ))!.headers.get(SILENT_SIGN_IN_HEADER);
    expect(await ask(`${NAME}=${fingerprint}`)).toBe('available');
    expect(await ask(`${NAME}=${fingerprint}; __Host-be-music.sso-check=signed-out`)).toBe('available');
    expect(await ask(`${NAME}=${fingerprint}; __Host-be-music.sso-check=checked.${fingerprint}`)).toBeNull();
    expect(await ask(`${NAME}=${SIGNED_OUT}`)).toBeNull();
    expect(await ask('')).toBeNull();
    expect(await ask(`${await session(fingerprint)}; ${NAME}=${fingerprint}`)).toBeNull();
    expect(silentSignInPath('/play?chart=1')).toBe('/api/auth/sign-in?automatic=1&returnTo=%2Fplay%3Fchart%3D1');
    expect(silentSignInPath('//evil.example')).toBe('/api/auth/sign-in?automatic=1&returnTo=%2F');
  });

  test('names the guests merged into the account to its own page, from the session alone', async () => {
    const ask = async (cookie: string) =>
      (await handleAuth(
        new Request(`${env.PUBLIC_ORIGIN}/api/auth/get-session?linkedGuests=other`, { headers: { cookie } }),
        env,
      ))!.json();
    expect(await ask(await session(undefined, { linkedGuests: ['guest-1'] }))).toMatchObject({
      user: { id: 'user-1', linkedGuests: ['guest-1'] },
    });
    expect(await ask(await session())).toMatchObject({ user: { id: 'user-1', name: 'Ann', isAnonymous: false } });
    expect(JSON.stringify(await ask(await session()))).not.toContain('linkedGuests');
  });

  test('signs every host out when it signs out', async () => {
    const response = (await handleAuth(
      new Request(`${env.PUBLIC_ORIGIN}/api/auth/sign-out`, { method: 'POST', headers: { origin: env.PUBLIC_ORIGIN } }),
      env,
    ))!;
    expect(response.headers.getSetCookie()).toContain(sharedSignInSetCookie(DOMAIN, SIGNED_OUT));
  });

  test('refuses a shared domain its own host is not under', async () => {
    const outside = { ...env, SHARED_SIGN_IN_DOMAIN: 'other.example' };
    await expect(handleAuth(new Request(`${env.PUBLIC_ORIGIN}/api/auth/get-session`), outside)).rejects.toThrow(
      'SHARED_SIGN_IN_DOMAIN',
    );
  });
});
