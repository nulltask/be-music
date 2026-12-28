import { describe, expect, test } from 'vite-plus/test';
import { applyFieldRules, applyFieldRulesToAll, type FieldRules } from './field-rules.ts';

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
    expect(applyFieldRules({ ...source }, RULES, 0, { offsetUs: 200 })).toEqual({ timeUs: 300, label: 'a', count: 3 });
    expect(source).toEqual({ timeUs: 500, label: 'a', note: 'b', count: 2 });
  });

  test('lets a rule fill in a missing field, and leaves out one without a value', () => {
    const filled = applyFieldRules<Entry, { offsetUs: number }>({ timeUs: 0, label: 'a' }, RULES, 0, {
      offsetUs: 0,
    });
    expect(filled).toEqual({ timeUs: 0, label: 'a', count: 1 });
    const kept = applyFieldRules<Entry, undefined>(
      { timeUs: 0, label: 'a' },
      { timeUs: 'keep', label: 'keep', note: 'keep', count: 'keep' },
      0,
      undefined,
    );
    expect(Object.keys(kept)).toEqual(['timeUs', 'label']);
  });

  test('moves the times by the offset, and leaves a given field as the copy has it', () => {
    const rules: FieldRules<Entry, undefined> = { timeUs: 'shift', label: 'given', note: 'keep', count: 'shift' };
    expect(applyFieldRules({ timeUs: 500, label: 'b' }, rules, 200, undefined)).toStrictEqual({
      timeUs: 300,
      label: 'b',
    });
    expect(applyFieldRules({ timeUs: 0, label: 'b', count: 0 }, rules, -5, undefined)).toStrictEqual({
      timeUs: 5,
      label: 'b',
      count: 5,
    });
  });

  test('leaves out a field whose rule makes no value of it', () => {
    const rules: FieldRules<Entry, undefined> = {
      timeUs: 'keep',
      label: 'keep',
      note: () => undefined,
      count: 'drop',
    };
    const record = applyFieldRules({ timeUs: 0, label: 'a', note: 'b', count: 2 }, rules, 0, undefined);
    expect(Object.keys(record)).toEqual(['timeUs', 'label']);
  });

  test('rewrites every copy of a list', () => {
    const copies: Entry[] = [
      { timeUs: 500, label: 'a', note: 'b' },
      { timeUs: 700, label: 'c', count: 2 },
    ];
    expect(applyFieldRulesToAll(copies, RULES, 0, { offsetUs: 200 })).toStrictEqual([
      { timeUs: 300, label: 'a', count: 1 },
      { timeUs: 500, label: 'c', count: 3 },
    ]);
  });

  test('does not compile without a rule for every field', () => {
    // @ts-expect-error `count` has no rule.
    const missing: FieldRules<Entry, undefined> = { timeUs: 'keep', label: 'keep', note: 'drop' };
    // @ts-expect-error A required field cannot be dropped.
    const dropped: FieldRules<Entry, undefined> = { timeUs: 'drop', label: 'keep', note: 'drop', count: 'drop' };
    // @ts-expect-error Only a time can be shifted.
    const shifted: FieldRules<Entry, undefined> = { timeUs: 'keep', label: 'shift', note: 'drop', count: 'drop' };
    expect([missing, dropped, shifted]).toHaveLength(3);
  });
});
