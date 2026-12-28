/**
 * The beatoraja releases whose rules differ, oldest first. A play runs on the newest and its replay names it
 * (`play.beatorajaRules`), so a later release changes new plays only: a replay is judged again by the rules it was
 * played by. A replay without the field is from before Be-Music recorded it, and was played by those of 0.8.9.
 */
export const BEATORAJA_RULES = ['0.8.9', '0.9.0'] as const;

/** A release of {@link BEATORAJA_RULES}. */
export type BeatorajaRules = (typeof BEATORAJA_RULES)[number];

/** The release whose rules a new play runs on. */
export const CURRENT_BEATORAJA_RULES: BeatorajaRules = '0.9.0';

/** Whether `rules` (the current ones when absent) are those of the release `since` or a later one. */
export function hasBeatorajaRulesSince(rules: BeatorajaRules | undefined, since: BeatorajaRules): boolean {
  return BEATORAJA_RULES.indexOf(rules ?? CURRENT_BEATORAJA_RULES) >= BEATORAJA_RULES.indexOf(since);
}
