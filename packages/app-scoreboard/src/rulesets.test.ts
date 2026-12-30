import { describe, expect, test } from 'vite-plus/test';
import { isOn } from './http/query.ts';
import { byRulesetOrder, isRuleset, PLAYED_RULESET_IDS, rankedResults, RULESET_IDS } from './rulesets.ts';

describe('rulesets', () => {
  test('isRuleset accepts exactly the ranked rulesets', () => {
    expect(RULESET_IDS.every((id) => isRuleset(id))).toBe(true);
    expect(isRuleset('LR2')).toBe(false);
    expect(isRuleset(undefined)).toBe(false);
  });

  test('byRulesetOrder sorts into display order', () => {
    const sorted = [{ ruleset: 'dx' }, { ruleset: 'lr2' }, { ruleset: 'beatoraja' }].sort(byRulesetOrder);
    expect(sorted.map((entry) => entry.ruleset)).toEqual(['lr2', 'beatoraja', 'dx']);
  });

  test('every ranked ruleset can be played under, and plugout is played but not ranked', () => {
    expect(PLAYED_RULESET_IDS).toEqual(expect.arrayContaining([...RULESET_IDS]));
    expect(PLAYED_RULESET_IDS).toContain('plugout');
    expect(isRuleset('plugout')).toBe(false);
  });

  test('rankedResults leaves out stored results of other rulesets and keeps the stored list as it is', () => {
    const stored = [{ ruleset: 'plugout' }, { ruleset: 'dx' }, { ruleset: 'lr2' }];
    expect(rankedResults(stored)).toEqual([{ ruleset: 'lr2' }, { ruleset: 'dx' }]);
    expect(stored).toHaveLength(3);
  });

  test('rankedResults leaves out a stored result whose outcome this version does not read', () => {
    const stored = [
      { ruleset: 'lr2', outcome: null },
      { ruleset: 'beatoraja', outcome: 'truncated' },
      { ruleset: 'dx', outcome: 'from-another-version' },
    ];
    expect(rankedResults(stored).map(({ ruleset }) => ruleset)).toEqual(['lr2', 'beatoraja']);
  });
});

describe('isOn', () => {
  test('turns on for 1 and true only', () => {
    expect(['1', 'true'].map(isOn)).toEqual([true, true]);
    expect(['0', 'false', 'yes', '', undefined].map(isOn)).toEqual([false, false, false, false, false]);
  });
});
