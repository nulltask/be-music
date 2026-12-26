import { describe, expect, it } from 'vite-plus/test';
import { resolveScratchSideSlot } from './scratch-side.ts';

const scratchFlip = { scratchSide1P: 0, scratchSide2P: 1, flipSide: false, flipResult: false, reloadBanner: false };

describe('resolveScratchSideSlot', () => {
  const slotsOf = (side: 1 | 2, variant: '5' | '7' | '10' | '14', informationType: number | undefined): number[] =>
    [0, 1, 5].map((slot) => resolveScratchSideSlot(slot, side, variant, { informationType, scratchFlip }));

  it('keeps the five keys of a side next to its scratch on a skin with seven keys', () => {
    expect(slotsOf(1, '10', 2)).toEqual([0, 1, 5]);
    expect(slotsOf(2, '10', 2)).toEqual([0, 3, 7]);
    expect(slotsOf(2, '5', 12)).toEqual([0, 3, 7]);
  });

  it('leaves the lanes of a seven-key chart, and of a skin with five keys, alone', () => {
    expect(slotsOf(2, '14', 2)).toEqual([0, 1, 5]);
    expect(slotsOf(2, '10', 3)).toEqual([0, 1, 5]);
    expect(slotsOf(2, '10', undefined)).toEqual([0, 1, 5]);
  });
});
