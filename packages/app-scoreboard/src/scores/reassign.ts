import { eq } from 'drizzle-orm';
import { refreshPlayedChartListings } from '../charts.ts';
import type { Database } from '../db/client.ts';
import { score } from '../db/schema.ts';
import { reassignCourseScores } from '../courses/bests.ts';
import { bestScoreRebuildStatements } from './bests.ts';
import { reassignChartFiles } from './chart-files.ts';

/**
 * Moves every play (and every course run) of one account to another, rebuilds the receiver's personal bests on the affected charts, lists
 * the charts the receiver now counts towards and moves the chart files the account claims. Used when a guest is merged into another account (docs/scoreboard.md
 * section 3); the guest account's own best rows go with the account when Better Auth deletes
 * it. Plays move in the transaction that rebuilds the bests, so a run that fails partway leaves the guest every play
 * whose bests are not rebuilt, and the next run finishes the merge.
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
  const charts = (
    await db
      .selectDistinct({ chartFingerprint: score.chartFingerprint })
      .from(score)
      .where(eq(score.userId, fromUserId))
  ).map((row) => row.chartFingerprint);
  if (charts.length > 0) {
    await db.batch([
      db.update(score).set({ userId: toUserId }).where(eq(score.userId, fromUserId)),
      ...(await bestScoreRebuildStatements(db, toUserId, [toUserId, fromUserId], charts, Date.now())),
    ]);
  }
  await refreshPlayedChartListings(db, toUserId);
  await reassignChartFiles(db, fromUserId, toUserId, Date.now());
  await reassignCourseScores(db, fromUserId, toUserId);
}
