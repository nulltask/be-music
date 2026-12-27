/** A STOP of a stitched chart, in stitched seconds. */
export interface StitchedStop {
  seconds: number;
  duration: number;
}

/** Seconds of scroll at stitched `seconds`: the time with the STOPs before it (and the part of one it is in) removed. */
export function scrollSeconds(seconds: number, stops: readonly StitchedStop[]): number {
  let frozen = 0;
  for (const stop of stops) {
    if (stop.seconds >= seconds) break;
    frozen += Math.min(stop.duration, seconds - stop.seconds);
  }
  return seconds - frozen;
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
