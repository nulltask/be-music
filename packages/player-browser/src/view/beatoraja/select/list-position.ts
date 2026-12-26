/**
 * Which bars the beatoraja select view's list shows, and how far between two slots they are: the list glides after the
 * cursor (`BeatorajaSelectView`), and the bar it comes to next is the focused one's slot from the start of each step, as
 * beatoraja moves its selection first and lets the bars catch up (`BarRenderer.prepare`).
 */

export interface BeatorajaListPosition {
  /** The entry in the cursor's slot, before {@link wrapListIndex}. */
  readonly base: number;
  /** The way each bar is off its slot: toward the next one (1), the one before (-1), or not at all (0). */
  readonly direction: -1 | 0 | 1;
  /** How far, from 0 (in its slot) to 1 (in the neighbour's). */
  readonly shift: number;
}

/** Where the list is with its glide at `scrollPosition` (a fractional entry) on the way to `cursor`. */
export function resolveListPosition(scrollPosition: number, cursor: number): BeatorajaListPosition {
  if (cursor > scrollPosition) {
    const base = Math.min(Math.floor(scrollPosition) + 1, cursor);
    return { base, direction: 1, shift: base - scrollPosition };
  }
  if (cursor < scrollPosition) {
    const base = Math.max(Math.ceil(scrollPosition) - 1, cursor);
    return { base, direction: -1, shift: scrollPosition - base };
  }
  return { base: cursor, direction: 0, shift: 0 };
}

/** The entry a place in the round list stands for, among `total` of them. */
export function wrapListIndex(index: number, total: number): number {
  return ((index % total) + total) % total;
}
