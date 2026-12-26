import { describe, expect, test } from 'vite-plus/test';
import { isDestinationVisible } from './scene-render.ts';
import type { LR2DestinationRect } from '@be-music/skin-lr2';

function destination(overrides: Partial<LR2DestinationRect> = {}): LR2DestinationRect {
  return {
    time: 0,
    x: 0,
    y: 0,
    w: 100,
    h: 20,
    acc: 0,
    alpha: 1,
    r: 255,
    g: 255,
    b: 255,
    blend: 0,
    filter: 0,
    angle: 0,
    center: 0,
    loop: -1,
    timer: 0,
    ops: [],
    op4: 0,
    ...overrides,
  };
}

describe('isDestinationVisible', () => {
  test('requires the destination timer to be active', () => {
    expect(isDestinationVisible(destination({ timer: 12 }), new Set(), (timer) => timer === 0)).toBe(false);
    expect(isDestinationVisible(destination({ timer: 12 }), new Set(), (timer) => timer === 12)).toBe(true);
  });

  test('honors positive and negated op gates', () => {
    const gated = destination({ ops: [41, -55, 0] });
    expect(isDestinationVisible(gated, new Set([41]), () => true)).toBe(true);
    expect(isDestinationVisible(gated, new Set(), () => true)).toBe(false);
    expect(isDestinationVisible(gated, new Set([41, 55]), () => true)).toBe(false);
  });

  test('reads op 999 as a custom option like 900-998: lit only when the skin’s option picks it', () => {
    expect(isDestinationVisible(destination({ ops: [999] }), new Set([999]), () => true)).toBe(true);
    expect(isDestinationVisible(destination({ ops: [999] }), new Set([900]), () => true)).toBe(false);
    expect(isDestinationVisible(destination({ ops: [-999] }), new Set([999]), () => true)).toBe(false);
  });
});
