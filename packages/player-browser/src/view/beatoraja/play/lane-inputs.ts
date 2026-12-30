import type { ChartPlayVariant } from '@be-music/chart-model';

/**
 * The inputs of a lane as beatoraja numbers them (`LaneProperty`), for Lua's `input_pressed`: the keys of a side from 0,
 * then its scratch, which has two. `lane` is the lane's place on its side in the skin, a scratch at 0.
 */
export function laneInputs(variant: ChartPlayVariant, side: number, lane: number): readonly number[] {
  switch (variant) {
    case '5':
    case '10':
      return beatInputs(5, side, lane);
    case '7':
    case '14':
      return beatInputs(7, side, lane);
    case '48':
      return [(side === 2 ? 26 : 0) + lane - 1];
    case '9':
    case '24':
    default:
      return [lane - 1];
  }
}

function beatInputs(keys: number, side: number, lane: number): readonly number[] {
  const first = side === 2 ? keys + 2 : 0;
  return lane === 0 ? [first + keys, first + keys + 1] : [first + lane - 1];
}
