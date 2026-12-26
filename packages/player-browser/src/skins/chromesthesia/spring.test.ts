import { describe, expect, it } from 'vite-plus/test';
import { CURSOR_FEEL, DRIFT_FEEL, springAtRest, stepSpring, type Spring } from './spring.ts';

function run(rate: number, seconds: number, feel = CURSOR_FEEL): Spring {
  const spring = { value: 0, velocity: 0 };
  for (let frame = 0; frame < rate * seconds; frame += 1) stepSpring(spring, 100, 1 / rate, feel);
  return spring;
}

describe('stepSpring', () => {
  it('comes to rest on its target', () => {
    expect(springAtRest(run(60, 1), 100)).toBe(true);
    expect(springAtRest(run(60, 3, DRIFT_FEEL), 100)).toBe(true);
  });

  it('moves the same at any frame rate', () => {
    expect(run(60, 0.1).value).toBeCloseTo(run(120, 0.1).value, 6);
    expect(run(60, 0.1, DRIFT_FEEL).velocity).toBeCloseTo(run(240, 0.1, DRIFT_FEEL).velocity, 6);
  });

  it('passes its target a little when underdamped and never when critically damped', () => {
    const furthest = (feel: typeof CURSOR_FEEL): number => {
      const spring = { value: 0, velocity: 0 };
      let most = 0;
      for (let frame = 0; frame < 240; frame += 1) most = Math.max(most, stepSpring(spring, 100, 1 / 120, feel).value);
      return most;
    };
    expect(furthest(CURSOR_FEEL)).toBeGreaterThan(100.5);
    expect(furthest(CURSOR_FEEL)).toBeLessThan(106);
    expect(furthest(DRIFT_FEEL)).toBeLessThanOrEqual(100);
  });

  it('survives a stalled frame', () => {
    const spring = stepSpring({ value: 0, velocity: 5000 }, 100, 30, CURSOR_FEEL);
    expect(spring.value).toBeCloseTo(100, 6);
  });

  it('stays put when no time has passed', () => {
    expect(stepSpring({ value: 3, velocity: 7 }, 100, 0, CURSOR_FEEL)).toEqual({ value: 3, velocity: 7 });
  });
});
