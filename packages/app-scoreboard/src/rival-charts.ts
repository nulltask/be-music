import { CLEAR_LAMPS, clearLampRank, compareClearLamps } from '@be-music/player-engine/ruleset';
import { sql, type SQL } from 'drizzle-orm';
import { countedResult } from './counted-plays.ts';
import type { Database } from './db/client.ts';
import { chartJudgmentCount } from './judgment-count.ts';
import type { RulesetId } from './rulesets.ts';
import { listedChart, toldOfRivals } from './told-plays.ts';

/**
 * The charts on which a player and one of their rivals are compared, for the web player's Rivals folders
 * (docs/scoreboard.md section 9):
 *
 * - `behind`: both have a record and the rival's EX score is the higher, the smallest gap first;
 * - `close`: both have a record and the gap is within {@link CLOSE_GAP_PERCENT} of the maximum EX score, whoever leads,
 *   the smallest gap first and, at the same gap, the charts the player is behind on first;
 * - `rival-cleared`: the rival has cleared the chart and the player has not, the rival's newest lamp first;
 * - `recent`: the charts the rival played, the newest play first, each chart once.
 */
export const RIVAL_CHART_VIEWS = ['behind', 'close', 'rival-cleared', 'recent'] as const;

export type RivalChartView = (typeof RIVAL_CHART_VIEWS)[number];

/** How close two EX scores are for `close`, in percent of the chart's maximum (two per judgment). */
export const CLOSE_GAP_PERCENT = 1;

/** A player's personal bests on a chart, each metric from its own best play. */
export interface ChartBest {
  exScore: number;
  /** By its rank (`clearLampRank`). */
  clearLamp: number;
  missCount: number;
}

/** What a list's row needs of a chart before the chart itself is at hand. */
export interface ChartFacts {
  chartFingerprint: string;
  title: string | null;
  subtitle: string | null;
  artist: string | null;
  genre: string | null;
  playLevel: string | null;
  difficulty: number | null;
  laneMode: string | null;
  noteCount: number;
  /** The judgments the ruleset gives the chart ({@link chartJudgmentCount}): half of its maximum EX score. */
  judgmentCount: number;
}

/** A chart of a list that compares two players. */
export interface ListedChart extends ChartFacts {
  mine: ChartBest | null;
  rival: ChartBest & { handle: string; displayName: string };
  /**
   * When the rival set the lamp (`rival-cleared`), last played the chart (`recent`) or passed the player
   * (`listOvertaken`), in epoch ms.
   */
  at?: number;
}

export interface ChartPage {
  items: ListedChart[];
  /** The cursor of the next page; `null` on the last. */
  nextCursor: string | null;
}

/** Where a page ends: the order values of its last chart, then its fingerprint, all ascending. */
export type ChartCursor = readonly [first: number, second: number, fingerprint: string];

/** The cursor of the page after the chart `cursor` names. Opaque to clients. */
export const encodeChartCursor = (cursor: ChartCursor): string =>
  btoa(JSON.stringify(cursor)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/** Reads {@link encodeChartCursor}'s text back, or `undefined` for anything else. */
export function decodeChartCursor(text: string): ChartCursor | undefined {
  try {
    const value: unknown = JSON.parse(atob(text.replaceAll('-', '+').replaceAll('_', '/')));
    if (!Array.isArray(value) || value.length !== 3) return undefined;
    const [first, second, fingerprint] = value as unknown[];
    return Number.isFinite(first) && Number.isFinite(second) && typeof fingerprint === 'string'
      ? [first as number, second as number, fingerprint]
      : undefined;
  } catch {
    return undefined;
  }
}

/** The stored ranks of the lamps that count as a clear, as a JSON array for `json_each`. */
const CLEARED = JSON.stringify(CLEAR_LAMPS.filter((lamp) => compareClearLamps(lamp, 'FAILED') > 0).map(clearLampRank));
export const isCleared = (lamp: SQL): SQL => sql`${lamp} in (select value from json_each(${CLEARED}))`;

/** A view's condition and order: two ascending values, and the time its rows carry. */
function viewQuery(view: RivalChartView, ruleset: RulesetId): { where: SQL; first: SQL; second: SQL; at: SQL } {
  const none = sql`null`;
  const judgments = judgmentCountOfRow(ruleset);
  switch (view) {
    case 'behind':
      return {
        where: sql`t.best_ex > m.best_ex and c.note_count > 0`,
        first: sql`(t.best_ex - m.best_ex) / (2.0 * ${judgments})`,
        second: sql`0`,
        at: none,
      };
    case 'close':
      return {
        where: sql`m.best_ex is not null and c.note_count > 0
          and abs(t.best_ex - m.best_ex) * 100 <= ${CLOSE_GAP_PERCENT} * 2 * ${judgments}`,
        first: sql`abs(t.best_ex - m.best_ex) / (2.0 * ${judgments})`,
        second: sql`case when t.best_ex > m.best_ex then 0 else 1 end`,
        at: none,
      };
    case 'rival-cleared':
      return {
        where: sql`${isCleared(sql`t.best_lamp`)} and (m.best_lamp is null or not ${isCleared(sql`m.best_lamp`)})`,
        first: sql`-l.created_at`,
        second: sql`0`,
        at: sql`l.created_at`,
      };
    case 'recent':
      return { where: sql`true`, first: sql`-p.played_at`, second: sql`0`, at: sql`p.played_at` };
  }
}

/** A chart as {@link chartColumns} selects it. */
export interface ChartRow {
  chart_fingerprint: string;
  title: string | null;
  subtitle: string | null;
  artist: string | null;
  genre: string | null;
  play_level: string | null;
  difficulty: number | null;
  lane_mode: string | null;
  note_count: number;
  judgment_count: number;
}

/** A listed chart as the queries select it: {@link listedColumns}, and the order values of its page. */
export interface ListedRow extends ChartRow {
  my_ex: number | null;
  my_lamp: number | null;
  my_miss: number | null;
  their_ex: number;
  their_lamp: number;
  their_miss: number;
  order_first: number;
  order_second: number;
  at: number | null;
}

/** {@link chartJudgmentCount} of the chart `c`. */
export const judgmentCountOfRow = (ruleset: RulesetId): SQL =>
  chartJudgmentCount({ chartFingerprint: sql`c.chart_fingerprint`, noteCount: sql`c.note_count` }, ruleset);

/** {@link ChartFacts} from the chart `c`, under `ruleset`. */
export const chartColumns = (ruleset: RulesetId): SQL =>
  sql`c.chart_fingerprint, c.title, c.subtitle, c.artist, c.genre, c.play_level, c.difficulty,
      c.lane_mode, c.note_count, ${judgmentCountOfRow(ruleset)} as judgment_count`;

export const toChartFacts = (row: ChartRow): ChartFacts => ({
  chartFingerprint: row.chart_fingerprint,
  title: row.title,
  subtitle: row.subtitle,
  artist: row.artist,
  genre: row.genre,
  playLevel: row.play_level,
  difficulty: row.difficulty,
  laneMode: row.lane_mode,
  noteCount: row.note_count,
  judgmentCount: row.judgment_count,
});

/** What a row needs, from the chart `c`, the player's bests `m` and the rival's `t`. */
export const listedColumns = (ruleset: RulesetId): SQL =>
  sql`${chartColumns(ruleset)}, m.best_ex as my_ex, m.best_lamp as my_lamp, m.min_miss as my_miss,
      t.best_ex as their_ex, t.best_lamp as their_lamp, t.min_miss as their_miss`;

/** The page of `limit` charts in `rows`, read with one more to tell whether another page follows. */
export function toChartPage<Row extends ListedRow>(
  rows: readonly Row[],
  limit: number,
  rivalOf: (row: Row) => { handle: string; displayName: string },
): ChartPage {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      ...toChartFacts(row),
      mine: row.my_ex === null ? null : { exScore: row.my_ex, clearLamp: row.my_lamp!, missCount: row.my_miss! },
      rival: { ...rivalOf(row), exScore: row.their_ex, clearLamp: row.their_lamp, missCount: row.their_miss },
      ...(row.at === null ? {} : { at: row.at }),
    })),
    nextCursor:
      rows.length > limit && last !== undefined
        ? encodeChartCursor([last.order_first, last.order_second, last.chart_fingerprint])
        : null,
  };
}

/**
 * A page of the charts `view` lists for `userId` against the rival `handle`, from their unassisted bests under
 * `ruleset`, or `undefined` when the handle names no rival of theirs: one who stopped allowing rivals, or blocked the
 * player, reads as one never added. The personal bests leave hidden, moderated and unranked plays out, and `recent`
 * counts only plays they are made from. A chart that is still provisional is listed only when the player has a record on
 * it, since nobody else may learn of it.
 */
export async function listRivalCharts(
  db: Database,
  userId: string,
  handle: string,
  query: { view: RivalChartView; ruleset: RulesetId; limit: number; after?: ChartCursor },
): Promise<ChartPage | undefined> {
  const [rival] = await db.all<{ user_id: string; handle: string; display_name: string }>(sql`
    select p.user_id, p.handle, p.display_name from rival r join profile p on p.user_id = r.rival_user_id
    where r.user_id = ${userId} and p.handle = ${handle.toLowerCase()}`);
  if (rival === undefined) return undefined;

  const { where, first, second, at } = viewQuery(query.view, query.ruleset);
  // `recent` is ordered by the plays themselves; `rival-cleared` by the play that set the rival's lamp.
  const plays =
    query.view === 'recent'
      ? sql`join (
          select s.chart_fingerprint, max(s.created_at) as played_at
          from score s join score_result r on r.score_id = s.id and r.ruleset = ${query.ruleset}
          where s.user_id = ${rival.user_id} and s.assisted = 0 and ${countedResult('s', 'r')}
          group by s.chart_fingerprint
        ) p on p.chart_fingerprint = t.chart_fingerprint`
      : query.view === 'rival-cleared'
        ? sql`join score l on l.id = t.best_lamp_score_id`
        : sql``;
  const after =
    query.after === undefined
      ? sql``
      : sql`and (${first}, ${second}, t.chart_fingerprint) > (${query.after[0]}, ${query.after[1]}, ${query.after[2]})`;
  const rows = await db.all<ListedRow>(sql`
    select ${listedColumns(query.ruleset)},
      ${first} as order_first, ${second} as order_second, ${at} as at
    from best_score t
      join chart c on c.chart_fingerprint = t.chart_fingerprint
      left join best_score m on m.user_id = ${userId} and m.chart_fingerprint = t.chart_fingerprint
        and m.ruleset = t.ruleset and m.assisted = 0
      ${plays}
    where t.user_id = ${rival.user_id} and t.ruleset = ${query.ruleset} and t.assisted = 0
      and ${toldOfRivals(listedChart('c'), sql`m.user_id is not null`)} and ${where} ${after}
    order by order_first, order_second, t.chart_fingerprint limit ${query.limit + 1}`);
  return toChartPage(rows, query.limit, () => ({ handle: rival.handle, displayName: rival.display_name }));
}
