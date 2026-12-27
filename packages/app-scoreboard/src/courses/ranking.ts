import { and, asc, count, desc, eq, gt, ne, sql, type SQL } from 'drizzle-orm';
import type { RulesetId } from '@be-music/player-engine/replay';
import { avatarURL } from '../avatars.ts';
import type { Database } from '../db/client.ts';
import { courseBestScore, courseScoreResult, profile, user } from '../db/schema.ts';

/** A course ranking's filters, as `RankingFilter` for charts. */
export interface CourseRankingFilter {
  courseFingerprint: string;
  ruleset: RulesetId;
  assisted: boolean;
  /** Include anonymous players. Off by default. */
  includeAnonymous: boolean;
  /** Only players who ran the course under this ruleset at least once. */
  playedHereOnly: boolean;
  /** Only the rivals of this player, ranked among themselves; the player is left out. */
  rivalsOf?: string;
}

export interface CourseRankingEntry {
  rank: number;
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarUrl: string;
  exScore: number;
  exScoreId: string;
  /** The course's judgment notes under the ruleset (the best EX run's), the DJ LEVEL's scale. */
  noteCount: number;
  clearLamp: number;
  missCount: number;
  playCount: number;
  playedHere: boolean;
  achievedAt: number;
  /** The best trophy and the run that earned it. */
  trophy: string | null;
  trophyScoreId: string | null;
}

/** The conditions of a course ranking's filters, over `course_best_score` joined to `user`. */
export function courseFilterConditions(filter: CourseRankingFilter): SQL[] {
  const conditions: SQL[] = [
    eq(courseBestScore.courseFingerprint, filter.courseFingerprint),
    eq(courseBestScore.ruleset, filter.ruleset),
    eq(courseBestScore.assisted, filter.assisted),
  ];
  if (!filter.includeAnonymous) conditions.push(eq(user.isAnonymous, false));
  if (filter.playedHereOnly) conditions.push(eq(courseBestScore.playedHere, true));
  if (filter.rivalsOf !== undefined) {
    conditions.push(
      sql`${courseBestScore.userId} in (select rival_user_id from rival where user_id = ${filter.rivalsOf})`,
    );
  }
  return conditions;
}

/**
 * One page of a course's ranking by best EX score, ranked like a chart's: ties share a rank (1, 1, 3), and within a tie
 * the earlier achievement is listed first.
 */
export async function loadCourseRanking(
  db: Database,
  filter: CourseRankingFilter,
  page: { offset: number; limit: number },
): Promise<{ entries: CourseRankingEntry[]; players: number }> {
  const rowsQuery = db
    .select({
      handle: profile.handle,
      displayName: profile.displayName,
      anonymous: user.isAnonymous,
      avatarKey: profile.avatarKey,
      exScore: courseBestScore.bestEx,
      exScoreId: courseBestScore.bestExScoreId,
      noteCount: courseScoreResult.noteCount,
      clearLamp: courseBestScore.bestLamp,
      missCount: courseBestScore.minMiss,
      playCount: courseBestScore.playCount,
      playedHere: courseBestScore.playedHere,
      achievedAt: courseBestScore.bestExAt,
      trophy: courseBestScore.bestTrophy,
      trophyScoreId: courseBestScore.bestTrophyScoreId,
    })
    .from(courseBestScore)
    .innerJoin(user, eq(user.id, courseBestScore.userId))
    .innerJoin(profile, eq(profile.userId, courseBestScore.userId))
    .innerJoin(
      courseScoreResult,
      and(
        eq(courseScoreResult.courseScoreId, courseBestScore.bestExScoreId),
        eq(courseScoreResult.ruleset, courseBestScore.ruleset),
      ),
    )
    .where(and(...courseFilterConditions(filter)))
    .orderBy(desc(courseBestScore.bestEx), asc(courseBestScore.bestExAt), asc(profile.handle))
    .limit(page.limit)
    .offset(page.offset);
  const [rows, players] = await Promise.all([rowsQuery, countCoursePlayers(db, filter)]);

  const entries: CourseRankingEntry[] = [];
  let previous: { exScore: number; rank: number } | undefined;
  for (const [index, row] of rows.entries()) {
    const rank =
      previous !== undefined && previous.exScore === row.exScore
        ? previous.rank
        : index === 0
          ? page.offset === 0
            ? 1
            : await rankOfCourseExScore(db, filter, row.exScore, undefined)
          : page.offset + index + 1;
    previous = { exScore: row.exScore, rank };
    const { avatarKey, ...rest } = row;
    entries.push({
      ...rest,
      anonymous: row.anonymous === true,
      avatarUrl: avatarURL(row.handle, avatarKey),
      achievedAt: row.achievedAt.getTime(),
      rank,
    });
  }
  return { entries, players };
}

/** Competition rank of a best EX score on a course, as `rankOfExScore` counts it on a chart. */
export async function rankOfCourseExScore(
  db: Database,
  filter: CourseRankingFilter,
  exScore: number,
  playerId: string | undefined,
): Promise<number> {
  const [{ above }] = await db
    .select({ above: count() })
    .from(courseBestScore)
    .innerJoin(user, eq(user.id, courseBestScore.userId))
    .where(
      and(
        ...courseFilterConditions(filter),
        gt(courseBestScore.bestEx, exScore),
        playerId === undefined ? undefined : ne(courseBestScore.userId, playerId),
      ),
    );
  return (above ?? 0) + 1;
}

/** Number of players in a course ranking. */
export async function countCoursePlayers(db: Database, filter: CourseRankingFilter): Promise<number> {
  const [{ players }] = await db
    .select({ players: count() })
    .from(courseBestScore)
    .innerJoin(user, eq(user.id, courseBestScore.userId))
    .where(and(...courseFilterConditions(filter)));
  return players ?? 0;
}
