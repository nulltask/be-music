// LR2's keys that wait on the select screen for how long they are held: key 6 (AUTO, or the saved replay) and key 4
// (back, or the chart's ranking).
import type { SessionKeyEvent } from '../contracts.ts';

/** How long LR2's key 6 is held for the saved replay instead of AUTO, as LR2 holds it (`> 2000`). */
export const REPLAY_HOLD_MS = 2000;

/** How long LR2's key 4 is held for the chart's ranking. */
export const RANKING_HOLD_MS = 300;

/** LR2's key 4 or 6 held: which, its key, when it went down, and whether its hold has acted. */
export interface HeldSelectKey {
  readonly kind: 'auto' | 'ranking';
  readonly code: string;
  readonly atMs: number;
  fired?: boolean;
}

/**
 * The key held once `event`, a key going down, is taken. A press starts the hold; pressing the held key again starts it
 * afresh, since its release was missed. An auto-repeat never starts one: the key went down before the screen listened,
 * or was let go as the window lost focus.
 */
export function pressHeldKey(
  held: HeldSelectKey | undefined,
  kind: HeldSelectKey['kind'],
  event: Pick<SessionKeyEvent, 'code' | 'repeat' | 'timeStamp'>,
): HeldSelectKey | undefined {
  if (event.repeat || (held !== undefined && held.code !== event.code)) return held;
  return { kind, code: event.code, atMs: event.timeStamp };
}
