import { RULESET_IDS as ENGINE_RULESET_IDS } from '@be-music/player-engine/ruleset';
import { RANKED_RULESET_IDS, type RankedRulesetId } from '@be-music/registry-schema';

/**
 * Why a stored result is kept but takes no place in a ranking and moves no personal best. `truncated`: the play stopped
 * where its played gauge emptied and this ruleset's would have carried on (ADR 0019).
 */
export const RESULT_OUTCOMES = ['truncated'] as const;

export type ResultOutcome = (typeof RESULT_OUTCOMES)[number];

/**
 * The rulesets the Scoreboard scores and ranks every play under, in display order: the one list the API schemas and
 * pages read, which Be-Music Play reads too. A play can be played under any ruleset of the engine
 * ({@link PLAYED_RULESET_IDS}).
 */
export const RULESET_IDS = RANKED_RULESET_IDS satisfies readonly PlayedRulesetId[];

export type RulesetId = RankedRulesetId;

/**
 * The rulesets a play can have been played under. The database enums read this list: results stored under a ruleset the
 * Scoreboard no longer ranks stay in their tables, and {@link rankedResults} leaves them out.
 */
export const PLAYED_RULESET_IDS = ENGINE_RULESET_IDS;

export type PlayedRulesetId = (typeof ENGINE_RULESET_IDS)[number];

export function isRuleset(value: string | undefined): value is RulesetId {
  return value !== undefined && (RULESET_IDS as readonly string[]).includes(value);
}

function isReadOutcome(outcome: string | null | undefined): boolean {
  return outcome === undefined || outcome === null || (RESULT_OUTCOMES as readonly string[]).includes(outcome);
}

/** Orders anything keyed by ruleset in {@link RULESET_IDS} order. */
export const byRulesetOrder = (left: { ruleset: string }, right: { ruleset: string }): number =>
  (RULESET_IDS as readonly string[]).indexOf(left.ruleset) - (RULESET_IDS as readonly string[]).indexOf(right.ruleset);

/**
 * The stored results under the rulesets the Scoreboard ranks, in display order. A row whose outcome is not one of
 * {@link RESULT_OUTCOMES} is left out: it was stored by rules this version does not read.
 */
export function rankedResults<T extends { ruleset: string; outcome?: string | null }>(
  results: readonly T[],
): Array<Omit<T, 'ruleset'> & { ruleset: RulesetId }> {
  return results
    .filter(
      (result): result is T & { ruleset: RulesetId } => isRuleset(result.ruleset) && isReadOutcome(result.outcome),
    )
    .sort(byRulesetOrder);
}
