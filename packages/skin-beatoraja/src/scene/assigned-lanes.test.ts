import { describe, expect, it } from 'vite-plus/test';
import { resolveBeatorajaAssignedLane, type BeatorajaLaneMove } from './assigned-lanes.ts';

const REVERSED: readonly BeatorajaLaneMove[] = [1, 2, 3, 4, 5, 6, 7].map((from) => ({ side: 1, from, to: 8 - from }));
const read = (
  ids: readonly number[],
  playVariant: string,
  playOptions: NonNullable<Parameters<typeof resolveBeatorajaAssignedLane>[1]['playOptions']>,
  moves: readonly BeatorajaLaneMove[] = REVERSED,
) => ids.map((id) => resolveBeatorajaAssignedLane(id, { playVariant, playOptions, moves: () => moves }));

describe('resolveBeatorajaAssignedLane', () => {
  it("shows the chart's lane each key plays under RANDOM, and nothing on the scratch or a key the mode lacks", () => {
    expect(read([450, 451, 456, 457, 458, 459], '7', { random1P: 'RANDOM' })).toEqual([7, 6, 1, 0, 0, 0]);
  });

  it('shows nothing without a lane option that moves whole lanes', () => {
    expect(read([450, 459], '7', {})).toEqual([0, 0]);
    expect(read([450, 451], '7', { random1P: 'MIRROR' })).toEqual([0, 0]);
    expect(read([450, 451], '7', { random1P: 'S-RANDOM' })).toEqual([0, 0]);
  });

  it('counts the scratch after the keys under RANDOM-EX', () => {
    const moves: BeatorajaLaneMove[] = [
      { side: 1, from: 0, to: 3 },
      { side: 1, from: 3, to: 0 },
      ...[1, 2, 4, 5, 6, 7].map((lane) => ({ side: 1 as const, from: lane, to: lane })),
    ];
    expect(read([450, 452, 459], '7', { random1P: 'RANDOM-EX' }, moves)).toEqual([1, 8, 3]);
  });

  it('gives the one lane without notes the one lane left over, and says nothing of more', () => {
    expect(read([450, 456], '7', { random1P: 'RANDOM' }, REVERSED.slice(1))).toEqual([7, 1]);
    expect(read([455, 456], '7', { random1P: 'RANDOM' }, REVERSED.slice(2))).toEqual([0, 0]);
  });

  it("reads the 2P side's option and lanes on a double chart alone", () => {
    const moves: BeatorajaLaneMove[] = REVERSED.map((move) => ({ ...move, side: 2 }));
    expect(read([460, 466, 469], '14', { random2P: 'RANDOM' }, moves)).toEqual([7, 1, 0]);
    expect(read([460], '7', { random2P: 'RANDOM' }, moves)).toEqual([0]);
  });

  it('answers no other id', () => {
    expect(read([449, 467, 468, 470], '7', { random1P: 'RANDOM' })).toEqual(Array(4).fill(undefined));
  });
});
