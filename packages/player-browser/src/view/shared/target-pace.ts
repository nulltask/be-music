/**
 * A fixed score target as a pace: a target with no replay behind it (a rank border, a score rate, a ranking place)
 * advances evenly with the notes judged, as the built-in score graph paces it (`resolveScorePace`).
 */

import { countJudgmentTotals, type JudgmentCounts } from '@be-music/player-scene-model';

/** The judgment counts a pace is read from. */
export type TargetPaceScore = JudgmentCounts & { readonly total: number };

/** The EX score a target of `targetEXScore` has reached by the notes judged so far. */
export function resolveLinearTargetPace(targetEXScore: number, score: TargetPaceScore): number {
  if (score.total <= 0) return 0;
  const { judgedNotes } = countJudgmentTotals(score);
  return Math.round(targetEXScore * Math.min(1, Math.max(0, judgedNotes / score.total)));
}
