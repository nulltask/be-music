import { describe, expect, it } from 'vite-plus/test';
import { layoutLR2ResultGraph, paceLR2ScoreGraph, type LR2ResultGraphInput } from './result-graph.ts';

/** A 10 x 100 field from (20, 200) up, painted with a 2 x 2 cell. */
const FIELD: Omit<LR2ResultGraphInput, 'points'> = {
  cell: { x: 20, y: 200, w: 2, h: 2 },
  fieldWidth: 10,
  fieldHeight: 100,
  reveal: 1,
};

const BELOW = { from: 0, below: 0.8 };
const ABOVE = { from: 0.8, below: Number.POSITIVE_INFINITY };

describe('layoutLR2ResultGraph', () => {
  it('paints a level graph as one run across the field, its height above the bottom-left corner', () => {
    expect(layoutLR2ResultGraph({ ...FIELD, points: [{ x: 0, y: 0.2 }] })).toEqual([
      { x: 20, y: 180, width: 10, height: 2 },
    ]);
  });

  it('holds a height until the next point and joins the two with a run up at its step', () => {
    const points = [
      { x: 0, y: 0.2 },
      { x: 0.4, y: 0.5 },
    ];
    expect(layoutLR2ResultGraph({ ...FIELD, points })).toEqual([
      { x: 20, y: 180, width: 4, height: 2 },
      { x: 24, y: 150, width: 2, height: 32 },
      { x: 26, y: 150, width: 4, height: 2 },
    ]);
  });

  it('shows as much of the field as is revealed', () => {
    const points = [{ x: 0, y: 0 }];
    expect(layoutLR2ResultGraph({ ...FIELD, points, reveal: 0.4 })).toEqual([{ x: 20, y: 200, width: 4, height: 2 }]);
    expect(layoutLR2ResultGraph({ ...FIELD, points, reveal: 0 })).toEqual([]);
  });

  it('splits a gauge between the line below the border and the one from it on, a crossing run between both', () => {
    const points = [
      { x: 0, y: 0.7 },
      { x: 0.4, y: 0.9 },
    ];
    expect(layoutLR2ResultGraph({ ...FIELD, points, band: BELOW })).toEqual([
      { x: 20, y: 130, width: 4, height: 2 },
      { x: 24, y: 120, width: 2, height: expect.closeTo(12) },
    ]);
    expect(layoutLR2ResultGraph({ ...FIELD, points, band: ABOVE })).toEqual([
      { x: 24, y: 110, width: 2, height: expect.closeTo(12) },
      { x: 26, y: 110, width: 4, height: 2 },
    ]);
    // A gauge on the border is above it.
    const level = [{ x: 0, y: 0.8 }];
    expect(layoutLR2ResultGraph({ ...FIELD, points: level, band: BELOW })).toEqual([]);
    expect(layoutLR2ResultGraph({ ...FIELD, points: level, band: ABOVE })).toHaveLength(1);
  });

  it('paints nothing without points or a field', () => {
    expect(layoutLR2ResultGraph({ ...FIELD, points: [] })).toEqual([]);
    expect(layoutLR2ResultGraph({ ...FIELD, points: [{ x: 0, y: 1 }], fieldWidth: 0 })).toEqual([]);
  });

  it('steps by a pixel for a cell without a width', () => {
    const points = [{ x: 0, y: 0.5 }];
    expect(layoutLR2ResultGraph({ ...FIELD, points, cell: { ...FIELD.cell, w: 0, h: 0 } })).toEqual([
      { x: 20, y: 150, width: 10, height: 1 },
    ]);
  });
});

describe('paceLR2ScoreGraph', () => {
  const history = [{ progress: 0 }, { progress: 0.25 }, { progress: 1 }];

  it('rises by the share of the notes judged, to the score at the end', () => {
    expect(paceLR2ScoreGraph(history, 100, 200)).toEqual([
      { x: 0, y: 0 },
      { x: 0.25, y: 0.25 },
      { x: 1, y: 0.5 },
    ]);
  });

  it('lies on the ground for no score, and is empty for a play without a graph', () => {
    expect(paceLR2ScoreGraph(history, 0, 200).map((point) => point.y)).toEqual([0, 0, 0]);
    expect(paceLR2ScoreGraph([], 100, 200)).toEqual([]);
    expect(paceLR2ScoreGraph(history, 100, 0)).toEqual([]);
  });
});
