import { Container, GlProgram, Graphics, Texture } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { packParticleColor, pointLayerFor } from '../pixi-kit/index.ts';
import { burstField, BurstFields, type BurstPose, drawSkirt, drawSparks } from './burst.ts';
import { burstParticlePosition, burstParticles, hsvToHex, projectPoint, rotateY } from './space.ts';
import { synGlowTexture } from './style.ts';

// Compiling the GLSL program probes a WebGL context for its precision, which Node has none of.
vi.spyOn(GlProgram, 'from').mockReturnValue({} as GlProgram);
// Node has no canvas to paint the glow on; any texture that is not the points' white one stands in for it.
vi.mock('./style.ts', async (original) => ({
  ...(await original<typeof import('./style.ts')>()),
  synGlowTexture: () => Texture.EMPTY,
}));

let graphics: Graphics;
beforeEach(() => {
  graphics = new Container().addChild(new Graphics());
});

function pointsOn(texture?: Texture): ReadonlyArray<readonly number[]> {
  const layer = pointLayerFor(graphics, texture);
  return Array.from({ length: layer.count }, (_, index) => layer.pointAt(index));
}

const POSE: BurstPose = { cx: 200, cy: 500, unit: 40, t: 0.3, spin: 0.4, radius: 180, gravity: 128, crowd: 1 };

/** Channels of a packed colour (`0xAABBGGRR`), without its alpha. */
function channels(packed: number): number[] {
  return [packed & 0xff, (packed >> 8) & 0xff, (packed >> 16) & 0xff];
}

describe('burstField', () => {
  it('turns saturation into the colour the hue has at it', () => {
    // One particle at a time as a skirt grain, whose colour is its hue at 0.55 + 1.5 × life, up to 0.9.
    for (let round = 0; round < 60; round += 1) {
      const hue = (round * 0.037 - 0.4) % 1;
      const [particle] = burstParticles(round, 1);
      const t = (round % 10) * 0.04;
      drawSkirt(graphics, burstField(round, hue, 1), 1, { ...POSE, t });
      const [grain] = pointsOn();
      const saturation = Math.min(0.9, 0.55 + (t / particle!.life) * 1.5);
      const expected = channels(packParticleColor(hsvToHex(hue + particle!.hueShift, saturation, 1), 1));
      for (const [channel, value] of channels(grain![3]!).entries()) {
        expect(Math.abs(value - expected[channel]!)).toBeLessThanOrEqual(1);
      }
      graphics = new Container().addChild(new Graphics());
    }
  });
});

describe('BurstFields', () => {
  it('makes the field of a hit once and hands the oldest one’s storage on', () => {
    const fields = new BurstFields();
    const first = fields.get(1, 0.2, 8);
    expect(fields.get(1, 0.2, 8)).toBe(first);
    expect(fields.get(1, 0.2, 4)).toBe(first);
    expect(fields.get(1, 0.3, 8)).not.toBe(first);
    const { data } = first;
    // Two are in use; thirty more fill the store.
    for (let seed = 2; seed <= 31; seed += 1) fields.get(seed, 0.2, 8);
    const latest = fields.get(99, 0.5, 8);
    expect(latest.data).toBe(data);
    expect(Array.from(latest.data)).toEqual(Array.from(burstField(99, 0.5, 8).data));
    expect(fields.get(99, 0.5, 8)).toBe(latest);
  });
});

describe('drawSparks', () => {
  /** The sparks of `seed` still alive in {@link POSE}, where `burstParticlePosition` and `projectPoint` put them. */
  function expectedSparks(seed: number, count: number): Array<{ x: number; y: number; size: number }> {
    return burstParticles(seed, count).flatMap((particle) => {
      const life = POSE.t / particle.life;
      if (life >= 1) return [];
      const at = burstParticlePosition(particle, life, POSE.radius, POSE.gravity);
      const rise = POSE.unit * 2.8 * particle.speed * (1 - (1 - life) ** 2);
      const point = projectPoint(
        rotateY({ x: at.x * 0.55, y: at.y * 1.1 - rise, z: at.z * 0.8 }, POSE.spin),
        POSE.cx,
        POSE.cy,
        260,
      );
      return [{ x: point.x, y: point.y, size: particle.size }];
    });
  }

  it('puts a glint on the coarsest sparks and a grain on the rest', () => {
    const count = 120;
    drawSparks(graphics, burstField(7, 0.1, count), count, POSE);
    const sparks = expectedSparks(7, count);
    const glints = pointsOn(synGlowTexture());
    const coarse = sparks.filter(({ size }) => size >= 0.94);
    expect(coarse.length).toBeGreaterThan(0);
    expect(glints).toHaveLength(coarse.length);
    for (const [index, { x, y }] of coarse.entries()) {
      expect(glints[index]![0]).toBeCloseTo(x, 3);
      expect(glints[index]![1]).toBeCloseTo(y, 3);
    }
    const grains = pointsOn();
    for (const { x, y } of sparks.filter(({ size }) => size < 0.85)) {
      expect(grains.some(([gx, gy]) => Math.abs(gx! - x) < 1 && Math.abs(gy! - y) < 1)).toBe(true);
    }
  });

  it('draws only as many as asked for, and none once they have burnt out', () => {
    const field = burstField(7, 0.1, 50);
    drawSparks(graphics, field, 0, POSE);
    expect(pointsOn()).toEqual([]);
    drawSparks(graphics, field, 50, { ...POSE, t: 1 });
    expect(pointsOn()).toEqual([]);
  });
});

describe('drawSkirt', () => {
  it('keeps its powder no lower than four tenths of a lane under the line', () => {
    drawSkirt(graphics, burstField(3, 0.6, 200), 200, { ...POSE, t: 0.5, gravity: 900, spin: 0 });
    const drawn = pointsOn();
    expect(drawn.length).toBeGreaterThan(50);
    // A grain in front of the line is drawn larger, so it may lie lower by its perspective.
    const lowest = Math.max(...drawn.map(([, y]) => y!));
    expect(lowest - POSE.cy).toBeLessThan(0.4 * POSE.unit * (260 / (260 - POSE.radius)) + 2);
    expect(lowest).toBeGreaterThan(POSE.cy);
  });
});
