import { describe, expect, it } from 'vite-plus/test';
import { fieldSeeds, resolveLightSize, trailKeep } from './light-field.ts';

describe('fieldSeeds', () => {
  it('spreads every leading part of the list evenly over each axis', () => {
    const seeds = fieldSeeds(4000);
    for (const count of [500, 4000]) {
      for (let axis = 0; axis < 4; axis += 1) {
        const bins = Array.from({ length: 10 }, () => 0);
        for (let index = 0; index < count; index += 1) bins[Math.floor(seeds[index * 4 + axis]! * 10)]! += 1;
        for (const filled of bins) expect(Math.abs(filled / count - 0.1)).toBeLessThan(0.02);
      }
    }
  });

  it('stays below 1, and gives another cloud other places', () => {
    const seeds = fieldSeeds(4000, 0.37);
    expect(seeds.every((seed) => seed >= 0 && seed < 1)).toBe(true);
    expect(seeds[0]).not.toBe(fieldSeeds(1)[0]);
  });
});

describe('resolveLightSize', () => {
  it('draws at the stage’s own pixels while they fit the budget', () => {
    expect(resolveLightSize(854, 480, 1, 1)).toEqual({ width: 854, height: 480 });
  });

  it('keeps to the budget, and to the stage’s shape, on a dense screen', () => {
    const { width, height } = resolveLightSize(854, 480, 4, 1);
    expect(width * height).toBeLessThan(854 * 480 * 16);
    expect(width / height).toBeCloseTo(854 / 480, 2);
    const half = resolveLightSize(854, 480, 4, 0.5);
    expect((half.width * half.height) / (width * height)).toBeCloseTo(0.5, 2);
  });

  it('never vanishes', () => {
    expect(resolveLightSize(0, 0, 1, 1)).toEqual({ width: 16, height: 16 });
  });
});

describe('trailKeep', () => {
  it('fades the same over a second at any frame rate', () => {
    expect(trailKeep(1 / 60, 0.4) ** 60).toBeCloseTo(trailKeep(1 / 144, 0.4) ** 144);
  });

  it('keeps all of it over no time, and none when nothing lingers', () => {
    expect(trailKeep(0, 0.4)).toBe(1);
    expect(trailKeep(1 / 60, 0)).toBe(0);
  });
});
