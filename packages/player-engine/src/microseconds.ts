/**
 * An instant in whole microseconds, the clock of the replay. Whatever compares two instants compares them on it: the
 * judge, the chart modifiers, the recorder and the verification of a replay then see the same ties, where seconds could
 * put the two the other way round by a rounding error.
 */
export function toMicroseconds(seconds: number): number {
  return Math.round(seconds * 1e6);
}
