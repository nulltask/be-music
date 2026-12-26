import { renameLegacyRuleset, RULESET_IDS as ENGINE_RULESET_IDS } from '@be-music/player-engine/ruleset';

/**
 * Why a stored result is kept but takes no place in a ranking and moves no personal best:
 *
 * - `truncated`: the play stopped where its played gauge emptied and this ruleset's would have carried on (ADR 0019);
 * - `legacy-long-notes`: the play is from before a ruleset stopped changing a chart's long notes, so its score counts
 *   other judgments than a play of the same chart today (ADR 0063).
 */
export const RESULT_OUTCOMES = ['truncated', 'legacy-long-notes'] as const;

export type ResultOutcome = (typeof RESULT_OUTCOMES)[number];

/**
 * The rulesets the Scoreboard scores and ranks every play under, in display order: the one list the API schemas and
 * pages read. A play can be played under any ruleset of the engine ({@link PLAYED_RULESET_IDS}).
 */
export const RULESET_IDS = ['lr2', 'beatoraja', 'dx'] as const satisfies readonly PlayedRulesetId[];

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

/** The ruleset a request, a link, a cookie or a stored row names, by today's id or an earlier one (ADR 0067). */
export function readRuleset(value: string | undefined): RulesetId | undefined {
  const id = value === undefined ? undefined : renameLegacyRuleset(value);
  return isRuleset(id) ? id : undefined;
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
