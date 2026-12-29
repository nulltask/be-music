import type { ReplayPlay } from './format.ts';

/**
 * How a play ended. A play that was given up says when, in chart microseconds: the time the judge had settled through,
 * so everything due before it was judged and nothing from it on. The inputs stop there, and so do a re-simulation and a
 * playback.
 *
 * Whether the gauge emptied is not told here, since it follows from the inputs and the gauge
 * (`ReplayPlay.endOnFailure` says whether that ended the play).
 */
export type ReplayEnd =
  /** The chart was over, or the gauge had emptied under `ReplayPlay.endOnFailure`. */
  | { reason: 'complete' }
  /** LR2's negative BPM completed the stage at `chart.reversalActivationUs`. */
  | { reason: 'complete-at-reversal' }
  /** The player gave up (ESC). */
  | { reason: 'quit'; timeUs: number }
  /** The player left a stage LR2's negative BPM had frozen: the notes left over are judged as at the end of a stage. */
  | { reason: 'quit-after-reversal'; timeUs: number };

/** Whether the player gave the play up (ESC), so that it did not clear, whatever its gauge stood at. */
export function isReplayGivenUp({ end }: Pick<ReplayPlay, 'end'>): boolean {
  return resolveReplayQuitUs(end) !== undefined;
}

/** When the play was given up, in chart microseconds; `undefined` for one that was not. */
export function resolveReplayQuitUs(end: ReplayEnd): number | undefined {
  return end.reason === 'quit' || end.reason === 'quit-after-reversal' ? end.timeUs : undefined;
}
