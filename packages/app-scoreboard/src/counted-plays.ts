import { RULESET_REVISIONS } from '@be-music/player-engine/ruleset';
import { sql, type SQL } from 'drizzle-orm';

const CURRENT_REVISIONS = Object.values(RULESET_REVISIONS)
  .map((revision) => `'${revision}'`)
  .join(', ');

/**
 * Which plays and course runs count (docs/scoreboard.md section 6, "Which plays count"), written once for every query.
 * A name is the one the query gives the row: `play` of `score` or `course_score`, `result` of that play's
 * `score_result` or `course_score_result`.
 *
 * - A **counted play** is neither hidden nor stored without ranking (`unranked`). Counts of plays, players and dates
 *   read it. A play a moderator holds is hidden too, and stays hidden until it is released.
 * - A **counted result** is a counted play's figures under one ruleset, judged by the ruleset's current revision
 *   (docs/versioning.md section 3) and without an `outcome` (ADR 0019, ADR 0063). Other figures move no personal best
 *   and reach no list, though the play counts as one. Whatever reads scores or lamps to compare players reads it.
 * - A **listable result** leaves out only the check for hidden plays, for the lists in which players see their own.
 */
const listableResultText = (play: string, result: string): string =>
  `${play}.unranked is null and ${result}.outcome is null and ${result}.ruleset_revision in (${CURRENT_REVISIONS})`;

/** {@link listableResult} of rows already read. */
export const isListableResult = (
  play: { unranked: string | null },
  result: { ruleset: keyof typeof RULESET_REVISIONS; rulesetRevision: string; outcome: string | null },
): boolean =>
  play.unranked === null && result.outcome === null && result.rulesetRevision === RULESET_REVISIONS[result.ruleset];

/** {@link countedResult} as text, for a statement that is not built with Drizzle. */
export const countedResultText = (play: string, result: string): string =>
  `${play}.hidden = 0 and ${listableResultText(play, result)}`;

export const countedPlay = (play: string): SQL => sql.raw(`${play}.hidden = 0 and ${play}.unranked is null`);

export const countedResult = (play: string, result: string): SQL => sql.raw(countedResultText(play, result));

export const listableResult = (play: string, result: string): SQL => sql.raw(listableResultText(play, result));
