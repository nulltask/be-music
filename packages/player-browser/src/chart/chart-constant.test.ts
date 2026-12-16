import { describe, expect, test } from 'vite-plus/test';
import { ChartConstantLatch, resolveConstantDurationMs } from './chart-constant.ts';

describe('ChartConstantLatch', () => {
  test('takes nothing before the chart starts', () => {
    const latch = new ChartConstantLatch();
    expect(latch.latch(false, () => 800)).toBeUndefined();
    expect(latch.durationMs).toBeUndefined();
  });

  test('keeps the first visible time once the chart plays', () => {
    const latch = new ChartConstantLatch();
    expect(latch.latch(true, () => 800)).toBe(800);
    expect(latch.latch(true, () => 400)).toBe(800);
  });

  test('skips values that are not positive and finite', () => {
    const latch = new ChartConstantLatch();
    expect(latch.latch(true, () => undefined)).toBeUndefined();
    expect(latch.latch(true, () => 0)).toBeUndefined();
    expect(latch.latch(true, () => Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(latch.latch(true, () => 650)).toBe(650);
  });

  test('holds the time to 1–10000 ms', () => {
    const short = new ChartConstantLatch();
    expect(short.latch(true, () => 0.25)).toBe(1);
    const long = new ChartConstantLatch();
    expect(long.latch(true, () => 25_000)).toBe(10_000);
  });

  test('forgets the time on reset', () => {
    const latch = new ChartConstantLatch();
    latch.latch(true, () => 800);
    latch.reset();
    expect(latch.durationMs).toBeUndefined();
    expect(latch.latch(true, () => 300)).toBe(300);
  });
});

describe('resolveConstantDurationMs', () => {
  test("uses the player's duration when the player's CONSTANT is on", () => {
    expect(resolveConstantDurationMs({ playerConstant: true, playerDurationMs: 500, latchedMs: 800 })).toBe(500);
  });

  test("uses the latched time for the chart's word", () => {
    expect(resolveConstantDurationMs({ playerConstant: false, playerDurationMs: 500, latchedMs: 800 })).toBe(800);
  });

  test("falls back on the player's duration until a time is latched", () => {
    expect(resolveConstantDurationMs({ playerConstant: false, playerDurationMs: 500, latchedMs: undefined })).toBe(500);
  });
});
