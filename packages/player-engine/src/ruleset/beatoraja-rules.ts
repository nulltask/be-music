/**
 * The beatoraja release whose rules Be-Music plays by. A replay names it (`play.beatorajaRules`), so a play judged by the
 * rules of another release is not read as if it were this one's.
 */
export const BEATORAJA_RULES = '0.9.0';

/** A release a replay may name: {@link BEATORAJA_RULES}. */
export type BeatorajaRules = typeof BEATORAJA_RULES;
