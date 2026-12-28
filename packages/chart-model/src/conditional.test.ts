import { describe, expect, test } from 'vite-plus/test';
import {
  evaluateConditionalCondition,
  findConditionalDefaultBranch,
  parseConditionalCondition,
  selectConditionalBranch,
  type ConditionalPlayState,
} from './conditional.ts';

const state = (values: Partial<ConditionalPlayState> = {}): ConditionalPlayState => ({
  SCORE: 0,
  RATE: 0,
  COMBO: 0,
  MAXCOMBO: 0,
  PGREAT: 0,
  GREAT: 0,
  GOOD: 0,
  BAD: 0,
  POOR: 0,
  MISS: 0,
  GAUGE: 0,
  LAMP: 0,
  AUTO: 0,
  ...values,
});

describe('#CONDITIONAL conditions', () => {
  test('parseConditionalCondition reads a variable, an operator and a number', () => {
    expect(parseConditionalCondition('MISS>=100')).toEqual({ variable: 'MISS', operator: '>=', value: 100 });
    expect(parseConditionalCondition(' rate < 85.5 ')).toEqual({ variable: 'RATE', operator: '<', value: 85.5 });
    expect(parseConditionalCondition('AUTO==1')).toEqual({ variable: 'AUTO', operator: '==', value: 1 });
    expect(parseConditionalCondition('LAMP!=-1')).toEqual({ variable: 'LAMP', operator: '!=', value: -1 });
  });

  test('parseConditionalCondition rejects unknown variables, operators and values', () => {
    for (const text of ['', 'MISS', 'MISS=1', 'MISS=>1', 'HP>1', 'MISS>x', 'MISS>1 AND COMBO>2']) {
      expect(parseConditionalCondition(text)).toBeUndefined();
    }
  });

  test('evaluateConditionalCondition compares the value the state holds', () => {
    const at = state({ COMBO: 50, GAUGE: 29.5 });
    const holds = (text: string) => evaluateConditionalCondition(parseConditionalCondition(text)!, at);
    expect([holds('COMBO>50'), holds('COMBO>=50'), holds('COMBO<50'), holds('COMBO<=50')]).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect([holds('COMBO==50'), holds('COMBO!=50'), holds('GAUGE<30')]).toEqual([true, false, true]);
  });

  test('selectConditionalBranch takes the first branch that holds, the default always holding', () => {
    const block = {
      measure: 65.5,
      branches: [{ when: 'MISS>=100' }, { when: 'GAUGE<30' }, { default: true as const }],
    };
    expect(selectConditionalBranch(block, state({ MISS: 100, GAUGE: 10 }))).toBe(0);
    expect(selectConditionalBranch(block, state({ MISS: 99, GAUGE: 10 }))).toBe(1);
    expect(selectConditionalBranch(block, state({ MISS: 99, GAUGE: 30 }))).toBe(2);
    expect(findConditionalDefaultBranch(block)).toBe(2);
  });

  test('a condition that cannot be read never holds; without a default no branch may be taken', () => {
    const block = { measure: 1, branches: [{ when: 'HP>0' }, { when: 'COMBO>0' }] };
    expect(selectConditionalBranch(block, state({ COMBO: 1 }))).toBe(1);
    expect(selectConditionalBranch(block, state())).toBeUndefined();
    expect(findConditionalDefaultBranch(block)).toBeUndefined();
  });
});
