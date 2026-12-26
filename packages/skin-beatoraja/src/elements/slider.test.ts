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

  it('sets the rate it shows, unless the skin turns `changeable` off or it shows a number', () => {
    expect(one({ type: 17 }).writer).toBe(17);
    expect(one({ type: 17, changeable: true }).writer).toBe(17);
    expect(one({ type: 17, changeable: false })).not.toHaveProperty('writer');
    expect(one({ type: 57, isRefNum: true, max: 100 })).not.toHaveProperty('writer');
  });

  it('sets what its `event` names when it shows a `value` of its own', () => {
    expect(one({ type: 17, value: 18 })).not.toHaveProperty('writer');
    expect(one({ type: 17, value: 18, event: 19 }).writer).toBe(19);
  });
});
