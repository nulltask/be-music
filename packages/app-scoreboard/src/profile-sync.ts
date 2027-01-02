import { ISSUER_TIMEOUT_MS, IssuerUnavailableError } from '@be-music/service-auth-client';
import { and, eq } from 'drizzle-orm';
import type { Env } from './env.ts';
import { openDatabase } from './db/client.ts';
import { oidcIdentity, profile } from './db/schema.ts';
import { profileChange } from './moderation/profiles.ts';
import { followProfile } from './profiles.ts';

/** The public profile Accounts holds for `subject`. Throws {@link IssuerUnavailableError} without a usable answer. */
async function readAccountProfile(env: Env, issuer: string, subject: string) {
  const url = new URL(`/api/profiles/${encodeURIComponent(subject)}`, issuer);
  const request = new Request(url, { signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS) });
  let value: { handle?: unknown; displayName?: unknown; avatarURL?: unknown } | null;
  try {
    const response = await (env.ACCOUNTS ? env.ACCOUNTS.fetch(request) : fetch(request));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    value = await response.json();
  } catch (cause) {
    throw new IssuerUnavailableError('Accounts profile unavailable', { cause });
  }
  const { handle, displayName, avatarURL } = value ?? {};
  if (typeof handle !== 'string' || typeof displayName !== 'string' || typeof avatarURL !== 'string')
    throw new IssuerUnavailableError('Invalid Accounts profile');
  const avatar = URL.parse(avatarURL);
  if (avatar?.origin !== url.origin || !avatar.pathname.startsWith('/profiles/'))
    throw new IssuerUnavailableError('Invalid Accounts avatar');
  return { handle, displayName, avatar: avatar.href };
}

/**
 * Pull the authoritative public profile from Accounts; this never accepts caller-provided profile values. Throws
 * {@link IssuerUnavailableError} when Accounts does not give one.
 */
export async function syncAccountProfile(env: Env, subject: string, userId?: string): Promise<void> {
  if (!env.AUTH_ISSUER) return;
  const db = openDatabase(env.DB);
  if (!userId) {
    const mapping = await db.query.oidcIdentity.findFirst({
      where: and(eq(oidcIdentity.issuer, env.AUTH_ISSUER), eq(oidcIdentity.subject, subject)),
    });
    userId = mapping?.userId;
  }
  // A user who has never opened Scoreboard has no local projection to refresh yet.
  if (!userId) return;
  const { handle, displayName, avatar } = await readAccountProfile(env, env.AUTH_ISSUER, subject);
  const updated = await followProfile(db, userId, { handle, displayName });
  if (!updated.ok) throw new Error('Profile projection conflicts with Accounts');
  await db
    .update(profile)
    .set(profileChange({ avatarKey: avatar }))
    .where(eq(profile.userId, userId));
}
