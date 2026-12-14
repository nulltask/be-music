import { describe, expect, test } from 'vite-plus/test';
import { resolveACCoverLength, resolveACGreenNumber } from './display-area.ts';

describe('resolveACCoverLength', () => {
  test('rounds pixels × 999 / 723 up', () => {
    expect(resolveACCoverLength(30 / 723)).toBe(42);
    expect(resolveACCoverLength(600 / 723)).toBe(830);
    expect(resolveACCoverLength(1 / 723)).toBe(2);
  });

  test('keeps the exact values 333 and 666 instead of rounding a float error up', () => {
    expect(resolveACCoverLength(241 / 723)).toBe(333);
    expect(resolveACCoverLength(482 / 723)).toBe(666);
  });

  test('tops out at 999 and is 0 without a cover', () => {
    expect(resolveACCoverLength(1)).toBe(999);
    expect(resolveACCoverLength(1.5)).toBe(999);
    expect(resolveACCoverLength(0)).toBe(0);
    expect(resolveACCoverLength(-0.1)).toBe(0);
    expect(resolveACCoverLength(Number.NaN)).toBe(0);
  });
});

describe('resolveACGreenNumber', () => {
  test('counts tenths of a 60 fps frame, rounded up', () => {
    expect(resolveACGreenNumber(500)).toBe(300);
    expect(resolveACGreenNumber(1000)).toBe(600);
    expect(resolveACGreenNumber(500.1)).toBe(301);
  });

  test('is held to 0–9999', () => {
    expect(resolveACGreenNumber(20_000)).toBe(9999);
    expect(resolveACGreenNumber(0)).toBe(0);
    expect(resolveACGreenNumber(-5)).toBe(0);
    expect(resolveACGreenNumber(Number.NaN)).toBe(0);
  });
});
