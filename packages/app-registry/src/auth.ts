import { handleAuth, readSession, verifyAccess, type OIDCEnv } from '@be-music/service-auth-client';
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
  };
}

/** The sign-in, callback, session and sign-out routes under `/api/auth/`, or null for any other request. */
export async function oidcRoutes(request: Request, env: Env): Promise<Response | null> {
  const settings = oidcEnv(env);
  return settings === undefined ? null : handleAuth(request, settings);
}

/**
 * The Account behind a request: an Accounts access token bound to this API (`Authorization: Bearer`, as the player
 * sends) or the host-only session of the author pages. Without the OIDC configuration, nobody is signed in.
 */
export async function authenticateRequest(request: Request, env: Env): Promise<Actor | null> {
  const settings = oidcEnv(env);
  if (settings === undefined) return null;
  const identity = request.headers.has('authorization')
    ? await verifyAccess(request, settings)
    : ((await readSession(request, settings))?.identity ?? null);
  return identity === null ? null : { sub: identity.sub, anonymous: identity.anonymous };
}

/** The Accounts public profile of `sub`, through the Service Binding when there is one (as the Scoreboard reads it). */
export async function fetchAccountProfile(env: Env, sub: string): Promise<AccountProfile> {
  if (!env.AUTH_ISSUER) throw new Problem(503, 'accounts-unavailable', 'Accounts is not configured.');
  const request = new Request(new URL(`/api/profiles/${encodeURIComponent(sub)}`, env.AUTH_ISSUER));
  let response: Response;
  try {
    response = await (env.ACCOUNTS ? env.ACCOUNTS.fetch(request) : fetch(request));
  } catch {
    throw new Problem(503, 'accounts-unavailable', 'Accounts did not answer.');
  }
  if (!response.ok) throw new Problem(503, 'accounts-unavailable', 'Accounts did not return the profile.');
  const value = (await response.json()) as { handle?: unknown; displayName?: unknown };
  if (typeof value.handle !== 'string' || typeof value.displayName !== 'string') {
    throw new Problem(503, 'accounts-unavailable', 'Accounts returned an unexpected profile.');
  }
  return { handle: value.handle, displayName: value.displayName };
}
