import { Container, GlProgram, Graphics, Texture } from 'pixi.js';
import { AUDIO_BAND_COUNT } from '@be-music/player-skin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { pointLayerFor } from '../pixi-kit/index.ts';
import { createFlock } from './boids.ts';
import {
  drawLightCloud,
  drawLightFloor,
  drawLightRiver,
  drawSchool,
  type FieldClip,
  fieldClip,
  fieldView,
  insideField,
  lightCloud,
  lightRiver,
  projectField,
} from './light-field.ts';
import {
  cameraBasis,
  type CameraPose,
  type CloudPoint,
  projectPoint,
  projectViewInto,
  REST_CAMERA,
  rotateY,
  scratchProjected,
  viewPoint,
} from './space.ts';
import { SPECTRUM_HISTORY_HZ, SPECTRUM_RIDGE_HEIGHT, SpectrumHistory } from './spectrum-floor.ts';
import { synGlowTexture } from './style.ts';

// Compiling the GLSL program probes a WebGL context for its precision, which Node has none of.
vi.spyOn(GlProgram, 'from').mockReturnValue({} as GlProgram);
// Node has no canvas to paint the glow on; any texture that is not the points' white one stands in for it.
vi.mock('./style.ts', async (original) => ({
  ...(await original<typeof import('./style.ts')>()),
  synGlowTexture: () => Texture.EMPTY,
}));

const UNBOUNDED: FieldClip = fieldClip({ left: -1e6, top: -1e6, right: 1e6, bottom: 1e6 });
const CAMERAS: readonly CameraPose[] = [
  REST_CAMERA,
  { x: 12, y: -30, z: 40, yaw: 0.3, pitch: -0.2 },
  { x: -55, y: 9, z: -18, yaw: -0.7, pitch: 0.25 },
];

let graphics: Graphics;
beforeEach(() => {
  graphics = new Container().addChild(new Graphics());
});

/** Every point written this frame: `[x, y, half size, packed colour]`. */
function pointsOn(texture?: Texture): ReadonlyArray<readonly number[]> {
  const layer = pointLayerFor(graphics, texture);
  return Array.from({ length: layer.count }, (_, index) => layer.pointAt(index));
}

describe('projectField', () => {
  it('projects as projectViewInto does and turns down what is behind the camera', () => {
    for (const camera of CAMERAS) {
      for (const orbit of [0, 220]) {
        const view = fieldView(camera, 400, 240, 200, orbit);
        for (const [x, y, z] of [
          [0, 0, 0],
          [120, 80, 500],
          [-300, 150, 900],
          [10, 10, -900],
        ] as const) {
          const expected = projectViewInto(scratchProjected(), x, y, z, cameraBasis(camera), 400, 240, 200, orbit);
          const actual = scratchProjected();
          expect(projectField(actual, view, x, y, z)).toBe(expected.visible);
          if (!expected.visible) continue;
          expect(actual.x).toBeCloseTo(expected.x, 9);
          expect(actual.y).toBeCloseTo(expected.y, 9);
          expect(actual.scale).toBeCloseTo(expected.scale, 9);
        }
      }
    }
  });
});

describe('insideField', () => {
  it('keeps the bounds, edges included', () => {
    const clip = fieldClip({ left: 0, top: 0, right: 100, bottom: 50 });
    expect(insideField(clip, 0, 0)).toBe(true);
    expect(insideField(clip, 100, 50)).toBe(true);
    expect(insideField(clip, 100.1, 25)).toBe(false);
    expect(insideField(clip, 50, -0.1)).toBe(false);
  });

  it('leaves out the hole and the margin around it', () => {
    const clip = fieldClip({ left: 0, top: 0, right: 100, bottom: 50 }, { x: 40, y: 20, w: 10, h: 10 }, 2);
    expect(insideField(clip, 45, 25)).toBe(false);
    expect(insideField(clip, 39, 25)).toBe(false);
    expect(insideField(clip, 38, 25)).toBe(true);
    expect(insideField(clip, 45, 32)).toBe(true);
  });
});

describe('drawLightCloud', () => {
  const style = { alpha: 0.9, size: 0.5, seconds: 0, shimmer: 0, referenceScale: 1 };

  it('puts a point where scaling, turning, moving and projecting it by hand does', () => {
    const points: CloudPoint[] = [
      { x: 10, y: -20, z: 5, weight: 1 },
      { x: -40, y: 12, z: 60, weight: 1 },
      { x: 3, y: 70, z: -30, weight: 1 },
    ];
    const cloud = lightCloud(points, () => 0xffffff);
    for (const camera of CAMERAS) {
      const transform = { scale: 1.7, x: 80, y: -15, z: 420, yaw: 0.9 };
      drawLightCloud(graphics, cloud, transform, style, fieldView(camera, 400, 300, 600, 100), UNBOUNDED);
      const drawn = pointsOn();
      expect(drawn).toHaveLength(points.length);
      for (const [index, point] of points.entries()) {
        const turned = rotateY({ x: point.x * 1.7, y: point.y * 1.7, z: point.z * 1.7 }, transform.yaw);
        const placed = { x: turned.x + 80, y: turned.y - 15, z: turned.z + 420 };
        const expected = projectPoint(viewPoint(placed, camera, 100), 400, 300, 600);
        // The layer keeps 32-bit floats.
        expect(drawn[index]![0]).toBeCloseTo(expected.x, 3);
        expect(drawn[index]![1]).toBeCloseTo(expected.y, 3);
      }
      graphics = new Container().addChild(new Graphics());
    }
  });

  it('leaves out the points behind the camera and outside the clip', () => {
    const cloud = lightCloud(
      [
        { x: 0, y: 0, z: -900, weight: 1 },
        { x: 500, y: 0, z: 0, weight: 1 },
        { x: 0, y: 0, z: 0, weight: 1 },
      ],
      () => 0xffffff,
    );
    const clip = fieldClip({ left: 300, top: 200, right: 500, bottom: 400 });
    const transform = { scale: 1, x: 0, y: 0, z: 0, yaw: 0 };
    drawLightCloud(graphics, cloud, transform, style, fieldView(REST_CAMERA, 400, 300, 600), clip);
    expect(pointsOn().map(([x, y]) => [x, y])).toEqual([[400, 300]]);
  });
});

describe('drawLightFloor', () => {
  const floor = { spacing: 100, far: 1000, halfWidth: 500, height: 80, nearSize: 1 };

  /** How far the highest point of the row at `z = 100` stands over the rest height, left and right of the middle. */
  function risesAfter(levels: readonly number[]): { left: number; right: number } {
    const spectrum = new SpectrumHistory(AUDIO_BAND_COUNT);
    spectrum.push(levels, 1);
    const light = { distance: 0, seconds: 0, spectrum, gain: 1, width: 800 };
    const clip = fieldClip({ left: 0, top: -1e6, right: 800, bottom: 1e6 });
    // A single row, at depth 100.
    drawLightFloor(graphics, { ...floor, far: 150, halfWidth: 700 }, light, fieldView(REST_CAMERA, 400, 0, 200), clip);
    const scale = 200 / 300;
    const heights = pointsOn().map(([x, y]) => ({ x: x!, rise: floor.height - y! / scale }));
    const highest = (side: typeof heights) => Math.max(...side.map(({ rise }) => rise));
    graphics = new Container().addChild(new Graphics());
    return { left: highest(heights.filter(({ x }) => x < 60)), right: highest(heights.filter(({ x }) => x > 740)) };
  }

  it('raises the bass on the left and the highs on the right', () => {
    const quiet = risesAfter(Array.from({ length: AUDIO_BAND_COUNT }, () => 0));
    const bass = risesAfter(Array.from({ length: AUDIO_BAND_COUNT }, (_, band) => (band === 0 ? 1 : 0)));
    const highs = risesAfter(Array.from({ length: AUDIO_BAND_COUNT }, (_, band) => (band ? 1 : 0)));
    // The noise ground rises up to 10 units by itself, and a grain sits up to half its point's size off the middle.
    expect(quiet.left).toBeGreaterThan(-12);
    expect(quiet.left).toBeLessThan(12);
    expect(bass.left).toBeGreaterThan(SPECTRUM_RIDGE_HEIGHT * 0.7);
    expect(bass.right).toBeLessThan(12);
    expect(highs.right).toBeGreaterThan(SPECTRUM_RIDGE_HEIGHT * 0.9);
  });

  it('never draws over the hole', () => {
    const spectrum = new SpectrumHistory(AUDIO_BAND_COUNT);
    spectrum.push(
      Array.from({ length: AUDIO_BAND_COUNT }, () => 0.5),
      4 / SPECTRUM_HISTORY_HZ,
    );
    const hole = { x: 300, y: -50, w: 200, h: 150 };
    const clip = fieldClip({ left: 0, top: -1e6, right: 800, bottom: 1e6 }, hole, 4);
    const light = { distance: 30, seconds: 2, spectrum, gain: 1, width: 800 };
    drawLightFloor(graphics, floor, light, fieldView(REST_CAMERA, 400, 0, 200), clip);
    const drawn = pointsOn();
    expect(drawn.length).toBeGreaterThan(50);
    expect(drawn.filter(([x, y]) => x! > 300 && x! < 500 && y! > -50 && y! < 100)).toEqual([]);
  });
});

describe('drawLightRiver', () => {
  const options = { length: 1500, speed: 300, amplitude: 28, width: 16, seed: 2 };
  const river = lightRiver({ particles: 40, y: 60, z: 300, slope: 0.4, streak: 24, nearWidth: 1.2 }, 7, (heat) =>
    heat > 0.5 ? 0xffffff : 0x4080ff,
  );

  it('draws a streak per particle in view, in the particle’s own colour', () => {
    drawLightRiver(graphics, river, { options, seconds: 3 }, 1, fieldView(REST_CAMERA, 400, 240, 300), UNBOUNDED);
    const colors = new Set(pointsOn().map(([, , , packed]) => packed! & 0xffffff));
    expect(colors).toEqual(new Set([0xffffff, 0xff8040]));
  });

  it('draws nothing at no light', () => {
    drawLightRiver(graphics, river, { options, seconds: 3 }, 0, fieldView(REST_CAMERA, 400, 240, 300), UNBOUNDED);
    expect(pointsOn()).toEqual([]);
  });
});

describe('drawSchool', () => {
  const style = { alpha: 1, palette: 'blue', swell: 0, glowLevel: 0.5, seconds: 1 } as const;

  it('gives every fish in view a halo, and none when they are all out of it', () => {
    const flock = createFlock(5, 12, { minX: -200, maxX: 200, minY: -100, maxY: 100, minZ: 200, maxZ: 500 });
    const view = fieldView(REST_CAMERA, 400, 240, 600);
    drawSchool(graphics, flock, style, view, UNBOUNDED);
    expect(pointsOn(synGlowTexture())).toHaveLength(12);
    expect(pointsOn().length).toBeGreaterThan(12);
    graphics = new Container().addChild(new Graphics());
    drawSchool(graphics, flock, style, view, fieldClip({ left: -20, top: -20, right: -10, bottom: -10 }));
    expect(pointsOn(synGlowTexture())).toEqual([]);
    expect(pointsOn()).toEqual([]);
  });
});
