import { describe, expect, it } from 'vite-plus/test';
import {
  AFTER_SAMPLES_LOAD_PROGRESS,
  MIN_AFTER_SAMPLES_LOAD_PROGRESS,
  resolveAfterSamplesLoadProgress,
  resolveTaskLoadProgress,
  TASKS_DONE_LOAD_PROGRESS,
} from './play-load-progress.ts';

describe('resolveTaskLoadProgress', () => {
  it('spreads one task over the stretch after the samples', () => {
    expect(resolveTaskLoadProgress([0])).toBe(AFTER_SAMPLES_LOAD_PROGRESS);
    expect(resolveTaskLoadProgress([0.5])).toBeCloseTo(0.825, 12);
    expect(resolveTaskLoadProgress([1])).toBeCloseTo(TASKS_DONE_LOAD_PROGRESS, 12);
  });

  it('counts tasks that run side by side equally: the BGA done and the loudness analysis half way', () => {
    expect(resolveTaskLoadProgress([1, 0.5])).toBeCloseTo(0.7 + 0.25 * 0.75, 12);
    expect(resolveTaskLoadProgress([1, 1])).toBeCloseTo(TASKS_DONE_LOAD_PROGRESS, 12);
  });

  it('clamps each fraction and reads one that is not a number as 0', () => {
    expect(resolveTaskLoadProgress([2, -1])).toBeCloseTo(0.825, 12);
    expect(resolveTaskLoadProgress([Number.NaN, 1])).toBeCloseTo(0.825, 12);
  });

  it('is done with no task to wait for', () => {
    expect(resolveTaskLoadProgress([])).toBe(TASKS_DONE_LOAD_PROGRESS);
  });
});

describe('resolveTaskLoadProgress with a play that downloads its BGA', () => {
  it('starts from where the samples ended and weighs the tasks', () => {
    expect(resolveTaskLoadProgress([0.5, 0], 0.25, [4, 1])).toBeCloseTo(0.25 + 0.7 * 0.4, 12);
    expect(resolveTaskLoadProgress([1, 1], 0.25, [4, 1])).toBeCloseTo(TASKS_DONE_LOAD_PROGRESS, 12);
  });
});

describe('resolveAfterSamplesLoadProgress', () => {
  it('keeps the usual share when no BGA downloads', () => {
    expect(resolveAfterSamplesLoadProgress(10, 0)).toBe(AFTER_SAMPLES_LOAD_PROGRESS);
  });

  it('shares the progress by what each side downloads, within its bounds', () => {
    expect(resolveAfterSamplesLoadProgress(50, 50)).toBeCloseTo(0.1 + 0.85 * 0.5, 12);
    expect(resolveAfterSamplesLoadProgress(10, 77)).toBe(MIN_AFTER_SAMPLES_LOAD_PROGRESS);
    expect(resolveAfterSamplesLoadProgress(0, 77)).toBe(MIN_AFTER_SAMPLES_LOAD_PROGRESS);
    expect(resolveAfterSamplesLoadProgress(990, 10)).toBe(AFTER_SAMPLES_LOAD_PROGRESS);
  });
});
