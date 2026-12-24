import { describe, expect, it } from 'vite-plus/test';
import type { BeMusicRect } from '@be-music/player-skin-sdk';
import { RESULT_CELLS, resolveResultLayout } from './result-layout.ts';
import { resultLampLight, secondPlayerRows } from './result-track.ts';

const inside = (inner: BeMusicRect, outer: BeMusicRect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w + 1e-6 &&
  inner.y + inner.h <= outer.y + outer.h + 1e-6;
const apart = (a: BeMusicRect, b: BeMusicRect): boolean =>
  a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

describe.each([
  ['landscape', 854, 480],
  ['portrait', 480, 854],
])('resolveResultLayout on a %s stage', (_name, width, height) => {
  const layout = resolveResultLayout(width, height);
  const panels = [layout.rank, layout.score, layout.judges, layout.graphs, layout.track];

  it('keeps the panels on the stage and apart', () => {
    for (const [index, panel] of panels.entries()) {
      expect(inside(panel, { x: layout.margin, y: layout.headerH, w: width - layout.margin * 2, h: height })).toBe(
        true,
      );
      for (const other of panels.slice(index + 1)) expect(apart(panel, other)).toBe(true);
    }
  });

  it('keeps what stands in a panel inside it', () => {
    expect(layout.cells).toHaveLength(RESULT_CELLS);
    for (const cell of layout.cells) expect(inside(cell, layout.score)).toBe(true);
    for (const graph of [layout.gaugeGraph, layout.scoreGraph]) expect(inside(graph, layout.graphs)).toBe(true);
    expect(apart(layout.gaugeGraph, layout.scoreGraph)).toBe(true);
    expect(inside(layout.lamp, layout.track)).toBe(true);
  });

  it('gives each of the five judgements a line and its bar room', () => {
    const last = layout.rowsTop + layout.rowPitch * 4;
    expect(last).toBeLessThan(layout.judges.y + layout.judges.h);
    expect(layout.rowPitch).toBeGreaterThan(14);
    expect(layout.barW).toBeGreaterThan(80);
  });
});

describe('resultLampLight', () => {
  it('tells every lamp from the others', () => {
    expect(new Set((['PERFECT', 'FULL COMBO', 'CLEAR', 'FAILED'] as const).map(resultLampLight)).size).toBe(4);
  });
});

describe('secondPlayerRows', () => {
  it('lists the 2P player’s EX score and gauge in a two-player play', () => {
    const secondPlayer = { score: { exScore: 90, total: 66 }, gauge: 81.6 };
    expect(secondPlayerRows({ secondPlayer } as Parameters<typeof secondPlayerRows>[0])).toEqual([
      { label: '2P EX', value: '90/132' },
      { label: '2P GAUGE', value: '82%' },
    ]);
    expect(secondPlayerRows({ secondPlayer: undefined })).toEqual([]);
  });
});
