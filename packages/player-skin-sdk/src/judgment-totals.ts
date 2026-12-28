import { countJudgmentTotals } from '@be-music/player-scene-model';
import type { BeMusicGameplayRuntime, BeMusicJudgmentTotals } from './types.ts';

/**
 * What a gameplay `runtime`'s judgment counts (the 1P player's or its `secondPlayer`'s) come to: the notes judged, the
 * combo breaks and the BP, as the player worked them out ({@link BeMusicGameplayRuntime.judgmentTotals}). A runtime
 * without them, such as one a test writes by hand, is counted from its POORs as they stand, each a missed note, and
 * `emptyPoor` empty POORs beside them.
 */
export function resolveRuntimeJudgmentTotals(
  runtime: Pick<BeMusicGameplayRuntime, 'perfect' | 'great' | 'good' | 'bad' | 'poor' | 'judgmentTotals'>,
  emptyPoor = 0,
): BeMusicJudgmentTotals {
  return (
    runtime.judgmentTotals ??
    countJudgmentTotals({
      perfect: runtime.perfect ?? 0,
      great: runtime.great ?? 0,
      good: runtime.good ?? 0,
      bad: runtime.bad ?? 0,
      poor: runtime.poor ?? 0,
      emptyPoor,
    })
  );
}
