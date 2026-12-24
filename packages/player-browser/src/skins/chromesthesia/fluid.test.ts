import { describe, expect, it } from 'vite-plus/test';
import { FLUID_CHANNELS, FluidField, packHalfFloats, toHalfFloat } from './fluid.ts';

/** The field in the cell under (`x`, `y`), stage px. */
function at({ cells, columns, rows }: FluidField, x: number, y: number) {
  const cell = Math.floor((y / 480) * rows) * columns + Math.floor((x / 854) * columns);
  const [dx, dy, glow, hue] = cells.subarray(cell * FLUID_CHANNELS);
  return { dx: dx!, dy: dy!, glow: glow!, hue: hue! };
}

function still(): FluidField {
  const fluid = new FluidField(64, 36);
  fluid.resize(854, 480);
  return fluid;
}

describe('FluidField', () => {
  it('lies still until something stirs it', () => {
    const fluid = still();
    fluid.step(1 / 60);
    expect(fluid.stirred).toBe(false);
    expect(at(fluid, 400, 240)).toEqual({ dx: 0, dy: 0, glow: 0, hue: 0 });
  });

  it('pushes everything away from a splash on every side', () => {
    const fluid = still();
    fluid.splash({ x: 427, y: 240, radius: 40, push: 500 });
    fluid.step(1 / 30);
    expect(at(fluid, 467, 240).dx).toBeGreaterThan(1);
    expect(at(fluid, 387, 240).dx).toBeLessThan(-1);
    expect(at(fluid, 427, 280).dy).toBeGreaterThan(1);
    expect(at(fluid, 427, 200).dy).toBeLessThan(-1);
  });

  it('carries things along with a drag and turns it with a swirl', () => {
    const dragged = still();
    dragged.splash({ x: 300, y: 200, radius: 40, dragX: 400 });
    dragged.step(1 / 60);
    expect(at(dragged, 300, 200).dx).toBeGreaterThan(1);
    const turned = still();
    turned.splash({ x: 300, y: 200, radius: 40, swirl: 400 });
    turned.step(1 / 60);
    // Clockwise on screen: what lies right of the point moves down.
    expect(at(turned, 330, 200).dy).toBeGreaterThan(0.5);
    expect(at(turned, 270, 200).dy).toBeLessThan(-0.5);
  });

  it('sends the ripple out to where the splash did not reach', () => {
    const fluid = still();
    fluid.splash({ x: 427, y: 240, radius: 30, push: 900 });
    const far = () => Math.abs(at(fluid, 580, 240).dx);
    fluid.step(1 / 120);
    const before = far();
    let most = 0;
    for (let frame = 0; frame < 40; frame += 1) {
      fluid.step(1 / 60);
      most = Math.max(most, far());
    }
    expect(before).toBeLessThan(0.05);
    expect(most).toBeGreaterThan(0.3);
  });

  it('settles back to rest', () => {
    const fluid = still();
    fluid.splash({ x: 427, y: 240, radius: 60, push: 900, glow: 2 });
    for (let frame = 0; frame < 60 * 8; frame += 1) fluid.step(1 / 60);
    expect(Math.abs(at(fluid, 467, 240).dx)).toBeLessThan(0.05);
    expect(at(fluid, 427, 240).glow).toBeLessThan(0.01);
  });

  it('stays bounded through a storm of hits, however uneven the frames', () => {
    const fluid = still();
    for (let frame = 0; frame < 400; frame += 1) {
      fluid.splash({ x: (frame * 137) % 854, y: 330, radius: 20 + (frame % 30), push: 2500, glow: 1 });
      fluid.step(frame % 7 === 0 ? 0.5 : 1 / 144);
    }
    for (const value of fluid.cells) {
      expect(Number.isFinite(value)).toBe(true);
      expect(Math.abs(value)).toBeLessThanOrEqual(46);
    }
  });

  it('moves the same at 60 and 120 frames a second', () => {
    const run = (rate: number): number => {
      const fluid = still();
      fluid.splash({ x: 427, y: 240, radius: 40, push: 600 });
      for (let frame = 0; frame < rate / 4; frame += 1) fluid.step(1 / rate);
      return at(fluid, 480, 240).dx;
    };
    expect(run(60)).toBeCloseTo(run(120), 1);
  });

  it('gives the glow the hue of the light that made most of it', () => {
    const fluid = still();
    fluid.splash({ x: 300, y: 200, radius: 40, glow: 1, hue: 0.2 });
    expect(at(fluid, 300, 200).hue).toBeCloseTo(0.2, 1);
    fluid.splash({ x: 300, y: 200, radius: 40, glow: 1, hue: 0.8 });
    expect(at(fluid, 300, 200).hue).toBeGreaterThan(0.4);
    expect(at(fluid, 300, 200).hue).toBeLessThan(0.6);
  });

  it('ignores a splash that is not a number', () => {
    const fluid = still();
    fluid.splash({ x: Number.NaN, y: 0, radius: 10, push: 100 });
    expect(fluid.stirred).toBe(false);
  });
});

describe('toHalfFloat', () => {
  it.each([
    [0, 0x0000],
    [1, 0x3c00],
    [-2, 0xc000],
    [0.5, 0x3800],
    [65504, 0x7bff],
    [1e9, 0x7c00],
    [Number.POSITIVE_INFINITY, 0x7c00],
    [2 ** -24, 0x0001],
    [2 ** -14, 0x0400],
    [1e-12, 0x0000],
  ])('encodes %d', (value, bits) => {
    expect(toHalfFloat(value)).toBe(bits);
  });

  it('rounds to the nearest half', () => {
    expect(toHalfFloat(1 + 2 ** -11 + 2 ** -13)).toBe(0x3c01);
    expect(toHalfFloat(1 + 2 ** -12)).toBe(0x3c00);
    // Carrying into the exponent.
    expect(toHalfFloat(1.9999)).toBe(0x4000);
  });

  it('packs an array', () => {
    const target = new Uint16Array(3);
    packHalfFloats(new Float32Array([1, 0, -2]), target);
    expect([...target]).toEqual([0x3c00, 0, 0xc000]);
  });
});
