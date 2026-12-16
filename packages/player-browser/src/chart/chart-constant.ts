/** The visible time KaleidBeat holds a chart's `CONSTANT` to: 1 ms to 10 s. */
const MIN_DURATION_MS = 1;
const MAX_DURATION_MS = 10_000;

/**
 * The visible time a chart's `#OPTION CONSTANT` draws with. KaleidBeat fixes it at the white number (the time a note
 * takes from the cover's edge to the judgment line) at the start of the chart, so a later hi-speed or cover change
 * does not move it. The first positive value taken once the chart plays is kept, held to 1–10000 ms.
 */
export class ChartConstantLatch {
  private latchedMs: number | undefined;

  /** The latched visible time, or `undefined` before one was taken. */
  get durationMs(): number | undefined {
    return this.latchedMs;
  }

  /**
   * Takes `visibleMs()` as the visible time when none is latched and the chart has `started`; returns the latched
   * value. A value that is not a positive finite number is not taken.
   */
  latch(started: boolean, visibleMs: () => number | undefined): number | undefined {
    if (this.latchedMs !== undefined || !started) return this.latchedMs;
    const ms = visibleMs();
    if (ms === undefined || !Number.isFinite(ms) || !(ms > 0)) return undefined;
    this.latchedMs = Math.min(MAX_DURATION_MS, Math.max(MIN_DURATION_MS, ms));
    return this.latchedMs;
  }

  /** Forgets the latched time, for the next play. */
  reset(): void {
    this.latchedMs = undefined;
  }
}

/**
 * The CONSTANT visible time a frame draws with: the player's own duration when the player's CONSTANT is on, else the
 * time latched for the chart's `CONSTANT` word (`latched`), else the player's duration while none is latched yet.
 */
export function resolveConstantDurationMs(input: {
  playerConstant: boolean;
  playerDurationMs: number | undefined;
  latchedMs: number | undefined;
}): number | undefined {
  if (input.playerConstant) return input.playerDurationMs;
  return input.latchedMs ?? input.playerDurationMs;
}
