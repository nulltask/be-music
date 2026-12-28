import { describe, expect, test } from 'vite-plus/test';
import { placeNonstopKeyframes } from './scroll-speed.ts';

const window = { start: 10, end: 20 };

describe('placeNonstopKeyframes', () => {
  test('keeps a SCROLL keyframe inside the window and the value in force at its start', () => {
    const own = [
      { seconds: 8, value: 0.5 },
      { seconds: 12, value: 2 },
      { seconds: 21, value: 3 },
    ];
    expect(placeNonstopKeyframes(own, window, { interpolate: false, carried: false })).toEqual([
      { seconds: 10, value: 0.5 },
      { seconds: 12, value: 2 },
    ]);
  });

  test('resets to 1 at the start of a stage without keyframes after an earlier stage set the channel', () => {
    expect(placeNonstopKeyframes([], window, { interpolate: false, carried: true })).toEqual([
      { seconds: 10, value: 1 },
    ]);
    expect(placeNonstopKeyframes([], window, { interpolate: false, carried: false })).toEqual([]);
  });

  test('keeps everything before the window of the first stage', () => {
    const own = [{ seconds: 2, value: 3 }];
    expect(
      placeNonstopKeyframes(own, { start: Number.NEGATIVE_INFINITY, end: 20 }, { interpolate: false, carried: false }),
    ).toEqual(own);
  });

  test('holds the first SPEED value from the window start, and 1 before it', () => {
    // 3 throughout the stage; the stages before it, which set no SPEED, stay at 1.
    const placed = placeNonstopKeyframes([{ seconds: 15, value: 3 }], window, { interpolate: true, carried: false });
    expect(placed).toEqual([
      { seconds: 9.999, value: 1 },
      { seconds: 10, value: 3 },
      { seconds: 15, value: 3 },
      { seconds: 19.999, value: 3 },
    ]);
    // An earlier stage that set it holds its own value up to the seam already.
    expect(placeNonstopKeyframes([{ seconds: 15, value: 3 }], window, { interpolate: true, carried: true })).toEqual(
      placed.slice(1),
    );
    // The first stage has nothing before it, and a value of 1 needs no hold in front of it.
    const first = { start: Number.NEGATIVE_INFINITY, end: 20 };
    expect(placeNonstopKeyframes([{ seconds: 15, value: 3 }], first, { interpolate: true, carried: false })).toEqual(
      placed.slice(2),
    );
    expect(
      placeNonstopKeyframes([{ seconds: 15, value: 1 }], window, { interpolate: true, carried: false })[0],
    ).toEqual({ seconds: 10, value: 1 });
  });

  test('interpolates SPEED at the window start between the keyframes around it', () => {
    const own = [
      { seconds: 5, value: 1 },
      { seconds: 15, value: 3 },
      { seconds: 25, value: 1 },
    ];
    const placed = placeNonstopKeyframes(own, window, { interpolate: true, carried: true });
    expect(placed.map((keyframe) => keyframe.seconds)).toEqual([10, 15, 19.999]);
    expect(placed[0]!.value).toBe(2);
    expect(placed[2]!.value).toBeCloseTo(2.0002, 6);
  });

  test('rule versions up to 7 ramp SPEED from 1 at the stage’s time zero', () => {
    const own = [{ seconds: 15, value: 3 }];
    const placed = placeNonstopKeyframes(own, window, { interpolate: true, carried: false, rampOrigin: 5 });
    expect(placed).toEqual([
      { seconds: 15, value: 3 },
      { seconds: 19.999, value: 3 },
    ]);
    const carried = placeNonstopKeyframes(own, window, { interpolate: true, carried: true, rampOrigin: 5 });
    expect(carried[0]).toEqual({ seconds: 10, value: 2 });
  });
});
