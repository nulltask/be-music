import { describe, expect, it } from 'vite-plus/test';
import { normalizeBeatorajaGraphs } from './graph.ts';

const one = (entry: Record<string, unknown>) => normalizeBeatorajaGraphs([{ id: 'bar', ...entry }])[0]!;

describe('normalizeBeatorajaGraphs', () => {
  it('fills upward unless `angle` says otherwise', () => {
    expect(one({}).angle).toBe('vertical');
    expect(one({ angle: 1 }).angle).toBe('vertical');
    expect([0, 2, 3].map((angle) => one({ angle }).angle)).toEqual(['horizontal', 'horizontal', 'horizontal']);
  });

  it('reads a negative `type` as the distribution of the lamps (-1) or of the ranks', () => {
    expect(one({ type: 110 })).not.toHaveProperty('distribution');
    expect(one({ type: -1 }).distribution).toBe('lamp');
    expect([-2, -9].map((type) => one({ type }).distribution)).toEqual(['rank', 'rank']);
  });

  it("rates a number's id between bounds with `isRefNum`", () => {
    expect(one({ type: 71, isRefNum: true, min: 0, max: 2000 })).toMatchObject({
      type: 71,
      numberBounds: { min: 0, max: 2000 },
    });
    expect(one({ type: 110, min: 0, max: 2000 })).not.toHaveProperty('numberBounds');
  });

  it('keeps the cells and the numeric `value`, and drops an entry without an id', () => {
    expect(one({ divx: 11, cycle: 100, value: 1102 })).toMatchObject({
      divx: 11,
      divy: 1,
      cycle: 100,
      valueProperty: 1102,
    });
    expect(normalizeBeatorajaGraphs([{ type: 1 }])).toEqual([]);
  });
});
