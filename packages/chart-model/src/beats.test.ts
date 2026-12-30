import { describe, expect, test } from 'vite-plus/test';
import { compareLineOrders, normalizePositionDenominator, normalizePositionNumerator } from './beats.ts';

describe('compareLineOrders', () => {
  test.each([
    ['two known orders', { bmsLineOrder: 2 }, { bmsLineOrder: 1 }, '11', 1],
    ['the same order', { bmsLineOrder: 2 }, { bmsLineOrder: 2 }, '11', 0],
    ['two unknown orders', {}, {}, 'D1', 0],
    ['an unknown note order, which does not count over a known one', {}, { bmsLineOrder: 0 }, '11', -1],
    ['an unknown mine order, which does not count over a known one', {}, { bmsLineOrder: 9 }, 'D1', 1],
  ])('compares %s', (_case, left, right, channel, expected) => {
    expect(compareLineOrders(left, right, channel)).toBe(expected);
    expect(compareLineOrders(right, left, channel)).toBe(expected === 0 ? 0 : -expected);
  });
});

describe('event position normalization', () => {
  test('normalizePositionDenominator floors to a positive integer and treats invalid values as 1', () => {
    expect(normalizePositionDenominator(16)).toBe(16);
    expect(normalizePositionDenominator(7.9)).toBe(7);
    expect(normalizePositionDenominator(0.5)).toBe(1);
    expect(normalizePositionDenominator(0)).toBe(1);
    expect(normalizePositionDenominator(-4)).toBe(1);
    expect(normalizePositionDenominator(Number.NaN)).toBe(1);
    expect(normalizePositionDenominator(Number.POSITIVE_INFINITY)).toBe(1);
  });

  test('normalizePositionNumerator floors into the cells of the measure', () => {
    expect(normalizePositionNumerator(3, 16)).toBe(3);
    expect(normalizePositionNumerator(3.7, 16)).toBe(3);
    expect(normalizePositionNumerator(-2, 16)).toBe(0);
    expect(normalizePositionNumerator(16, 16)).toBe(15);
    expect(normalizePositionNumerator(Number.NaN, 16)).toBe(0);
  });
});
