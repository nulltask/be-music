import { expect, test } from 'vite-plus/test';
import { listUnscoredRulesets } from './unscored.ts';

const play = { gauge: 'GROOVE', assistFlags: [] as string[], course: false };
const only = (...rulesets: string[]) => rulesets.map((ruleset) => ({ ruleset }));

test('a play with figures under every ruleset has no unscored one', () => {
  expect(listUnscoredRulesets(play, only('lr2', 'beatoraja', 'dx'))).toEqual([]);
});

test('a gauge the ruleset lacks is the reason', () => {
  expect(listUnscoredRulesets({ ...play, gauge: 'EX-HARD' }, only('beatoraja', 'dx'))).toEqual([
    { ruleset: 'lr2', reason: 'gauge' },
  ]);
  expect(listUnscoredRulesets({ ...play, gauge: 'P-ATTACK' }, only('lr2'))).toEqual([
    { ruleset: 'beatoraja', reason: 'gauge' },
    { ruleset: 'dx', reason: 'gauge' },
  ]);
});

test('CUSTOM JUDGE is the reason outside beatoraja', () => {
  expect(listUnscoredRulesets({ ...play, assistFlags: ['custom-judge'] }, only('beatoraja'))).toEqual([
    { ruleset: 'lr2', reason: 'custom-judge' },
    { ruleset: 'dx', reason: 'custom-judge' },
  ]);
});

test('a gap the stored play does not explain is unknown', () => {
  // A course plays DEATH under every ruleset, and a qualified gauge is its source's under each.
  expect(listUnscoredRulesets({ ...play, gauge: 'DEATH', course: true }, only('lr2', 'beatoraja'))).toEqual([
    { ruleset: 'dx', reason: 'unknown' },
  ]);
  expect(listUnscoredRulesets({ ...play, gauge: 'lr2:P-ATTACK' }, only('lr2', 'dx'))).toEqual([
    { ruleset: 'beatoraja', reason: 'unknown' },
  ]);
});
