import { describe, expect, test } from 'vite-plus/test';
import { expectNonNegativeInteger, expectPositiveNumber, numberFrom, ReplayParseError } from './parse.ts';

describe('expectPositiveNumber', () => {
  test('reads a number over 0', () => {
    expect([0.5, 1, 120].map((value) => expectPositiveNumber(value, 'tempo'))).toEqual([0.5, 1, 120]);
  });

  test.each([0, -1, Number.NaN, Infinity, '1', undefined])('refuses %s', (value) => {
    expect(() => expectPositiveNumber(value, 'tempo')).toThrow(ReplayParseError);
    expect(() => expectPositiveNumber(value, 'tempo')).toThrow(/^tempo: expected a (positive|finite) number$/);
  });
});

describe('numberFrom', () => {
  test('reads a number of the range, both ends included', () => {
    const parse = numberFrom(0, 1);
    expect([0, 0.25, 1].map((value) => parse(value, 'rate'))).toEqual([0, 0.25, 1]);
    for (const value of [-0.01, 1.01]) expect(() => parse(value, 'rate')).toThrow('rate: expected 0..1');
    expect(() => parse('1', 'rate')).toThrow('rate: expected a finite number');
  });

  test('reads what its parser reads', () => {
    const parse = numberFrom(1, 100, expectNonNegativeInteger);
    expect(parse(100, 'depth')).toBe(100);
    expect(() => parse(1.5, 'depth')).toThrow('depth: expected a non-negative integer');
    expect(() => parse(0, 'depth')).toThrow('depth: expected 1..100');
  });
});
