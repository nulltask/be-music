/**
 * A play's loading progress (`PlaySession.loadProgress`, which the skins show as Now Loading): the samples decode to
 * {@link AFTER_SAMPLES_LOAD_PROGRESS}, then the tasks that run side by side after them — the BGA preload and, with
 * loudness normalization on, the loudness analysis — fill the rest up to {@link TASKS_DONE_LOAD_PROGRESS}. The play
 * reports 1 once all of them are done.
 */

/** Where the progress stands once the samples have decoded, for a play that downloads no BGA. */
export const AFTER_SAMPLES_LOAD_PROGRESS = 0.7;
/** Where the samples start: the view's own assets and the audio graph come before them. */
export const BEFORE_SAMPLES_LOAD_PROGRESS = 0.1;
/** The least of the progress the samples take when the BGA downloads far more than they do. */
export const MIN_AFTER_SAMPLES_LOAD_PROGRESS = 0.25;
/** How much a BGA that downloads counts beside the loudness analysis: the download is the longer wait. */
export const REMOTE_BGA_TASK_WEIGHT = 4;

/**
 * Where the progress stands once the samples have decoded. A play that downloads its BGA (`bgaBytes`, a release's
 * video) shares the progress by what each side downloads, so a 70 MB video after 10 MB of keysounds does not wait at
 * 70 %; the samples keep between {@link MIN_AFTER_SAMPLES_LOAD_PROGRESS} and {@link AFTER_SAMPLES_LOAD_PROGRESS}.
 */
export function resolveAfterSamplesLoadProgress(sampleBytes: number, bgaBytes: number): number {
  if (!(bgaBytes > 0)) return AFTER_SAMPLES_LOAD_PROGRESS;
  const samples = sampleBytes > 0 ? sampleBytes : 0;
  const shared =
    BEFORE_SAMPLES_LOAD_PROGRESS +
    (TASKS_DONE_LOAD_PROGRESS - BEFORE_SAMPLES_LOAD_PROGRESS) * (samples / (samples + bgaBytes));
  return Math.min(AFTER_SAMPLES_LOAD_PROGRESS, Math.max(MIN_AFTER_SAMPLES_LOAD_PROGRESS, shared));
}
/** Where it stands when every task after the samples has reported it is done, before the play reports 1. */
export const TASKS_DONE_LOAD_PROGRESS = 0.95;

/**
 * The loading progress while the tasks after the samples run, each at `fractions` (0 to 1) of its work: their mean,
 * weighted by `weights` (1 each when left out), spread between `afterSamples` and {@link TASKS_DONE_LOAD_PROGRESS}. A
 * fraction that is not a number counts as 0.
 */
export function resolveTaskLoadProgress(
  fractions: readonly number[],
  afterSamples: number = AFTER_SAMPLES_LOAD_PROGRESS,
  weights?: readonly number[],
): number {
  if (fractions.length === 0) return TASKS_DONE_LOAD_PROGRESS;
  let sum = 0;
  let total = 0;
  fractions.forEach((fraction, index) => {
    const weight = weights?.[index] ?? 1;
    sum += weight * (Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0);
    total += weight;
  });
  return afterSamples + (TASKS_DONE_LOAD_PROGRESS - afterSamples) * (total > 0 ? sum / total : 1);
}
