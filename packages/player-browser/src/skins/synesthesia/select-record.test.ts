import { describe, expect, it } from 'vite-plus/test';
import { lampGlowAt } from './select-record.ts';

describe('lampGlowAt', () => {
  it('peaks at the bar and falls off either side, steepest next to it', () => {
    expect(lampGlowAt(-4).halo).toBeCloseTo(lampGlowAt(4).halo);
    expect(lampGlowAt(10).halo).toBeLessThan(0.01);
    for (const glow of ['halo', 'spill'] as const) {
      for (let dx = 1.5; dx < 39.5; dx += 0.5) {
        expect(lampGlowAt(dx + 0.5)[glow]).toBeLessThan(lampGlowAt(dx)[glow]);
      }
      // Exponential: the light climbs hardest in the last unit before the bar.
      const drop = (from: number) => lampGlowAt(from)[glow] - lampGlowAt(from + 1)[glow];
      expect(drop(1.5)).toBeGreaterThan(drop(5.5) * 3);
    }
  });

  it('spills only right of the bar, fading into it', () => {
    expect(lampGlowAt(-3).spill).toBe(0);
    expect(lampGlowAt(1.5).spill).toBeGreaterThan(lampGlowAt(10).spill);
    expect(lampGlowAt(40).spill).toBeLessThan(0.01);
  });
});
