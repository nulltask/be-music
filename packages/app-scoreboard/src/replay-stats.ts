import { CLEAR_LAMPS, clearLampRank, compareClearLamps } from '@be-music/player-engine/ruleset';
import { sql } from 'drizzle-orm';
import { countedResult } from './counted-plays.ts';
import type { Database } from './db/client.ts';
import { isRuleset, RULESET_IDS, type RulesetId } from './rulesets.ts';
import { listedChart } from './told-plays.ts';
import type { Cell, Row } from './db/rows.ts';

const clears = CLEAR_LAMPS.filter((lamp) => compareClearLamps(lamp, 'FAILED') > 0).map(clearLampRank);

export interface ReplayStats {
  ruleset: RulesetId;
  plays: number;
  players: number;
  clears: number;
  fast: number;
  slow: number;
  failures: number[];
}

/** One query for a chart or a whole page of Registry charts. Count people across all segments, not per segment. */
export async function loadReplayStats(
  db: Database,
  fingerprints: readonly string[],
): Promise<Map<string, ReplayStats[]>> {
  const stats = new Map<string, ReplayStats[]>();
  const segments = Array.from({ length: 10 }, (_, i) => sql`count(case when r.failure_segment = ${i} then 1 end)`);
  const rows = await db.all<
    Omit<ReplayStats, 'ruleset' | 'failures'> &
      Row<'score_result', 'ruleset'> & { fingerprint: Cell<'chart', 'chart_fingerprint'>; bins: string }
  >(sql`
 select c.chart_fingerprint as fingerprint, r.ruleset, count(*) as plays, count(distinct s.user_id) as players,
 count(case when r.clear_lamp in (select value from json_each(${JSON.stringify(clears)})) then 1 end) as clears,
 coalesce(sum(json_extract(r.judges,'$.fast')),0) as fast, coalesce(sum(json_extract(r.judges,'$.slow')),0) as slow,
 json_array(${sql.join(segments, sql`,`)}) as bins
 from chart c join score s on s.chart_fingerprint=c.chart_fingerprint
 join score_result r on r.score_id=s.id
 where c.chart_fingerprint in (select value from json_each(${JSON.stringify(fingerprints)}))
 and ${listedChart('c')} and s.assisted=0 and ${countedResult('s', 'r')}
 group by c.chart_fingerprint,r.ruleset`);
  for (const { fingerprint, bins, ruleset, ...row } of rows) {
    if (!isRuleset(ruleset)) continue;
    const group = stats.get(fingerprint) ?? [];
    group.push({ ruleset, ...row, failures: JSON.parse(bins) as number[] });
    stats.set(fingerprint, group);
  }
  for (const group of stats.values())
    group.sort((a, b) => RULESET_IDS.indexOf(a.ruleset) - RULESET_IDS.indexOf(b.ruleset));
  return stats;
}
