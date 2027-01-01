import { definesGauge } from '@be-music/player-engine/replay';
import { RULESET_IDS, type RulesetId } from './rulesets.ts';

/** Why a play has no figures under a ruleset; `unknown` when what is stored of the play does not tell. */
export type UnscoredReason = 'gauge' | 'custom-judge' | 'unknown';

export interface UnscoredRuleset {
  ruleset: RulesetId;
  reason: UnscoredReason;
}

/**
 * The ranked rulesets with no figures among `results`, each with why. The reason is not stored, so it is read from the
 * stored gauge and assist flags by the engine's own rule (ADR 0019). CUSTOM JUDGE has a flag only when it widens the
 * windows, and a course run stores only its last stage's gauge: where neither explains the gap, the reason is `unknown`.
 */
export function listUnscoredRulesets(
  play: { gauge: string; assistFlags: readonly string[]; course: boolean },
  results: readonly { ruleset: string }[],
): UnscoredRuleset[] {
  return RULESET_IDS.filter((ruleset) => !results.some((result) => result.ruleset === ruleset)).map((ruleset) => ({
    ruleset,
    reason: !definesGauge(ruleset, play.gauge as Parameters<typeof definesGauge>[1], play.course)
      ? 'gauge'
      : ruleset !== 'beatoraja' && play.assistFlags.includes('custom-judge')
        ? 'custom-judge'
        : 'unknown',
  }));
}
