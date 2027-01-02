import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { moderationAction } from '../db/schema.ts';
import type { ModerationAction, ModerationSubject } from './actions.ts';

/** Who acts, when, and the reason they give. */
export interface Moderation {
  moderatorId: string;
  /** For moderators only: the player never reads it. */
  note: string;
  now: number;
}

/**
 * The statement that writes an action into the history. `target` is the rest of a query, from its `from` on, with one
 * row when the action will change something and none otherwise; `playerId` is that row's player. Put it first in the
 * action's batch, so it reads what the action is about to change: one that changes nothing leaves no entry.
 */
export function recordAction(
  db: Database,
  { moderatorId, note, now }: Moderation,
  action: ModerationAction,
  subject: { kind: ModerationSubject; id: string },
  playerId: SQL,
  target: SQL,
) {
  // An insert from a select takes the columns in the order the schema lists them.
  return db
    .insert(moderationAction)
    .select(
      sql`select null, ${action}, ${subject.kind}, ${subject.id}, ${playerId}, ${moderatorId}, ${note}, ${now} ${target}`,
    );
}
