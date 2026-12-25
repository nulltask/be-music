import { describe, expect, test } from 'vite-plus/test';
import { resolveTouchLaneUnits } from './touch-lane-units.ts';

describe('resolveTouchLaneUnits', () => {
  const weights = { scratchWeight: 1.4, pedalWeight: 1.25 };

  test('weighs the scratches and the foot pedal in keys', () => {
    expect(resolveTouchLaneUnits(['16', '11', '12'], undefined, '7', undefined, weights)).toBeCloseTo(3.4);
    expect(resolveTouchLaneUnits(['16', '11', '26'], undefined, '7', '26', weights)).toBeCloseTo(3.65);
    expect(resolveTouchLaneUnits(['11', '16'], undefined, '9', undefined, weights)).toBe(2);
  });

  test('counts plain keys when the channels are unknown', () => {
    expect(resolveTouchLaneUnits(undefined, 9, '9', undefined, weights)).toBe(9);
    expect(resolveTouchLaneUnits([], undefined, undefined, undefined, weights)).toBe(8);
  });
});
