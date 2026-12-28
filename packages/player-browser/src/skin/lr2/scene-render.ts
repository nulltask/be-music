import type { LR2DestinationRect } from '@be-music/skin-lr2';

export { resolveScaledViewport, type ScaledViewport } from '../../stage/viewport.ts';

/** Whether an evaluated destination draws: it is on screen now, its timer runs and its ops hold. */
export function isDestinationVisible(
  destination: LR2DestinationRect | undefined,
  ops: ReadonlySet<number>,
  timerActive: (timer: number) => boolean,
): destination is LR2DestinationRect {
  if (destination === undefined || !timerActive(destination.timer)) {
    return false;
  }
  for (const op of destination.ops) {
    if (op === 0) continue;
    if (op > 0) {
      if (!ops.has(op)) {
        return false;
      }
    } else if (ops.has(-op)) {
      return false;
    }
  }
  return true;
}
