import { describe, expect, it } from 'vite-plus/test';
import {
  beatorajaPlayConfigNumber,
  beatorajaScreenNumber,
  beatorajaVolumeNumber,
  hiSpeedHundredths,
} from './screen-numbers.ts';

describe('beatorajaScreenNumber', () => {
  it('shows the clock, the time running, the frame rate and the volumes given', () => {
    const input = {
      wallClock: { year: 2026, month: 10, day: 16, hour: 9, minute: 5, second: 42 },
      operatingMs: 3 * 3_600_000 + 25 * 60_000 + 7_900,
      fps: 120,
      volumes: { system: 1, key: 0.5, background: 0 },
    };
    const read = (id: number): number | undefined => beatorajaScreenNumber(id, input);
    expect([21, 22, 23, 24, 25, 26].map(read)).toEqual([2026, 10, 16, 9, 5, 42]);
    expect([27, 28, 29, 20].map(read)).toEqual([3, 25, 7, 120]);
    expect([57, 58, 59].map(read)).toEqual([100, 50, 0]);
    expect([20, 21, 27, 57, 999].map((id) => beatorajaScreenNumber(id, {}))).toEqual(Array(5).fill(undefined));
  });

  it('reads the equalizer and the effects, which Be-Music has not, as off', () => {
    const ids = [50, 56, 60, 65];
    expect(ids.map((id) => beatorajaScreenNumber(id, {}))).toEqual([0, 0, 0, 0]);
    expect([49, 66].map((id) => beatorajaScreenNumber(id, {}))).toEqual([undefined, undefined]);
  });

  it("cuts a volume to whole percent on beatoraja's floats", () => {
    const at = (key: number) => beatorajaVolumeNumber(58, { system: 1, key, background: 1 });
    // 0.29 × 100 is 28.999… as a double and 29 as a float.
    expect([0.29, 0.999, 1.5, -1].map(at)).toEqual([29, 99, 100, 0]);
    expect(at(Number.NaN)).toBeUndefined();
  });
});

describe('beatorajaPlayConfigNumber', () => {
  it('reads the hi-speed, the note display time and the judge timing as set', () => {
    const options = { hiSpeed: 2.3, noteDurationMs: 501.9, judgeTimingMs: -12.7 };
    expect([310, 311, 10, 312, 313, 12].map((id) => beatorajaPlayConfigNumber(id, options))).toEqual([
      2, 30, 230, 501, 300, -12,
    ]);
    // The 2P side's hi-speed and time are the 1P side's.
    expect([11, 317].map((id) => beatorajaPlayConfigNumber(id, options))).toEqual([230, 501]);
    expect([310, 312, 12, 14].map((id) => beatorajaPlayConfigNumber(id, {}))).toEqual(Array(4).fill(undefined));
  });

  it("counts the hi-speed's hundredths on floats", () => {
    // 2.3 × 100 is 229.999… as a double.
    expect([2.3, 1.555, 0.5].map(hiSpeedHundredths)).toEqual([230, 155, 50]);
  });
});
