import { and, count, eq } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { avatarURL } from './avatars.ts';
import { refreshPlayedChartListings } from './charts.ts';
import { passkey, profile, user } from './db/schema.ts';
import { recountChartFileStatements } from './scores/chart-files.ts';

/** The signed-in player's own view of their account (`GET /api/v0/me`). */
export interface AccountSummary {
  handle: string;
  displayName: string;
  /** True for a guest: until the account has a way back in (a passkey, or a Discord / Google sign-in). */
  anonymous: boolean;
  passkeys: number;
  /** The player's icon: the uploaded one, or the generated one. */
  avatarUrl: string;
}

export async function loadAccount(db: Database, userId: string): Promise<AccountSummary | undefined> {
  const [[row], [{ passkeys }]] = await Promise.all([
    db
      .select({
        handle: profile.handle,
        displayName: profile.displayName,
        anonymous: user.isAnonymous,
        passkeyCount: user.passkeyCount,
        avatarKey: profile.avatarKey,
      })
      .from(user)
      .innerJoin(profile, eq(profile.userId, user.id))
      .where(eq(user.id, userId)),
    db.select({ passkeys: count() }).from(passkey).where(eq(passkey.userId, userId)),
  ]);
  if (row === undefined) return undefined;
  return {
    handle: row.handle,
    displayName: row.displayName,
    anonymous: row.anonymous === true,
    passkeys: row.passkeyCount ?? passkeys,
    avatarUrl: avatarURL(row.handle, row.avatarKey),
  };
}

/**
 * Turns a guest account into a regular one once it has a way back in (a passkey, or a Discord / Google sign-in): the
 * player can now sign back in on any device, so its plays are listed under its handle like everyone else's instead of
 * behind the "Guests" filter. The display
 * name generated for anonymous accounts becomes the regular default; a name the player chose is kept.
 */
export async function claimAccount(db: Database, userId: string, now = Date.now()): Promise<void> {
  await db.batch([
    db.update(user).set({ isAnonymous: false }).where(eq(user.id, userId)),
    db
      .update(profile)
      .set({ displayName: 'Player' })
      .where(and(eq(profile.userId, userId), eq(profile.displayName, 'Anonymous'))),
    // The player now counts towards listing the charts they played and confirming their files (the batch runs in order,
    // after the first update).
    refreshPlayedChartListings(db, userId),
    ...recountChartFileStatements(db, userId, now),
  ]);
}
