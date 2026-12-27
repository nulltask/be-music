import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { RulesetId } from './rulesets.ts';

/**
 * How many judgments a chart has under a ruleset, the measure of its maximum EX score (two per judgment), as SQL over a
 * row of `chart`. `chart.note_count` counts note objects, but a charge note is judged twice, and only a result knows
 * how its ruleset read the chart's long notes (ADR 0063). One chart can even hold results with different counts: a
 * chart that names no long-note mode can be played in several.
 *
 * Where the plays of several players are measured together, the count is that of the best unassisted EX score on the
 * chart: no personal best is higher, so none can exceed the maximum. Without one, it is the chart's own note count.
 * Where a single play is measured, use its own result's `note_count` instead.
 */
export const chartJudgmentCount = (
  chart: { chartFingerprint: SQLWrapper; noteCount: SQLWrapper },
  ruleset: RulesetId,
): SQL<number> => sql<number>`coalesce((
      select top_result.note_count
      from best_score top cross join score_result top_result
        on top_result.score_id = top.best_ex_score_id and top_result.ruleset = top.ruleset
      where top.chart_fingerprint = ${chart.chartFingerprint} and top.ruleset = ${ruleset} and top.assisted = 0
      order by top.best_ex desc, top.best_ex_at, top.user_id limit 1), ${chart.noteCount})`;
