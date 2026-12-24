import { describe, expect, it } from 'vite-plus/test';
import { resolveGraphLine, thinPolyline } from './graph-line.ts';

describe('resolveGraphLine', () => {
  const rect = { x: 10, y: 20, w: 100, h: 50 };
  const rise = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ];

  it('runs from the foot of the box to its top', () => {
    expect(resolveGraphLine(rect, rise, 1)).toEqual([10, 70, 110, 20]);
  });

  it('stops at `progress` of the width, on the line between two samples', () => {
    expect(resolveGraphLine(rect, rise, 0.5)).toEqual([10, 70, 60, 45]);
  });

  it('keeps samples out of range in the box', () => {
    const wild = [
      { x: -1, y: Number.NaN },
      { x: 2, y: 3 },
    ];
    expect(resolveGraphLine(rect, wild, 1)).toEqual([10, 70, 110, 20]);
  });

  it('is a stub for one sample and empty for none', () => {
    expect(resolveGraphLine(rect, [{ x: 0, y: 1 }], 1)).toEqual([10, 20, 10.5, 20]);
    expect(resolveGraphLine(rect, [], 1)).toEqual([]);
    expect(resolveGraphLine(rect, rise, 0)).toEqual([]);
  });
});

describe('thinPolyline', () => {
  it('drops the points closer than the gap to the last point kept', () => {
    expect(thinPolyline([0, 0, 0.4, 0, 0.8, 0, 1.2, 0, 5, 5, 5, 5, 9, 9], 1)).toEqual([0, 0, 1.2, 0, 5, 5, 9, 9]);
  });

  it('keeps a steep step a fraction of a pixel wide', () => {
    expect(thinPolyline([0, 10, 0.5, 13.5, 3, 13.5], 1)).toEqual([0, 10, 0.5, 13.5, 3, 13.5]);
  });

  it('ends on the last point, replacing a kept point too close to it', () => {
    expect(thinPolyline([0, 0, 5, 0, 9.6, 0, 10, 0], 1)).toEqual([0, 0, 5, 0, 10, 0]);
  });

  it('keeps the first point when the last is close to it', () => {
    expect(thinPolyline([0, 0, 0.2, 0, 0.3, 0], 1)).toEqual([0, 0, 0.3, 0]);
  });
});
