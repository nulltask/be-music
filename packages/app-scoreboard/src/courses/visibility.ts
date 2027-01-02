import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { courseScore } from '../db/schema.ts';
import { mayShow, type VisibilityChange } from '../scores/visibility.ts';
import { recomputeBests } from '../scoring/bests.ts';

/**
 * Hides one of a player's course runs, or shows it again, as `setScoreHidden` does for plays. A hidden run is kept, but
 * leaves the course rankings, the personal bests (the trophy best included), the figures and every list, and nobody
 * else can open it; the player's bests on the course are recomputed from the runs still shown.
 */
export async function setCourseScoreHidden(
  db: Database,
  courseScoreId: string,
  userId: string,
  hidden: boolean,
  now: number,
): Promise<VisibilityChange> {
  const found = await db.query.courseScore.findFirst({
    where: eq(courseScore.id, courseScoreId),
    columns: { userId: true },
  });
  if (found === undefined) return { ok: false, status: 404, error: 'not-found' };
  if (found.userId !== userId) return { ok: false, status: 403, error: 'not-your-score' };
  const [changed] = await db.batch([
    db
      .update(courseScore)
      .set({ hidden, withheld: false })
      .where(
        and(
          eq(courseScore.id, courseScoreId),
          eq(courseScore.userId, userId),
          hidden ? undefined : mayShow(courseScore, userId),
        ),
      )
      .returning({ id: courseScore.id }),
    ...recomputeBests(db, 'course', { playId: courseScoreId }, now),
  ]);
  if (changed.length === 0) return { ok: false, status: 403, error: 'score-moderated' };
  return { ok: true, hidden };
}
