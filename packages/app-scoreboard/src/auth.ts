import { errorReason } from '@be-music/service-auth-client/error-log';
import {
  handleAuth,
  IssuerUnavailableError,
  readAccess,
  readLinkedGuests,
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
import { mergeAccount } from './merge-account.ts';
import { resolveRivalLimit } from './rivals.ts';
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

/** Names the guests merged into the account of the request, as `readLinkedGuests` does. */
type LinkedGuests = () => Promise<readonly string[] | undefined>;

/**
 * The identity mapping, not email, connects an issuer/subject to a local player. `linkedGuests` is asked only when
 * Accounts has merged more guests into the account than are merged here.
 */
export async function syncIdentity(env: Env, identity: Identity, linkedGuests: LinkedGuests): Promise<string> {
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
  // An account never becomes a guest again: a guest merged during its own request is mapped to the account by now.
  if (!identity.anonymous)
    await db
      .update(user)
      .set({ isAnonymous: false, passkeyCount: identity.passkeys ?? 0 })
      .where(eq(user.id, mapped.userId));
  await createProfile(db, mapped.userId, identity.anonymous);
  if ((identity.linkedGuestCount ?? 0) > (previous?.linkedGuestCount ?? 0)) {
    try {
      await mergeLinkedGuests(env, identity.issuer, mapped.userId, linkedGuests);
    } catch (error) {
      if (!(error instanceof IssuerUnavailableError)) throw error;
      // Their plays stay with the guests until the next request, which asks again.
      console.warn(`Accounts did not name the guests to merge: ${errorReason(error)}`);
    }
  }
  await syncAccountProfile(env, identity.sub, mapped.userId);
  return mapped.userId;
}

/**
 * Merges the guests Accounts has merged into the account `userId`, then records how many there were, so that later
 * requests need not ask. One that fails on the way records nothing: the next request does the rest.
 */
async function mergeLinkedGuests(env: Env, issuer: string, userId: string, linkedGuests: LinkedGuests): Promise<void> {
  const subjects = await linkedGuests();
  // Accounts no longer takes the token of this request. One with a new token does it.
  if (subjects === undefined) return;
  const db = openDatabase(env.DB);
  for (const subject of subjects) {
    // A guest who never came here is mapped to the account right away. Its token may still arrive, and must not make a
    // player that nothing would merge any more.
    await db.insert(oidcIdentity).values({ issuer, subject, userId }).onConflictDoNothing();
    const guest = await db.query.oidcIdentity.findFirst({
      where: and(eq(oidcIdentity.issuer, issuer), eq(oidcIdentity.subject, subject)),
    });
    if (!guest || guest.userId === userId) continue;
    const account = await db.query.user.findFirst({ where: eq(user.id, guest.userId) });
    if (account?.isAnonymous !== true) continue;
    await mergeAccount(db, guest.userId, userId, { rivalLimit: resolveRivalLimit(env.RIVAL_LIMIT), retire: true });
  }
  await db.update(user).set({ linkedGuestCount: subjects.length }).where(eq(user.id, userId));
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
  const bearer = request.headers.get('authorization');
  const session = bearer === null ? await readSession(request, settings) : null;
  let identity = bearer === null ? session?.identity : await readAccess(request, settings);
  if (!identity) return null;
  identity = await currentIdentity(env, identity);
  if (!identity) return null;
  const accessToken = session?.accessToken ?? bearer!.replace(/^Bearer /i, '');
  const userId = await syncIdentity(env, identity, () => readLinkedGuests(accessToken, settings));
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
    console.warn(`Accounts could not confirm a sign-in: ${errorReason(error)}`);
    return { session: null, setCookies: [], accountsUnavailable: true };
  }
}
