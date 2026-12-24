/**
 * How finely the light is drawn. A tablet or an old laptop is held back by how many pixels it can fill, so when frames
 * come late the light field draws fewer of them; the picture gets a little softer and the play stays smooth.
 */

/** The share of the full pixel budget each step draws. */
export const QUALITY_STEPS = [1, 0.6, 0.36] as const;

/** Frames a verdict is made over: long enough that a chart loading or a tab coming back does not count. */
const WINDOW_FRAMES = 90;
/** A frame longer than this (s) on average is late: a 60 Hz display that misses about every third refresh. */
const LATE_SECONDS = 1 / 45;
/** A longer gap (s) is a pause, not a slow frame. */
const PAUSE_SECONDS = 0.25;
/** A step down must shorten the frames by at least this share, or drawing was not what held them back. */
const WORTHWHILE = 0.9;

export interface QualityState {
  /** Index into {@link QUALITY_STEPS}. */
  step: number;
  frames: number;
  total: number;
  /** The average frame before the last step down, while its worth is still open. */
  before: number | undefined;
  /** Set once a step down did not help: the display or the browser sets the pace, and quality stays put. */
  settled: boolean;
}

export function createQualityState(): QualityState {
  return { step: 0, frames: 0, total: 0, before: undefined, settled: false };
}

/** Counts a frame of `dt` seconds in, in place, and returns the share of the pixel budget to draw. */
export function stepQuality(state: QualityState, dt: number): number {
  if (!state.settled && dt > 0 && dt < PAUSE_SECONDS) {
    state.frames += 1;
    state.total += dt;
    if (state.frames >= WINDOW_FRAMES) judge(state);
  }
  return QUALITY_STEPS[state.step]!;
}

function judge(state: QualityState): void {
  const average = state.total / state.frames;
  state.frames = 0;
  state.total = 0;
  if (state.before !== undefined && average > state.before * WORTHWHILE) {
    state.step -= 1;
    state.settled = true;
    return;
  }
  state.before = undefined;
  if (average <= LATE_SECONDS || state.step === QUALITY_STEPS.length - 1) return;
  state.before = average;
  state.step += 1;
}
