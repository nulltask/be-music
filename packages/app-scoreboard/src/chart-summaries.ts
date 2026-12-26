import { CLEAR_LAMPS, clearLampRank, compareClearLamps } from '@be-music/player-engine/ruleset';
import { sql, type SQL } from 'drizzle-orm';
import type { Database } from './db/client.ts';
import { storedRuleset } from './db/stored-ruleset.ts';
import { isCleared, type ChartBest } from './rival-charts.ts';
import type { RulesetId } from './rulesets.ts';

/** How many rivals a summary names, the best EX score first. */
export const SUMMARY_RIVALS = 3;

/** What the Scoreboard says of a chart on the web player's select screen, from unassisted bests under one ruleset. */
export interface ChartSummary {
  /** Players with a record, guests included. */
  players: number;
  clearedPlayers: number;
  /** Players with a FULL COMBO or better. */
  fullComboPlayers: number;
  /** The viewer's place by EX score among them, as `loadMyRank` counts it. */
  myRank?: number;
  /** The viewer's rivals with the best EX scores, at most {@link SUMMARY_RIVALS}; only for a signed-in viewer. */
  rivals?: (ChartBest & { handle: string; displayName: string })[];
}

/** The stored ranks of the lamps at FULL COMBO and above, as a JSON array for `json_each`. */
const FULL_COMBO = JSON.stringify(
  CLEAR_LAMPS.filter((lamp) => compareClearLamps(lamp, 'FULL_COMBO') >= 0).map(clearLampRank),
);
const isFullCombo = (lamp: SQL): SQL => sql`${lamp} in (select value from json_each(${FULL_COMBO}))`;

/**
 * The summary of each chart, by chart fingerprint. A chart nobody has a ranked record on is left out, and so is one
 * still provisional unless the viewer has a record on it: nobody else may learn that it was played. Such a chart counts
 * the viewer alone and names no rival.
 */
export async function loadChartSummaries(
  db: Database,
  query: { chartFingerprints: readonly string[]; ruleset: RulesetId; userId?: string },
): Promise<Record<string, ChartSummary>> {
  const wanted = sql`(select value from json_each(${JSON.stringify(query.chartFingerprints)}))`;
  const { userId } = query;
  // No user has an empty id, so signed out nothing is the viewer's.
  const me = userId ?? '';
  const countsQuery = db.all<{
    chart_fingerprint: string;
    players: number;
    cleared: number;
    full_combo: number;
    my_ex: number | null;
    above: number | null;
  }>(sql`
    select c.chart_fingerprint, count(*) as players, sum(${isCleared(sql`b.best_lamp`)}) as cleared,
      sum(${isFullCombo(sql`b.best_lamp`)}) as full_combo, max(m.best_ex) as my_ex, sum(b.best_ex > m.best_ex) as above
    from chart c
      join best_score b on b.chart_fingerprint = c.chart_fingerprint and b.ruleset = ${storedRuleset(query.ruleset)} and b.assisted = 0
        and (c.status = 'listed' or b.user_id = ${me})
      left join best_score m on m.user_id = ${me} and m.chart_fingerprint = c.chart_fingerprint
        and m.ruleset = ${storedRuleset(query.ruleset)} and m.assisted = 0
    where c.chart_fingerprint in ${wanted}
    group by c.chart_fingerprint`);
  const rivalsQuery =
    userId === undefined
      ? []
      : db.all<{
          chart_fingerprint: string;
          handle: string;
          display_name: string;
          best_ex: number;
          best_lamp: number;
          min_miss: number;
        }>(sql`
    select * from (
      select b.chart_fingerprint, p.handle, p.display_name, b.best_ex, b.best_lamp, b.min_miss,
        row_number() over (partition by b.chart_fingerprint order by b.best_ex desc, b.best_ex_at, p.handle) as place
      from rival r
        join profile p on p.user_id = r.rival_user_id
        join best_score b on b.user_id = r.rival_user_id and b.ruleset = ${storedRuleset(query.ruleset)} and b.assisted = 0
          and b.chart_fingerprint in ${wanted}
        join chart c on c.chart_fingerprint = b.chart_fingerprint and c.status = 'listed'
      where r.user_id = ${userId}
    ) where place <= ${SUMMARY_RIVALS} order by chart_fingerprint, place`);
  const [counts, rivals] = await Promise.all([countsQuery, rivalsQuery]);

  const rivalsOf = new Map<string, typeof rivals>();
  for (const row of rivals) rivalsOf.set(row.chart_fingerprint, [...(rivalsOf.get(row.chart_fingerprint) ?? []), row]);
  return Object.fromEntries(
    counts.map((row): [string, ChartSummary] => [
      row.chart_fingerprint,
      {
        players: row.players,
        clearedPlayers: row.cleared,
        fullComboPlayers: row.full_combo,
        ...(row.my_ex === null ? {} : { myRank: (row.above ?? 0) + 1 }),
        ...(userId === undefined
          ? {}
          : {
              rivals: (rivalsOf.get(row.chart_fingerprint) ?? []).map((rival) => ({
                handle: rival.handle,
                displayName: rival.display_name,
                exScore: rival.best_ex,
                clearLamp: rival.best_lamp,
                missCount: rival.min_miss,
              })),
            }),
      },
    ]),
  );
}
