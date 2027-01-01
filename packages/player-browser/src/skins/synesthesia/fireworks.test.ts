import { describe, expect, it } from 'vite-plus/test';
import { Graphics } from 'pixi.js';
import {
  burstPoint,
  burstSpread,
  drawFireworks,
  FIREWORK_SHELLS,
  FIREWORKS_MS,
  fireworksUnit,
  type FireworksArea,
} from './fireworks.ts';

const AREAS: Record<string, FireworksArea> = {
  landscape: { cx: 130, half: 97, top: 0, bottom: 330 },
  tall: { cx: 240, half: 190, top: 300, bottom: 785 },
  low: { cx: 200, half: 190, top: 20, bottom: 180 },
};

function drawnBounds(elapsedMs: number, area: FireworksArea, amount = 1) {
  const graphics = new Graphics();
  drawFireworks(graphics, elapsedMs, area, amount, true);
  const { minX, maxX, minY, maxY } = graphics.bounds;
  const result = { minX, maxX, minY, maxY, fills: graphics.context.instructions.length };
  graphics.destroy();
  return result;
}

describe('fireworks', () => {
  it('ends with the last star', () => {
    const ends = FIREWORK_SHELLS.map((shell) => shell.launchMs + shell.climbMs + shell.burnMs);
    expect(Math.max(...ends)).toBeLessThanOrEqual(FIREWORKS_MS);
    expect(drawnBounds(FIREWORKS_MS, AREAS.landscape!).fills).toBe(0);
  });

  it.each(Object.entries(AREAS))('bursts where the whole ball fits the %s lanes', (_name, area) => {
    for (const shell of FIREWORK_SHELLS) {
      const { x, y, radius } = burstPoint(shell, area);
      expect(radius).toBeCloseTo(fireworksUnit(area) * shell.radius);
      expect(x - radius).toBeGreaterThanOrEqual(area.cx - area.half - 1e-6);
      expect(x + radius).toBeLessThanOrEqual(area.cx + area.half + 1e-6);
      expect(y - radius).toBeGreaterThanOrEqual(area.top - 1e-6);
      expect(y).toBeLessThan(area.bottom);
    }
  });

  it.each(Object.entries(AREAS))('stays inside the %s lanes the whole way through', (_name, area) => {
    for (let ms = 0; ms < FIREWORKS_MS; ms += 40) {
      const { minX, maxX, minY, maxY, fills } = drawnBounds(ms, area);
      if (fills === 0) continue;
      // A star's own half width may cross the edge.
      expect(minX).toBeGreaterThanOrEqual(area.cx - area.half - 4);
      expect(maxX).toBeLessThanOrEqual(area.cx + area.half + 4);
      expect(minY).toBeGreaterThanOrEqual(area.top - 4);
      expect(maxY).toBeLessThanOrEqual(area.bottom + 24);
    }
  });

  it('spreads fast at first and settles at its full size', () => {
    expect(burstSpread(0)).toBe(0);
    expect(burstSpread(0.2)).toBeGreaterThan(0.6);
    expect(burstSpread(1)).toBe(1);
    expect(burstSpread(2)).toBe(1);
  });
});
