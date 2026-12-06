/**
 * A play's loading progress (`PlaySession.loadProgress`, which the skins show as Now Loading): the samples decode to
 * {@link AFTER_SAMPLES_LOAD_PROGRESS}, then the tasks that run side by side after them — the BGA preload and, with
 * loudness normalization on, the loudness analysis — fill the rest up to {@link TASKS_DONE_LOAD_PROGRESS}. The play
 * reports 1 once all of them are done.
 */

/** Where the progress stands once the samples have decoded. */
export const AFTER_SAMPLES_LOAD_PROGRESS = 0.7;
/** Where it stands when every task after the samples has reported it is done, before the play reports 1. */
export const TASKS_DONE_LOAD_PROGRESS = 0.95;

/**
 * The loading progress while the tasks after the samples run, each at `fractions` (0 to 1) of its work: their mean,
 * spread between {@link AFTER_SAMPLES_LOAD_PROGRESS} and {@link TASKS_DONE_LOAD_PROGRESS}. A fraction that is not a
 * number counts as 0.
 */
export function resolveTaskLoadProgress(fractions: readonly number[]): number {
  if (fractions.length === 0) return TASKS_DONE_LOAD_PROGRESS;
  const sum = fractions.reduce(
    (total, fraction) => total + (Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0),
    0,
  );
  return (
    AFTER_SAMPLES_LOAD_PROGRESS + (TASKS_DONE_LOAD_PROGRESS - AFTER_SAMPLES_LOAD_PROGRESS) * (sum / fractions.length)
  );
}
