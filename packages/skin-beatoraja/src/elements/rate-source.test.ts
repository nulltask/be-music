import { describe, expect, it } from 'vite-plus/test';
import { beatorajaNumberRate, rateBoundsField, sourceAnimationFields } from './rate-source.ts';

describe('beatorajaNumberRate', () => {
  it('rates a number between its bounds, clamped', () => {
    const bounds = { min: 100, max: 300 };
    expect([50, 100, 150, 300, 999].map((value) => beatorajaNumberRate(value, bounds))).toEqual([0, 0, 0.25, 1, 1]);
  });

  it('grows as the number falls with the bounds the other way round', () => {
    const bounds = { min: 300, max: 100 };
    expect([50, 100, 250, 300, 999].map((value) => beatorajaNumberRate(value, bounds))).toEqual([1, 1, 0.25, 0, 0]);
  });

  it('holds a number without a value below every bound, as `Integer.MIN_VALUE`', () => {
    expect(beatorajaNumberRate(undefined, { min: 0, max: 10 })).toBe(0);
    expect(beatorajaNumberRate(undefined, { min: 10, max: 0 })).toBe(1);
  });

  it('draws nothing between equal bounds', () => {
    expect(beatorajaNumberRate(5, { min: 5, max: 5 })).toBe(0);
  });
});

describe('rateBoundsField', () => {
  it('reads the bounds of an `isRefNum` entry alone', () => {
    expect(rateBoundsField({ isRefNum: true, min: 1.9, max: 20 })).toEqual({ min: 1, max: 20 });
    expect(rateBoundsField({ isRefNum: true })).toEqual({ min: 0, max: 0 });
    expect(rateBoundsField({ min: 1, max: 20 })).toBeUndefined();
  });
});

describe('sourceAnimationFields', () => {
  it('reads the cells and their clock, one still cell by default', () => {
    expect(sourceAnimationFields({})).toEqual({ divx: 1, divy: 1, timer: 0, cycle: 0 });
    expect(sourceAnimationFields({ divx: 2, divy: 0, timer: 41, cycle: 500 })).toEqual({
      divx: 2,
      divy: 1,
      timer: 41,
      cycle: 500,
    });
  });
});
