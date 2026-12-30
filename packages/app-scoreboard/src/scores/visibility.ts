import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { score } from '../db/schema.ts';
import { recomputeBests } from '../scoring/bests.ts';

export type VisibilityChange =
  | { ok: true; hidden: boolean }
  | { ok: false; status: 403; error: 'not-your-score' | 'score-moderated' }
  | { ok: false; status: 404; error: 'not-found' };

/**
 * Hides one of a player's plays, or shows it again. A hidden play is kept, but leaves the rankings, the personal bests,
 * the figures and every list, and nobody else can open it; the player's bests on the chart are recomputed from the
 * plays still shown, in the same transaction. A play already as asked is written all the same, so a retry never answers
 * for bests it has not recomputed.
 */
export async function setScoreHidden(
  db: Database,
  scoreId: string,
  userId: string,
  hidden: boolean,
  now: number,
): Promise<VisibilityChange> {
  const found = await db.query.score.findFirst({
    where: eq(score.id, scoreId),
    columns: { userId: true },
  });
  if (found === undefined) return { ok: false, status: 404, error: 'not-found' };
  if (found.userId !== userId) return { ok: false, status: 403, error: 'not-your-score' };
  const [changed] = await db.batch([
    db
      .update(score)
      .set({ hidden })
      .where(and(eq(score.id, scoreId), eq(score.userId, userId), hidden ? undefined : eq(score.moderated, false)))
      .returning({ id: score.id }),
    ...recomputeBests(db, 'chart', { playId: scoreId }, now),
  ]);
  if (changed.length === 0) return { ok: false, status: 403, error: 'score-moderated' };
  return { ok: true, hidden };
}

/** Whether a viewer may see a play: anyone a shown one, only its player a hidden one. */
export function canSeeScore(found: { userId: string; hidden: boolean }, viewerId: string | undefined): boolean {
  return !found.hidden || found.userId === viewerId;
}
