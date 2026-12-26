import { describe, expect, it } from 'vite-plus/test';
import { normalizeBeatorajaSliders } from './slider.ts';

const one = (entry: Record<string, unknown>) => normalizeBeatorajaSliders([{ id: 'knob', ...entry }])[0]!;

describe('normalizeBeatorajaSliders', () => {
  it('moves by `angle`: 0 up, 1 right, 2 down, 3 left, and up without one', () => {
    expect([0, 1, 2, 3].map((angle) => one({ angle }).angle)).toEqual(['up', 'right', 'down', 'left']);
    expect(one({}).angle).toBe('up');
  });

  it("reads the range, the cells and, with `isRefNum`, a number's bounds", () => {
    expect(one({ type: 4, range: 480, divy: 2, cycle: 60 })).toMatchObject({ type: 4, range: 480, divy: 2, cycle: 60 });
    expect(one({ type: 4 })).not.toHaveProperty('numberBounds');
    expect(one({ type: 14, isRefNum: true, max: 1000 })).toMatchObject({ numberBounds: { min: 0, max: 1000 } });
  });
});
