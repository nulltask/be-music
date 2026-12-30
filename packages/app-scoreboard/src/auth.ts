import {
  handleAuth,
  IssuerUnavailableError,
  readAccess,
  readSession,
  type Identity,
  type OIDCEnv,
} from '@be-music/service-auth-client';
import { and, eq } from 'drizzle-orm';
import type { Env } from './env.ts';
import { loadSession as loadLegacySession } from './legacy-auth.ts';
import { openDatabase } from './db/client.ts';
import { oidcIdentity, user } from './db/schema.ts';
import { syncAccountProfile } from './profile-sync.ts';
import { claimAccount } from './accounts.ts';
import { createProfile } from './profiles.ts';
import { reassignScores } from './scores/reassign.ts';
export { createAuth, authSettings, hasSessionCookie, passOnSetCookies } from './legacy-auth.ts';

export function oidcEnv(env: Env): OIDCEnv {
  if (!env.AUTH_ISSUER || !env.PUBLIC_ORIGIN || !env.OIDC_CLIENT_ID || !env.SESSION_SECRET || !env.API_AUDIENCE)
    throw new Error('Incomplete OIDC configuration');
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
export async function oidcAuth(request: Request, env: Env): Promise<Response | null> {
  return handleAuth(request, oidcEnv(env));
}

/** The local ID a new player gets: one deterministic namespaced ID, so concurrent first requests agree on it. */
async function mirrorUserId(identity: Pick<Identity, 'issuer' | 'sub'>): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify([identity.issuer, identity.sub])),
  );
  return `oidc_${Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/** The identity mapping, not email, connects an issuer/subject to a local player. */
export async function syncIdentity(env: Env, identity: Identity): Promise<string> {
  const db = openDatabase(env.DB);
  let mapped = await db.query.oidcIdentity.findFirst({
    where: and(eq(oidcIdentity.issuer, identity.issuer), eq(oidcIdentity.subject, identity.sub)),
  });
  if (!mapped) {
    const id = await mirrorUserId(identity);
    await db.batch([
      db
        .insert(user)
        .values({
          id,
          name: 'Player',
          email: `${id}@identity.invalid`,
          emailVerified: false,
          isAnonymous: identity.anonymous,
        })
        .onConflictDoNothing(),
      db
        .insert(oidcIdentity)
        .values({ issuer: identity.issuer, subject: identity.sub, userId: id })
        .onConflictDoNothing(),
    ]);
    mapped = await db.query.oidcIdentity.findFirst({
      where: and(eq(oidcIdentity.issuer, identity.issuer), eq(oidcIdentity.subject, identity.sub)),
    });
  }
  if (!mapped) throw new Error('Identity synchronization failed');
  const previous = await db.query.user.findFirst({ where: eq(user.id, mapped.userId) });
  if (previous?.isAnonymous && !identity.anonymous) await claimAccount(db, mapped.userId);
  await db
    .update(user)
    .set({ isAnonymous: identity.anonymous, passkeyCount: identity.passkeys ?? 0 })
    .where(eq(user.id, mapped.userId));
  await createProfile(db, mapped.userId, identity.anonymous);
  for (const subject of identity.linkedGuests ?? []) {
    const guest = await db.query.oidcIdentity.findFirst({
      where: and(eq(oidcIdentity.issuer, identity.issuer), eq(oidcIdentity.subject, subject)),
    });
    if (!guest || guest.userId === mapped.userId) continue;
    const account = await db.query.user.findFirst({ where: eq(user.id, guest.userId) });
    if (account?.isAnonymous !== true) continue;
    await reassignScores(db, guest.userId, mapped.userId);
    // Keep the mapping as a tombstone: an old guest token must never recreate the same account. The guest goes in the
    // same transaction, as a mapping moved on its own would keep the next request from finishing the merge.
    await db.batch([
      db
        .update(oidcIdentity)
        .set({ userId: mapped.userId })
        .where(and(eq(oidcIdentity.issuer, identity.issuer), eq(oidcIdentity.subject, subject))),
      db.delete(user).where(eq(user.id, guest.userId)),
    ]);
  }
  await syncAccountProfile(env, identity.sub, mapped.userId);
  return mapped.userId;
}

/**
 * `identity` as the account is now: a token made while the account was a guest outlives that state by up to its
 * lifetime. Null when the guest was merged into another account, whose token it is not.
 */
export async function currentIdentity(env: Env, identity: Identity): Promise<Identity | null> {
  if (!identity.anonymous) return identity;
  const db = openDatabase(env.DB);
  const mapped = await db.query.oidcIdentity.findFirst({
    where: and(eq(oidcIdentity.issuer, identity.issuer), eq(oidcIdentity.subject, identity.sub)),
  });
  if (!mapped) return identity;
  const account = await db.query.user.findFirst({ where: eq(user.id, mapped.userId) });
  if (account?.isAnonymous !== false) return identity;
  // The mapping of a merged guest is a tombstone that names the other account. A migrated player's local ID is its
  // subject.
  const own = mapped.userId === identity.sub || mapped.userId === (await mirrorUserId(identity));
  return own ? { ...identity, anonymous: false, passkeys: account.passkeyCount ?? 0 } : null;
}

/** The player a request's session or access token names, once Accounts has confirmed them; null when it names nobody. */
async function loadAccountsSession(env: Env, request: Request) {
  const settings = oidcEnv(env);
  let identity: Identity | null | undefined = request.headers.has('authorization')
    ? await readAccess(request, settings)
    : (await readSession(request, settings))?.identity;
  if (!identity) return null;
  identity = await currentIdentity(env, identity);
  if (!identity) return null;
  const userId = await syncIdentity(env, identity);
  return {
    user: { id: userId, name: identity.name, isAnonymous: identity.anonymous },
    account: { sub: identity.sub, anonymous: identity.anonymous },
  };
}

/**
 * Who a request is from: `session` is null when nobody is signed in. It is null too while Accounts cannot be asked about
 * the sign-in the request brings, which `accountsUnavailable` tells: the request then reads what anyone may read, and
 * whatever needs the player answers that Accounts is unavailable instead of asking them to sign in.
 */
export async function loadSession(env: Env, request: Request) {
  if (!env.AUTH_ISSUER) {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname))
      return { session: null, setCookies: [], accountsUnavailable: false };
    return { ...(await loadLegacySession(env, request)), accountsUnavailable: false };
  }
  try {
    return { session: await loadAccountsSession(env, request), setCookies: [], accountsUnavailable: false };
  } catch (error) {
    if (!(error instanceof IssuerUnavailableError)) throw error;
    console.warn('Accounts could not confirm a sign-in', error);
    return { session: null, setCookies: [], accountsUnavailable: true };
  }
}
