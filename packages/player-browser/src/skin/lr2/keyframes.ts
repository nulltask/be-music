import type { LR2DestinationRect } from '@be-music/skin-lr2';

/** An element's `#DST_*` rows in time order; `destination` is one of them. */
export interface LR2DestinationElement {
  destination: LR2DestinationRect;
  keyframes: LR2DestinationRect[];
}

/**
 * Where an element is drawn on this frame, by the time since its timer started; `undefined` when LR2 draws nothing of
 * it (see {@link evaluateKeyframes}).
 */
export function evaluateElementDestination(
  element: LR2DestinationElement,
  elapsedSinceTimer: (timer: number) => number,
): LR2DestinationRect | undefined {
  const keyframes = element.keyframes.length > 0 ? element.keyframes : [element.destination];
  return evaluateKeyframes(keyframes, elapsedSinceTimer(element.destination.timer));
}

/**
 * Evaluates `#DST_*` rows at `elapsedMs` since their timer started, as LR2 does (OpenLR2 `SetDSTdrawByTime`).
 *
 * - The element is hidden before its first row's `time`, and, with a negative `loop`, after the last row's. This holds
 *   for an element with a single row too.
 * - With `loop` equal to the last row's time (or a single point in time), it stops at the last row. With an earlier
 *   `loop`, the time wraps back to it after the last row. With a later `loop`, it stays at the first row.
 * - Between two rows, position, size, colour, alpha and angle move from one to the next by the **earlier** row's `acc`,
 *   and `blend`, `filter` and `center` are the earlier row's. Off a segment the row is drawn as it is.
 *
 * `loop` is the first row's: a later row's loop, timer and ops are blank (`appendDestinationKeyframe`).
 */
export function evaluateKeyframes(
  keyframes: ReadonlyArray<LR2DestinationRect>,
  elapsedMs: number,
): LR2DestinationRect | undefined {
  const first = keyframes[0];
  if (first === undefined) return undefined;
  const lastIndex = keyframes.length - 1;
  const start = first.time;
  const end = keyframes[lastIndex]!.time;
  const elapsed = Math.trunc(elapsedMs);
  const { loop } = first;
  if (start > end || elapsed < start || (loop < 0 && elapsed > end)) return undefined;

  let time: number;
  if (start === end || loop === end) time = Math.min(elapsed, end);
  else if (loop > end) time = 0;
  else if (elapsed > end) time = ((elapsed - loop) % (end - loop)) + loop;
  else time = elapsed;

  let index = 0;
  for (let candidate = 0; candidate <= lastIndex; candidate += 1) {
    if (keyframes[candidate]!.time <= time) index = candidate;
  }
  const from = keyframes[index]!;
  if (time === from.time || index === lastIndex) return from;
  return interpolateKeyframe(from, keyframes[index + 1]!, time);
}

/**
 * How far a segment has moved at `progress` (0..1) under the `acc` of the row it starts from: 0 moves evenly, 1 speeds
 * up, 2 slows down, and any other value holds the row until the next one.
 */
export function easeLR2Keyframe(progress: number, acc: number): number {
  switch (acc) {
    case 0:
      return progress;
    case 1:
      return progress ** 3;
    case 2:
      return 1 - (1 - progress) ** 3;
    default:
      return 0;
  }
}

function interpolateKeyframe(from: LR2DestinationRect, to: LR2DestinationRect, time: number): LR2DestinationRect {
  // Before the segment (a loop that lands ahead of the first row) LR2 draws the row as it is, and past it the next row.
  const progress = from.time < to.time ? (time - from.time) / (to.time - from.time) : 1;
  if (progress <= 0) return from;
  const mixed = mixDestinations(from, to, progress > 1 ? 1 : easeLR2Keyframe(progress, from.acc));
  mixed.time = time;
  return mixed;
}

/** A rect `ratio` (0..1) of the way from one to another: position, size, colour, alpha and angle; the rest is `from`'s. */
export function mixDestinations(from: LR2DestinationRect, to: LR2DestinationRect, ratio: number): LR2DestinationRect {
  return {
    ...from,
    x: mix(from.x, to.x, ratio),
    y: mix(from.y, to.y, ratio),
    w: mix(from.w, to.w, ratio),
    h: mix(from.h, to.h, ratio),
    alpha: mix(from.alpha, to.alpha, ratio),
    r: Math.trunc(mix(from.r, to.r, ratio)),
    g: Math.trunc(mix(from.g, to.g, ratio)),
    b: Math.trunc(mix(from.b, to.b, ratio)),
    angle: mix(from.angle, to.angle, ratio),
  };
}

function mix(start: number, end: number, ratio: number): number {
  return start + (end - start) * ratio;
}
