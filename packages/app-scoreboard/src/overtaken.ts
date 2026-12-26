import { sql } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { storedRuleset } from './db/stored-ruleset.ts';
import { listedColumns, toChartPage, type ChartCursor, type ChartPage, type ListedRow } from './rival-charts.ts';
import type { RulesetId } from './rulesets.ts';

/** How long a chart on which a rival passed the player stays listed, in days. */
export const OVERTAKEN_DAYS = 30;

const DAY_MS = 86_400_000;

/**
 * A page of the charts on which a rival passed the player lately, for the web player's Overtaken folder
 * (docs/scoreboard.md section 9), from the unassisted bests of both under `ruleset`.
 *
 * A rival passed the player when they lead now and their first play above the player's present best came after the player
 * set it, within {@link OVERTAKEN_DAYS} days. A chart the rival has led all along is not one, and a chart leaves the list
 * once the player leads or ties again. Hidden, moderated and unranked plays count nowhere.
 *
 * Each chart is listed once, the latest passing first: `at` is when the last rival to pass did so, and `rival` the one of
 * them with the best EX score. A provisional chart can be listed, since the player has a record on it.
 */
export async function listOvertaken(
  db: Database,
  userId: string,
  query: { ruleset: RulesetId; limit: number; now: number; after?: ChartCursor },
): Promise<ChartPage> {
  const since = query.now - OVERTAKEN_DAYS * DAY_MS;
  // The two conditions on `t.best_ex_at` follow from those on `passed_at`, which no best predates; they spare reading the
  // plays of every chart a rival leads on. `cross join` keeps SQLite to the rivals' bests, rather than everybody's above
  // the player's on each chart, and the `+` to the rival's plays of the chart, rather than all they played.
  const after =
    query.after === undefined
      ? sql``
      : sql`and (order_first, chart_fingerprint) > (${query.after[0]}, ${query.after[2]})`;
  const rows = await db.all<ListedRow & { handle: string; display_name: string }>(sql`
    with passing as (
      select m.chart_fingerprint, t.user_id, t.best_ex, t.best_ex_at, m.best_ex_at as my_ex_at,
        (select min(+s.created_at) from score s join score_result r on r.score_id = s.id and r.ruleset = t.ruleset
          where s.user_id = t.user_id and s.chart_fingerprint = t.chart_fingerprint and s.assisted = 0 and s.hidden = 0
            and s.moderated = 0 and s.unranked is null and r.outcome is null and r.ex_score > m.best_ex) as passed_at
      from rival v
        cross join best_score t on t.user_id = v.rival_user_id and t.ruleset = ${storedRuleset(query.ruleset)} and t.assisted = 0
        cross join best_score m on m.user_id = v.user_id and m.chart_fingerprint = t.chart_fingerprint
          and m.ruleset = t.ruleset and m.assisted = 0
      where v.user_id = ${userId}
        and t.best_ex > m.best_ex and t.best_ex_at > m.best_ex_at and t.best_ex_at > ${since}
    ), overtaken as (
      select chart_fingerprint, user_id, max(passed_at) over (partition by chart_fingerprint) as at,
        row_number() over (partition by chart_fingerprint order by best_ex desc, best_ex_at, user_id) as place
      from passing where passed_at > my_ex_at and passed_at > ${since}
    )
    select * from (
      select ${listedColumns}, p.handle, p.display_name, -o.at as order_first, 0 as order_second, o.at
      from overtaken o
        join chart c on c.chart_fingerprint = o.chart_fingerprint
        join profile p on p.user_id = o.user_id
        join best_score m on m.user_id = ${userId} and m.chart_fingerprint = o.chart_fingerprint
          and m.ruleset = ${storedRuleset(query.ruleset)} and m.assisted = 0
        join best_score t on t.user_id = o.user_id and t.chart_fingerprint = o.chart_fingerprint
          and t.ruleset = ${storedRuleset(query.ruleset)} and t.assisted = 0
      where o.place = 1
    ) where true ${after} order by order_first, chart_fingerprint limit ${query.limit + 1}`);
  return toChartPage(rows, query.limit, (row) => ({ handle: row.handle, displayName: row.display_name }));
}
