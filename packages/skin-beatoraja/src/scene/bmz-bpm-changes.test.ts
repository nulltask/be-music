import { describe, expect, it } from 'vite-plus/test';
import { findBMZBPMChanges, planBMZBPMChanges, resolveBMZBPMLeadMs } from './bmz-bpm-changes.ts';

const segments = (...pairs: readonly (readonly [number, number])[]) =>
  pairs.map(([seconds, bpm]) => ({ seconds, bpm }));

describe('resolveBMZBPMLeadMs', () => {
  it('is absent without a declaration, 2000 by default and held to 0-10000', () => {
    expect([undefined, null, 5].map(resolveBMZBPMLeadMs)).toEqual([undefined, undefined, undefined]);
    expect([{}, { leadMs: 'x' }, { leadMs: 500 }].map(resolveBMZBPMLeadMs)).toEqual([2000, 2000, 500]);
    expect([{ leadMs: -1 }, { leadMs: 99_999 }].map(resolveBMZBPMLeadMs)).toEqual([0, 10_000]);
  });
});

describe('planBMZBPMChanges', () => {
  it('has a STOP begin and end, and the BPM that changes at its end', () => {
    expect(planBMZBPMChanges(segments([0, 120], [2, 0], [3, 180]))).toEqual([
      { seconds: 2, before: 120, after: 0 },
      { seconds: 3, before: 0, after: 180 },
    ]);
  });

  it('takes what happens at one time as one change, or none', () => {
    expect(planBMZBPMChanges(segments([0, 120], [2, 0], [3, 120], [3, 0], [4, 120]))).toEqual([
      { seconds: 2, before: 120, after: 0 },
      { seconds: 4, before: 0, after: 120 },
    ]);
    expect(planBMZBPMChanges(segments([0, 120], [2, 240], [2, 120]))).toEqual([]);
  });

  it('counts steps below 1 BPM when a run of them in one direction reaches it', () => {
    const run = planBMZBPMChanges(segments([0, 150], [1, 150.4], [2, 150.8], [3, 151.2]));
    expect(run.map(({ seconds, gradual }) => [seconds, gradual])).toEqual([
      [1, true],
      [2, true],
      [3, true],
    ]);
    expect(planBMZBPMChanges(segments([0, 150], [1, 150.6], [2, 150.1], [3, 150.7]))).toEqual([]);
  });

  it('skips a BPM that is not finite', () => {
    expect(planBMZBPMChanges(segments([0, 120], [1, Number.POSITIVE_INFINITY], [2, 120]))).toEqual([]);
  });
});

describe('findBMZBPMChanges', () => {
  const changes = planBMZBPMChanges(segments([0, 120], [2, 240], [4, 60]));

  it('finds the changes around a time, one at that time being past', () => {
    expect(findBMZBPMChanges(changes, 1, 1)).toEqual({ next: changes[0] });
    expect(findBMZBPMChanges(changes, 2, 1)).toEqual({ previous: changes[0], next: changes[1] });
    expect(findBMZBPMChanges(changes, 9, 1)).toEqual({ previous: changes[1] });
  });

  it('passes over a small step that shows the same BPM at the playback speed', () => {
    const run = planBMZBPMChanges(segments([0, 120], [1, 120.25], [2, 121.25]));
    expect(findBMZBPMChanges(run, 0, 1).next?.seconds).toBe(2);
    const small = planBMZBPMChanges(segments([0, 120], [1, 120.25], [2, 120.75], [3, 121.1]));
    expect(findBMZBPMChanges(small, 0, 1).next?.seconds).toBe(2);
    expect(findBMZBPMChanges(small, 0, 2).next?.seconds).toBe(1);
  });
});
