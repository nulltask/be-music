import { and, asc, countDistinct, desc, eq, or, sql, type SQL } from 'drizzle-orm';
import { clearLampRank } from '@be-music/player-engine/ruleset';
import { avatarURL } from '../avatars.ts';
import { countedPlay, countedResult, listableResult } from '../counted-plays.ts';
import type { Database } from '../db/client.ts';
import type { PlayedRulesetId, RulesetId } from '../rulesets.ts';
import {
  chart,
  confirmedChartFile,
  chartFileClaim,
  chartset,
  courseScore,
  courseScoreResult,
  profile,
  score,
  scoreResult,
  user,
} from '../db/schema.ts';
import { rankedResults } from '../rulesets.ts';
import type { ChartAlias } from './external.ts';
import { PLAY_INFO_COLUMNS, toPlayInfo, type PlayInfo } from '../play-info.ts';

const LIGHT_ASSIST_EASY_RANK = clearLampRank('LIGHT_ASSIST_EASY');

export interface RecentScore {
  scoreId: string;
  createdAt: number;
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarUrl: string;
  chartFingerprint: string;
  title: string | null;
  artist: string | null;
  laneMode: string | null;
  /** Whether the chart is listed; a play of one that is not reaches lists only for its own player. */
  chartListed: boolean;
  /** Hidden by its player; a hidden play reaches lists only for its own player. */
  hidden: boolean;
  playLevel: string | null;
  difficulty: number | null;
  playedRuleset: PlayedRulesetId;
  /** The lane arrangement (`RANDOM`, ...), `OFF` for none; null or `-` when unknown. */
  laneOption: string | null;
  /** Whether the chart is a KaleidBeat `.bmd` file. */
  bmd: boolean;
  assisted: boolean;
  exScore: number;
  noteCount: number;
  clearLamp: number;
  missCount: number;
  gaugeType: string;
  gaugeFinal: number | null;
  /**
   * The player's best on the chart before this play, under the same ruleset and assist class; undefined for their
   * first play of it.
   */
  previous?: { exScore: number; clearLamp: number; missCount: number };
  /** Where the play's EX-Score stands among the other players' bests on the chart, and how many players there are. */
  rank: number;
  players: number;
  /** The play's info popover, read in the same query. */
  info: PlayInfo;
}

export interface RecentScoresFilter {
  limit: number;
  /** The ruleset whose figures each row shows (the viewer's display ruleset). */
  ruleset: RulesetId;
  /** Include anonymous players. Off by default, like the rankings. */
  includeAnonymous: boolean;
  /** Include charts not listed yet (fewer than two players). Off by default (docs/scoreboard.md section 7). */
  includeUnlisted: boolean;
  /**
   * A player who also sees their own plays of charts not listed yet, while their account is anonymous, and that they
   * hid (the signed-in viewer), while everyone else's stay out. Ignored where the filters already let them all in.
   */
  ownerUserId?: string;
  /** Only this player's plays. */
  handle?: string;
}

/**
 * The newest accepted plays, each with its figures under the display ruleset (every play is simulated under all three,
 * so any ruleset has figures). Anonymous players and unlisted charts are left out unless asked for.
 */
export async function loadRecentScores(db: Database, filter: RecentScoresFilter): Promise<RecentScore[]> {
  // The page is picked first, from the plays alone, newest first: the figures and the per-play subqueries below then run
  // for the rows shown rather than for every play that passes the filters (SQLite does not flatten a subquery with a
  // LIMIT into a join, so the page stays a walk down `score_created_idx` that stops at `limit`).
  const conditions: SQL[] = [];
  if (!filter.includeAnonymous) {
    // A viewer's own plays show even while their account is anonymous.
    const named = eq(user.isAnonymous, false);
    conditions.push(filter.ownerUserId === undefined ? named : or(named, eq(score.userId, filter.ownerUserId))!);
  }
  if (!filter.includeUnlisted) {
    const listed = eq(chart.status, 'listed');
    conditions.push(filter.ownerUserId === undefined ? listed : or(listed, eq(score.userId, filter.ownerUserId))!);
  }
  // Hidden plays stay out, except for their own player.
  const shown = eq(score.hidden, false);
  conditions.push(filter.ownerUserId === undefined ? shown : or(shown, eq(score.userId, filter.ownerUserId))!);
  // Plays without a listable result under the ruleset (stored without ranking, or a truncated result) stay out of every
  // list. The page leaves them out itself: dropped after it, they would take the place of the plays before them.
  conditions.push(
    sql`exists (select 1 from score_result r where r.score_id = ${score.id} and r.ruleset = ${filter.ruleset}
      and ${listableResult('score', 'r')})`,
  );
  if (filter.handle !== undefined) conditions.push(eq(profile.handle, filter.handle));
  const page = db
    .select({ id: score.id, createdAt: score.createdAt })
    .from(score)
    .innerJoin(chart, eq(chart.chartFingerprint, score.chartFingerprint))
    .innerJoin(user, eq(user.id, score.userId))
    .innerJoin(profile, eq(profile.userId, score.userId))
    .where(and(...conditions))
    .orderBy(desc(score.createdAt), desc(score.id))
    .limit(filter.limit)
    .as('page');
  const rows = await db
    .select({
      scoreId: score.id,
      createdAt: score.createdAt,
      handle: profile.handle,
      displayName: profile.displayName,
      anonymous: user.isAnonymous,
      avatarKey: profile.avatarKey,
      chartFingerprint: score.chartFingerprint,
      title: chart.title,
      artist: chart.artist,
      laneMode: chart.laneMode,
      chartStatus: chart.status,
      hidden: score.hidden,
      playLevel: chart.playLevel,
      difficulty: chart.difficulty,
      playedRuleset: score.playedRuleset,
      laneOption: score.laneOption,
      bmd: score.bmd,
      assisted: score.assisted,
      exScore: scoreResult.exScore,
      noteCount: scoreResult.noteCount,
      clearLamp: scoreResult.clearLamp,
      missCount: scoreResult.missCount,
      gaugeType: scoreResult.gaugeType,
      gaugeFinal: scoreResult.gaugeFinal,
      info: PLAY_INFO_COLUMNS,
      ...previousBest(filter.ruleset),
      ...standing(filter),
    })
    .from(page)
    .innerJoin(score, eq(score.id, page.id))
    .innerJoin(scoreResult, and(eq(scoreResult.scoreId, score.id), eq(scoreResult.ruleset, filter.ruleset)))
    .innerJoin(chart, eq(chart.chartFingerprint, score.chartFingerprint))
    .innerJoin(user, eq(user.id, score.userId))
    .innerJoin(profile, eq(profile.userId, score.userId))
    // Ordered by the page's own columns, so the page drives the join rather than a scan of every play in index order.
    .orderBy(desc(page.createdAt), desc(page.id));
  return rows.map(
    ({
      createdAt,
      chartStatus,
      anonymous,
      avatarKey,
      previousEx,
      previousLamp,
      previousMiss,
      above,
      players,
      info,
      ...row
    }) => ({
      ...row,
      info: toPlayInfo(info),
      avatarUrl: avatarURL(row.handle, avatarKey),
      createdAt: createdAt.getTime(),
      anonymous: anonymous === true,
      chartListed: chartStatus === 'listed',
      ...(previousEx === null
        ? {}
        : {
            previous: {
              exScore: Number(previousEx),
              clearLamp: Number(previousLamp),
              missCount: Number(previousMiss),
            },
          }),
      rank: Number(above) + 1,
      players: Number(players),
    }),
  );
}

/**
 * The player's earlier plays of the chart under the ruleset and the play's assist class: their best EX-Score, best
 * lamp and fewest misses. The plays come off `score_user_chart_idx`, so each row costs one short index range.
 */
function previousBest(ruleset: RulesetId) {
  const earlier = (column: SQL) => sql`(
    select ${column} from score p join score_result pr on pr.score_id = p.id and pr.ruleset = ${ruleset}
    where p.user_id = ${score.userId} and p.chart_fingerprint = ${score.chartFingerprint}
      and p.assisted = ${score.assisted} and p.created_at < ${score.createdAt}
      and ${countedResult('p', 'pr')}
  )`;
  return {
    previousEx: sql<number | null>`${earlier(sql`max(pr.ex_score)`)}`,
    // Stored lamp ranks are append-only, not an order: LIGHT ASSIST EASY (10) sits between ASSIST EASY (2) and EASY
    // (3), so the best lamp is the maximum by a sort key that puts it at 2.5, read back as its rank.
    previousLamp: sql<
      number | null
    >`(select case when m = 2.5 then ${LIGHT_ASSIST_EASY_RANK} else m end from (select ${earlier(
      sql`max(case pr.clear_lamp when ${LIGHT_ASSIST_EASY_RANK} then 2.5 else pr.clear_lamp end)`,
    )} as m))`,
    previousMiss: sql<number | null>`${earlier(sql`min(pr.miss_count)`)}`,
  };
}

/**
 * The play's place in the chart's ranking (the kept bests under the display ruleset and the play's assist class): how
 * many other players' bests beat its EX-Score, and how many players the ranking has. Anonymous players count only when
 * the list includes them, as in the rankings.
 */
function standing(filter: RecentScoresFilter) {
  const anonymous = filter.includeAnonymous ? sql`` : sql`and coalesce(u.is_anonymous, 0) = 0`;
  const ranking = sql`from best_score b join "user" u on u.id = b.user_id
    where b.chart_fingerprint = ${score.chartFingerprint} and b.ruleset = ${filter.ruleset}
      and b.assisted = ${score.assisted} ${anonymous}`;
  return {
    above: sql<number>`(select count(*) ${ranking} and b.user_id <> ${score.userId} and b.best_ex > ${scoreResult.exScore})`,
    players: sql<number>`(select count(*) ${ranking})`,
  };
}

export async function loadChart(db: Database, chartFingerprint: string) {
  return db.query.chart.findFirst({ where: eq(chart.chartFingerprint, chartFingerprint) });
}

/** The chartset a chart is filed under, for the breadcrumbs and the link to it. */
export async function loadChartsetOf(db: Database, chartsetId: string | null) {
  if (chartsetId === null) return undefined;
  return db.query.chartset.findFirst({ where: eq(chartset.id, chartsetId) });
}

export async function loadChartset(db: Database, id: string) {
  return db.query.chartset.findFirst({ where: eq(chartset.id, id) });
}

export interface ChartsetChart {
  chartFingerprint: string;
  title: string | null;
  subtitle: string | null;
  artist: string | null;
  laneMode: string | null;
  noteCount: number;
  packType: 'included' | 'additional' | null;
  /** How many players have played it; null for a chart not listed yet, since nobody else may learn that one has. */
  players: number | null;
}

/** The charts of a chartset with their player counts: the work's own charts first, then the add-ons, by note count. */
export async function loadChartsetCharts(db: Database, chartsetId: string): Promise<ChartsetChart[]> {
  const rows = await db
    .select({
      chartFingerprint: chart.chartFingerprint,
      title: chart.title,
      subtitle: chart.subtitle,
      artist: chart.artist,
      laneMode: chart.laneMode,
      noteCount: chart.noteCount,
      packType: chart.packType,
      status: chart.status,
      players: countDistinct(score.userId),
    })
    .from(chart)
    .leftJoin(score, and(eq(score.chartFingerprint, chart.chartFingerprint), countedPlay('score')))
    .where(eq(chart.chartsetId, chartsetId))
    .groupBy(chart.chartFingerprint)
    .orderBy(asc(chart.noteCount));
  const order = (packType: ChartsetChart['packType']): number =>
    packType === 'included' ? 0 : packType === 'additional' ? 1 : 2;
  return rows
    .map(({ status, players, ...row }) => ({ ...row, players: status === 'listed' ? players : null }))
    .sort((a, b) => order(a.packType) - order(b.packType) || a.noteCount - b.noteCount);
}

export async function loadPlayer(db: Database, handle: string) {
  const [row] = await db
    .select({
      userId: profile.userId,
      handle: profile.handle,
      displayName: profile.displayName,
      anonymous: user.isAnonymous,
      avatarKey: profile.avatarKey,
      joinedAt: profile.createdAt,
    })
    .from(profile)
    .innerJoin(user, eq(user.id, profile.userId))
    .where(eq(profile.handle, handle.toLowerCase()));
  return row === undefined
    ? undefined
    : {
        ...row,
        anonymous: row.anonymous === true,
        joinedAt: row.joinedAt.getTime(),
        avatarUrl: avatarURL(row.handle, row.avatarKey),
      };
}

/** The file hashes confirmed for a chart, with those of the viewer's own plays of it, in a stable order. */
export async function loadChartAliases(
  db: Database,
  chartFingerprint: string,
  viewerId: string | undefined,
): Promise<ChartAlias[]> {
  const confirmed = db
    .select({ kind: confirmedChartFile.kind, hash: confirmedChartFile.hash })
    .from(confirmedChartFile)
    .where(eq(confirmedChartFile.chartFingerprint, chartFingerprint));
  if (viewerId === undefined) return confirmed.orderBy(confirmedChartFile.kind, confirmedChartFile.hash);
  return confirmed
    .union(
      db
        .select({ kind: chartFileClaim.kind, hash: chartFileClaim.hash })
        .from(chartFileClaim)
        .where(and(eq(chartFileClaim.userId, viewerId), eq(chartFileClaim.chartFingerprint, chartFingerprint))),
    )
    .orderBy(confirmedChartFile.kind, confirmedChartFile.hash);
}

/** One course run with its player (null when the profile is gone) and its figures under every ruleset, for its page. */
export async function loadCourseRun(db: Database, courseScoreId: string) {
  const [[row], results] = await Promise.all([
    db
      .select({
        run: courseScore,
        handle: profile.handle,
        displayName: profile.displayName,
        anonymous: user.isAnonymous,
        avatarKey: profile.avatarKey,
      })
      .from(courseScore)
      .leftJoin(user, eq(user.id, courseScore.userId))
      .leftJoin(profile, eq(profile.userId, courseScore.userId))
      .where(eq(courseScore.id, courseScoreId)),
    db.select().from(courseScoreResult).where(eq(courseScoreResult.courseScoreId, courseScoreId)),
  ]);
  if (row === undefined) return undefined;
  const player =
    row.handle !== null && row.displayName !== null
      ? {
          handle: row.handle,
          displayName: row.displayName,
          anonymous: row.anonymous === true,
          avatarKey: row.avatarKey,
        }
      : null;
  return { run: row.run, player, results: rankedResults(results) };
}

export type { PlayInfo } from '../play-info.ts';
