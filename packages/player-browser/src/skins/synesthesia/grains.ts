import type { PointLayer } from '../pixi-kit/index.ts';

/**
 * How Synesthesia's marks of light break into fine grains, and the two marks its per-frame loops draw with: a square
 * point ({@link markPoint}) and a segment ({@link markTrail}), written straight into a point layer.
 *
 * A frame draws thousands of marks. The mark functions and what they call stay small, so an engine can inline them into
 * the loops: V8 makes an object of every fractional number it passes to a function it did not inline.
 */

/** Most grains one square point breaks into. */
const MAX_GRAINS = 5;

/**
 * Where the grains of a point sit, as fractions of the point's size: a golden-angle spiral, so a cluster of any count
 * fills the point's square evenly without lining up into a pattern.
 */
export const GRAIN_OFFSETS: Float32Array = (() => {
  const offsets = new Float32Array(MAX_GRAINS * 2);
  for (let index = 0; index < MAX_GRAINS; index += 1) {
    const radius = index === 0 ? 0 : 0.42 * Math.sqrt(index / (MAX_GRAINS - 1));
    const angle = index * 2.39996;
    offsets[index * 2] = Math.cos(angle) * radius;
    offsets[index * 2 + 1] = Math.sin(angle) * radius;
  }
  return offsets;
})();

/** How a mark breaks into grains: their count, size and alpha. */
export interface Grains {
  count: number;
  size: number;
  alpha: number;
}

/** How a segment breaks into grains: {@link Grains} laid in `lanes` parallel lanes. */
export interface TrailGrains extends Grains {
  lanes: number;
}

/** Share of a mark's light its grains give off together. */
const GRAIN_LIGHT = 0.8;

/** The faintest mark drawn: what rounds to no eighth of full opacity is left out. */
export const MIN_MARK_ALPHA = 1 / 16;

/** A grain's size (px) for a wished-for one: about a pixel across. */
function grainSize(wished: number): number {
  return wished < 0.6 ? 0.6 : wished > 1.1 ? 1.1 : wished;
}

/** Grains a point `size` px across breaks into, each `grain` px. */
function pointGrainCount(size: number, grain: number): number {
  const across = size / grain;
  const count = Math.round(across * across * 0.45);
  return count < 1 ? 1 : count > MAX_GRAINS ? MAX_GRAINS : count;
}

/**
 * How a square point of `size` px and `alpha` breaks into fine grains: each grain is about half the point's size
 * (0.6–1.1 px), there are as many as it takes to cover a share of the point (1–5), and their alpha is set so the
 * cluster gives off about the light the point did. Pure.
 */
export function grainsFor(size: number, alpha: number): Grains {
  const grain = grainSize(size * 0.5);
  const count = pointGrainCount(size, grain);
  return { count, size: grain, alpha: Math.min(1, (alpha * size * size * GRAIN_LIGHT) / (count * grain * grain)) };
}

/** One square point `size` px wide, centred on `(cx, cy)`, as a cluster of grains on `layer`. */
export function markPoint(layer: PointLayer, cx: number, cy: number, size: number, color: number, alpha: number): void {
  if (alpha < MIN_MARK_ALPHA) return;
  const grain = grainSize(size * 0.5);
  const count = pointGrainCount(size, grain);
  const light = (alpha < 1 ? alpha : 1) * size * size * GRAIN_LIGHT;
  layer.cluster(cx, cy, GRAIN_OFFSETS, count, size, grain, color, light / (count * grain * grain));
}

/** Most grains one segment breaks into. */
const MAX_TRAIL_GRAINS = 32;

/** Most parallel lanes a wide segment's grains spread over. */
const MAX_TRAIL_LANES = 3;

/** Grains along a segment `length` px long: one about every 1.6 px. */
function trailGrainCount(length: number): number {
  const count = Math.round(length / 1.6) + 1;
  return count > MAX_TRAIL_GRAINS ? MAX_TRAIL_GRAINS : count;
}

/** Parallel lanes across a segment `width` px thick. */
function trailLaneCount(width: number): number {
  const lanes = Math.round(width / 1.5);
  return lanes < 1 ? 1 : lanes > MAX_TRAIL_LANES ? MAX_TRAIL_LANES : lanes;
}

/**
 * How a segment `length` px long and `width` px thick breaks into a trail of fine grains: grains about a pixel across,
 * spaced about 1.6 px apart (up to MAX_TRAIL_GRAINS per lane), laid in 1–3 parallel lanes across the stroke's width,
 * with their alpha set so the trail gives off about the light the stroke did. Pure.
 */
export function trailGrainsFor(length: number, width: number, alpha: number): TrailGrains {
  const size = grainSize(width * 0.6);
  const count = trailGrainCount(length);
  const lanes = trailLaneCount(width);
  const area = Math.max(size * size, length * width);
  return { count, lanes, size, alpha: Math.min(1, (alpha * area * GRAIN_LIGHT) / (count * lanes * size * size)) };
}

/**
 * The segment from `(x0, y0)` to `(x1, y1)`, `width` px thick, as a trail of grains on `layer`. A wide one lays its
 * grains in parallel lanes across the width, so a fatter stroke reads wider, not brighter.
 */
export function markTrail(
  layer: PointLayer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  color: number,
  alpha: number,
): void {
  if (alpha < MIN_MARK_ALPHA) return;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = Math.sqrt(dx * dx + dy * dy);
  const size = grainSize(width * 0.6);
  const count = trailGrainCount(length);
  const lanes = trailLaneCount(width);
  const area = Math.max(size * size, length * width);
  const light = ((alpha < 1 ? alpha : 1) * area * GRAIN_LIGHT) / (count * lanes * size * size);
  // The step from one lane to the next, along the segment's normal.
  const step = length > 0 ? width / lanes / length : 0;
  for (let lane = 0; lane < lanes; lane += 1) {
    const across = (lane - (lanes - 1) / 2) * step;
    layer.trail(x0 - dy * across, y0 + dx * across, dx, dy, count, size, color, light);
  }
}
