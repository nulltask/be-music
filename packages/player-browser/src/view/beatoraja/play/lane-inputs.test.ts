import { describe, expect, it } from 'vite-plus/test';
import { laneInputs } from './lane-inputs.ts';

describe('laneInputs', () => {
  it('numbers the keys of a side and then its scratch, which has two', () => {
    expect([1, 7, 0].map((lane) => laneInputs('7', 1, lane))).toEqual([[0], [6], [7, 8]]);
    expect([1, 5, 0].map((lane) => laneInputs('5', 1, lane))).toEqual([[0], [4], [5, 6]]);
  });

  it('goes on with the second side', () => {
    expect([1, 7, 0].map((lane) => laneInputs('14', 2, lane))).toEqual([[9], [15], [16, 17]]);
    expect([1, 5, 0].map((lane) => laneInputs('10', 2, lane))).toEqual([[7], [11], [12, 13]]);
  });

  it('numbers the lanes without a scratch in order', () => {
    expect([1, 9].map((lane) => laneInputs('9', 1, lane))).toEqual([[0], [8]]);
    expect([1, 26].map((lane) => laneInputs('24', 1, lane))).toEqual([[0], [25]]);
    expect([1, 26].map((lane) => laneInputs('48', 2, lane))).toEqual([[26], [51]]);
  });
});
