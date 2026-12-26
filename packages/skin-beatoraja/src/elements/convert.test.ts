import { describe, expect, it } from 'vite-plus/test';
import { finiteNumber, luaNumberText, numberArrayField, numberField, printedValue, stringField } from './convert.ts';

describe('the values a beatoraja skin writes', () => {
  it('reads a number in quotes as the number', () => {
    expect(finiteNumber('10')).toBe(10);
    expect(finiteNumber('-0.5')).toBe(-0.5);
    expect(numberField({ r: '10' }, 'r', 255)).toBe(10);
    expect(numberArrayField({ op: ['901', -1] }, 'op')).toEqual([901, -1]);
  });

  it('falls back for what is no number', () => {
    for (const value of ['', ' ', 'ten', Number.NaN, Number.POSITIVE_INFINITY, true, null, undefined, {}]) {
      expect(finiteNumber(value)).toBeUndefined();
      expect(numberField({ r: value }, 'r', 255)).toBe(255);
    }
  });

  it('reads a number or a boolean as the text LuaJ prints', () => {
    expect(stringField({ constantText: 'NOTES' }, 'constantText')).toBe('NOTES');
    expect(stringField({ constantText: '' }, 'constantText')).toBe('');
    expect(stringField({ constantText: 48 }, 'constantText')).toBe('48');
    expect(printedValue(false)).toBe('false');
    expect(printedValue(98.76)).toBe('98.76');
    // A LuaJ number prints as a Java `float`.
    expect(printedValue(0.1 + 0.2)).toBe('0.3');
    expect(printedValue(1 / 3)).toBe('0.33333334');
    expect(printedValue(Number.NaN)).toBe('nan');
    expect(printedValue(Number.NEGATIVE_INFINITY)).toBe('-inf');
  });

  it('prints large and tiny numbers as Java does', () => {
    expect(luaNumberText(3_000_000_000)).toBe('3000000000');
    expect(luaNumberText(2 ** 53)).toBe('9007199254740992');
    expect(luaNumberText(-(2 ** 63))).toBe('-9223372036854775808');
    expect(luaNumberText(1e19)).toBe('1.0E19');
    expect(luaNumberText(123_456_789.123)).toBe('1.2345679E8');
    expect(luaNumberText(0.0001)).toBe('1.0E-4');
    expect(luaNumberText(0.001)).toBe('0.001');
    expect(luaNumberText(123_456.999_999)).toBe('123457.0');
    expect(luaNumberText(-0)).toBe('0');
  });

  it('has no text for a field without a value', () => {
    expect(stringField({}, 'constantText')).toBeUndefined();
    expect(printedValue(null)).toBeUndefined();
    expect(printedValue({ kind: 'beatoraja-lua-function' })).toBeUndefined();
  });
});
