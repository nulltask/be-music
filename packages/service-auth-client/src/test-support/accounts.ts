import type { OIDCEnv, PublicProfile } from '../index.ts';
import { LINKED_GUESTS_CLAIM, type TokenClaims, type UserInfoClaims } from '../claims.ts';
import { API_SCOPE } from '../scopes.ts';

const encode = (value: unknown): Uint8Array<ArrayBuffer> => new TextEncoder().encode(JSON.stringify(value));
const base64URL = (bytes: ArrayBuffer | Uint8Array): string =>
  Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString('base64url');

/** The service under test, as Accounts knows it. */
export interface TestService {
  /** Its own origin: a public one, where only a session of Accounts signs anyone in. */
  origin: string;
  clientId: string;
  /** The resource its access tokens are bound to. */
  audience: string;
}

let issuers = 0;

/**
 * An Accounts service for the tests: it answers discovery, its keys, UserInfo and the profiles of whoever signs in, and
 * gives out the session cookies and access tokens `service` accepts. `stop` takes it down in a way of the test's choice. Each one is
 * an issuer of its own, as the relying party keeps what it learned of an issuer. The `env` it returns is the one given,
 * with the settings that sign in through this Accounts.
 */
export async function startTestAccounts<Env extends object>(env: Env, service: TestService) {
  const origin = `https://accounts-${(issuers += 1)}.example`;
  const issuer = `${origin}/api/auth`;
  const signing = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const publicKey = await crypto.subtle.exportKey('jwk', signing.publicKey);
  let outage: ((request: Request) => Promise<Response>) | undefined;
  /** The paths asked for, in order. */
  const asked: string[] = [];
  /** The guests merged into each account, by subject. */
  const linked = new Map<string, string[]>();

  async function answer(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    asked.push(pathname);
    if (outage !== undefined) return outage(request);
    if (pathname === '/api/auth/.well-known/openid-configuration')
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/oauth2/authorize`,
        token_endpoint: `${issuer}/oauth2/token`,
        jwks_uri: `${issuer}/jwks`,
        userinfo_endpoint: `${issuer}/oauth2/userinfo`,
      });
    if (pathname === '/api/auth/oauth2/userinfo') {
      const payload = request.headers.get('authorization')?.split('.')[1];
      if (payload === undefined) return Response.json({ error: 'invalid_token' }, { status: 401 });
      const { sub } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { sub: string };
      return Response.json({ sub, [LINKED_GUESTS_CLAIM]: linked.get(sub) ?? [] } satisfies UserInfoClaims & {
        sub: string;
      });
    }
    if (pathname === '/api/auth/jwks') return Response.json({ keys: [{ ...publicKey, kid: 'test', use: 'sig' }] });
    const subject = pathname.split('/').at(-1)!;
    const handle = subject.replaceAll('-', '_');
    return Response.json({
      handle,
      displayName: subject,
      avatarURL: `${origin}/profiles/${handle}/avatar?v=g`,
    } satisfies PublicProfile);
  }

  const settings = {
    AUTH_ISSUER: issuer,
    PUBLIC_ORIGIN: service.origin,
    OIDC_CLIENT_ID: service.clientId,
    SESSION_SECRET: 'session-secret-with-at-least-32-characters',
    API_AUDIENCE: service.audience,
    ACCOUNTS: { fetch: answer },
  } satisfies OIDCEnv;

  const lifetime = () => {
    const iat = Math.floor(Date.now() / 1000);
    return { iat, exp: iat + 600 };
  };

  async function accessToken(sub: string): Promise<string> {
    const claims = {
      ...lifetime(),
      iss: issuer,
      aud: settings.API_AUDIENCE,
      sub,
      jti: crypto.randomUUID(),
      client_id: 'play',
      scope: API_SCOPE,
      name: sub,
      'https://be-music.app/anonymous': false,
      'https://be-music.app/passkeys': 0,
      'https://be-music.app/linked-guest-count': linked.get(sub)?.length ?? 0,
    } satisfies TokenClaims & Record<string, unknown>;
    const signed = [{ alg: 'RS256', typ: 'at+jwt', kid: 'test' }, claims].map((part) => base64URL(encode(part)));
    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      signing.privateKey,
      new TextEncoder().encode(signed.join('.')),
    );
    return [...signed, base64URL(signature)].join('.');
  }

  return {
    env: { ...env, ...settings } as Env & typeof settings,
    asked,
    /** Takes Accounts down: every request to it is answered by `how` until `resume`. */
    stop(how: (request: Request) => Promise<Response>): void {
      outage = how;
    },
    resume(): void {
      outage = undefined;
    },
    /** Merges `guests` into the account `sub`. What was given out before does not say so. */
    link(sub: string, ...guests: string[]): void {
      linked.set(sub, [...(linked.get(sub) ?? []), ...guests]);
    },
    /** The `cookie` header of a browser signed in to the service as `sub`: a session sealed as the callback does. */
    async cookie(sub: string, secret: string = settings.SESSION_SECRET): Promise<string> {
      const header = base64URL(encode({ alg: 'dir', enc: 'A256GCM' }));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
      const key = await crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const claims = {
        ...lifetime(),
        iss: issuer,
        aud: `${service.origin}:${service.clientId}`,
        subject: sub,
        name: sub,
        anonymous: false,
        linkedGuestCount: linked.get(sub)?.length ?? 0,
        accessToken: await accessToken(sub),
      };
      const sealed = new Uint8Array(
        await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(header) },
          key,
          encode(claims),
        ),
      );
      const parts = [header, '', base64URL(iv), base64URL(sealed.slice(0, -16)), base64URL(sealed.slice(-16))];
      return `__Host-be-music.session=${parts.join('.')}`;
    },
    /** The `authorization` header of an app that calls the API for `sub`. */
    async bearer(sub: string): Promise<string> {
      return `Bearer ${await accessToken(sub)}`;
    },
  };
}
