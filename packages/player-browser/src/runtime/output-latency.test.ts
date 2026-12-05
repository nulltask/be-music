import { describe, expect, it } from 'vite-plus/test';
import {
  MAX_OUTPUT_LATENCY_SECONDS,
  compensatesOutputLatency,
  createOutputLatencySampler,
  estimateOutputLatencySeconds,
  readOutputLatencySeconds,
  resolvePlayOutputLatency,
} from './output-latency.ts';

describe('compensatesOutputLatency', () => {
  it('compensates only with auto, and is off when the setting is omitted, as in LR2 and beatoraja', () => {
    expect(compensatesOutputLatency('auto')).toBe(true);
    expect(compensatesOutputLatency('off')).toBe(false);
    expect(compensatesOutputLatency(undefined)).toBe(false);
  });
});

describe('readOutputLatencySeconds', () => {
  it('measures how far currentTime runs ahead of the time heard now', () => {
    // At 1000 ms the speakers played context time 1.98; 10 ms later they play 1.99, while the context is at 2.02.
    const context = {
      currentTime: 2.02,
      getOutputTimestamp: () => ({ contextTime: 1.98, performanceTime: 1000 }),
    };
    expect(readOutputLatencySeconds(context, 1010)).toBeCloseTo(0.03, 10);
  });

  it('falls back to baseLatency + outputLatency before the context has a timestamp', () => {
    const context = {
      currentTime: 0.01,
      baseLatency: 0.005,
      outputLatency: 0.02,
      getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
    };
    expect(readOutputLatencySeconds(context, 5)).toBeCloseTo(0.025, 10);
    expect(readOutputLatencySeconds({ currentTime: 1, outputLatency: 0.04 }, 5)).toBeCloseTo(0.04, 10);
  });

  it('reads nothing from a context that reports no latency', () => {
    expect(readOutputLatencySeconds({ currentTime: 1 }, 5)).toBeUndefined();
    expect(readOutputLatencySeconds({ currentTime: 1, baseLatency: 0, outputLatency: 0 }, 5)).toBeUndefined();
  });
});

describe('estimateOutputLatencySeconds', () => {
  it('takes the median of the readings', () => {
    expect(estimateOutputLatencySeconds([0.03, 0.01, 0.02])).toBeCloseTo(0.02, 10);
    expect(estimateOutputLatencySeconds([0.02, 0.04, 0.01, 0.03])).toBeCloseTo(0.025, 10);
  });

  it('holds the estimate between 0 and the maximum, and is 0 without readings', () => {
    expect(estimateOutputLatencySeconds([])).toBe(0);
    expect(estimateOutputLatencySeconds([-0.01, -0.02, 0.001])).toBe(0);
    expect(estimateOutputLatencySeconds([3, 4, 5])).toBe(MAX_OUTPUT_LATENCY_SECONDS);
    expect(estimateOutputLatencySeconds([Number.NaN, 0.02])).toBeCloseTo(0.02, 10);
  });
});

describe('createOutputLatencySampler', () => {
  it('keeps the latest readings up to its capacity and skips missing ones', () => {
    const sampler = createOutputLatencySampler(3);
    sampler.add(undefined);
    sampler.add(Number.NaN);
    expect(sampler.size).toBe(0);
    expect(sampler.estimate()).toBe(0);
    for (const reading of [0.5, 0.5, 0.02, 0.03, 0.04]) sampler.add(reading);
    expect(sampler.size).toBe(3);
    expect(sampler.estimate()).toBeCloseTo(0.03, 10);
  });
});

describe('resolvePlayOutputLatency', () => {
  const sampler = (readings: number[]) => {
    const collected = createOutputLatencySampler();
    for (const reading of readings) collected.add(reading);
    return collected;
  };

  it('applies the measured latency with compensation on', () => {
    expect(resolvePlayOutputLatency(sampler([0.02, 0.03, 0.04]), true)).toEqual({
      measuredSeconds: 0.03,
      appliedSeconds: 0.03,
      compensated: true,
    });
  });

  it('reports the measured latency but applies none with compensation off', () => {
    expect(resolvePlayOutputLatency(sampler([0.03]), false)).toEqual({
      measuredSeconds: 0.03,
      appliedSeconds: 0,
      compensated: false,
    });
  });

  it('reports no measurement when the browser reported none', () => {
    expect(resolvePlayOutputLatency(sampler([]), true)).toEqual({
      measuredSeconds: undefined,
      appliedSeconds: 0,
      compensated: true,
    });
  });
});
