import type { ConstantVisibility } from '@be-music/player-scene-model';

/**
 * The beat Visual CONSTANT cuts long-note bodies at, as beatoraja 0.9.0's `LaneRenderer` does (`lnLimit`): the one the
 * chart reaches in the note duration, whatever the fade. A long note is drawn up to it, without its end cap when its
 * end lies past it, and not at all while its head does. `Infinity` while CONSTANT is off, or without the play's timing.
 */
export function resolveConstantCutBeat(
  constant: Readonly<ConstantVisibility> | undefined,
  displaySeconds: number,
  beatAtSeconds: ((seconds: number) => number) | undefined,
): number {
  if (constant?.enabled !== true || beatAtSeconds === undefined) return Number.POSITIVE_INFINITY;
  return beatAtSeconds(displaySeconds + constant.durationMs / 1000);
}
