import type { TimedPlayableNote } from '../playable-notes.ts';

/** How far into each dummy list the play has retired its notes. */
const RETIRED = new WeakMap<readonly TimedPlayableNote[], number>();

/**
 * Retires the KaleidBeat dummy notes the play has reached: a dummy disappears at the judgment line, as beatoraja draws
 * a passed note, instead of sliding on below it. A dummy tap is marked judged, and a dummy long note stays drawn to
 * its end. `dummies` is sorted by time. A seek that clears the marks (`resetPlayNotes`) starts the list over.
 */
export function retireDummyNotes(dummies: readonly TimedPlayableNote[] | undefined, nowSeconds: number): void {
  if (dummies === undefined || dummies.length === 0) return;
  let cursor = RETIRED.get(dummies) ?? 0;
  if (cursor > 0 && !dummies[cursor - 1]!.judged) cursor = 0;
  while (cursor < dummies.length && dummies[cursor]!.seconds <= nowSeconds) {
    const dummy = dummies[cursor]!;
    dummy.judged = true;
    dummy.visibleUntilBeat = dummy.endBeat;
    cursor += 1;
  }
  RETIRED.set(dummies, cursor);
}

/** Looks at every note of `dummies` again next time: their order changed. */
export function rewindDummyNotes(dummies: readonly TimedPlayableNote[] | undefined): void {
  if (dummies !== undefined) RETIRED.delete(dummies);
}
