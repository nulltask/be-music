import { eq } from 'drizzle-orm';
import { refreshPlayedChartListings } from '../charts.ts';
import type { Database } from '../db/client.ts';
import { courseScore, score } from '../db/schema.ts';
import { recomputeBests } from '../scoring/bests.ts';
import { reassignChartFiles } from './chart-files.ts';

/**
 * Moves every play and every course run of one account to another, recomputes both accounts' personal bests, lists the
 * charts the receiver now counts towards and moves the chart files the account claims. Used when a guest is merged into
 * another account (docs/scoreboard.md section 3). The plays, the runs and the bests move in one transaction, so a merge
 * that fails partway is finished by the next one. It recomputes every best of the receiver rather than those on the
 * guest's charts: a list of charts read ahead of the transaction could miss a play stored since.
 */
export async function reassignScores(db: Database, fromUserId: string, toUserId: string): Promise<void> {
  // The guest will be deleted. Preserve outstanding reports even when the destination already reported
  // the same play. An unresolved report takes precedence over a dismissed one.
  await db.$client
    .prepare(`insert into score_report(score_id, reporter_id, reason, created_at, resolved_at, resolved_by)
    select score_id, ?, reason, created_at, resolved_at, resolved_by from score_report where reporter_id = ?
    on conflict(score_id, reporter_id) do update set reason = excluded.reason, created_at = excluded.created_at,
      resolved_at = null, resolved_by = null
    where score_report.resolved_at is not null and excluded.resolved_at is null`)
    .bind(toUserId, fromUserId)
    .run();
  const now = Date.now();
  const scope = { userIds: [fromUserId, toUserId] };
  await db.batch([
    db.update(score).set({ userId: toUserId }).where(eq(score.userId, fromUserId)),
    ...recomputeBests(db, 'chart', scope, now),
    db.update(courseScore).set({ userId: toUserId }).where(eq(courseScore.userId, fromUserId)),
    ...recomputeBests(db, 'course', scope, now),
  ]);
  await refreshPlayedChartListings(db, toUserId);
  await reassignChartFiles(db, fromUserId, toUserId, now);
}
