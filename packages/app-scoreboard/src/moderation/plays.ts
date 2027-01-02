import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { courseScore, score } from '../db/schema.ts';
import { recomputeBests } from '../scoring/bests.ts';
import type { PlaySubject } from './actions.ts';
import { recordAction, type Moderation } from './history.ts';
import { resolveReports } from './reports.ts';

const PLAYS = {
  score: { table: score, bests: 'chart' },
  'course-score': { table: courseScore, bests: 'course' },
} as const;

/**
 * Hides a play or a course run until a moderator releases it, and resolves its reports. The hold, the bests without the
 * play, the reports and the history change in one transaction: a failure leaves the reports open and the play as it was.
 */
export async function holdPlay(db: Database, kind: PlaySubject, id: string, moderation: Moderation): Promise<void> {
  const { table, bests } = PLAYS[kind];
  const free = and(eq(table.id, id), eq(table.moderated, false));
  await db.batch([
    recordAction(db, moderation, 'hold', { kind, id }, sql`user_id`, sql`from ${table} where ${free}`),
    db
      .update(table)
      // The hold outlasts a suspension of the player that hid the play first.
      .set({ hidden: true, moderated: true, withheld: false, updatedAt: new Date(moderation.now) })
      .where(free),
    ...recomputeBests(db, bests, { playId: id }, moderation.now),
    resolveReports(db, kind, id, moderation),
  ]);
}

/** Lifts a hold. The play stays hidden: nothing is published on the player's behalf, who can now show it again. */
export async function releasePlay(db: Database, kind: PlaySubject, id: string, moderation: Moderation): Promise<void> {
  const { table } = PLAYS[kind];
  const held = and(eq(table.id, id), eq(table.moderated, true));
  await db.batch([
    recordAction(db, moderation, 'release', { kind, id }, sql`user_id`, sql`from ${table} where ${held}`),
    db.update(table).set({ moderated: false }).where(held),
  ]);
}
