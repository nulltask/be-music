import { and, asc, count, desc, eq, gt, inArray, ne, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { RulesetId } from '@be-music/player-engine/replay';
import { avatarURL } from './avatars.ts';
import type { Database } from './db/client.ts';
import { bestScore, profile, score, scoreResult, user } from './db/schema.ts';
import { rivalIdsOf } from './rivals.ts';
import { PLAY_INFO_COLUMNS, toPlayInfo, type PlayInfo } from './play-info.ts';

export interface RankingFilter {
  chartFingerprint: string;
  ruleset: RulesetId;
  assisted: boolean;
  /** Include guests (`user.isAnonymous`). Off by default. */
  includeAnonymous: boolean;
  /** Only players who played the chart under this ruleset at least once. */
  playedHereOnly: boolean;
  /**
   * Who is told, undefined for someone without a session. A chart not listed yet tells most of its plays to nobody else
   * ({@link toldTo}), so whoever counts a chart's players has to say for whom.
   */
  viewerId: string | undefined;
  /** Only the rivals of this player, ranked among themselves; the player is left out. */
  rivalsOf?: string;
}

export interface RankingEntry {
  rank: number;
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarUrl: string;
  exScore: number;
  exScoreId: string;
  /** The judgments of the play that set the best EX score under the ruleset, the DJ LEVEL's scale. */
  noteCount: number;
  clearLamp: number;
  missCount: number;
  playCount: number;
  playedHere: boolean;
  achievedAt: number;
}

/**
 * Whether `viewerId` may learn of a play of the chart by the player in `userId`: of anyone's on a listed chart, and of
 * their own alone on one not listed yet, since nobody else may learn that it was played (docs/scoreboard.md section 7).
 * A ranking of their rivals tells of those too once they have a record on the chart, as `listOpponents` does. Every query
 * that counts or names a chart's players has this condition.
 */
export function toldTo(filter: RankingFilter, userId: SQLWrapper): SQL {
  const { chartFingerprint, ruleset, viewerId, rivalsOf } = filter;
  const listed = sql`exists (select 1 from chart where chart_fingerprint = ${chartFingerprint} and status = 'listed')`;
  if (viewerId === undefined) return listed;
  if (rivalsOf === undefined) return sql`(${listed} or ${userId} = ${viewerId})`;
  return sql`(${listed} or ${userId} = ${viewerId} or (
    ${userId} in (select rival_user_id from rival where user_id = ${rivalsOf})
    and exists (select 1 from best_score mine where mine.user_id = ${viewerId}
      and mine.chart_fingerprint = ${chartFingerprint} and mine.ruleset = ${ruleset} and mine.assisted = 0)))`;
}

export function filterConditions(db: Database, filter: RankingFilter): SQL[] {
  const conditions: SQL[] = [
    eq(bestScore.chartFingerprint, filter.chartFingerprint),
    eq(bestScore.ruleset, filter.ruleset),
    eq(bestScore.assisted, filter.assisted),
    toldTo(filter, bestScore.userId),
  ];
  if (!filter.includeAnonymous) conditions.push(eq(user.isAnonymous, false));
  if (filter.playedHereOnly) conditions.push(eq(bestScore.playedHere, true));
  if (filter.rivalsOf !== undefined) conditions.push(inArray(bestScore.userId, rivalIdsOf(db, filter.rivalsOf)));
  return conditions;
}

/**
 * One page of a chart's ranking by EX score. Ties share a rank (1, 1, 3): a player's rank is one more than the number
 * of players with a strictly higher best EX score. Within a tie the earlier achievement is listed first.
 */
export async function loadRanking(
  db: Database,
  filter: RankingFilter,
  page: { offset: number; limit: number },
  options: { playInfo?: boolean } = {},
): Promise<{ entries: RankingEntry[]; players: number; infos?: Map<string, PlayInfo> }> {
  const conditions = filterConditions(db, filter);
  // The page and the player count are independent: one round trip to D1 for both. Each row's play (the one that set the
  // best EX-Score, by primary key) comes along, so `playInfo` callers need no second round trip after it.
  const rowsQuery = db
    .select({
      info: PLAY_INFO_COLUMNS,
      handle: profile.handle,
      displayName: profile.displayName,
      anonymous: user.isAnonymous,
      avatarKey: profile.avatarKey,
      exScore: bestScore.bestEx,
      exScoreId: bestScore.bestExScoreId,
      noteCount: scoreResult.noteCount,
      clearLamp: bestScore.bestLamp,
      missCount: bestScore.minMiss,
      playCount: bestScore.playCount,
      playedHere: bestScore.playedHere,
      achievedAt: bestScore.bestExAt,
    })
    .from(bestScore)
    .innerJoin(user, eq(user.id, bestScore.userId))
    .innerJoin(profile, eq(profile.userId, bestScore.userId))
    .innerJoin(
      scoreResult,
      and(eq(scoreResult.scoreId, bestScore.bestExScoreId), eq(scoreResult.ruleset, bestScore.ruleset)),
    )
    .leftJoin(score, eq(score.id, bestScore.bestExScoreId))
    .where(and(...conditions))
    .orderBy(desc(bestScore.bestEx), asc(bestScore.bestExAt), asc(profile.handle))
    .limit(page.limit)
    .offset(page.offset);
  const [rows, players] = await Promise.all([rowsQuery, countPlayers(db, filter)]);

  // Rank the page from its first entry, then by position within the page (ties share the rank).
  const entries: RankingEntry[] = [];
  const infos = options.playInfo === true ? new Map<string, PlayInfo>() : undefined;
  let previous: { exScore: number; rank: number } | undefined;
  for (const [index, row] of rows.entries()) {
    const rank =
      previous !== undefined && previous.exScore === row.exScore
        ? previous.rank
        : index === 0
          ? // The first page starts with the best score: nobody is above it.
            page.offset === 0
            ? 1
            : await rankOfExScore(db, filter, row.exScore, undefined)
          : page.offset + index + 1;
    previous = { exScore: row.exScore, rank };
    const { avatarKey, info, ...rest } = row;
    if (infos !== undefined && info !== null) {
      infos.set(info.scoreId, toPlayInfo(info));
    }
    entries.push({
      ...rest,
      anonymous: row.anonymous === true,
      avatarUrl: avatarURL(row.handle, avatarKey),
      achievedAt: row.achievedAt.getTime(),
      rank,
    });
  }
  return infos === undefined ? { entries, players } : { entries, players, infos };
}

/**
 * Competition rank of a best EX score: one more than the number of players strictly above it. `playerId` names the
 * player the score is of, who is never above themselves, even when a better play of theirs was stored since; undefined
 * for a best score of the ranking itself.
 */
export async function rankOfExScore(
  db: Database,
  filter: RankingFilter,
  exScore: number,
  playerId: string | undefined,
): Promise<number> {
  const [{ above }] = await db
    .select({ above: count() })
    .from(bestScore)
    .innerJoin(user, eq(user.id, bestScore.userId))
    .where(
      and(
        ...filterConditions(db, filter),
        gt(bestScore.bestEx, exScore),
        playerId === undefined ? undefined : ne(bestScore.userId, playerId),
      ),
    );
  return (above ?? 0) + 1;
}

/** Number of players in a ranking. */
export async function countPlayers(db: Database, filter: RankingFilter): Promise<number> {
  const [{ players }] = await db
    .select({ players: count() })
    .from(bestScore)
    .innerJoin(user, eq(user.id, bestScore.userId))
    .where(and(...filterConditions(db, filter)));
  return players ?? 0;
}

/**
 * The viewer's best on a chart and their rank among every player, anonymous ones included; alone on a chart not listed
 * yet.
 */
export async function loadMyRank(
  db: Database,
  query: { userId: string; chartFingerprint: string; ruleset: RulesetId; assisted: boolean },
) {
  const mine = await db.query.bestScore.findFirst({
    where: and(
      eq(bestScore.userId, query.userId),
      eq(bestScore.chartFingerprint, query.chartFingerprint),
      eq(bestScore.ruleset, query.ruleset),
      eq(bestScore.assisted, query.assisted),
    ),
  });
  if (mine === undefined) return undefined;
  // The viewer's own rank counts everyone, anonymous players included, so an anonymous viewer is ranked too.
  const filter: RankingFilter = {
    chartFingerprint: query.chartFingerprint,
    ruleset: query.ruleset,
    assisted: query.assisted,
    includeAnonymous: true,
    playedHereOnly: false,
    viewerId: query.userId,
  };
  return {
    rank: await rankOfExScore(db, filter, mine.bestEx, query.userId),
    players: await countPlayers(db, filter),
    exScore: mine.bestEx,
    exScoreId: mine.bestExScoreId,
    clearLamp: mine.bestLamp,
    missCount: mine.minMiss,
    playCount: mine.playCount,
  };
}
