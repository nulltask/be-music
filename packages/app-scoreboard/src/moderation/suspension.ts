import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Database } from '../db/client.ts';
import { courseScore, playerSuspension, score } from '../db/schema.ts';
import { recomputeBests } from '../scoring/bests.ts';
import { recordAction, type Moderation } from './history.ts';
import { resolveReports } from './reports.ts';

/** Whether a player is suspended: they submit no plays, and show none again. */
export async function isSuspended(db: Database, userId: string): Promise<boolean> {
  const found = await db.query.playerSuspension.findFirst({ where: eq(playerSuspension.userId, userId) });
  return found !== undefined;
}

const suspended = (userId: string) =>
  sql`exists (select 1 from ${playerSuspension} where ${playerSuspension.userId} = ${userId})`;

/** That `userId` is not suspended, for a statement that must not act for a suspended player. */
export const notSuspended = (userId: string) => sql`not ${suspended(userId)}`;

/**
 * The statements that hide the shown plays and runs of a player if they are suspended. Everything that reads plays
 * already leaves the hidden ones out; `withheld` tells these from those the player hid, for {@link liftSuspension}. Put
 * them in every batch that gives a player a play, before the bests are recomputed.
 */
export function withholdStatements(db: Database, userId: string) {
  return [score, courseScore].map((table) =>
    db
      .update(table)
      .set({ hidden: true, withheld: true })
      .where(and(eq(table.userId, userId), eq(table.hidden, false), suspended(userId))),
  );
}

/** Suspends a player, hides their plays and resolves the reports of their profile, in one transaction. */
export async function suspendPlayer(db: Database, userId: string, moderation: Moderation): Promise<void> {
  const { now } = moderation;
  const subject = { kind: 'player', id: userId } as const;
  const target = sql`from "user" where id = ${userId} and ${notSuspended(userId)}`;
  await db.batch([
    recordAction(db, moderation, 'suspend', subject, sql`id`, target),
    db
      .insert(playerSuspension)
      .select(sql`select id, ${now} ${target}`)
      .onConflictDoNothing(),
    ...withholdStatements(db, userId),
    ...recomputeAll(db, userId, now),
    resolveReports(db, 'player', userId, moderation),
  ]);
}

/** Lifts a suspension and shows the plays it hid. Those the player or a moderator hid stay hidden. */
export async function liftSuspension(db: Database, userId: string, moderation: Moderation): Promise<void> {
  await db.batch([
    recordAction(
      db,
      moderation,
      'lift-suspension',
      { kind: 'player', id: userId },
      sql`user_id`,
      sql`from ${playerSuspension} where user_id = ${userId}`,
    ),
    db.delete(playerSuspension).where(eq(playerSuspension.userId, userId)),
    ...[score, courseScore].map((table) =>
      db
        .update(table)
        .set({ hidden: false, withheld: false })
        .where(and(eq(table.userId, userId), eq(table.withheld, true))),
    ),
    ...recomputeAll(db, userId, moderation.now),
  ]);
}

const recomputeAll = (db: Database, userId: string, now: number): BatchItem<'sqlite'>[] => [
  ...recomputeBests(db, 'chart', { userIds: [userId] }, now),
  ...recomputeBests(db, 'course', { userIds: [userId] }, now),
];
