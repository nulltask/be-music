import { describe, expect, test } from 'vite-plus/test';
import { describeOutputLatency } from './output-latency-status.ts';

describe('describeOutputLatency', () => {
  test('waits for a play before one has started', () => {
    expect(describeOutputLatency(undefined)).toBe('Measured when a play starts.');
  });

  test('reports the compensated latency in whole milliseconds', () => {
    expect(describeOutputLatency({ measuredSeconds: 0.0263, appliedSeconds: 0.0263, compensated: true })).toBe(
      '26 ms, compensated in the last play.',
    );
    // Compensation on and a measured 0 is still compensation.
    expect(describeOutputLatency({ measuredSeconds: 0, appliedSeconds: 0, compensated: true })).toBe(
      '0 ms, compensated in the last play.',
    );
  });

  test('reports the measured latency without compensation when it was off', () => {
    expect(describeOutputLatency({ measuredSeconds: 0.031, appliedSeconds: 0, compensated: false })).toBe(
      '31 ms measured in the last play; not compensated (Off).',
    );
  });

  test('says when the browser reported none', () => {
    expect(describeOutputLatency({ measuredSeconds: undefined, appliedSeconds: 0, compensated: true })).toBe(
      'This browser reported no output latency in the last play, so nothing was compensated.',
    );
  });
});
