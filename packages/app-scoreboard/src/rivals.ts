import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { avatarURL } from './avatars.ts';
import type { Database } from './db/client.ts';
import type { Cell } from './db/rows.ts';
import { profile, rival, rivalBlock, user } from './db/schema.ts';

/** Rivals one player may have unless the deployment sets `RIVAL_LIMIT` (docs/scoreboard.md section 9). */
export const DEFAULT_RIVAL_LIMIT = 100;

/** The rival limit a deployment configures: a positive whole number, or the default for anything else. */
export function resolveRivalLimit(configured: string | undefined): number {
  const limit = Number(configured);
  return Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_RIVAL_LIMIT;
}

/** A player as a rival or a block lists them. */
export interface RivalPlayer {
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarUrl: string;
  /** When the player was added (epoch ms). */
  since: number;
}

export type RivalChange =
  | { ok: true; created: boolean }
  | { ok: false; status: 400; error: 'cannot-rival-yourself' }
  | { ok: false; status: 403; error: 'rivals-not-allowed' }
  | { ok: false; status: 404; error: 'not-found' }
  | { ok: false; status: 409; error: 'rival-limit' };

export type RivalOrderChange =
  | { ok: true }
  | { ok: false; status: 400; error: 'invalid-rival-order' }
  | { ok: false; status: 409; error: 'rival-order-stale' };

export type BlockChange =
  | { ok: true; created: boolean }
  | { ok: false; status: 400; error: 'cannot-block-yourself' }
  | { ok: false; status: 404; error: 'not-found' };

const PLAYER_COLUMNS = {
  handle: profile.handle,
  displayName: profile.displayName,
  anonymous: user.isAnonymous,
  avatarKey: profile.avatarKey,
};

function toRivalPlayer(row: {
  handle: string;
  displayName: string;
  anonymous: boolean | null;
  avatarKey: string | null;
  since: Date;
}): RivalPlayer {
  return {
    handle: row.handle,
    displayName: row.displayName,
    anonymous: row.anonymous === true,
    avatarUrl: avatarURL(row.handle, row.avatarKey),
    since: row.since.getTime(),
  };
}

/** The player a handle names now (handles are stored in lower case). */
async function findPlayer(db: Database, handle: string) {
  const [found] = await db
    .select({ userId: profile.userId })
    .from(profile)
    .where(eq(profile.handle, handle.toLowerCase()));
  return found;
}

/** A player's rivals in the order they put them: a new rival goes last (`RIVAL_<n>` reads the n-th). */
export async function listRivals(db: Database, userId: string): Promise<RivalPlayer[]> {
  const rows = await db
    .select({ ...PLAYER_COLUMNS, since: rival.createdAt })
    .from(rival)
    .innerJoin(profile, eq(profile.userId, rival.rivalUserId))
    .innerJoin(user, eq(user.id, rival.rivalUserId))
    .where(eq(rival.userId, userId))
    .orderBy(asc(rival.position), asc(rival.createdAt), asc(profile.handle));
  return rows.map(toRivalPlayer);
}

/** A player who has someone as a rival, and whether that someone has them back. */
export interface RivalFollower extends RivalPlayer {
  mutual: boolean;
}

/**
 * The players who have `userId` as a rival, newest first, for that player's own eyes only: nobody else sees who follows
 * whom. `mutual` marks a follower `userId` has as a rival too.
 */
export async function listFollowers(db: Database, userId: string): Promise<RivalFollower[]> {
  const rows = await db
    .select({
      ...PLAYER_COLUMNS,
      since: rival.createdAt,
      mutual: sql<number>`exists (select 1 from rival as back
        where back.user_id = ${userId} and back.rival_user_id = ${rival.userId})`,
    })
    .from(rival)
    .innerJoin(profile, eq(profile.userId, rival.userId))
    .innerJoin(user, eq(user.id, rival.userId))
    .where(eq(rival.rivalUserId, userId))
    .orderBy(desc(rival.createdAt), asc(profile.handle));
  return rows.map((row) => ({ ...toRivalPlayer(row), mutual: Boolean(row.mutual) }));
}

/**
 * Puts a player's rivals in the order `handles` lists them. The list must name every rival once and nobody else:
 * a handle that is not a rival, or one named twice, is `invalid-rival-order`; a list that misses a rival, as one made
 * before a rival was added elsewhere would, is `rival-order-stale`.
 */
export async function setRivalOrder(
  db: Database,
  userId: string,
  handles: readonly string[],
): Promise<RivalOrderChange> {
  const wanted = handles.map((handle) => handle.toLowerCase());
  const rows = await db
    .select({ handle: profile.handle, rivalUserId: rival.rivalUserId })
    .from(rival)
    .innerJoin(profile, eq(profile.userId, rival.rivalUserId))
    .where(eq(rival.userId, userId));
  const idOf = new Map(rows.map((row) => [row.handle, row.rivalUserId]));
  if (new Set(wanted).size !== wanted.length || wanted.some((handle) => !idOf.has(handle))) {
    return { ok: false, status: 400, error: 'invalid-rival-order' };
  }
  if (wanted.length !== rows.length) return { ok: false, status: 409, error: 'rival-order-stale' };
  const [first, ...rest] = wanted.map((handle, position) =>
    db
      .update(rival)
      .set({ position })
      .where(and(eq(rival.userId, userId), eq(rival.rivalUserId, idOf.get(handle)!))),
  );
  if (first !== undefined) await db.batch([first, ...rest]);
  return { ok: true };
}

/** The handles of a player's rivals, for the rival buttons on ranking rows. */
export async function loadRivalHandles(db: Database, userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ handle: profile.handle })
    .from(rival)
    .innerJoin(profile, eq(profile.userId, rival.rivalUserId))
    .where(eq(rival.userId, userId));
  return new Set(rows.map((row) => row.handle));
}

/** The ids of a player's rivals, as a subquery for `IN`. */
export function rivalIdsOf(db: Database, userId: string) {
  return db.select({ id: rival.rivalUserId }).from(rival).where(eq(rival.userId, userId));
}

/** Whether a player lets others add them as a rival. */
export async function loadAllowRivals(db: Database, userId: string): Promise<boolean> {
  const [found] = await db.select({ allowRivals: profile.allowRivals }).from(profile).where(eq(profile.userId, userId));
  return found?.allowRivals ?? true;
}

/**
 * Adds the player `handle` names as a rival of `userId`. Nobody is asked or told: the rival's own setting and their
 * blocks decide, and both refuse with the same answer so a block cannot be told from the setting.
 */
export async function addRival(
  db: Database,
  userId: string,
  handle: string,
  options: { limit: number; now: number },
): Promise<RivalChange> {
  const target = await findPlayer(db, handle);
  if (target === undefined) return { ok: false, status: 404, error: 'not-found' };
  if (target.userId === userId) return { ok: false, status: 400, error: 'cannot-rival-yourself' };
  // Check permission and capacity in the write, so a concurrent block or opt-out cannot leave a follower.
  const added = await db.all(sql`
    insert into rival (user_id, rival_user_id, position, created_at)
    select ${userId}, p.user_id,
      coalesce((select max(position) + 1 from rival where user_id = ${userId}), 0), ${options.now}
    from profile p
    where p.user_id = ${target.userId} and p.allow_rivals = 1
      and not exists (select 1 from rival_block where user_id = p.user_id and blocked_user_id = ${userId})
      and (select count(*) from rival where user_id = ${userId}) < ${options.limit}
    on conflict do nothing returning user_id`);
  if (added.length > 0) return { ok: true, created: true };
  const [state] = await db.all<{ existing: number; blocked: number; allowed: Cell<'profile', 'allow_rivals'> }>(sql`
    select allow_rivals as allowed,
      exists (select 1 from rival where user_id = ${userId} and rival_user_id = p.user_id) as existing,
      exists (select 1 from rival_block where user_id = p.user_id and blocked_user_id = ${userId}) as blocked
    from profile p where p.user_id = ${target.userId}`);
  if (!state) return { ok: false, status: 404, error: 'not-found' };
  if (state.existing) return { ok: true, created: false };
  if (!state.allowed || state.blocked) return { ok: false, status: 403, error: 'rivals-not-allowed' };
  return { ok: false, status: 409, error: 'rival-limit' };
}

/** Removes a rival; removing one that is not there changes nothing. `false` when the handle names nobody. */
export async function removeRival(db: Database, userId: string, handle: string): Promise<boolean> {
  const target = await findPlayer(db, handle);
  if (target === undefined) return false;
  await db.delete(rival).where(and(eq(rival.userId, userId), eq(rival.rivalUserId, target.userId)));
  return true;
}

/**
 * Turns "others may add me as a rival" on or off. Turning it off also drops every player following this one, so
 * nobody keeps a rival who no longer allows it.
 */
export async function setAllowRivals(db: Database, userId: string, allow: boolean): Promise<void> {
  const update = db.update(profile).set({ allowRivals: allow }).where(eq(profile.userId, userId));
  if (allow) await update;
  else await db.batch([update, db.delete(rival).where(eq(rival.rivalUserId, userId))]);
}

/** The players a player blocks, oldest first. */
export async function listBlocks(db: Database, userId: string): Promise<RivalPlayer[]> {
  const rows = await db
    .select({ ...PLAYER_COLUMNS, since: rivalBlock.createdAt })
    .from(rivalBlock)
    .innerJoin(profile, eq(profile.userId, rivalBlock.blockedUserId))
    .innerJoin(user, eq(user.id, rivalBlock.blockedUserId))
    .where(eq(rivalBlock.userId, userId))
    .orderBy(asc(rivalBlock.createdAt), asc(profile.handle));
  return rows.map(toRivalPlayer);
}

/** Blocks a player: they lose `userId` as a rival and cannot add them again. */
export async function blockPlayer(db: Database, userId: string, handle: string, now: number): Promise<BlockChange> {
  const target = await findPlayer(db, handle);
  if (target === undefined) return { ok: false, status: 404, error: 'not-found' };
  if (target.userId === userId) return { ok: false, status: 400, error: 'cannot-block-yourself' };
  const [added] = await db.batch([
    db
      .insert(rivalBlock)
      .values({ userId, blockedUserId: target.userId, createdAt: new Date(now) })
      .onConflictDoNothing()
      .returning({ userId: rivalBlock.userId }),
    db.delete(rival).where(and(eq(rival.userId, target.userId), eq(rival.rivalUserId, userId))),
  ]);
  return { ok: true, created: added.length > 0 };
}

/** Lifts a block; `false` when the handle names nobody. The player is not made a rival again. */
export async function unblockPlayer(db: Database, userId: string, handle: string): Promise<boolean> {
  const target = await findPlayer(db, handle);
  if (target === undefined) return false;
  await db.delete(rivalBlock).where(and(eq(rivalBlock.userId, userId), eq(rivalBlock.blockedUserId, target.userId)));
  return true;
}

/** How a viewer stands to another player: whether that player is their rival, and whether they block them. */
export async function loadRivalRelation(
  db: Database,
  viewerId: string,
  playerId: string,
): Promise<{ rival: boolean; blocked: boolean }> {
  const [[asRival], [asBlock]] = await Promise.all([
    db
      .select({ userId: rival.userId })
      .from(rival)
      .where(and(eq(rival.userId, viewerId), eq(rival.rivalUserId, playerId))),
    db
      .select({ userId: rivalBlock.userId })
      .from(rivalBlock)
      .where(and(eq(rivalBlock.userId, viewerId), eq(rivalBlock.blockedUserId, playerId))),
  ]);
  return { rival: asRival !== undefined, blocked: asBlock !== undefined };
}
