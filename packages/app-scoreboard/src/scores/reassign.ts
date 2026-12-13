import { eq } from 'drizzle-orm';
import { refreshPlayedChartListings } from '../charts.ts';
import type { Database } from '../db/client.ts';
import { score } from '../db/schema.ts';
import { reassignCourseScores } from '../courses/bests.ts';
import { rebuildBestScores } from './bests.ts';

/**
 * Moves every play (and every course run) of one account to another, rebuilds the receiver's personal bests on the affected charts and lists
 * the charts the receiver now counts towards. Used when a guest is merged into another account (docs/scoreboard.md
 * section 3); the guest account's own best rows go with the account when Better Auth deletes
 * it.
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
  const moved = await db
    .update(score)
    .set({ userId: toUserId })
    .where(eq(score.userId, fromUserId))
    .returning({ chartFingerprint: score.chartFingerprint });
  const charts = [...new Set(moved.map((row) => row.chartFingerprint))];
  await rebuildBestScores(db, toUserId, charts, Date.now());
  await refreshPlayedChartListings(db, toUserId);
  await reassignCourseScores(db, fromUserId, toUserId);
}
