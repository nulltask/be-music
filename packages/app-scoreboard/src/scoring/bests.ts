import { getTableColumns, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { CLEAR_LAMPS, clearLampRank } from '@be-music/player-engine/ruleset';
import { listPlayedCharts } from '../charts.ts';
import { countedResultText } from '../counted-plays.ts';
import type { Database } from '../db/client.ts';
import { bestScore, courseBestScore } from '../db/schema.ts';

/** Whose bests to recompute: those of the player of one play, on what they played, or every best of some players. */
export type BestsScope = { playId: string } | { userIds: readonly string[] };

/** What each column of a best row holds, in SQL over the plays the row is about. */
type BestColumns<Table extends typeof bestScore | typeof courseBestScore> = Record<
  Exclude<keyof Table['$inferInsert'], 'updatedAt'>,
  string
>;

/** `column` of the play that takes the first place. */
const ofFirst = (place: string, column: string): string => `max(${column}) filter (where ${place} = 1)`;

const SHARED_COLUMNS = {
  userId: 'user_id',
  ruleset: 'ruleset',
  assisted: 'assisted',
  bestEx: 'max(ex_score)',
  bestExScoreId: ofFirst('ex_place', 'id'),
  bestExAt: ofFirst('ex_place', 'created_at'),
  bestLamp: ofFirst('lamp_place', 'clear_lamp'),
  bestLampScoreId: ofFirst('lamp_place', 'id'),
  minMiss: 'min(miss_count)',
  minMissScoreId: ofFirst('miss_place', 'id'),
  playCount: 'count(*)',
  playedHere: 'max(played_ruleset = ruleset)',
};

/** A trophy of rank 0 is none, so a course without a better one has no trophy best. */
const ofBestTrophy = (column: string): string => `iif(max(trophy_rank) > 0, ${ofFirst('trophy_place', column)}, null)`;

const KINDS = {
  chart: {
    bests: bestScore,
    plays: 'score',
    results: 'score_result',
    resultPlay: 'score_id',
    fingerprint: 'chart_fingerprint',
    columns: { ...SHARED_COLUMNS, chartFingerprint: 'chart_fingerprint' } satisfies BestColumns<typeof bestScore>,
    trophy: '',
  },
  course: {
    bests: courseBestScore,
    plays: 'course_score',
    results: 'course_score_result',
    resultPlay: 'course_score_id',
    fingerprint: 'course_fingerprint',
    columns: {
      ...SHARED_COLUMNS,
      courseFingerprint: 'course_fingerprint',
      bestTrophy: ofBestTrophy('trophy'),
      bestTrophyRank: 'max(trophy_rank)',
      bestTrophyScoreId: ofBestTrophy('id'),
    } satisfies BestColumns<typeof courseBestScore>,
    trophy: `, r.trophy, r.trophy_rank,
      row_number() over (plays order by r.trophy_rank desc, p.created_at, p.id) as trophy_place`,
  },
};

/** A stored lamp rank is not an order; a rank no lamp has orders as NO PLAY, the lowest. */
const LAMP_ORDER = `case r.clear_lamp ${CLEAR_LAMPS.map((lamp, order) => `when ${clearLampRank(lamp)} then ${order}`).join(' ')} else 0 end`;

/**
 * The statements that make the personal bests in `scope` those of the plays stored now, `kind` telling a chart's plays
 * from a course's runs. They are the only writer of `best_score` and `course_best_score`: put them in the batch that
 * changes a play, after the change. A batch is one transaction, so no failure and no other play comes between the two,
 * and running them again changes nothing.
 *
 * Bests are kept beatoraja style: the best EX score, the best clear lamp, the fewest misses and a course's best trophy
 * are separate, each pointing at the play that set it. Plays that tie keep the one accepted first, then the lower id.
 * Every counted result (`counted-plays.ts`) counts towards the play count.
 *
 * The last statement lists the charts that now have enough players with a best (`charts.ts`).
 */
export function recomputeBests(
  db: Database,
  kind: keyof typeof KINDS,
  scope: BestsScope,
  now: number,
): [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] {
  const { bests, plays, results, resultPlay, fingerprint, columns, trophy } = KINDS[kind];
  const inScope = (row: string): SQL =>
    'playId' in scope
      ? sql`(${sql.raw(`${row}.user_id, ${row}.${fingerprint}`)}) in (
          select user_id, ${sql.raw(fingerprint)} from ${sql.raw(plays)} where id = ${scope.playId}
        )`
      : sql`${sql.raw(row)}.user_id in ${scope.userIds}`;
  // An insert from a select takes the columns in the order the schema lists them.
  const figures: Record<string, SQL> = {
    ...Object.fromEntries(Object.entries(columns).map(([column, text]) => [column, sql.raw(text)])),
    updatedAt: sql`${now}`,
  };
  const row = Object.keys(getTableColumns(bests)).map((column) => figures[column]!);
  return [
    db.delete(bests).where(inScope(kind === 'chart' ? 'best_score' : 'course_best_score')),
    db.insert(bests).select(sql`select ${sql.join(row, sql`, `)}
      from (
        select p.user_id, ${sql.raw(`p.${fingerprint}`)}, p.assisted, p.id, p.created_at, p.played_ruleset,
          r.ruleset, r.ex_score, r.clear_lamp, r.miss_count,
          row_number() over (plays order by r.ex_score desc, p.created_at, p.id) as ex_place,
          row_number() over (plays order by ${sql.raw(LAMP_ORDER)} desc, p.created_at, p.id) as lamp_place,
          row_number() over (plays order by r.miss_count, p.created_at, p.id) as miss_place${sql.raw(trophy)}
        from ${sql.raw(plays)} p join ${sql.raw(results)} r on r.${sql.raw(resultPlay)} = p.id
        where ${inScope('p')} and ${sql.raw(countedResultText('p', 'r'))}
        window plays as (partition by p.user_id, ${sql.raw(`p.${fingerprint}`)}, r.ruleset, p.assisted)
      )
      group by user_id, ${sql.raw(fingerprint)}, ruleset, assisted`),
    ...(kind === 'chart' ? [listPlayedCharts(db, scope)] : []),
  ];
}

/** The bests that tell what a play improved. */
type BestFigures = Pick<
  typeof bestScore.$inferSelect,
  'bestEx' | 'bestExScoreId' | 'bestLamp' | 'bestLampScoreId' | 'minMiss' | 'minMissScoreId'
>;

/**
 * Which bests a play improved, from the best row before it was stored and after: those that point at it and hold
 * another figure than before. A play that only equals a best improves nothing.
 */
export function improvedBests(
  playId: string,
  before: BestFigures | undefined,
  after: BestFigures,
): { exScore: boolean; lamp: boolean; missCount: boolean } {
  return {
    exScore: after.bestExScoreId === playId && after.bestEx !== before?.bestEx,
    lamp: after.bestLampScoreId === playId && after.bestLamp !== before?.bestLamp,
    missCount: after.minMissScoreId === playId && after.minMiss !== before?.minMiss,
  };
}
