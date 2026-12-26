import { describe, expect, it, vi } from 'vite-plus/test';
import { collectHitAreas } from '../pixi-kit/index.ts';
import type { FluidField } from './fluid.ts';
import { TouchSurface } from './touch.ts';

const RECT = { x: 100, y: 50, w: 80, h: 30 };
const OVER = { x: 120, y: 60 };
const AWAY = { x: 10, y: 10 };

function surface() {
  const splash = vi.fn();
  const fluid = { splash } as unknown as FluidField;
  const touch = new TouchSurface();
  const action = vi.fn();
  const [hit] = collectHitAreas(() => touch.add('play', RECT, 0xffffff, action, { margin: 4 }));
  const step = (pointer: typeof OVER | undefined, amount = 1) => touch.step(pointer, 1 / 60, fluid, 0.5, amount);
  /** The width of the light over the control; 0 when it is dark. */
  const lit = () => touch.view.getLocalBounds().width;
  return { touch, hit: hit!, action, splash, step, lit };
}

describe('TouchSurface', () => {
  it('declares a hit area round the control', () => {
    expect(surface().hit).toMatchObject({ x: 96, y: 46, w: 88, h: 38, cursor: 'pointer' });
  });

  it('lights a control under the pointer and lets go of it when the pointer leaves', () => {
    const { step, lit } = surface();
    step(AWAY);
    expect(lit()).toBe(0);
    step(OVER);
    expect(lit()).toBeGreaterThan(0);
    for (let frame = 0; frame < 120; frame += 1) step(AWAY);
    expect(lit()).toBe(0);
  });

  it('runs the action of a click, presses the control in, and sends the click through the current once', () => {
    const { hit, action, splash, step, lit } = surface();
    for (let frame = 0; frame < 60; frame += 1) step(OVER);
    const rest = lit();
    hit.action();
    expect(action).toHaveBeenCalledOnce();
    step(OVER);
    expect(lit()).toBeLessThan(rest);
    expect(splash).toHaveBeenCalledOnce();
    expect(splash.mock.lastCall![0]).toMatchObject({ x: 140, y: 65 });
    step(OVER);
    expect(splash).toHaveBeenCalledOnce();
  });

  it('carries the current along with a moving pointer, and leaves it alone under a resting one', () => {
    const { step, splash } = surface();
    step(AWAY);
    step(AWAY);
    expect(splash).not.toHaveBeenCalled();
    step({ x: 40, y: 10 });
    const { dragX, dragY } = splash.mock.lastCall![0];
    expect(dragX).toBeGreaterThan(0);
    expect(dragY).toBe(0);
  });

  it('keeps a control’s light through a rebuild', () => {
    const { touch, step, lit } = surface();
    for (let frame = 0; frame < 30; frame += 1) step(OVER);
    touch.reset();
    touch.watch('play', RECT, 0xffffff);
    step(AWAY);
    expect(lit()).toBeGreaterThan(0);
  });

  it('switches the light at once and stirs nothing with effects off', () => {
    const { step, splash, lit, hit } = surface();
    step(OVER, 0);
    hit.action();
    step(OVER, 0);
    expect(lit()).toBeGreaterThan(0);
    step(AWAY, 0);
    expect(lit()).toBe(0);
    expect(splash).not.toHaveBeenCalled();
  });
});
