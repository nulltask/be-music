import { resolveGaugeClearPercent, splitGaugePick } from '@be-music/player-engine/ruleset';
import { sql } from 'drizzle-orm';
import { countedResult } from './counted-plays.ts';
import type { Database } from './db/client.ts';
import {
  chartColumns,
  encodeChartCursor,
  isCleared,
  judgmentCountOfRow,
  toChartFacts,
  type ChartBest,
  type ChartCursor,
  type ChartFacts,
  type ChartRow,
} from './rival-charts.ts';
import type { RulesetId } from './rulesets.ts';
import { listedChart } from './told-plays.ts';
import type { Cell, Row } from './db/rows.ts';

/** How far below its clear border a failed play's gauge may end and still count as near a clear, in percent. */
export const NEAR_CLEAR_PERCENT = 10;

/** How far the place above may be, in percent of the chart's maximum EX score (two per judgment). */
export const NEAR_RANK_PERCENT = 1;

/** What the player is just short of on a chart: a clear, or the place above theirs. */
export type NearTarget =
  /** `gauge`: how much more gauge their best failed play needed, in percent. */
  | { kind: 'clear'; gauge: number }
  /** `points`: the EX score to add to share place `rank`. */
  | { kind: 'rank'; rank: number; points: number };

export interface NearChart extends ChartFacts {
  mine: ChartBest;
  near: NearTarget;
}

/** A chart near a goal, `distance` being how far as a share of the most allowed. */
interface Candidate {
  fingerprint: string;
  distance: number;
  /** Gauge missing for a clear; without it, the candidate is for the place above. */
  gauge?: number;
}

const byDistance = (left: Candidate, right: Candidate): number =>
  left.distance - right.distance ||
  (left.fingerprint < right.fingerprint ? -1 : left.fingerprint > right.fingerprint ? 1 : 0);

/**
 * The charts the player has not cleared on which a failed play of theirs ended close to its clear border: a play on a
 * recovery gauge, played to the end. The gauge is the one it ended on, whose border is its source's own.
 */
async function nearClears(db: Database, userId: string, ruleset: RulesetId): Promise<Candidate[]> {
  // A play given up, or ended by a gauge that emptied, leaves notes unjudged; its gauge says nothing of a clear.
  const rows = await db.all<
    Row<'best_score', 'chart_fingerprint'> &
      Row<'chart', 'lane_mode'> &
      Row<'score', 'gauge'> &
      Row<'score_result', 'gauge_type'> & { gauge_final: NonNullable<Cell<'score_result', 'gauge_final'>> }
  >(sql`
    select m.chart_fingerprint, c.lane_mode, s.gauge, r.gauge_type, max(r.gauge_final) as gauge_final
    from best_score m
      join chart c on c.chart_fingerprint = m.chart_fingerprint
      cross join score s on s.user_id = m.user_id and s.chart_fingerprint = m.chart_fingerprint
      cross join score_result r on r.score_id = s.id and r.ruleset = m.ruleset
    where m.user_id = ${userId} and m.ruleset = ${ruleset} and m.assisted = 0 and not ${isCleared(sql`m.best_lamp`)}
      and s.assisted = 0 and ${countedResult('s', 'r')}
      and r.gauge_final > 0
      and r.judges ->> 'pgreat' + r.judges ->> 'great' + r.judges ->> 'good' + r.judges ->> 'bad'
        + r.judges ->> 'poor' >= r.note_count
    group by m.chart_fingerprint, s.gauge, r.gauge_type`);
  const nearest = new Map<string, Candidate>();
  for (const row of rows) {
    const source = splitGaugePick(row.gauge)?.source ?? ruleset;
    const border = resolveGaugeClearPercent(source, row.gauge_type, row.lane_mode ?? '');
    if (border === undefined) continue;
    const gauge = border - row.gauge_final;
    const distance = gauge / NEAR_CLEAR_PERCENT;
    const known = nearest.get(row.chart_fingerprint);
    if (gauge <= 0 || distance > 1 || (known !== undefined && known.distance <= distance)) continue;
    nearest.set(row.chart_fingerprint, { fingerprint: row.chart_fingerprint, distance, gauge });
  }
  return [...nearest.values()];
}

/** The charts on which the next EX score above the player's is close. */
async function nearRanks(db: Database, userId: string, ruleset: RulesetId): Promise<Candidate[]> {
  const rows = await db.all<Row<'best_score', 'chart_fingerprint'> & { distance: number }>(sql`
    select chart_fingerprint, (next_ex - best_ex) * 100.0 / (${NEAR_RANK_PERCENT} * 2 * judgment_count) as distance
    from (
      select m.chart_fingerprint, m.best_ex, ${judgmentCountOfRow(ruleset)} as judgment_count,
        (select min(o.best_ex) from best_score o where o.chart_fingerprint = m.chart_fingerprint
          and o.ruleset = m.ruleset and o.assisted = 0 and o.best_ex > m.best_ex) as next_ex
      from best_score m join chart c on c.chart_fingerprint = m.chart_fingerprint
      where m.user_id = ${userId} and m.ruleset = ${ruleset} and m.assisted = 0
        and ${listedChart('c')} and c.note_count > 0
    ) where (next_ex - best_ex) * 100 <= ${NEAR_RANK_PERCENT} * 2 * judgment_count`);
  return rows.map((row) => ({ fingerprint: row.chart_fingerprint, distance: row.distance }));
}

/**
 * A page of the charts on which the player is just short of a clear or of the place above theirs, for the web player's
 * Almost there folder (docs/scoreboard.md section 9), from their unassisted plays under `ruleset`. Each chart is listed
 * once, a clear before a place, the nearest first by how much of the allowed distance is left. Only goals a device's own
 * best record cannot tell are here: the next DJ rank and a FULL COMBO are the player's to work out.
 *
 * Places count as `loadMyRank` counts them: guests included, ties sharing one. A provisional chart has no places to tell,
 * since nobody else may learn that it was played.
 */
export async function listNearCharts(
  db: Database,
  userId: string,
  query: { ruleset: RulesetId; limit: number; after?: ChartCursor },
): Promise<{ items: NearChart[]; nextCursor: string | null }> {
  const { ruleset, limit, after } = query;
  const [clears, ranks] = await Promise.all([nearClears(db, userId, ruleset), nearRanks(db, userId, ruleset)]);
  const cleared = new Set(clears.map(({ fingerprint }) => fingerprint));
  const last: Candidate | undefined = after && { distance: after[0], fingerprint: after[2] };
  const rest = [...clears, ...ranks.filter(({ fingerprint }) => !cleared.has(fingerprint))]
    .filter((candidate) => last === undefined || byDistance(candidate, last) > 0)
    .sort(byDistance);
  const page = rest.slice(0, limit);
  if (page.length === 0) return { items: [], nextCursor: null };

  const rows = await db.all<
    ChartRow & Row<'best_score', 'best_ex' | 'best_lamp' | 'min_miss'> & { next_ex: number | null; next_rank: number }
  >(sql`
    select n.*, (select count(*) + 1 from best_score o where o.chart_fingerprint = n.chart_fingerprint
        and o.ruleset = ${ruleset} and o.assisted = 0 and o.best_ex > n.next_ex) as next_rank
    from (
      select ${chartColumns(ruleset)}, m.best_ex, m.best_lamp, m.min_miss,
        (select min(o.best_ex) from best_score o where o.chart_fingerprint = m.chart_fingerprint
          and o.ruleset = m.ruleset and o.assisted = 0 and o.best_ex > m.best_ex) as next_ex
      from best_score m join chart c on c.chart_fingerprint = m.chart_fingerprint
      where m.user_id = ${userId} and m.ruleset = ${ruleset} and m.assisted = 0
        and m.chart_fingerprint in (select value from json_each(${JSON.stringify(page.map((c) => c.fingerprint))}))
    ) n`);
  const byFingerprint = new Map(rows.map((row) => [row.chart_fingerprint, row]));
  const items = page.flatMap(({ fingerprint, gauge }): NearChart[] => {
    const row = byFingerprint.get(fingerprint);
    if (row === undefined) return [];
    const mine = { exScore: row.best_ex, clearLamp: row.best_lamp, missCount: row.min_miss };
    if (gauge !== undefined) return [{ ...toChartFacts(row), mine, near: { kind: 'clear', gauge } }];
    // The record above went since the candidates were read.
    if (row.next_ex === null) return [];
    const near = { kind: 'rank', rank: row.next_rank, points: row.next_ex - row.best_ex } as const;
    return [{ ...toChartFacts(row), mine, near }];
  });
  const end = page.at(-1)!;
  return {
    items,
    nextCursor: rest.length > limit ? encodeChartCursor([end.distance, 0, end.fingerprint]) : null,
  };
}
