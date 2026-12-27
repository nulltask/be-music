import { describe, expect, test } from 'vite-plus/test';
import { applyFieldRules, type FieldRules } from './field-rules.ts';

interface Entry {
  timeUs: number;
  label: string;
  note?: string;
  count?: number;
}

const RULES: FieldRules<Entry, { offsetUs: number }> = {
  timeUs: (timeUs, { offsetUs }) => timeUs - offsetUs,
  label: 'keep',
  note: 'drop',
  count: (count) => (count === undefined ? 1 : count + 1),
};

describe('applyFieldRules', () => {
  test('keeps, drops and rewrites the fields', () => {
    const source: Entry = { timeUs: 500, label: 'a', note: 'b', count: 2 };
    expect(applyFieldRules(source, RULES, { offsetUs: 200 })).toEqual({ timeUs: 300, label: 'a', count: 3 });
    expect(source).toEqual({ timeUs: 500, label: 'a', note: 'b', count: 2 });
  });

  test('lets a rule fill in a missing field, and leaves out one without a value', () => {
    const filled = applyFieldRules<Entry, { offsetUs: number }>({ timeUs: 0, label: 'a' }, RULES, { offsetUs: 0 });
    expect(filled).toEqual({ timeUs: 0, label: 'a', count: 1 });
    const kept = applyFieldRules<Entry, undefined>(
      { timeUs: 0, label: 'a' },
      { timeUs: 'keep', label: 'keep', note: 'keep', count: 'keep' },
      undefined,
    );
    expect(Object.keys(kept)).toEqual(['timeUs', 'label']);
  });

  test('does not compile without a rule for every field', () => {
    // @ts-expect-error `count` has no rule.
    const missing: FieldRules<Entry, undefined> = { timeUs: 'keep', label: 'keep', note: 'drop' };
    // @ts-expect-error A required field cannot be dropped.
    const dropped: FieldRules<Entry, undefined> = { timeUs: 'drop', label: 'keep', note: 'drop', count: 'drop' };
    expect([missing, dropped]).toHaveLength(2);
  });
});
