import type { ScoreSummary } from '@be-music/player-engine/ruleset';
import type { PlayResult } from './result.ts';

/**
 * The engine's `score` as a result carries it: `score.poor` is `shownPoor`, the POOR its screens show
 * (`resolveDisplayedPoor`), and the engine's own count stays beside it (`judgedPoor`) where the two differ. The results of
 * a single play and of a course run both go through here, so their screens count POORs alike.
 */
export function resultScoreOf(score: ScoreSummary, shownPoor: number): Pick<PlayResult, 'score' | 'judgedPoor'> {
  return {
    score: { ...score, poor: shownPoor },
    ...(shownPoor !== score.poor ? { judgedPoor: score.poor } : {}),
  };
}
