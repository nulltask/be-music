import { type FederatedPointerEvent } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { BeatorajaSliderTrack, beatorajaSliderValueAt } from './slider-drag.ts';
import { fixtureContext, fixtureDestination, fixtureView } from './view-fixture.ts';

const HOME = { x: 100, y: 200, width: 20, height: 10 };

describe('beatorajaSliderValueAt', () => {
  it('runs along the angle from the lower or the left edge of the slider at rest', () => {
    const at = (angle: 'up' | 'right' | 'down' | 'left', x: number, y: number) =>
      beatorajaSliderValueAt({ angle, range: 200 }, HOME, x, y);
    expect(at('up', 110, 160)).toBe(0.25);
    expect(at('down', 110, 260)).toBe(0.25);
    expect(at('right', 150, 205)).toBe(0.25);
    expect(at('left', 50, 205)).toBe(0.25);
  });

  it('is 0 and 1 within a pixel of the ends, and nothing past them', () => {
    const at = (x: number) => beatorajaSliderValueAt({ angle: 'right', range: 200 }, HOME, x, 205);
    expect([at(100), at(100.9), at(101), at(299.1), at(300)]).toEqual([0, 0, 0.005, 1, 1]);
    expect([at(99.9), at(300.1)]).toEqual([undefined, undefined]);
  });

  it('is as wide as the slider, edges included', () => {
    const at = (y: number) => beatorajaSliderValueAt({ angle: 'right', range: 200 }, HOME, 200, y);
    expect([at(200), at(210)]).toEqual([0.5, 0.5]);
    expect([at(199.9), at(210.1)]).toEqual([undefined, undefined]);
  });

  it('cuts the range to whole pixels', () => {
    expect(beatorajaSliderValueAt({ angle: 'right', range: 100.9 }, HOME, 200.5, 205)).toBeUndefined();
  });
});

const pointer = (x: number, y: number, buttons = 1): FederatedPointerEvent =>
  ({ buttons, getLocalPosition: () => ({ x, y }) }) as unknown as FederatedPointerEvent;

describe('a slider of the skin view', () => {
  const skin = (slider: object) => ({
    slider: [{ id: 'knob', src: 0, x: 0, y: 0, w: 20, h: 10, angle: 1, range: 200, ...slider }],
    destination: [fixtureDestination('knob', { x: 100, y: 790, w: 20, h: 10 })],
  });
  const trackOf = (view: ReturnType<typeof fixtureView>) =>
    view.container.children.find((child): child is BeatorajaSliderTrack => child instanceof BeatorajaSliderTrack);

  it('sets its rate where the pointer presses it and drags over it with a button held', () => {
    const onSetRate = vi.fn();
    const view = fixtureView(skin({ type: 17 }), { onSetRate, resolveSliderValue: () => 0.5 });
    view.update(fixtureContext());
    const track = trackOf(view)!;
    expect(track.visible).toBe(true);
    track.emit('pointerdown', pointer(150, 205));
    track.emit('pointermove', pointer(200, 205));
    track.emit('pointermove', pointer(250, 205, 0));
    track.emit('pointermove', pointer(400, 205));
    expect(onSetRate.mock.calls).toEqual([
      [17, 0.25],
      [17, 0.5],
    ]);
  });

  it('cannot be held while it is hidden', () => {
    const view = fixtureView(skin({ type: 17 }), { onSetRate: vi.fn(), resolveSliderValue: () => undefined });
    view.update(fixtureContext());
    expect(trackOf(view)!.visible).toBe(false);
  });

  it('has no track when the skin turns `changeable` off, for a number, and for a rate nothing sets', () => {
    for (const slider of [{ type: 17, changeable: false }, { type: 57, isRefNum: true, max: 100 }, { type: 6 }]) {
      const view = fixtureView(skin(slider), { onSetRate: vi.fn(), resolveSliderValue: () => 0.5 });
      expect(trackOf(view)).toBeUndefined();
    }
  });

  it('hands the value to the Lua function of its `event`', () => {
    const evaluate = vi.fn();
    const onSetRate = vi.fn();
    const lua = (run: typeof evaluate) => ({ kind: 'beatoraja-lua-function', evaluate: run, dispose: () => {} });
    const view = fixtureView(skin({ value: lua(vi.fn(() => 0)), event: lua(evaluate) }), { onSetRate });
    view.update(fixtureContext());
    trackOf(view)!.emit('pointerdown', pointer(150, 205));
    expect(evaluate.mock.calls[0]?.[1]).toEqual([0.25]);
    expect(onSetRate).not.toHaveBeenCalled();
  });
});
