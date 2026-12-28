/** A STOP of a stitched chart, in stitched seconds. */
export interface StitchedStop {
  seconds: number;
  duration: number;
}

/** Well above the rounding of a time in seconds, and well below anything a chart tells apart. */
const ROUNDING_SECONDS = 1e-6;

/**
 * Answers the seconds of scroll at a stitched time: the time with the STOPs before it (and the part of one it is in)
 * removed. `stops` are in time order.
 *
 * The STOPs that have ended are summed up once, in order, and only those still running are looked at for each time. The
 * additions are the same as when every STOP is added for each time, so a stitched chart is the same to the last bit,
 * which the replays of earlier runs rely on.
 */
export function createScrollClock(stops: readonly StitchedStop[]): (seconds: number) => number {
  /** The time the STOPs before each index freeze, and when the last of them ends. */
  const frozenBefore = new Float64Array(stops.length + 1);
  const endedBy = new Float64Array(stops.length + 1);
  endedBy[0] = Number.NEGATIVE_INFINITY;
  for (const [index, { seconds, duration }] of stops.entries()) {
    frozenBefore[index + 1] = frozenBefore[index]! + duration;
    endedBy[index + 1] = Math.max(endedBy[index]!, seconds, seconds + duration);
  }
  return (seconds) => {
    let index = lastIndexReached(endedBy, seconds - ROUNDING_SECONDS);
    let frozen = frozenBefore[index]!;
    for (; index < stops.length && stops[index]!.seconds < seconds; index += 1)
      frozen += Math.min(stops[index]!.duration, seconds - stops[index]!.seconds);
    return seconds - frozen;
  };
}

/** The last index of ascending `values` whose value is at most `at`, or 0. */
export function lastIndexReached(values: ArrayLike<number>, at: number): number {
  let [low, high] = [0, values.length - 1];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (values[middle]! <= at) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * Rewrites the STOPs of every stage (in time order) so that each of `times`, where the stitched chart has an object,
 * keeps its own time. A chart holds one STOP at a position, and gives everything at that position the time the STOP
 * starts, so:
 *
 * - STOPs of two stages that overlap become one, which lasts as long as either;
 * - for an object inside a STOP the scroll moves on by `thawSeconds` just before the object and freezes again at it. The
 *   STOP ends later by what the scroll moved, which keeps its length and the time of what follows it.
 *
 * An object less than `thawSeconds` after the one before it in a STOP shares that one's position and time.
 */
export function thawStops(
  stops: readonly StitchedStop[],
  times: Iterable<number>,
  thawSeconds: number,
): StitchedStop[] {
  const sorted = Float64Array.from(times).sort();
  const parts: StitchedStop[] = [];
  let next = 0;
  let start = Number.NEGATIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  /** How much later than its stages' own STOPs the current one ends. */
  let moved = 0;
  for (const stop of stops) {
    if (stop.seconds <= end - moved) {
      end = Math.max(end, stop.seconds + stop.duration + moved);
    } else if (stop.seconds < end + thawSeconds) {
      // Too close behind for a position of its own: the one before goes on.
      moved -= stop.seconds - (end - moved);
      end += stop.duration;
    } else {
      if (end > start) parts.push({ seconds: start, duration: end - start });
      start = stop.seconds;
      end = start + stop.duration;
      moved = 0;
    }
    while (next < sorted.length && sorted[next]! <= start) next += 1;
    // An object up to one thaw past the end would still lie on the STOP's position once laid on the grid.
    for (; next < sorted.length && sorted[next]! < end + thawSeconds; next += 1) {
      const seconds = sorted[next]!;
      const frozen = seconds - thawSeconds - start;
      if (frozen <= 0) continue;
      parts.push({ seconds: start, duration: frozen });
      start = seconds;
      end += thawSeconds;
      moved += thawSeconds;
    }
  }
  if (end > start) parts.push({ seconds: start, duration: end - start });
  return parts;
}
