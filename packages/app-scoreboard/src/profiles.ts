/** Local ranking projection. Accounts owns profile edits in OIDC deployments. */
import { generateHandle, normalizeDisplayName, normalizeHandle } from '@be-music/service-avatar';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { handleHistory, profile } from './db/schema.ts';
import { profileChange } from './moderation/profiles.ts';

const HANDLE_ATTEMPTS = 5;

/**
 * Creates the public profile of a new account with a generated handle (retrying on the rare collision). OAuth profile
 * names are never copied in; the player names themselves later.
 */
export async function createProfile(db: Database, userId: string, isAnonymous: boolean): Promise<void> {
  const existing = await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { userId: true } });
  if (existing !== undefined) return;
  for (let attempt = 0; attempt < HANDLE_ATTEMPTS; attempt += 1) {
    const handle = generateHandle();
    if (await isHandleTaken(db, handle, userId)) continue;
    const inserted = await db
      .insert(profile)
      .values({ userId, handle, displayName: isAnonymous ? 'Anonymous' : 'Player' })
      .onConflictDoNothing()
      .returning({ userId: profile.userId });
    if (inserted.length > 0) return;
    // Concurrent first requests may have inserted this player's profile with another generated handle.
    if (await db.query.profile.findFirst({ where: eq(profile.userId, userId), columns: { userId: true } })) return;
  }
  throw new Error('could not generate a unique handle');
}

/** Whether another account holds `handle`, now or as one of its former handles. */
async function isHandleTaken(db: Database, handle: string, userId: string): Promise<boolean> {
  const current = await db.query.profile.findFirst({
    where: and(eq(profile.handle, handle), ne(profile.userId, userId)),
    columns: { userId: true },
  });
  if (current !== undefined) return true;
  const former = await db.query.handleHistory.findFirst({
    where: and(eq(handleHistory.handle, handle), ne(handleHistory.userId, userId)),
    columns: { userId: true },
  });
  return former !== undefined;
}

export type ProfileUpdate = { handle?: string; displayName?: string };
export type ProfileUpdateResult =
  | { ok: true }
  | { ok: false; status: 400; error: 'invalid-handle' | 'invalid-display-name'; detail: string }
  | { ok: false; status: 404; error: 'not-found' }
  | { ok: false; status: 409; error: 'handle-taken' };

/**
 * Changes a player's handle and display name. The old handle is kept in `handle_history`: still reserved for the
 * player, and its pages redirect to the new one. Taking back a former handle of one's own removes it from the history.
 * How often a handle may change is for Accounts to decide; local development, without Accounts, has no such rule.
 */
export async function updateProfile(db: Database, userId: string, update: ProfileUpdate): Promise<ProfileUpdateResult> {
  const current = await db.query.profile.findFirst({ where: eq(profile.userId, userId) });
  if (current === undefined) return { ok: false, status: 404, error: 'not-found' };
  const changes: { handle?: string; displayName?: string } = {};
  if (update.handle !== undefined) {
    const checked = normalizeHandle(update.handle);
    if (!checked.ok) return { ok: false, status: 400, error: 'invalid-handle', detail: checked.reason };
    if (checked.handle !== current.handle) {
      if (await isHandleTaken(db, checked.handle, userId)) return { ok: false, status: 409, error: 'handle-taken' };
      changes.handle = checked.handle;
    }
  }
  if (update.displayName !== undefined) {
    const checked = normalizeDisplayName(update.displayName);
    if (!checked.ok) return { ok: false, status: 400, error: 'invalid-display-name', detail: checked.reason };
    changes.displayName = checked.displayName;
  }
  if (changes.handle === undefined && changes.displayName === undefined) return { ok: true };
  const newHandle = changes.handle;
  if (newHandle === undefined) {
    await db.update(profile).set(profileChange(changes)).where(eq(profile.userId, userId));
    return { ok: true };
  }
  try {
    await db.batch([
      db.insert(handleHistory).values({ handle: current.handle, userId }).onConflictDoNothing(),
      db.delete(handleHistory).where(and(eq(handleHistory.handle, newHandle), eq(handleHistory.userId, userId))),
      db
        .update(profile)
        .set({ handle: newHandle, ...profileChange({ displayName: changes.displayName }) })
        .where(eq(profile.userId, userId)),
    ]);
  } catch (error) {
    // Another account took the handle between the check and the write (the unique index refused it).
    if (String(error).includes('UNIQUE')) return { ok: false, status: 409, error: 'handle-taken' };
    throw error;
  }
  return { ok: true };
}

/**
 * Follows the profile Accounts gives an account. Accounts decides who holds a handle, and it frees one some time after
 * its account left it, or when it deletes or merges that account. This service hears of that only when the player
 * returns. So a player here who still holds the handle, now or as a former one, gives it up: their profile takes a
 * generated handle until their own next sync, and the avatar Accounts served under the handle goes with it.
 */
export async function followProfile(
  db: Database,
  userId: string,
  followed: Required<ProfileUpdate>,
): Promise<ProfileUpdateResult> {
  const updated = await updateProfile(db, userId, followed);
  if (updated.ok || updated.error !== 'handle-taken') return updated;
  const checked = normalizeHandle(followed.handle);
  if (!checked.ok) return updated;
  const { handle } = checked;
  await db.batch([
    db.delete(handleHistory).where(and(eq(handleHistory.handle, handle), ne(handleHistory.userId, userId))),
    db
      .update(profile)
      .set({
        handle: generateHandle(),
        avatarKey: sql`case when ${profile.avatarKey} like 'https://%' then null else ${profile.avatarKey} end`,
        withheld: sql`case when json_extract(${profile.withheld}, '$.avatarKey') like 'https://%'
          then json_set(${profile.withheld}, '$.avatarKey', null) else ${profile.withheld} end`,
      })
      .where(and(eq(profile.handle, handle), ne(profile.userId, userId))),
  ]);
  return updateProfile(db, userId, followed);
}

/** The current handle of whoever used `handle` before, for redirecting old player URLs. */
export async function resolveFormerHandle(db: Database, handle: string): Promise<string | undefined> {
  const [row] = await db
    .select({ handle: profile.handle })
    .from(handleHistory)
    .innerJoin(profile, eq(profile.userId, handleHistory.userId))
    .where(eq(handleHistory.handle, handle.toLowerCase()));
  return row?.handle;
}
