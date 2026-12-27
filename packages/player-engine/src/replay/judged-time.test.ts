import { expect, test } from 'vite-plus/test';
import { resolveReplayJudgedAtUs } from './judged-time.ts';

test('judges an input past an LR2 reversal on the mirrored clock', () => {
  expect(resolveReplayJudgedAtUs({}, 900)).toBe(900);
  expect([400, 500, 600].map((timeUs) => resolveReplayJudgedAtUs({ reversalTimeUs: 500 }, timeUs))).toEqual([
    400, 500, 400,
  ]);
  // The clock turns at the tick the reversal fired on, when the replay has it.
  const reversal = { reversalTimeUs: 500, reversalActivationUs: 510 };
  expect([505, 520].map((timeUs) => resolveReplayJudgedAtUs(reversal, timeUs))).toEqual([505, 500]);
});
