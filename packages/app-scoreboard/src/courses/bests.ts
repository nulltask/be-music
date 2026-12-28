import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { RulesetId } from '@be-music/player-engine/replay';
import type { EveryField } from '@be-music/shared-utils/core';
import { countedResult } from '../counted-plays.ts';
import type { Database } from '../db/client.ts';
import { courseBestScore, courseScore, courseScoreResult } from '../db/schema.ts';
import { mergedBestColumns } from '../scores/bests.ts';
import { mergeBestScores, type BestScores } from '../scoring/best.ts';
import { mergeCourseTrophy, type CourseTrophyBest } from './figures.ts';

export type CourseBestScoreRow = typeof courseBestScore.$inferInsert;

/** The query for the stored personal bests of one player on one course and assist class, one row per ruleset. */
export function selectCourseBestScores(db: Database, userId: string, courseFingerprint: string, assisted: boolean) {
  return db
    .select()
    .from(courseBestScore)
    .where(
      and(
        eq(courseBestScore.userId, userId),
        eq(courseBestScore.courseFingerprint, courseFingerprint),
        eq(courseBestScore.assisted, assisted),
      ),
    );
}

/** The stored bests of one ruleset, the best trophy with them. */
export function toCourseBestScores(
  row: typeof courseBestScore.$inferSelect,
): BestScores & { trophy: CourseTrophyBest } {
  return {
    bestEx: row.bestEx,
    bestExScoreId: row.bestExScoreId,
    bestExAt: row.bestExAt.getTime(),
    bestLamp: row.bestLamp,
    bestLampScoreId: row.bestLampScoreId,
    minMiss: row.minMiss,
    minMissScoreId: row.minMissScoreId,
    playCount: row.playCount,
    trophy: { trophy: row.bestTrophy, rank: row.bestTrophyRank, scoreId: row.bestTrophyScoreId },
  };
}

/** `mergedBestColumns` for a course's row, with the best trophy as `mergeCourseTrophy` folds it. */
export function mergedCourseBestColumns(
  lamp: number,
): Record<Exclude<keyof CourseBestScoreRow, 'userId' | 'courseFingerprint' | 'ruleset' | 'assisted'>, SQL> {
  const better = sql`excluded.best_trophy_rank > ${courseBestScore.bestTrophyRank}`;
  return {
    ...mergedBestColumns(courseBestScore, lamp),
    bestTrophy: sql`case when ${better} then excluded.best_trophy else ${courseBestScore.bestTrophy} end`,
    bestTrophyRank: sql`max(${courseBestScore.bestTrophyRank}, excluded.best_trophy_rank)`,
    bestTrophyScoreId: sql`case when ${better} then excluded.best_trophy_score_id else ${courseBestScore.bestTrophyScoreId} end`,
  };
}

export function toCourseBestScoreRow(
  key: { userId: string; courseFingerprint: string; ruleset: RulesetId; assisted: boolean },
  bests: BestScores,
  trophy: CourseTrophyBest,
  playedHere: boolean,
  now: number,
): EveryField<CourseBestScoreRow> {
  return {
    ...key,
    bestEx: bests.bestEx,
    bestExScoreId: bests.bestExScoreId,
    bestExAt: new Date(bests.bestExAt),
    bestLamp: bests.bestLamp,
    bestLampScoreId: bests.bestLampScoreId,
    minMiss: bests.minMiss,
    minMissScoreId: bests.minMissScoreId,
    bestTrophy: trophy.trophy,
    bestTrophyRank: trophy.rank,
    bestTrophyScoreId: trophy.scoreId,
    playCount: bests.playCount,
    playedHere,
    updatedAt: new Date(now),
  };
}

/**
 * Recomputes a player's course bests on the given courses from their stored runs, in the order they were accepted, as
 * `rebuildBestScores` does for charts, the trophy best with them. Hidden runs are left out. Used when runs change owner
 * (an anonymous account linked to a real one) and when a player hides or shows a run.
 */
export async function rebuildCourseBestScores(
  db: Database,
  userId: string,
  courseFingerprints: readonly string[],
  now: number,
): Promise<void> {
  if (courseFingerprints.length === 0) return;
  const statements = await courseBestScoreRebuildStatements(db, userId, [userId], courseFingerprints, now);
  // A batch runs as one transaction: the old bests are never gone without the new ones in their place.
  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
}

/**
 * The statements that replace a player's course bests on the given courses with those of the runs the `players` hold
 * now, as `bestScoreRebuildStatements` does for charts.
 */
async function courseBestScoreRebuildStatements(
  db: Database,
  userId: string,
  players: readonly string[],
  courseFingerprints: readonly string[],
  now: number,
): Promise<BatchItem<'sqlite'>[]> {
  const rows = await db
    .select({
      scoreId: courseScore.id,
      courseFingerprint: courseScore.courseFingerprint,
      assisted: courseScore.assisted,
      playedRuleset: courseScore.playedRuleset,
      createdAt: courseScore.createdAt,
      ruleset: courseScoreResult.ruleset,
      exScore: courseScoreResult.exScore,
      clearLamp: courseScoreResult.clearLamp,
      missCount: courseScoreResult.missCount,
      trophy: courseScoreResult.trophy,
      trophyRank: courseScoreResult.trophyRank,
    })
    .from(courseScore)
    .innerJoin(courseScoreResult, eq(courseScoreResult.courseScoreId, courseScore.id))
    .where(
      and(
        inArray(courseScore.userId, [...players]),
        inArray(courseScore.courseFingerprint, [...courseFingerprints]),
        countedResult('course_score', 'course_score_result'),
      ),
    )
    .orderBy(asc(courseScore.createdAt), asc(courseScore.id));

  const folded = new Map<string, CourseBestScoreRow>();
  const bests = new Map<string, { bests: BestScores; trophy: CourseTrophyBest; playedHere: boolean }>();
  for (const row of rows) {
    const key = `${row.courseFingerprint}\u0000${row.ruleset}\u0000${row.assisted ? 1 : 0}`;
    const current = bests.get(key);
    const { next } = mergeBestScores(current?.bests, {
      scoreId: row.scoreId,
      playedAt: row.createdAt.getTime(),
      exScore: row.exScore,
      lamp: row.clearLamp,
      missCount: row.missCount,
    });
    const trophy = mergeCourseTrophy(current?.trophy, {
      scoreId: row.scoreId,
      trophy: row.trophy,
      rank: row.trophyRank,
    }).next;
    const playedHere = (current?.playedHere ?? false) || row.playedRuleset === row.ruleset;
    bests.set(key, { bests: next, trophy, playedHere });
    folded.set(
      key,
      toCourseBestScoreRow(
        { userId, courseFingerprint: row.courseFingerprint, ruleset: row.ruleset, assisted: row.assisted },
        next,
        trophy,
        playedHere,
        now,
      ),
    );
  }
  return [
    db
      .delete(courseBestScore)
      .where(
        and(eq(courseBestScore.userId, userId), inArray(courseBestScore.courseFingerprint, [...courseFingerprints])),
      ),
    // One row per statement keeps each insert well under D1's 100 bound parameters.
    ...[...folded.values()].map((row) => db.insert(courseBestScore).values(row)),
  ];
}

/**
 * Moves every course run of one account to another and rebuilds the receiver's course bests, in one transaction as
 * `reassignScores` does for chart plays.
 */
export async function reassignCourseScores(db: Database, fromUserId: string, toUserId: string): Promise<void> {
  const courses = (
    await db
      .selectDistinct({ courseFingerprint: courseScore.courseFingerprint })
      .from(courseScore)
      .where(eq(courseScore.userId, fromUserId))
  ).map((row) => row.courseFingerprint);
  if (courses.length === 0) return;
  const now = Date.now();
  const rebuild: BatchItem<'sqlite'>[] = [];
  // D1 binds at most 100 parameters per statement: rebuild the courses in runs.
  for (let start = 0; start < courses.length; start += 90) {
    const run = courses.slice(start, start + 90);
    rebuild.push(...(await courseBestScoreRebuildStatements(db, toUserId, [toUserId, fromUserId], run, now)));
  }
  await db.batch([
    db.update(courseScore).set({ userId: toUserId }).where(eq(courseScore.userId, fromUserId)),
    ...rebuild,
  ]);
}
