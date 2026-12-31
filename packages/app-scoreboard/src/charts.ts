import { and, countDistinct, eq, gte, inArray } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { bestScore, chart, score, user } from './db/schema.ts';
import type { BestsScope } from './scoring/bests.ts';

/** Players a chart needs before it is listed publicly (docs/scoreboard.md section 7). */
export const LISTING_PLAYER_THRESHOLD = 2;

/**
 * Lists the charts in `scope` that enough players have a best on, as one statement however many charts that is. Only
 * accounts that are not anonymous count: anonymous accounts cost nothing to create, so two of them would let anyone
 * list an invented chart. Table matches are listed when aliases are stored. A listed chart stays listed.
 *
 * `recomputeBests` ends with it, so whatever gives a player a best on a chart also lists the chart. Only a change to who
 * counts, not to a best, needs a call of its own.
 */
export function listPlayedCharts(db: Database, scope: BestsScope) {
  const charts =
    'playId' in scope
      ? db.select({ chartFingerprint: score.chartFingerprint }).from(score).where(eq(score.id, scope.playId))
      : db
          .select({ chartFingerprint: bestScore.chartFingerprint })
          .from(bestScore)
          .where(inArray(bestScore.userId, [...scope.userIds]));
  const players = db
    .select({ players: countDistinct(bestScore.userId) })
    .from(bestScore)
    .innerJoin(user, eq(user.id, bestScore.userId))
    .where(and(eq(bestScore.chartFingerprint, chart.chartFingerprint), eq(user.isAnonymous, false)));
  return db
    .update(chart)
    .set({ status: 'listed' })
    .where(
      and(
        eq(chart.status, 'provisional'),
        inArray(chart.chartFingerprint, charts),
        gte(players, LISTING_PLAYER_THRESHOLD),
      ),
    );
}
