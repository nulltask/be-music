import { expect, test } from 'vite-plus/test';
import { formatScoreReadout } from './score-readout.ts';

const FULL_PGREAT = { total: 4, exScore: 8 };

test.each([
  ['lr2', 200000, 'EX 8/8  SCORE 200000/200000'],
  ['plugout', 100000, 'EX 8/8  SCORE 100000/100000'],
] as const)('shows the score of %s out of its own maximum', (ruleset, score, text) => {
  expect(formatScoreReadout({ ...FULL_PGREAT, score }, ruleset, 'EX')).toBe(text);
});

test.each(['beatoraja', 'dx'] as const)('shows only the EX-SCORE under %s, which has no other score', (ruleset) => {
  expect(formatScoreReadout({ ...FULL_PGREAT, score: 8 }, ruleset, 'EX-SCORE')).toBe('EX-SCORE 8/8');
});
