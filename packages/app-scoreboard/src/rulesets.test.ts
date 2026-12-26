import { describe, expect, test } from 'vite-plus/test';
import { LEGACY_DX_RULESET_ID } from '@be-music/player-engine/ruleset';
import { isOn } from './http/query.ts';
import { byRulesetOrder, isRuleset, PLAYED_RULESET_IDS, rankedResults, readRuleset, RULESET_IDS } from './rulesets.ts';

describe('rulesets', () => {
  test('isRuleset accepts exactly the ranked rulesets', () => {
    expect(RULESET_IDS.every((id) => isRuleset(id))).toBe(true);
    expect(isRuleset('LR2')).toBe(false);
    expect(isRuleset(undefined)).toBe(false);
  });

  test("readRuleset takes a ranked ruleset, by DX Mode's earlier id too", () => {
    expect(RULESET_IDS.map(readRuleset)).toEqual([...RULESET_IDS]);
    expect(readRuleset(LEGACY_DX_RULESET_ID)).toBe('dx');
    for (const value of ['plugout', `${LEGACY_DX_RULESET_ID}:HARD`, '', undefined])
      expect(readRuleset(value)).toBeUndefined();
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
});

describe('isOn', () => {
  test('turns on for 1 and true only', () => {
    expect(['1', 'true'].map(isOn)).toEqual([true, true]);
    expect(['0', 'false', 'yes', '', undefined].map(isOn)).toEqual([false, false, false, false, false]);
  });
});
