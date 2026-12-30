// When a finished play goes to the Scoreboard (Options dialog → Scoreboard → "Submit when"). The Scoreboard takes
// every play the player sends and decides what it shows (docs/scoreboard.md); this rule only lets the player cut the
// traffic down to the plays that improve on what it already has.

import { checkReplayEligibility, type BeMusicReplay, type RulesetId } from '@be-music/player-engine/replay';

/**
 * When a finished play is sent, once "Submit to Scoreboard" is on: `'improved'` (the default) sends a play whose
 * EX-SCORE beats the player's best on the Scoreboard, and the first play of a chart; `'always'` sends every play.
 */
export type ScoreboardSubmitRule = 'improved' | 'always';

/** Every {@link ScoreboardSubmitRule}, for reading a stored setting. */
export const SCOREBOARD_SUBMIT_RULES: readonly ScoreboardSubmitRule[] = ['improved', 'always'];

/** The rule a fresh visit starts with. */
export const DEFAULT_SCOREBOARD_SUBMIT_RULE: ScoreboardSubmitRule = 'improved';

/** Which plays a play is compared with, and how it did: the Scoreboard keeps a best of its own for each of these. */
export interface PlayStanding {
  readonly chartFingerprint: string;
  /** The ruleset the play was judged under here. */
  readonly ruleset: RulesetId;
  /** The rankings of plays without and with assists; `unranked` for the plays it keeps out of both. */
  readonly board: 'main' | 'assisted' | 'unranked';
  /** As judged here, so that two plays compare by one judge whatever the Scoreboard makes of them. */
  readonly exScore: number;
}

/** The standing of a play that can be submitted; `undefined` for another, or without an EX-SCORE. */
export function resolvePlayStanding(replay: BeMusicReplay, exScore: number | undefined): PlayStanding | undefined {
  const eligibility = checkReplayEligibility(replay);
  if (!eligibility.eligible || exScore === undefined) return undefined;
  const { chartFingerprint, assistClass, unranked } = eligibility;
  return {
    chartFingerprint,
    ruleset: replay.play.rules.ruleset,
    board: unranked !== undefined ? 'unranked' : assistClass === 'none' ? 'main' : 'assisted',
    exScore,
  };
}

/**
 * Whether a finished single play is sent under `rule`. `scoreboardBest` is the best EX-SCORE the Scoreboard is known to
 * have of the player's plays of the same standing, and `exScore` the play's own. Without either the play is sent: one
 * play too many is told apart by the Scoreboard, one held back is lost. An equal EX-SCORE is not an improvement.
 */
export function shouldSubmitPlay(
  rule: ScoreboardSubmitRule,
  exScore: number | undefined,
  scoreboardBest: number | undefined,
): boolean {
  if (rule === 'always') return true;
  if (exScore === undefined || scoreboardBest === undefined) return true;
  return exScore > scoreboardBest;
}
