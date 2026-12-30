import type { PlayerSummary } from '../core/engine-types.ts';
import { resolveDXRankLabel } from '../ruleset/score.ts';
import type { ReplayRulesetResult } from './format.ts';

/** What a result says beyond the summary. */
export interface RulesetResultFacts {
  readonly maxCombo: number | undefined;
  readonly emptyPoor: number;
  /** The gauge picked, for a play without one of its own. */
  readonly gauge: string;
  /** Whether the ruleset has a score of its own to report (LR2's, plugout's). */
  readonly score: boolean;
}

/**
 * A replay's result under `ruleset` from the score the judge core kept, whether the play made it or a re-judging: the
 * judgment count is the `noteCount`, and a fact that does not hold for the play is left out.
 */
export function buildRulesetResult(
  ruleset: string,
  summary: PlayerSummary,
  facts: RulesetResultFacts,
): ReplayRulesetResult {
  const result: ReplayRulesetResult = {
    ruleset,
    judge: {
      pgreat: summary.perfect,
      great: summary.great,
      good: summary.good,
      bad: summary.bad,
      poor: summary.poor,
      emptyPoor: facts.emptyPoor,
    },
    fast: summary.fast,
    slow: summary.slow,
    exScore: summary.exScore,
    noteCount: summary.total,
    maxCombo: facts.maxCombo ?? 0,
    djLevel: resolveDXRankLabel(summary.exScore, summary.total),
    gauge: {
      type: summary.gauge?.type ?? facts.gauge,
      ...(summary.gauge?.source !== undefined ? { source: summary.gauge.source } : {}),
      ...(summary.gauge?.values ? { values: { ...summary.gauge.values } } : {}),
      final:
        summary.gauge?.max === 100
          ? summary.gauge.current
          : summary.gauge !== undefined && summary.gauge.max > 0
            ? (summary.gauge.current / summary.gauge.max) * 100
            : 0,
      cleared: summary.gauge?.cleared ?? false,
    },
  };
  if (summary.minePoor !== undefined) result.minePoor = summary.minePoor;
  if (summary.judgedNotes !== undefined) result.judgedNotes = summary.judgedNotes;
  if (summary.fullCombo !== undefined) result.fullCombo = summary.fullCombo;
  if (summary.playedNoteCount !== undefined) result.playedNoteCount = summary.playedNoteCount;

  if (summary.gauge?.failedMidPlay === true) {
    result.gauge.failedMidPlay = true;
  }
  if (facts.score) {
    result.score = summary.score;
  }
  if (summary.course !== undefined) {
    result.course = { combo: summary.course.combo, maxCombo: summary.course.maxCombo };
  }
  return result;
}
