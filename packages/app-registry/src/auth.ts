import { errorReason } from '@be-music/service-auth-client/error-log';
import { handleAuth, ISSUER_TIMEOUT_MS, readAccess, readSession, type OIDCEnv } from '@be-music/service-auth-client';
import type { AccountProfile, Actor } from './context.ts';
import type { Env } from './env.ts';
import { Problem } from './http/problem.ts';

export function oidcEnv(env: Env): OIDCEnv | undefined {
  if (!env.AUTH_ISSUER || !env.PUBLIC_ORIGIN || !env.OIDC_CLIENT_ID || !env.SESSION_SECRET || !env.API_AUDIENCE) {
    return undefined;
  }
  return {
    AUTH_ISSUER: env.AUTH_ISSUER,
    PUBLIC_ORIGIN: env.PUBLIC_ORIGIN,
    OIDC_CLIENT_ID: env.OIDC_CLIENT_ID,
    SESSION_SECRET: env.SESSION_SECRET,
    API_AUDIENCE: env.API_AUDIENCE,
    ACCOUNTS: env.ACCOUNTS,
    SHARED_SIGN_IN_DOMAIN: env.SHARED_SIGN_IN_DOMAIN,
  };
}

/** The sign-in, callback, session and sign-out routes under `/api/auth/`, or null for any other request. */
export async function oidcRoutes(request: Request, env: Env): Promise<Response | null> {
  const settings = oidcEnv(env);
  return settings === undefined ? null : handleAuth(request, settings);
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The Account a local dev server signs every request in as: `DEV_ACCOUNT_SUB`, which only `.dev.vars` sets, and only
 * for a request to a loopback host. A deployed Worker has neither: its configuration never carries the variable, and
 * Cloudflare never routes a request for `localhost` to it, so the variable alone signs nobody in.
 */
export function localDeveloper(request: Request, env: Pick<Env, 'DEV_ACCOUNT_SUB'>): Actor | null {
  const sub = env.DEV_ACCOUNT_SUB?.trim();
  if (!sub || !LOOPBACK_HOSTS.has(new URL(request.url).hostname)) return null;
  return { sub, anonymous: false };
}

/**
 * The Account behind a request: an Accounts access token bound to this API (`Authorization: Bearer`, as the player
 * sends) or the host-only session of the author pages. Without the OIDC configuration, nobody is signed in. A local
 * dev server signs in its developer instead (`localDeveloper`). Throws `IssuerUnavailableError` while Accounts cannot
 * tell whether a token is valid.
 */
export async function authenticateRequest(request: Request, env: Env): Promise<Actor | null> {
  const developer = localDeveloper(request, env);
  if (developer !== null) return developer;
  const settings = oidcEnv(env);
  if (settings === undefined) return null;
  const identity = request.headers.has('authorization')
    ? await readAccess(request, settings)
    : ((await readSession(request, settings))?.identity ?? null);
  return identity === null ? null : { sub: identity.sub, anonymous: identity.anonymous };
}

/** The Accounts public profile of `sub`, through the Service Binding when there is one (as the Scoreboard reads it). */
export async function fetchAccountProfile(env: Env, sub: string): Promise<AccountProfile> {
  // The local developer has no Accounts profile to read: the Artist takes its handle from the variable.
  if (env.DEV_ACCOUNT_SUB !== undefined && sub === env.DEV_ACCOUNT_SUB.trim()) {
    const handle = /^[a-z0-9_-]{1,64}$/.test(sub) ? sub : 'local-dev';
    return { handle, displayName: 'Local developer' };
  }
  if (!env.AUTH_ISSUER) throw new Problem(503, 'accounts-unavailable', 'Accounts is not configured.');
  const request = new Request(new URL(`/api/profiles/${encodeURIComponent(sub)}`, env.AUTH_ISSUER), {
    signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS),
  });
  let response: Response;
  try {
    response = await (env.ACCOUNTS ? env.ACCOUNTS.fetch(request) : fetch(request));
  } catch (error) {
    console.warn(`Accounts did not answer for a profile: ${errorReason(error)}`);
    throw new Problem(503, 'accounts-unavailable', 'Accounts did not answer.');
  }
  if (!response.ok) throw new Problem(503, 'accounts-unavailable', 'Accounts did not return the profile.');
  const value = (await response.json().catch(() => null)) as {
    handle?: unknown;
    displayName?: unknown;
    avatarURL?: unknown;
  } | null;
  if (typeof value?.handle !== 'string' || typeof value.displayName !== 'string') {
    throw new Problem(503, 'accounts-unavailable', 'Accounts returned an unexpected profile.');
  }
  const avatarURL = accountAvatarURL(value.avatarURL, env.AUTH_ISSUER);
  return { handle: value.handle, displayName: value.displayName, ...(avatarURL === undefined ? {} : { avatarURL }) };
}

/**
 * The avatar address Accounts gave, kept only when it is an avatar on the Accounts origin: the page's policy lets
 * images load from there and nowhere else, as the Scoreboard accepts no other address either.
 */
export function accountAvatarURL(value: unknown, issuer: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const avatar = new URL(value);
    return avatar.origin === new URL(issuer).origin && /^\/profiles\/[^/]+\/avatar$/.test(avatar.pathname)
      ? avatar.href
      : undefined;
  } catch {
    return undefined;
  }
}
