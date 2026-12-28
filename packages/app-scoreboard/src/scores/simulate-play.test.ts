import { expect, test } from 'vite-plus/test';
import { resultOutcome } from './simulate-play.ts';

test('resultOutcome names a truncated result before one of older long notes', () => {
  expect(resultOutcome(false, false)).toBeUndefined();
  expect(resultOutcome(true, true)).toBe('truncated');
  expect(resultOutcome(false, true)).toBe('legacy-long-notes');
});
