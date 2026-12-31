import { expect, test } from 'vite-plus/test';
import { toMicroseconds } from './microseconds.ts';

test('puts instants that differ by a rounding error on the same microsecond', () => {
  expect(0.1 + 0.2).not.toBe(0.3);
  expect(toMicroseconds(0.1 + 0.2)).toBe(toMicroseconds(0.3));
  expect(toMicroseconds(1.2345678)).toBe(1_234_568);
  expect(toMicroseconds(-0.25)).toBe(-250_000);
});

test('keeps an instant that never comes', () => {
  expect(toMicroseconds(Infinity)).toBe(Infinity);
  expect(toMicroseconds(-Infinity)).toBe(-Infinity);
});
