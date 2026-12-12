import { describe, expect, test } from 'vite-plus/test';
import { describeLiveOutputLatency, describeOutputLatency } from './output-latency-status.ts';

describe('describeLiveOutputLatency', () => {
  test('shows the latency now in whole milliseconds', () => {
    expect(describeLiveOutputLatency({ kind: 'measured', seconds: 0.0274 })).toBe('27 ms');
  });

  test('waits for sound, and says when the browser reports none', () => {
    expect(describeLiveOutputLatency({ kind: 'idle' })).toBe('Shown once sound plays.');
    expect(describeLiveOutputLatency({ kind: 'unreported' })).toBe('Not reported by this browser.');
  });
});

describe('describeOutputLatency', () => {
  test('waits for a play before one has started', () => {
    expect(describeOutputLatency(undefined)).toBe('No play yet.');
  });

  test('reports the compensated latency in whole milliseconds', () => {
    expect(describeOutputLatency({ measuredSeconds: 0.0263, appliedSeconds: 0.0263, compensated: true })).toBe(
      '26 ms, compensated',
    );
    // Compensation on and a measured 0 is still compensation.
    expect(describeOutputLatency({ measuredSeconds: 0, appliedSeconds: 0, compensated: true })).toBe(
      '0 ms, compensated',
    );
  });

  test('reports the measured latency without compensation when it was off', () => {
    expect(describeOutputLatency({ measuredSeconds: 0.031, appliedSeconds: 0, compensated: false })).toBe(
      '31 ms, not compensated (Off)',
    );
  });

  test('says when the browser reported none', () => {
    expect(describeOutputLatency({ measuredSeconds: undefined, appliedSeconds: 0, compensated: true })).toBe(
      'Latency unavailable. No compensation applied.',
    );
  });
});
