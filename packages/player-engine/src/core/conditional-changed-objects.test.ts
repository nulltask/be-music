import { describe, expect, it } from 'vite-plus/test';
import { countChangedObjectsInPlay, type ChangedObject } from './conditional-changed-objects.ts';
import type { ConditionalPlay } from './conditional-play.ts';

/** An object at `measure`, in a branch of a block or outside all of them. */
function object(measure: number, conditional?: { block: number; branch: number }, channel = 'D1'): ChangedObject {
  return {
    channel,
    event: {
      measure: Math.floor(measure),
      position: [(measure % 1) * 4, 4],
      channel,
      value: '01',
      ...(conditional !== undefined ? { prepared: { conditional } } : {}),
    },
  } as ChangedObject;
}

/** Blocks at their measures, each with the branch it took and a `#DEFAULT` as branch 1. */
function blocks(...taken: { measure: number; took?: number; parent?: { block: number; branch: number } }[]) {
  return {
    blocks: taken.map(({ measure, parent }) => ({
      measure,
      seconds: measure,
      defaultBranch: 1,
      branches: [{}, {}],
      ...(parent !== undefined ? { parent } : {}),
    })),
    run: { selections: taken.map(({ took }) => took) },
  } as unknown as ConditionalPlay;
}

describe('countChangedObjectsInPlay', () => {
  const objects = [object(1), object(2, { block: 0, branch: 0 }), object(3, { block: 0, branch: 1 })];

  it('counts every object of a chart without blocks', () => {
    expect(countChangedObjectsInPlay(objects, {})).toBe(3);
    expect(countChangedObjectsInPlay([], { conditional: blocks({ measure: 2 }) })).toBe(0);
  });

  it('counts the objects outside the blocks and those of the branch taken', () => {
    const both = [...objects, object(4, { block: 0, branch: 0 })];
    expect(countChangedObjectsInPlay(both, { conditional: blocks({ measure: 2, took: 0 }) })).toBe(3);
    expect(countChangedObjectsInPlay(both, { conditional: blocks({ measure: 2, took: 1 }) })).toBe(2);
  });

  it('counts a block the play never evaluated as its #DEFAULT', () => {
    expect(countChangedObjectsInPlay(objects, { conditional: blocks({ measure: 2 }) })).toBe(2);
  });

  it('counts an object from before the block of the #DEFAULT branch only', () => {
    const before = [object(1.5, { block: 0, branch: 0 }), object(1.5, { block: 0, branch: 1 })];
    const early = (took: number) => ({ conditional: blocks({ measure: 2, took }) });
    expect(countChangedObjectsInPlay(before.slice(0, 1), early(0))).toBe(0);
    expect(countChangedObjectsInPlay(before.slice(1), early(0))).toBe(1);
  });

  it('counts the objects of a lane by the blocks of its player', () => {
    const lanes = [object(2, { block: 0, branch: 0 }, 'D1'), object(2, { block: 0, branch: 0 }, '21')];
    const [conditional, conditional2P] = [blocks({ measure: 2, took: 1 }), blocks({ measure: 2, took: 0 })];
    expect(countChangedObjectsInPlay(lanes, { conditional, conditional2P })).toBe(1);
    expect(countChangedObjectsInPlay(lanes, { conditional })).toBe(0);
  });
});
