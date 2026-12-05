import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import {
  OUTPUT_LATENCY_MONITOR_PUBLISH_MS,
  OUTPUT_LATENCY_MONITOR_SAMPLE_MS,
  createOutputLatencyMonitor,
  type LiveOutputLatency,
  type OutputLatencyMonitorContext,
} from './output-latency-monitor.ts';

describe('createOutputLatencyMonitor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** A context `latency` seconds ahead of its speakers, read at wall-clock `nowMs`. */
  const contextAt = (latency: number, state = 'running'): OutputLatencyMonitorContext => ({
    state,
    currentTime: 2 + latency,
    getOutputTimestamp: () => ({ contextTime: 2, performanceTime: 1000 }),
  });

  function monitorOf(getContext: () => OutputLatencyMonitorContext | undefined) {
    const published: LiveOutputLatency[] = [];
    const monitor = createOutputLatencyMonitor({
      getContext,
      onChange: (latency) => published.push(latency),
      now: () => 1000,
      timers: globalThis,
    });
    return { monitor, published };
  }

  test('publishes at once and then the median of the readings', () => {
    let latency = 0.02;
    const { monitor, published } = monitorOf(() => contextAt(latency));
    monitor.start();
    expect(published).toHaveLength(1);
    expect(published[0]).toEqual({ kind: 'measured', seconds: expect.closeTo(0.02, 9) });
    latency = 0.03;
    vi.advanceTimersByTime(OUTPUT_LATENCY_MONITOR_PUBLISH_MS);
    const last = published.at(-1)!;
    expect(last.kind).toBe('measured');
    // Ten readings of 0.03 against one of 0.02: the median follows the device.
    expect(last.kind === 'measured' && last.seconds).toBeCloseTo(0.03, 9);
    monitor.stop();
  });

  test('is idle without a running context, and reports a context that has no latency', () => {
    let context: OutputLatencyMonitorContext | undefined;
    const { monitor, published } = monitorOf(() => context);
    monitor.start();
    expect(published.at(-1)).toEqual({ kind: 'idle' });
    context = contextAt(0.02, 'suspended');
    vi.advanceTimersByTime(OUTPUT_LATENCY_MONITOR_PUBLISH_MS);
    expect(published.at(-1)).toEqual({ kind: 'idle' });
    context = { state: 'running', currentTime: 1 };
    vi.advanceTimersByTime(OUTPUT_LATENCY_MONITOR_PUBLISH_MS);
    expect(published.at(-1)).toEqual({ kind: 'unreported' });
    monitor.stop();
  });

  test('stops reading once stopped, and starts only once', () => {
    const getContext = vi.fn(() => contextAt(0.02));
    const { monitor, published } = monitorOf(getContext);
    monitor.start();
    monitor.start();
    vi.advanceTimersByTime(OUTPUT_LATENCY_MONITOR_SAMPLE_MS);
    expect(getContext).toHaveBeenCalledTimes(2);
    monitor.stop();
    const count = published.length;
    vi.advanceTimersByTime(OUTPUT_LATENCY_MONITOR_PUBLISH_MS * 4);
    expect(published).toHaveLength(count);
    expect(getContext).toHaveBeenCalledTimes(2);
  });
});
