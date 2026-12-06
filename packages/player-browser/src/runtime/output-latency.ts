/**
 * The output latency of an audio context: how long after `AudioContext.currentTime` the speakers play the sound of that
 * time. The play's clocks run on `currentTime`, so without compensation a note reaches the judgment line, and is judged
 * on time, that long before its sound is heard. A play measures the latency before it starts and runs its judge and
 * playfield clocks that much behind `currentTime` (`OutputLatencyCompensation` `'auto'`; off by default).
 */

/**
 * Whether a play compensates the output latency: `'auto'` measures it before the play starts, `'off'` (the default, as
 * in LR2 and beatoraja) ignores it.
 */
export type OutputLatencyCompensation = 'auto' | 'off';

/** Whether `setting` compensates the output latency: only `'auto'` does, so an omitted setting is `'off'`. */
export function compensatesOutputLatency(setting: OutputLatencyCompensation | undefined): boolean {
  return setting === 'auto';
}

/** The most output latency (seconds) a play compensates: a larger reading is taken as a broken one. */
export const MAX_OUTPUT_LATENCY_SECONDS = 0.5;

/** How often (ms) a play reads the latency while it waits to start. */
export const OUTPUT_LATENCY_SAMPLE_INTERVAL_MS = 23;

/** How many recent readings the estimate is taken from. */
export const OUTPUT_LATENCY_SAMPLE_CAPACITY = 64;

/** The parts of an `AudioContext` the latency is read from. */
export interface OutputLatencySource {
  readonly currentTime: number;
  readonly baseLatency?: number;
  readonly outputLatency?: number;
  getOutputTimestamp?(): AudioTimestamp;
}

/**
 * One reading of `context`'s output latency in seconds at wall-clock `nowMs` (`performance.now()`), or `undefined`
 * when the context reports none.
 *
 * `getOutputTimestamp()` says which context time the speakers play at which wall-clock time, so the time heard at
 * `nowMs` is `contextTime + (nowMs - performanceTime) / 1000`, and the latency is how far `currentTime` runs ahead of
 * it. `currentTime` moves a render callback at a time, so a single reading is off by up to a callback; the play
 * averages several ({@link estimateOutputLatencySeconds}). A context that has no timestamp yet (both zero) falls back
 * to `baseLatency + outputLatency`.
 */
export function readOutputLatencySeconds(context: OutputLatencySource, nowMs: number): number | undefined {
  const timestamp = typeof context.getOutputTimestamp === 'function' ? context.getOutputTimestamp() : undefined;
  const contextTime = timestamp?.contextTime;
  const performanceTime = timestamp?.performanceTime;
  if (
    typeof contextTime === 'number' &&
    typeof performanceTime === 'number' &&
    Number.isFinite(contextTime) &&
    Number.isFinite(performanceTime) &&
    contextTime > 0 &&
    performanceTime > 0 &&
    Number.isFinite(nowMs)
  ) {
    const heard = contextTime + (nowMs - performanceTime) / 1000;
    return context.currentTime - heard;
  }
  const base = context.baseLatency;
  const output = context.outputLatency;
  const reported =
    (typeof base === 'number' && Number.isFinite(base) ? base : 0) +
    (typeof output === 'number' && Number.isFinite(output) ? output : 0);
  return reported > 0 ? reported : undefined;
}

/**
 * The latency a play compensates, from recent readings: their median, held to 0 to
 * {@link MAX_OUTPUT_LATENCY_SECONDS}; 0 without a reading. The median keeps the average over the render-callback steps
 * of `currentTime` and drops the odd stale timestamp.
 */
export function estimateOutputLatencySeconds(readings: readonly number[]): number {
  const finite = readings.filter((reading) => Number.isFinite(reading)).sort((a, b) => a - b);
  if (finite.length === 0) return 0;
  const middle = finite.length >> 1;
  const median = finite.length % 2 === 1 ? finite[middle]! : (finite[middle - 1]! + finite[middle]!) / 2;
  return Math.min(MAX_OUTPUT_LATENCY_SECONDS, Math.max(0, median));
}

/** The output latency of a play, as it starts. */
export interface PlayOutputLatency {
  /** The latency measured ({@link estimateOutputLatencySeconds}); `undefined` when the browser reported none. */
  readonly measuredSeconds: number | undefined;
  /** The latency the play's clocks run behind the audio context: the measured one with compensation on, else 0. */
  readonly appliedSeconds: number;
  /** Whether compensation was on (`'auto'`). */
  readonly compensated: boolean;
}

/** A play's {@link PlayOutputLatency} from its readings, `compensate` being whether `'auto'` compensation is on. */
export function resolvePlayOutputLatency(
  sampler: Pick<OutputLatencySampler, 'estimate' | 'size'>,
  compensate: boolean,
): PlayOutputLatency {
  const measuredSeconds = sampler.size > 0 ? sampler.estimate() : undefined;
  return { measuredSeconds, appliedSeconds: compensate ? (measuredSeconds ?? 0) : 0, compensated: compensate };
}

/** Collects latency readings, keeping the last {@link OUTPUT_LATENCY_SAMPLE_CAPACITY}. */
export interface OutputLatencySampler {
  /** Adds a reading; `undefined` (no reading) is ignored. */
  add(reading: number | undefined): void;
  /** The latency to compensate from the readings so far ({@link estimateOutputLatencySeconds}). */
  estimate(): number;
  /** The number of readings kept. */
  readonly size: number;
}

/** Creates an {@link OutputLatencySampler}. */
export function createOutputLatencySampler(capacity: number = OUTPUT_LATENCY_SAMPLE_CAPACITY): OutputLatencySampler {
  const readings: number[] = [];
  return {
    add(reading) {
      if (reading === undefined || !Number.isFinite(reading)) return;
      readings.push(reading);
      if (readings.length > capacity) readings.shift();
    },
    estimate: () => estimateOutputLatencySeconds(readings),
    get size() {
      return readings.length;
    },
  };
}
