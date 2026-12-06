/**
 * The live output latency the Options dialog shows while it is open: the audio service's context read every
 * {@link OUTPUT_LATENCY_MONITOR_SAMPLE_MS} and averaged ({@link createOutputLatencySampler}), published every
 * {@link OUTPUT_LATENCY_MONITOR_PUBLISH_MS}. Display only: a play measures the latency it compensates on its own, as it
 * starts, and holds it for the play.
 */

import {
  createOutputLatencySampler,
  readOutputLatencySeconds,
  type OutputLatencySource,
} from '@be-music/player-browser/audio';

/** How often (ms) the monitor reads the latency. */
export const OUTPUT_LATENCY_MONITOR_SAMPLE_MS = 50;
/** How often (ms) the monitor publishes its estimate. */
export const OUTPUT_LATENCY_MONITOR_PUBLISH_MS = 500;
/** How many recent readings an estimate is taken from: about the last second and a half. */
const OUTPUT_LATENCY_MONITOR_CAPACITY = 32;

/** What the monitor publishes. */
export type LiveOutputLatency =
  /** No running audio context to read: before the first sound, or with the context suspended. */
  | { readonly kind: 'idle' }
  /** The context runs but reports no latency. */
  | { readonly kind: 'unreported' }
  | { readonly kind: 'measured'; readonly seconds: number };

/** The context the monitor reads, and whether it runs. */
export type OutputLatencyMonitorContext = OutputLatencySource & { readonly state: string };

export interface OutputLatencyMonitorOptions {
  /** The audio service's context, when it has one. */
  readonly getContext: () => OutputLatencyMonitorContext | undefined;
  /** Receives each estimate. */
  readonly onChange: (latency: LiveOutputLatency) => void;
  /** Wall clock in ms (`performance.now()` by default). */
  readonly now?: () => number;
  /** Timers (`window` by default). */
  readonly timers?: Pick<typeof globalThis, 'setInterval' | 'clearInterval'>;
}

export interface OutputLatencyMonitor {
  /** Starts reading; publishes at once and then every {@link OUTPUT_LATENCY_MONITOR_PUBLISH_MS}. No-op when running. */
  start(): void;
  /** Stops reading and forgets the readings. */
  stop(): void;
}

/** Creates an {@link OutputLatencyMonitor}. */
export function createOutputLatencyMonitor(options: OutputLatencyMonitorOptions): OutputLatencyMonitor {
  const now = options.now ?? (() => performance.now());
  const timers = options.timers ?? globalThis;
  let sampler = createOutputLatencySampler(OUTPUT_LATENCY_MONITOR_CAPACITY);
  let sampleTimer: ReturnType<typeof setInterval> | undefined;
  let publishTimer: ReturnType<typeof setInterval> | undefined;
  /** Whether the context was running at the last reading. */
  let running = false;

  const sample = (): void => {
    const context = options.getContext();
    running = context !== undefined && context.state === 'running';
    if (!running) {
      sampler = createOutputLatencySampler(OUTPUT_LATENCY_MONITOR_CAPACITY);
      return;
    }
    sampler.add(readOutputLatencySeconds(context!, now()));
  };
  const publish = (): void => {
    if (!running) options.onChange({ kind: 'idle' });
    else if (sampler.size === 0) options.onChange({ kind: 'unreported' });
    else options.onChange({ kind: 'measured', seconds: sampler.estimate() });
  };

  return {
    start() {
      if (sampleTimer !== undefined) return;
      sample();
      publish();
      sampleTimer = timers.setInterval(sample, OUTPUT_LATENCY_MONITOR_SAMPLE_MS);
      publishTimer = timers.setInterval(publish, OUTPUT_LATENCY_MONITOR_PUBLISH_MS);
    },
    stop() {
      if (sampleTimer !== undefined) timers.clearInterval(sampleTimer);
      if (publishTimer !== undefined) timers.clearInterval(publishTimer);
      sampleTimer = undefined;
      publishTimer = undefined;
      sampler = createOutputLatencySampler(OUTPUT_LATENCY_MONITOR_CAPACITY);
    },
  };
}
