import { expect, test } from 'vite-plus/test';
import { BEATORAJA_RULES, CURRENT_BEATORAJA_RULES, hasBeatorajaRulesSince } from './beatoraja-rules.ts';

test('a play runs on the newest rules, and an earlier release has none of a later one', () => {
  expect(CURRENT_BEATORAJA_RULES).toBe(BEATORAJA_RULES.at(-1));
  expect(hasBeatorajaRulesSince(undefined, '0.9.0')).toBe(true);
  expect(hasBeatorajaRulesSince('0.9.0', '0.9.0')).toBe(true);
  expect(hasBeatorajaRulesSince('0.8.9', '0.9.0')).toBe(false);
  expect(hasBeatorajaRulesSince('0.8.9', '0.8.9')).toBe(true);
});
