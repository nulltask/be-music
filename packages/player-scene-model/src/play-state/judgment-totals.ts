/**
 * A play's score as its readouts show it. What its counts come to — the notes judged, the combo breaks and the BP — is
 * the engine's `countJudgmentTotals`, which every screen reads.
 */

import type { ScoreSummary } from '@be-music/player-engine/ruleset';

export { countJudgmentTotals, type JudgmentCounts, type JudgmentTotals } from '@be-music/player-engine/ruleset';

/** A play's score as its readouts show it: the engine's counts, and the POOR to show beside them. */
export interface DisplayedScore extends ScoreSummary {
  /**
   * The POOR to show. Under LR2 it has the empty POORs too, as LR2's own POOR does; the other rulesets show them apart,
   * and this is `poor`. A sum over the counts reads `poor`, which never has them.
   */
  shownPoor: number;
}
