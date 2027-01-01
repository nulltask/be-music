import { bindingFingerprints, type ScoreboardChartSummary, type ScoreboardChartset } from '@be-music/registry-schema';
import { openDatabase } from './db/client.ts';
import { loadReplayStats } from './replay-stats.ts';
import { listedChartText } from './told-plays.ts';
import type { Row } from './db/rows.ts';

/**
 * What the Registry reads from the Scoreboard over a service binding besides file-hash lookups (ADR 0055): only what
 * the Scoreboard's public chart and chartset pages show. A chart still provisional has no chartset here, and its plays
 * count as none.
 */

/** The work (BMS Search's) each listed chart is filed under, by chart fingerprint. */
export async function listedChartsets(
  d1: D1Database,
  fingerprints: unknown,
): Promise<Record<string, ScoreboardChartset>> {
  const asked = bindingFingerprints(fingerprints);
  if (asked.length === 0) return {};
  const rows = await d1
    .prepare(
      `select c.chart_fingerprint, s.id, s.title from chart c join chartset s on s.id = c.chartset_id
       where c.chart_fingerprint in (select value from json_each(?)) and ${listedChartText('c')}`,
    )
    .bind(JSON.stringify(asked))
    .all<Row<'chart', 'chart_fingerprint'> & Row<'chartset', 'id' | 'title'>>();
  return Object.fromEntries(rows.results.map((row) => [row.chart_fingerprint, { id: row.id, title: row.title }]));
}

/**
 * How each chart the Scoreboard has a page for has been played, by chart fingerprint, under LR2, the ruleset the
 * rankings show by default: the visible, unassisted ranked plays the chart page's statistics count, which are none
 * until the chart is listed. A chart nobody has submitted a play of has no page, and is left out.
 */
export async function listedChartSummaries(
  d1: D1Database,
  fingerprints: unknown,
): Promise<Record<string, ScoreboardChartSummary>> {
  const asked = bindingFingerprints(fingerprints);
  if (asked.length === 0) return {};
  const [known, stats] = await Promise.all([
    d1
      .prepare('select chart_fingerprint from chart where chart_fingerprint in (select value from json_each(?))')
      .bind(JSON.stringify(asked))
      .all<Row<'chart', 'chart_fingerprint'>>(),
    loadReplayStats(openDatabase(d1), asked),
  ]);
  const found: Record<string, ScoreboardChartSummary> = {};
  for (const { chart_fingerprint: fingerprint } of known.results) {
    const lr2 = stats.get(fingerprint)?.find((row) => row.ruleset === 'lr2');
    found[fingerprint] = { players: lr2?.players ?? 0, plays: lr2?.plays ?? 0, clears: lr2?.clears ?? 0 };
  }
  return found;
}
