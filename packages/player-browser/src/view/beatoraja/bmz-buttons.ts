/** START (E1) and SELECT (E2) by bmz-player's ids, on the play and result screens, and the ops a skin keeps from them. */

import { BMZ_OP, BMZ_TIMER, type BeatorajaSkin } from '@be-music/skin-beatoraja';

/**
 * The ops the skin gives to its own options. bmz-player's ids give way to them: an option the player did not pick stays
 * unlit whatever the id says.
 */
export function skinPropertyOps(skin: Pick<BeatorajaSkin, 'property'>): ReadonlySet<number> {
  return new Set((skin.property ?? []).flatMap(({ item }) => (item ?? []).map(({ op }) => Number(op))));
}

export interface HeldButtons {
  readonly start: boolean;
  readonly select: boolean;
}

export const NO_HELD_BUTTONS: HeldButtons = { start: false, select: false };

/** The ops and timers of the buttons. One held since before the first frame counts from its next press. */
export class BMZButtons {
  private held: HeldButtons | undefined;
  private readonly timers = new Map<number, number>();
  /** The ops lit by the last frame. */
  public readonly ops = new Set<number>();

  public update(nowMs: number, held: HeldButtons = NO_HELD_BUTTONS): void {
    const { ops, timers } = this;
    const before = this.held ?? held;
    this.held = held;
    ops.clear();
    for (const [button, op, timer] of [
      ['start', BMZ_OP.E1_HELD, BMZ_TIMER.E1_PRESS],
      ['select', BMZ_OP.E2_HELD, BMZ_TIMER.E2_PRESS],
    ] as const) {
      if (held[button]) ops.add(op);
      if (!held[button]) timers.delete(timer);
      else if (!before[button]) timers.set(timer, nowMs);
    }
    const isHeld = held.start || held.select;
    const wasHeld = before.start || before.select;
    if (isHeld) ops.add(BMZ_OP.E1_OR_E2_HELD);
    if (isHeld && !wasHeld) {
      timers.set(BMZ_TIMER.E1_OR_E2_PRESS, nowMs);
      timers.delete(BMZ_TIMER.E1_AND_E2_RELEASE);
    } else if (!isHeld && wasHeld) {
      if (timers.delete(BMZ_TIMER.E1_OR_E2_PRESS)) timers.set(BMZ_TIMER.E1_AND_E2_RELEASE, nowMs);
    }
  }

  public timerStart(id: number): number | undefined {
    return this.timers.get(id);
  }
}
