import { describe, expect, it } from 'vite-plus/test';
import type { PointLayer } from '../pixi-kit/index.ts';
import { GRAIN_OFFSETS, grainsFor, markPoint, markTrail, MIN_MARK_ALPHA, trailGrainsFor } from './grains.ts';

/** A point layer that keeps what it is asked to draw. */
function layerRecorder(): { layer: PointLayer; clusters: unknown[][]; trails: number[][] } {
  const clusters: unknown[][] = [];
  const trails: number[][] = [];
  const layer = {
    cluster: (...args: unknown[]) => clusters.push(args),
    trail: (...args: number[]) => trails.push(args),
  } as unknown as PointLayer;
  return { layer, clusters, trails };
}

describe('grainsFor', () => {
  it('keeps a small point as one finer grain carrying the same light', () => {
    const grains = grainsFor(1, 0.4);
    expect(grains.count).toBe(1);
    expect(grains.size).toBeLessThan(1);
    expect(grains.count * grains.size ** 2 * grains.alpha).toBeCloseTo(0.8 * 1 * 0.4, 6);
  });

  it('breaks a larger point into several grains no bigger than about a pixel', () => {
    const grains = grainsFor(4, 0.2);
    expect(grains.count).toBeGreaterThan(1);
    expect(grains.count).toBeLessThanOrEqual(5);
    expect(grains.size).toBeLessThanOrEqual(1.1);
    expect(grains.size).toBeGreaterThanOrEqual(0.6);
  });

  it('never asks for more than full opacity', () => {
    expect(grainsFor(3, 1).alpha).toBeLessThanOrEqual(1);
    expect(grainsFor(0.5, 1).alpha).toBeLessThanOrEqual(1);
  });
});

describe('trailGrainsFor', () => {
  it('spaces grains about a pixel and a half apart along the segment', () => {
    expect(trailGrainsFor(16, 1, 0.5).count).toBe(11);
    expect(trailGrainsFor(0, 1, 0.5).count).toBe(1);
  });

  it('caps very long trails and keeps grains about a pixel across', () => {
    const grains = trailGrainsFor(400, 3, 0.5);
    expect(grains.count).toBe(32);
    expect(grains.size).toBeLessThanOrEqual(1.1);
    expect(grains.alpha).toBeLessThanOrEqual(1);
  });

  it('carries about the light the stroke did', () => {
    const grains = trailGrainsFor(10, 1, 0.3);
    expect(grains.lanes).toBe(1);
    expect(grains.count * grains.size ** 2 * grains.alpha).toBeCloseTo(0.8 * 10 * 1 * 0.3, 6);
  });

  it('spreads a wide stroke over parallel lanes without adding light', () => {
    const thin = trailGrainsFor(10, 1.4, 0.2);
    const wide = trailGrainsFor(10, 4.5, 0.2);
    expect(wide.lanes).toBe(3);
    expect(wide.lanes).toBeGreaterThan(thin.lanes);
    expect(wide.count * wide.lanes * wide.size ** 2 * wide.alpha).toBeCloseTo(0.8 * 10 * 4.5 * 0.2, 6);
  });
});

describe('markPoint', () => {
  it('draws the grains grainsFor breaks the point into', () => {
    for (const [size, alpha] of [
      [0.7, 0.2],
      [1.9, 0.4],
      [4, 0.1],
    ] as const) {
      const { layer, clusters } = layerRecorder();
      markPoint(layer, 10, 20, size, 0x112233, alpha);
      const grains = grainsFor(size, alpha);
      expect(clusters).toEqual([[10, 20, GRAIN_OFFSETS, grains.count, size, grains.size, 0x112233, expect.anything()]]);
      expect(clusters[0]![7]).toBeCloseTo(grains.alpha, 12);
    }
  });

  it('leaves out what is too faint to see and gives no more than full light', () => {
    const { layer, clusters } = layerRecorder();
    markPoint(layer, 0, 0, 2, 0xffffff, MIN_MARK_ALPHA * 0.99);
    expect(clusters).toEqual([]);
    markPoint(layer, 0, 0, 2, 0xffffff, 1);
    markPoint(layer, 0, 0, 2, 0xffffff, 3);
    expect(clusters[1]).toEqual(clusters[0]);
  });
});

describe('markTrail', () => {
  it('lays the grains trailGrainsFor counts from one end to the other', () => {
    const { layer, trails } = layerRecorder();
    markTrail(layer, 5, 6, 13, 12, 1, 0x445566, 0.3);
    const grains = trailGrainsFor(10, 1, 0.3);
    expect(trails).toEqual([[5, 6, 8, 6, grains.count, grains.size, 0x445566, expect.anything()]]);
    expect(trails[0]![7]).toBeCloseTo(grains.alpha, 12);
  });

  it('spreads a wide segment over lanes a stroke-width across, centred on it', () => {
    const { layer, trails } = layerRecorder();
    markTrail(layer, 0, 0, 10, 0, 4.5, 0xffffff, 0.2);
    expect(trails.map(([x, y]) => [Math.abs(x!), y])).toEqual([
      [0, -1.5],
      [0, 0],
      [0, 1.5],
    ]);
  });

  it('draws a segment of no length as one grain and leaves out a faint one', () => {
    const { layer, trails } = layerRecorder();
    markTrail(layer, 3, 4, 3, 4, 1, 0xffffff, 0.5);
    expect(trails).toHaveLength(1);
    expect(trails[0]!.slice(0, 5)).toEqual([3, 4, 0, 0, 1]);
    markTrail(layer, 0, 0, 10, 0, 1, 0xffffff, MIN_MARK_ALPHA * 0.99);
    expect(trails).toHaveLength(1);
  });
});
