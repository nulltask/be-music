import { RULESET_IDS as ENGINE_RULESET_IDS } from '@be-music/player-engine/ruleset';

/**
 * The rulesets the Scoreboard scores and ranks every play under, in display order: the one list the API schemas and
 * pages read. A play can be played under any ruleset of the engine ({@link PLAYED_RULESET_IDS}).
 */
export const RULESET_IDS = ['lr2', 'beatoraja', '____'] as const satisfies readonly PlayedRulesetId[];

export type RulesetId = (typeof RULESET_IDS)[number];

/**
 * The rulesets a play can have been played under. The database enums read this list: results stored under a ruleset the
 * Scoreboard no longer ranks stay in their tables, and {@link rankedResults} leaves them out.
 */
export const PLAYED_RULESET_IDS = ENGINE_RULESET_IDS;

export type PlayedRulesetId = (typeof ENGINE_RULESET_IDS)[number];

export function isRuleset(value: string | undefined): value is RulesetId {
  return value !== undefined && (RULESET_IDS as readonly string[]).includes(value);
}

/** Orders anything keyed by ruleset in {@link RULESET_IDS} order. */
export const byRulesetOrder = (left: { ruleset: string }, right: { ruleset: string }): number =>
  (RULESET_IDS as readonly string[]).indexOf(left.ruleset) - (RULESET_IDS as readonly string[]).indexOf(right.ruleset);

/** The stored results under the rulesets the Scoreboard ranks, in display order. */
export function rankedResults<T extends { ruleset: string }>(
  results: readonly T[],
): Array<Omit<T, 'ruleset'> & { ruleset: RulesetId }> {
  return results
    .filter((result): result is T & { ruleset: RulesetId } => isRuleset(result.ruleset))
    .sort(byRulesetOrder);
}
