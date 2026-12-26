import { describe, expect, it } from 'vite-plus/test';
import { resolveListPosition, wrapListIndex } from './list-position.ts';

describe('resolveListPosition', () => {
  it('rests on the cursor', () => {
    expect(resolveListPosition(3, 3)).toEqual({ base: 3, direction: 0, shift: 0 });
  });

  it('puts the next bar in the cursor slot at once, still a whole slot off', () => {
    expect(resolveListPosition(3, 4)).toEqual({ base: 4, direction: 1, shift: 1 });
    expect(resolveListPosition(3, 2)).toEqual({ base: 2, direction: -1, shift: 1 });
  });

  it('closes in on it, bar by bar', () => {
    expect(resolveListPosition(3.75, 4)).toEqual({ base: 4, direction: 1, shift: 0.25 });
    expect(resolveListPosition(3.75, 9)).toEqual({ base: 4, direction: 1, shift: 0.25 });
    expect(resolveListPosition(3.25, 1)).toEqual({ base: 3, direction: -1, shift: 0.25 });
    expect(resolveListPosition(-0.25, -1)).toEqual({ base: -1, direction: -1, shift: 0.75 });
  });
});

it('wrapListIndex goes round the list both ways', () => {
  expect([-4, -1, 0, 2, 3, 7].map((index) => wrapListIndex(index, 3))).toEqual([2, 2, 0, 2, 0, 1]);
});
