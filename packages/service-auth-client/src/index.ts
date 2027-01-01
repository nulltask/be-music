import { errorReason } from './error-log.ts';
import * as oauth from 'oauth4webapi';
import { EncryptJWT, jwtDecrypt, jwtVerify, createRemoteJWKSet, customFetch } from 'jose';
import {
  isSharedSignInDomain,
  readSharedSignIn,
  SIGNED_OUT,
  sharedSignInSetCookie,
  type SharedSignIn,
} from './shared-sign-in.ts';
import { LINKED_GUESTS_CLAIM, type TokenClaims } from './claims.ts';
import { API_SCOPE, SIGN_IN_SCOPES } from './scopes.ts';
import { applySocialSignInMethod, CHOOSE_ACCOUNT_PARAM } from './social-sign-in.ts';

/** One relying party. Cookies never leave PUBLIC_ORIGIN; the issuer may be on an unrelated domain. */
export interface OIDCEnv {
  AUTH_ISSUER: string;
  PUBLIC_ORIGIN: string;
  OIDC_CLIENT_ID: string;
  /** A distinct random secret (at least 32 characters) for each service and environment. */
  SESSION_SECRET: string;
  /** The resource this service calls on behalf of its user. */
  API_AUDIENCE: string;
  /**
   * The Worker that runs the issuer, if this one has a Service Binding to it. Discovery, token and JWKS requests to
   * the issuer's origin then go through the binding instead of the public network, so they still work when the
   * issuer's host is behind Cloudflare Access (docs/services.md section 2). Without it they use `fetch`.
   */
  ACCOUNTS?: IssuerFetcher;
  /**
   * The site domain whose cookie carries the sign-in state Accounts and the services share
   * (`shared-sign-in.ts`), such as `be-music.app`. Unset, this service keeps only its own session.
   */
  SHARED_SIGN_IN_DOMAIN?: string;
}

/** The part of a Service Binding (`Fetcher`) the relying party uses. */
export interface IssuerFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Identity {
  issuer: string;
  sub: string;
  name: string;
  anonymous: boolean;
  /** How many guests Accounts has merged into this account; {@link readLinkedGuests} names them. */
  linkedGuestCount?: number;
  passkeys?: number;
}
/**
 * What Accounts answers `GET /api/profiles/{sub}` with, which the services show the player by. Accounts and the test
 * Accounts of the services both answer by this type, so a field renamed at one end fails at the other.
 */
export interface PublicProfile {
  handle: string;
  displayName: string;
  /** An address on the Accounts origin: `/profiles/{handle}/avatar`. */
  avatarURL: string;
}
export interface LoginSession {
  identity: Identity;
  accessToken: string;
  expiresAt: number;
}
const SESSION_COOKIE = '__Host-be-music.session';
/** The start of every sign-in cookie's name; each sign-in has its own (`transactionCookie`). */
const TRANSACTION_PREFIX = '__Host-be-music.oidc.';
/** Sign-ins a browser may have in flight at once; more than this and the stale ones are dropped. */
const MAX_TRANSACTIONS = 4;
/**
 * How long a sign-in may take, in seconds. Accounts' own request ends after ten minutes, but its pages make it again for
 * a user who takes longer (the sign-in page, the welcome of a new account), so its state here must outlast them.
 */
const TRANSACTION_SECONDS = 3600;
const SSO_CHECK_COOKIE = '__Host-be-music.sso-check';
/**
 * The header `GET /api/auth/get-session` sets, to `available`, when it answers `null` but someone is signed in on
 * another host and a silent sign-in has not failed under that sign-in. A page then navigates to
 * {@link silentSignInPath} to pick the sign-in up.
 */
export const SILENT_SIGN_IN_HEADER = 'be-music-sign-in';
/** The path that starts a silent sign-in and comes back to `returnTo`, a local path. */
export function silentSignInPath(returnTo: string): string {
  return `/api/auth/sign-in?${new URLSearchParams({ automatic: '1', returnTo: returnPath(returnTo) })}`;
}
/** How long one question to the issuer may take while a request waits for the answer. */
export const ISSUER_TIMEOUT_MS = 5000;
/**
 * The issuer did not answer, or not usably, so nobody can say whose request this is. It is not an invalid credential:
 * the same request may be accepted once the issuer answers again.
 */
export class IssuerUnavailableError extends Error {
  override readonly name = 'IssuerUnavailableError';
}
const servers = new Map<string, oauth.AuthorizationServer>();
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function validateEnv(env: OIDCEnv): void {
  for (const value of [env.AUTH_ISSUER, env.PUBLIC_ORIGIN, env.API_AUDIENCE]) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error('OIDC endpoints must be configured HTTPS URLs');
    }
  }
  if (new URL(env.PUBLIC_ORIGIN).origin !== env.PUBLIC_ORIGIN || env.SESSION_SECRET.length < 32) {
    throw new Error('Invalid relying-party configuration');
  }
  const domain = env.SHARED_SIGN_IN_DOMAIN;
  const host = new URL(env.PUBLIC_ORIGIN).hostname;
  if (domain && (!isSharedSignInDomain(domain) || (host !== domain && !host.endsWith(`.${domain}`))))
    throw new Error('SHARED_SIGN_IN_DOMAIN must be the domain PUBLIC_ORIGIN is on');
}
/** Fetch requests to the issuer's origin through `ACCOUNTS` when it is bound; anything else uses `fetch`. */
function issuerFetch(env: Pick<OIDCEnv, 'AUTH_ISSUER' | 'ACCOUNTS'>) {
  const binding = env.ACCOUNTS;
  const origin = new URL(env.AUTH_ISSUER).origin;
  return (url: string, init: RequestInit): Promise<Response> =>
    binding && new URL(url).origin === origin ? binding.fetch(new Request(url, init)) : fetch(url, init);
}
async function server(env: OIDCEnv): Promise<oauth.AuthorizationServer> {
  validateEnv(env);
  const cached = servers.get(env.AUTH_ISSUER);
  if (cached) return cached;
  const issuer = new URL(env.AUTH_ISSUER);
  const metadata = await oauth.processDiscoveryResponse(
    issuer,
    await oauth.discoveryRequest(issuer, {
      [oauth.customFetch]: issuerFetch(env),
      signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS),
    }),
  );
  servers.set(env.AUTH_ISSUER, metadata);
  return metadata;
}
function keys(env: OIDCEnv, url: string) {
  let result = keySets.get(url);
  if (!result) {
    result = createRemoteJWKSet(new URL(url), { [customFetch]: issuerFetch(env) });
    keySets.set(url, result);
  }
  return result;
}
async function encryptionKey(env: OIDCEnv): Promise<Uint8Array> {
  validateEnv(env);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.SESSION_SECRET)));
}
function cookieValue(request: Request, name: string): string | undefined {
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}
/**
 * The longest name and value a browser keeps together, in bytes. It drops a longer cookie without a word, and the page
 * that set it cannot tell: a session that is lost this way would send every page through another silent sign-in.
 */
const MAX_COOKIE_BYTES = 4096;
/** Whether a browser keeps the cookie. Everything a service puts in one is ASCII, so its length is its size. */
function fitsCookie(name: string, value: string): boolean {
  return name.length + 1 + value.length <= MAX_COOKIE_BYTES;
}
/** A `Set-Cookie` value. Throws for a cookie no browser would keep. */
function cookie(name: string, value: string, maxAge: number): string {
  if (!fitsCookie(name, value)) throw new Error(`The cookie ${name} is too large: ${value.length} bytes`);
  return `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}
/**
 * The cookie that holds one sign-in's state, nonce and verifier, named by its state. Each sign-in has its own, so two
 * running at once (two tabs, or a page and a renewal frame) never overwrite each other's. A state that is not a
 * random state's shape names no cookie.
 */
function transactionCookie(state: string): string | undefined {
  return /^[\w-]{1,128}$/.test(state) ? TRANSACTION_PREFIX + state : undefined;
}
/** The names of the sign-in cookies a request carries. */
function transactionCookies(request: Request): string[] {
  return (request.headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim().split('=', 1)[0]!)
    .filter((name) => name.startsWith(TRANSACTION_PREFIX));
}
async function seal(env: OIDCEnv, payload: Record<string, unknown>, seconds: number): Promise<string> {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer(env.AUTH_ISSUER)
    .setAudience(`${env.PUBLIC_ORIGIN}:${env.OIDC_CLIENT_ID}`)
    .setIssuedAt()
    .setExpirationTime(`${seconds}s`)
    .encrypt(await encryptionKey(env));
}
async function unseal(env: OIDCEnv, token: string) {
  return (
    await jwtDecrypt(token, await encryptionKey(env), {
      issuer: env.AUTH_ISSUER,
      audience: `${env.PUBLIC_ORIGIN}:${env.OIDC_CLIENT_ID}`,
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    })
  ).payload;
}
/**
 * Only local paths can be used as the post-login destination. The answer is the parsed path, whose dot segments are
 * resolved, so it is checked for a leading `//` again.
 */
export function returnPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /\p{Cc}|\s/u.test(value))
    return '/';
  const target = new URL(value, 'https://return.invalid');
  if (target.origin !== 'https://return.invalid' || target.pathname.startsWith('//')) return '/';
  return target.pathname + target.search + target.hash;
}
/**
 * The pause a failed silent sign-in leaves: tied to the shared sign-in it was tried under, so a sign-in on another
 * host is picked up at once instead of after the pause.
 */
function failedCheck(shared: SharedSignIn): string {
  return shared?.state === 'signed-in' ? `checked.${shared.fingerprint}` : 'checked';
}
/**
 * Whether silent sign-ins are paused. A sign-in on another host ends the pause an explicit sign-out or an attempt
 * under an earlier sign-in set.
 */
function silentSignInPaused(request: Request, shared: SharedSignIn): boolean {
  const check = cookieValue(request, SSO_CHECK_COOKIE);
  if (!check) return false;
  return shared?.state !== 'signed-in' || check === failedCheck(shared);
}
/** What the site's shared cookie says about the sign-in, if this service shares one. */
function sharedSignIn(request: Request, env: OIDCEnv): SharedSignIn {
  return readSharedSignIn(request.headers.get('cookie'), env.SHARED_SIGN_IN_DOMAIN);
}
/**
 * Read only the relying party's encrypted, host-only session. Invalid or expired cookies are signed out, and so is a
 * session the shared sign-in state has moved past: someone signed out on another host, or signed in again.
 */
export async function readSession(request: Request, env: OIDCEnv): Promise<LoginSession | null> {
  if (new URL(request.url).origin !== env.PUBLIC_ORIGIN) return null;
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  const shared = sharedSignIn(request, env);
  if (shared?.state === 'signed-out') return null;
  try {
    const data = await unseal(env, token);
    if (typeof data.subject !== 'string' || typeof data.accessToken !== 'string' || typeof data.exp !== 'number')
      return null;
    // A session made under another sign-in, or before the shared cookie existed, is replaced by a silent sign-in.
    if (shared !== undefined && data.signIn !== shared.fingerprint) return null;
    return {
      identity: {
        issuer: env.AUTH_ISSUER,
        sub: data.subject,
        name: typeof data.name === 'string' ? data.name : 'Player',
        anonymous: data.anonymous === true,
        passkeys: typeof data.passkeys === 'number' ? data.passkeys : 0,
        linkedGuestCount: typeof data.linkedGuestCount === 'number' ? data.linkedGuestCount : 0,
      },
      accessToken: data.accessToken,
      expiresAt: data.exp * 1000,
    };
  } catch {
    return null;
  }
}
function identityFromClaims(
  claims: { iss?: string; sub?: string } & { readonly [Claim in keyof TokenClaims]?: unknown },
  issuer: string,
): Identity {
  if (claims.iss !== issuer || !claims.sub) throw new Error('Invalid identity');
  const passkeys = claims['https://be-music.app/passkeys'];
  const linkedGuestCount = claims['https://be-music.app/linked-guest-count'];
  return {
    issuer,
    sub: claims.sub,
    name: typeof claims.name === 'string' ? claims.name : 'Player',
    anonymous: claims['https://be-music.app/anonymous'] === true,
    passkeys: typeof passkeys === 'number' ? passkeys : 0,
    linkedGuestCount: typeof linkedGuestCount === 'number' ? linkedGuestCount : 0,
  };
}
/**
 * Verify a resource-bound access token, never an ID token, before accepting cross-service API requests. Null for a
 * token that is not valid; throws {@link IssuerUnavailableError} when the issuer's metadata or keys, which tell a valid
 * token from another, cannot be read.
 */
export async function readAccess(request: Request, env: OIDCEnv): Promise<Identity | null> {
  if (!/^Bearer /i.test(request.headers.get('authorization') ?? '')) return null;
  let issuer: oauth.AuthorizationServer;
  try {
    issuer = await server(env);
  } catch (cause) {
    throw new IssuerUnavailableError('The issuer’s metadata could not be read', { cause });
  }
  let keysRead = true;
  const readKeys = async (url: string, init: RequestInit): Promise<Response> => {
    keysRead = false;
    const response = await issuerFetch(env)(url, init);
    keysRead = response.ok;
    return response;
  };
  try {
    const claims = await oauth.validateJwtAccessToken(issuer, request, env.API_AUDIENCE, {
      [oauth.customFetch]: readKeys,
      signal: () => AbortSignal.timeout(ISSUER_TIMEOUT_MS),
    });
    const scopes = typeof claims.scope === 'string' ? claims.scope.split(' ') : [];
    if (!scopes.includes(API_SCOPE)) return null;
    return identityFromClaims(claims, env.AUTH_ISSUER);
  } catch (cause) {
    if (!keysRead) throw new IssuerUnavailableError('The issuer’s keys could not be read', { cause });
    return null;
  }
}
/**
 * The guests Accounts has merged into the account `accessToken` is of, by subject, from its UserInfo answer. The token
 * is all the proof there is: nobody else learns of them. Undefined when Accounts no longer takes the token, as after
 * the user signed out there; throws {@link IssuerUnavailableError} when it does not answer. Ask only for an identity
 * whose `linkedGuestCount` says there is something to learn.
 */
export async function readLinkedGuests(accessToken: string, env: OIDCEnv): Promise<readonly string[] | undefined> {
  let claims: Record<string, unknown> | null;
  try {
    const { userinfo_endpoint: endpoint } = await server(env);
    if (endpoint === undefined) throw new Error('The issuer has no UserInfo endpoint');
    const response = await issuerFetch(env)(endpoint, {
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
      signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS),
    });
    if ([400, 401, 403].includes(response.status)) return undefined;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    claims = await response.json();
  } catch (cause) {
    throw new IssuerUnavailableError('The issuer did not name the linked guests', { cause });
  }
  const guests = claims?.[LINKED_GUESTS_CLAIM];
  if (!Array.isArray(guests)) throw new IssuerUnavailableError('The issuer’s UserInfo names no linked guests');
  return guests.filter((guest): guest is string => typeof guest === 'string' && guest !== '');
}
/**
 * Start a silent sign-in for a page navigation that has no session but could pick one up, or decline a speculative
 * load of such a page. Anything else returns null and is served as it is.
 */
async function navigationSignIn(request: Request, env: OIDCEnv, url: URL): Promise<Response | null> {
  const shared = sharedSignIn(request, env);
  // Only top-level browser documents can start SSO; never redirect APIs, embeds, assets or prefetches.
  if (
    url.origin !== env.PUBLIC_ORIGIN ||
    request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    request.headers.get('sec-fetch-mode') !== 'navigate' ||
    request.headers.get('sec-fetch-dest') !== 'document' ||
    !request.headers.get('accept')?.includes('text/html') ||
    // Signed out on some host: nothing to pick up until someone signs in again.
    shared?.state === 'signed-out' ||
    silentSignInPaused(request, shared) ||
    (await readSession(request, env))
  )
    return null;
  // A speculative load (the address bar's prerender, a hovered link) must not start a sign-in, yet the page it
  // fetched would be shown signed out once the user goes there. Decline it: the browser drops a speculation that is
  // not a success and navigates for real, which starts the silent sign-in. Not a 5xx, which monitoring takes for a fault
  // (docs/services.md section 7).
  if (request.headers.has('purpose') || request.headers.has('sec-purpose'))
    return new Response(null, { status: 403, headers: { 'cache-control': 'no-store' } });
  const start = new URL('/api/auth/sign-in', env.PUBLIC_ORIGIN);
  start.searchParams.set('automatic', '1');
  start.searchParams.set('returnTo', url.pathname + url.search);
  try {
    // With the cookies, which say what sign-ins are open and whose sign-in a pause is of.
    return await handleAuth(new Request(start, { headers: { cookie: request.headers.get('cookie') ?? '' } }), env);
  } catch (error) {
    // An unavailable identity provider must not prevent browsing public pages.
    console.warn(`A silent sign-in could not be started: ${errorReason(error)}`);
    return null;
  }
}
/** Handle local sign-in/callback/session/sign-out routes. No token is returned to browser JavaScript. */
export async function handleAuth(request: Request, env: OIDCEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/auth/')) return navigationSignIn(request, env, url);
  validateEnv(env);
  if (url.origin !== env.PUBLIC_ORIGIN) return new Response('Unknown origin', { status: 400 });
  const headers = new Headers({ 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' });
  const reply = (body: unknown, status = 200) => {
    headers.set('content-type', 'application/json');
    return new Response(JSON.stringify(body), { status, headers });
  };
  if (url.pathname === '/api/auth/get-session' && request.method === 'GET') {
    const session = await readSession(request, env);
    // A page that did not come through the Worker (a service worker's cached shell, a page restored from the
    // back-forward cache) missed the silent sign-in a navigation starts; tell it one would succeed.
    const shared = sharedSignIn(request, env);
    if (!session && shared?.state === 'signed-in' && !silentSignInPaused(request, shared))
      headers.set(SILENT_SIGN_IN_HEADER, 'available');
    const linkedGuestCount = session?.identity.linkedGuestCount ?? 0;
    return reply(
      session
        ? {
            user: {
              id: session.identity.sub,
              name: session.identity.name,
              isAnonymous: session.identity.anonymous,
              // For a page that kept something of its own for a guest: whether there are any to ask for.
              ...(linkedGuestCount > 0 ? { linkedGuestCount } : {}),
            },
            session: { expiresAt: new Date(session.expiresAt).toISOString() },
          }
        : null,
    );
  }
  if (url.pathname === '/api/auth/sign-out' && request.method === 'POST') {
    if (request.headers.get('origin') !== env.PUBLIC_ORIGIN) return reply({ error: 'invalid-origin' }, 403);
    headers.append('set-cookie', cookie(SESSION_COOKIE, '', 0));
    for (const name of transactionCookies(request)) headers.append('set-cookie', cookie(name, '', 0));
    // Respect an explicit app sign-out until the user starts sign-in again.
    headers.append('set-cookie', cookie(SSO_CHECK_COOKIE, 'signed-out', 86400));
    // Sign out of every host: Accounts ends its session on the next request, and the services stop counting theirs.
    if (env.SHARED_SIGN_IN_DOMAIN)
      headers.append('set-cookie', sharedSignInSetCookie(env.SHARED_SIGN_IN_DOMAIN, SIGNED_OUT));
    // Native forms can return to a local page without requiring browser JavaScript.
    if (url.searchParams.has('returnTo')) {
      headers.set('location', returnPath(url.searchParams.get('returnTo')));
      return new Response(null, { status: 303, headers });
    }
    return reply({ success: true });
  }
  if (url.pathname === '/api/auth/manage' && request.method === 'GET') {
    headers.set('location', new URL('/account', env.AUTH_ISSUER).href);
    return new Response(null, { status: 302, headers });
  }
  if (url.pathname === '/api/auth/sign-in' && request.method === 'GET') {
    const automatic = url.searchParams.get('automatic') === '1';
    const as = await server(env);
    const state = oauth.generateRandomState();
    const nonce = oauth.generateRandomNonce();
    const verifier = oauth.generateRandomCodeVerifier();
    const target = new URL(as.authorization_endpoint!);
    target.search = new URLSearchParams({
      client_id: env.OIDC_CLIENT_ID,
      redirect_uri: `${env.PUBLIC_ORIGIN}/api/auth/callback`,
      response_type: 'code',
      scope: SIGN_IN_SCOPES.join(' '),
      resource: env.API_AUDIENCE,
      state,
      nonce,
      code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
    }).toString();
    if (automatic) target.searchParams.set('prompt', 'none');
    else {
      applySocialSignInMethod(target, url.searchParams.get('method'));
      if (url.searchParams.has(CHOOSE_ACCOUNT_PARAM)) target.searchParams.set(CHOOSE_ACCOUNT_PARAM, '1');
    }
    // Starting a sign-in by hand ends the pause an explicit sign-out or a failed attempt set. A silent attempt sets
    // no pause of its own: a navigation in another tab while it runs tries too, with its own transaction. Only an
    // attempt that fails pauses the next ones (see the callback), which also ends a loop if the provider fails.
    if (!automatic && cookieValue(request, SSO_CHECK_COOKIE))
      headers.append('set-cookie', cookie(SSO_CHECK_COOKIE, '', 0));
    // Abandoned sign-ins expire on their own; past a few at once, drop them rather than grow every request.
    const open = transactionCookies(request);
    if (open.length >= MAX_TRANSACTIONS) for (const name of open) headers.append('set-cookie', cookie(name, '', 0));
    const returnTo = returnPath(url.searchParams.get('returnTo'));
    const name = transactionCookie(state)!;
    const transaction = (returnTo: string) =>
      seal(env, { state, nonce, verifier, automatic, returnTo }, TRANSACTION_SECONDS);
    let sealed = await transaction(returnTo);
    if (!fitsCookie(name, sealed)) {
      // An address too long to come back to. The user asked for that page and not for a sign-in: show it signed out.
      if (automatic) {
        headers.append('set-cookie', cookie(SSO_CHECK_COOKIE, failedCheck(sharedSignIn(request, env)), 60));
        headers.set('location', returnTo);
        return new Response(null, { status: 302, headers });
      }
      sealed = await transaction('/');
    }
    headers.append('set-cookie', cookie(name, sealed, TRANSACTION_SECONDS));
    headers.set('location', target.href);
    return new Response(null, { status: 302, headers });
  }
  if (url.pathname === '/api/auth/callback' && request.method === 'GET') {
    const shared = sharedSignIn(request, env);
    const name = transactionCookie(url.searchParams.get('state') ?? '');
    if (name !== undefined) headers.append('set-cookie', cookie(name, '', 0));
    /** Where a silent sign-in goes back to; undefined for one the user started. */
    let silentReturn: string | undefined;
    try {
      const transaction = await unseal(env, (name === undefined ? undefined : cookieValue(request, name)) ?? '');
      if (
        typeof transaction.state !== 'string' ||
        typeof transaction.nonce !== 'string' ||
        typeof transaction.verifier !== 'string'
      )
        throw new Error('Invalid transaction');
      const returnTo = returnPath(typeof transaction.returnTo === 'string' ? transaction.returnTo : null);
      if (transaction.automatic === true) silentReturn = returnTo;
      const as = await server(env);
      const client = {
        client_id: env.OIDC_CLIENT_ID,
        token_endpoint_auth_method: 'none',
        id_token_signed_response_alg: 'RS256',
      };
      let params: URLSearchParams;
      try {
        params = oauth.validateAuthResponse(as, client, url, transaction.state);
      } catch (error) {
        if (
          transaction.automatic === true &&
          error instanceof oauth.AuthorizationResponseError &&
          ['login_required', 'interaction_required', 'consent_required', 'account_selection_required'].includes(
            error.error,
          )
        ) {
          // No Accounts session: pause silent attempts for a minute instead of trying on every page.
          headers.append('set-cookie', cookie(SSO_CHECK_COOKIE, failedCheck(shared), 60));
          headers.set('location', returnTo);
          return new Response(null, { status: 302, headers });
        }
        throw error;
      }
      const tokenResponse = await oauth.authorizationCodeGrantRequest(
        as,
        client,
        oauth.None(),
        params,
        `${env.PUBLIC_ORIGIN}/api/auth/callback`,
        transaction.verifier,
        { additionalParameters: { resource: env.API_AUDIENCE }, [oauth.customFetch]: issuerFetch(env) },
      );
      const tokens = await oauth.processAuthorizationCodeResponse(as, client, tokenResponse, {
        expectedNonce: transaction.nonce,
        requireIdToken: true,
      });
      if (!tokens.id_token || !as.jwks_uri) throw new Error('Missing identity token');
      const verified = await jwtVerify(tokens.id_token, keys(env, as.jwks_uri), {
        issuer: env.AUTH_ISSUER,
        audience: env.OIDC_CLIENT_ID,
        algorithms: ['RS256'],
      });
      const identity = identityFromClaims(verified.payload, env.AUTH_ISSUER);
      const lifetime = Math.min(
        600,
        typeof tokens.expires_in === 'number' ? tokens.expires_in : 600,
        (verified.payload.exp ?? 0) - Math.floor(Date.now() / 1000),
      );
      if (lifetime <= 0) throw new Error('Expired identity');
      const accessRequest = new Request(`${env.API_AUDIENCE}/`, {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      });
      const access = await readAccess(accessRequest, env);
      if (!access || access.sub !== identity.sub) throw new Error('Invalid resource token');
      headers.append(
        'set-cookie',
        cookie(
          SESSION_COOKIE,
          await seal(
            env,
            {
              subject: identity.sub,
              name: identity.name,
              anonymous: identity.anonymous,
              linkedGuestCount: identity.linkedGuestCount,
              passkeys: identity.passkeys,
              accessToken: tokens.access_token,
              // The Accounts sign-in this session belongs to, as the shared cookie told it on the way back.
              signIn: shared?.state === 'signed-in' ? shared.fingerprint : undefined,
            },
            lifetime,
          ),
          lifetime,
        ),
      );
      headers.append('set-cookie', cookie(SSO_CHECK_COOKIE, '', 0));
      headers.set('location', returnTo);
      return new Response(null, { status: 302, headers });
    } catch (error) {
      console.warn(`A sign-in could not be finished: ${errorReason(error)}`);
      // Keep an unavailable provider or a lost transaction from sending every page through another attempt.
      // While someone is signed in, an older pause (an explicit sign-out, another sign-in) no longer holds: replace it.
      if (shared?.state === 'signed-in' || !cookieValue(request, SSO_CHECK_COOKIE))
        headers.append('set-cookie', cookie(SSO_CHECK_COOKIE, failedCheck(shared), 60));
      // The user asked for the page, not for a sign-in: show it signed out.
      if (silentReturn !== undefined) {
        headers.set('location', silentReturn);
        return new Response(null, { status: 302, headers });
      }
      return reply({ error: 'sign-in-failed', message: 'Sign-in could not be verified. Start again.' }, 400);
    }
  }
  return reply({ error: 'sign-in-required', signInURL: '/api/auth/sign-in' }, 401);
}
