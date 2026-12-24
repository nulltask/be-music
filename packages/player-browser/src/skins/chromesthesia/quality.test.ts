import { describe, expect, it } from 'vite-plus/test';
import { QUALITY_STEPS, createQualityState, stepQuality, type QualityState } from './quality.ts';

const run = (state: QualityState, dt: number, frames = 90): number => {
  let share = 1;
  for (let frame = 0; frame < frames; frame += 1) share = stepQuality(state, dt);
  return share;
};

describe('stepQuality', () => {
  it('draws everything while the frames come on time', () => {
    const state = createQualityState();
    expect(run(state, 1 / 60, 900)).toBe(QUALITY_STEPS[0]);
    expect(run(state, 1 / 50, 900)).toBe(QUALITY_STEPS[0]);
  });

  it('draws less when they come late, and stays there once that helped', () => {
    const state = createQualityState();
    expect(run(state, 1 / 38)).toBe(QUALITY_STEPS[1]);
    expect(run(state, 1 / 60, 900)).toBe(QUALITY_STEPS[1]);
  });

  it('goes further down while it keeps helping', () => {
    const state = createQualityState();
    run(state, 1 / 20);
    expect(run(state, 1 / 30)).toBe(QUALITY_STEPS[2]);
    expect(run(state, 1 / 40, 900)).toBe(QUALITY_STEPS[2]);
  });

  it('goes back up for good when drawing less made no difference', () => {
    const state = createQualityState();
    run(state, 1 / 30);
    expect(run(state, 1 / 30)).toBe(QUALITY_STEPS[0]);
    expect(run(state, 1 / 30, 900)).toBe(QUALITY_STEPS[0]);
  });

  it('does not take a pause for a slow frame', () => {
    const state = createQualityState();
    expect(run(state, 3, 500)).toBe(QUALITY_STEPS[0]);
  });
});
