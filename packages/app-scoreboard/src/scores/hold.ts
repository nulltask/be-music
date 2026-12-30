import { and, eq, exists, isNull } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { score, scoreReport } from '../db/schema.ts';
import { recomputeBests } from '../scoring/bests.ts';

/**
 * Hides a reported play until a moderator releases it, and resolves its reports. The hold, the bests without the play
 * and the reports change in one transaction: a failure leaves the reports open and the play as it was.
 */
export async function holdReportedScore(db: Database, id: string, moderatorId: string, now: number): Promise<void> {
  const openReports = and(eq(scoreReport.scoreId, id), isNull(scoreReport.resolvedAt));
  await db.batch([
    db
      .update(score)
      .set({ hidden: true, moderated: true, updatedAt: new Date(now) })
      .where(and(eq(score.id, id), exists(db.select().from(scoreReport).where(openReports)))),
    ...recomputeBests(db, 'chart', { playId: id }, now),
    db
      .update(scoreReport)
      .set({ resolvedBy: moderatorId, resolvedAt: new Date(now) })
      .where(openReports),
  ]);
}
