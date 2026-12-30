/**
 * What the Scoreboard's lists are asked for by (docs/scoreboard.md section 9): Be-Music Play sends these values, and the
 * Scoreboard answers with a list for each.
 */

/**
 * The judge rulesets the Scoreboard scores and ranks every play under, in display order. The engine has others: a play
 * under one of them is stored with its results under these.
 */
export const RANKED_RULESET_IDS = ['lr2', 'beatoraja', 'dx'] as const;

export type RankedRulesetId = (typeof RANKED_RULESET_IDS)[number];

/**
 * The charts on which a player and one of their rivals are compared, for the web player's Rivals folders
 * (docs/scoreboard.md section 9), in the order the folders are listed:
 *
 * - `behind`: both have a record and the rival's EX score is the higher, the smallest gap first;
 * - `close`: both have a record and the gap is within 1% of the maximum EX score, whoever leads,
 *   the smallest gap first and, at the same gap, the charts the player is behind on first;
 * - `rival-cleared`: the rival has cleared the chart and the player has not, the rival's newest lamp first;
 * - `recent`: the charts the rival played, the newest play first, each chart once.
 */
export const RIVAL_CHART_VIEWS = ['behind', 'close', 'rival-cleared', 'recent'] as const;

export type RivalChartView = (typeof RIVAL_CHART_VIEWS)[number];
