/** Every supported judge ruleset id, in canonical display order. */
export const RULESET_IDS = ['lr2', 'beatoraja', 'dx', 'plugout'] as const;

export type RulesetId = (typeof RULESET_IDS)[number];

/** Whether `value` names a judge ruleset. */
export function isRulesetId(value: unknown): value is RulesetId {
  return typeof value === 'string' && (RULESET_IDS as readonly string[]).includes(value);
}
