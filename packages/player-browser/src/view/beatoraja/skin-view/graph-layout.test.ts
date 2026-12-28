import { describe, expect, it } from 'vite-plus/test';
import {
  clipGraphRects,
  graphOpening,
  layoutBPMGraph,
  layoutGaugeGraphBackdrop,
  layoutGaugeGraphLine,
  visibleLineWidth,
  layoutGraphBar,
  layoutNoteGraphBackdrop,
  layoutNoteGraphStacks,
  noteGraphColors,
  recordNoteGraphCounts,
} from './graph-layout.ts';
import type { BeatorajaBPMGraph } from '../../../chart/beatoraja/bpm-graph.ts';

describe('layoutGraphBar', () => {
  const cell = { x: 10, y: 20, w: 100, h: 40 };
  const destination = { x: 200, y: 300, width: 80, height: 60, mirrorX: false, mirrorY: false };

  it('grows up from the bottom, or from the left', () => {
    expect(layoutGraphBar(cell, destination, 'vertical', 0.25)).toEqual({
      crop: { x: 10, y: 50, w: 100, h: 10 },
      rect: { x: 200, y: 345, width: 80, height: 15 },
    });
    expect(layoutGraphBar(cell, destination, 'horizontal', 0.25)).toEqual({
      crop: { x: 10, y: 20, w: 25, h: 40 },
      rect: { x: 200, y: 300, width: 20, height: 60 },
    });
  });

  it('grows from the opposite edge in a mirrored destination', () => {
    const mirrored = { ...destination, mirrorX: true, mirrorY: true };
    expect(layoutGraphBar(cell, mirrored, 'horizontal', 0.25)).toEqual({
      crop: { x: 10, y: 20, w: 25, h: 40 },
      rect: { x: 260, y: 300, width: 20, height: 60 },
    });
    expect(layoutGraphBar(cell, mirrored, 'vertical', 0.25)).toEqual({
      crop: { x: 10, y: 50, w: 100, h: 10 },
      rect: { x: 200, y: 300, width: 80, height: 15 },
    });
  });
});

describe('noteGraphColors', () => {
  it('has a colour per note kind and per judgment, and the 9 KEY colours for the judgments of a 9 KEY chart', () => {
    expect(noteGraphColors(0, false)).toHaveLength(7);
    expect(noteGraphColors(1, false)[1]).toBe(0x0088ff);
    expect(noteGraphColors(2, false)).toHaveLength(10);
    expect(noteGraphColors(0, true)).toBe(noteGraphColors(0, false));
    expect(noteGraphColors(1, true)[1]).toBe(0xff5eb0);
    expect(noteGraphColors(3, false)).toEqual([]);
  });

  it('returns the same array each time, so a graph compares it by identity', () => {
    for (const type of [0, 1, 2, 9]) expect(noteGraphColors(type, false)).toBe(noteGraphColors(type, false));
    expect(noteGraphColors(1, true)).toBe(noteGraphColors(1, true));
    expect(noteGraphColors(9, false)).toEqual([]);
  });
});

describe('layoutNoteGraphBackdrop', () => {
  it('shades a band per ten notes from the bottom and draws a line per ten seconds', () => {
    const rects = layoutNoteGraphBackdrop(61, 20);
    expect(rects.slice(0, 2)).toEqual([
      { x: 0, y: 50, width: 305, height: 50, color: 0x000000, alpha: 0.8 },
      { x: 0, y: 0, width: 305, height: 50, color: 0x111100 },
    ]);
    const lines = rects.slice(2);
    expect(lines.map(({ x }) => x)).toEqual([0, 50, 100, 150, 200, 250, 300]);
    // The minutes' lines are brighter.
    expect(lines.map(({ color }) => color)).toEqual([
      0x3f3f3f, 0x1f1f1f, 0x1f1f1f, 0x1f1f1f, 0x1f1f1f, 0x1f1f1f, 0x3f3f3f,
    ]);
  });
});

describe('layoutNoteGraphStacks', () => {
  const COLORS = [0xaa0000, 0x00bb00, 0x0000cc];
  const gapped = { orderReverse: 0, noGap: 0, noGapX: 0 };

  it('stacks a chip per note from the bottom of its second, the first count lowest', () => {
    expect(
      layoutNoteGraphStacks(
        [
          [0, 0, 0],
          [1, 0, 2],
        ],
        { from: 0, to: 2 },
        10,
        COLORS,
        gapped,
      ),
    ).toEqual([
      { x: 5, y: 46, width: 4, height: 4, color: 0xaa0000 },
      { x: 5, y: 41, width: 4, height: 4, color: 0x0000cc },
      { x: 5, y: 36, width: 4, height: 4, color: 0x0000cc },
    ]);
  });

  it('joins the chips with noGap and the seconds with noGapX, and stacks from the last count with orderReverse', () => {
    const style = { orderReverse: 1, noGap: 1, noGapX: 1 };
    expect(layoutNoteGraphStacks([[1, 0, 2]], { from: 0, to: 1 }, 10, COLORS, style)).toEqual([
      { x: 0, y: 40, width: 5, height: 10, color: 0x0000cc },
      { x: 0, y: 35, width: 5, height: 5, color: 0xaa0000 },
    ]);
  });

  it("ends at the graph's height and at the last second", () => {
    const style = { ...gapped, noGap: 1 };
    expect(layoutNoteGraphStacks([[8, 8, 8]], { from: 0, to: 10 }, 10, COLORS, style)).toEqual([
      { x: 0, y: 10, width: 4, height: 40, color: 0xaa0000 },
      { x: 0, y: 0, width: 4, height: 10, color: 0x00bb00 },
    ]);
  });
});

describe('layoutBPMGraph', () => {
  const STYLE = {
    lineWidth: 2,
    mainBPMColor: 1,
    minBPMColor: 2,
    maxBPMColor: 3,
    otherBPMColor: 4,
    stopLineColor: 5,
    transitionLineColor: 6,
  };
  const data = (
    segments: BeatorajaBPMGraph['segments'],
    extra: Partial<BeatorajaBPMGraph> = {},
  ): BeatorajaBPMGraph => ({
    segments,
    mainBPM: 100,
    minBPM: 100,
    maxBPM: 100,
    totalMs: 10000,
    ...extra,
  });

  it('draws the main BPM halfway up, across the whole graph', () => {
    expect(layoutBPMGraph(data([{ timeMs: 0, bpm: 100 }]), STYLE, 100, 42)).toEqual([
      { x: 0, y: 20, width: 100, height: 2, color: 1 },
    ]);
  });

  it('puts eight times the main BPM at the top, an eighth and a STOP at the bottom, and joins them', () => {
    const rects = layoutBPMGraph(
      data(
        [
          { timeMs: 0, bpm: 100 },
          { timeMs: 2000, bpm: 1600 },
          { timeMs: 4000, bpm: 0 },
          { timeMs: 6000, bpm: 100 },
        ],
        { maxBPM: 1600 },
      ),
      STYLE,
      100,
      42,
    );
    expect(rects).toEqual([
      { x: 0, y: 20, width: 22, height: 2, color: 1 },
      { x: 20, y: 2, width: 2, height: 18, color: 6 },
      { x: 20, y: 0, width: 22, height: 2, color: 3 },
      { x: 40, y: 2, width: 2, height: 38, color: 6 },
      { x: 40, y: 40, width: 22, height: 2, color: 5 },
      { x: 60, y: 22, width: 2, height: 18, color: 6 },
      { x: 60, y: 20, width: 40, height: 2, color: 1 },
    ]);
  });

  it('gives the lowest, the highest and any other value their colours, on a log scale', () => {
    const rects = layoutBPMGraph(
      data(
        [
          { timeMs: 0, bpm: 50 },
          { timeMs: 2500, bpm: 800 },
          { timeMs: 5000, bpm: 200 },
        ],
        { minBPM: 50, maxBPM: 800 },
      ),
      STYLE,
      100,
      62,
    );
    expect(rects.filter((rect) => rect.color !== STYLE.transitionLineColor)).toEqual([
      { x: 0, y: 40, width: 27, height: 2, color: 2 },
      { x: 25, y: 0, width: 27, height: 2, color: 3 },
      { x: 50, y: 20, width: 50, height: 2, color: 4 },
    ]);
  });

  it('keeps values past eight times and below an eighth of the main BPM at the edges, a backward scroll as a STOP', () => {
    const rects = layoutBPMGraph(
      data([
        { timeMs: 0, bpm: 5000 },
        { timeMs: 5000, bpm: -100 },
      ]),
      STYLE,
      100,
      62,
    );
    expect(rects.filter((rect) => rect.color !== STYLE.transitionLineColor)).toEqual([
      { x: 0, y: 0, width: 52, height: 2, color: 4 },
      { x: 50, y: 60, width: 50, height: 2, color: 5 },
    ]);
  });

  it('joins no two lines that touch', () => {
    const near = data([
      { timeMs: 0, bpm: 100 },
      { timeMs: 5000, bpm: 101 },
    ]);
    expect(layoutBPMGraph(near, STYLE, 100, 62).some((rect) => rect.color === STYLE.transitionLineColor)).toBe(false);
  });

  it('ends where the graph does, whatever changes after it', () => {
    const segments = [
      { timeMs: 0, bpm: 100 },
      { timeMs: 12_000, bpm: 200 },
    ];
    expect(layoutBPMGraph(data(segments), STYLE, 100, 42)).toEqual([{ x: 0, y: 20, width: 100, height: 2, color: 1 }]);
  });

  it('draws nothing without a main BPM', () => {
    expect(layoutBPMGraph(data([{ timeMs: 0, bpm: 100 }], { mainBPM: 0 }), STYLE, 100, 42)).toEqual([]);
  });
});

describe('the gauge graph', () => {
  const COLORS = {
    line: { color: 1, alpha: 1 },
    borderLine: { color: 2, alpha: 1 },
    fill: { color: 3, alpha: 0.5 },
    borderFill: { color: 4, alpha: 0.5 },
  };

  it('parts the backdrop at the clear border', () => {
    expect(layoutGaugeGraphBackdrop(0.8, COLORS, 100, 50)).toEqual([
      { x: 0, y: 0, width: 100, height: 50, color: 3, alpha: 0.5 },
      { x: 0, y: 0, width: 100, height: 10, color: 4, alpha: 0.5 },
    ]);
    // A survival gauge has no border.
    expect(layoutGaugeGraphBackdrop(0, COLORS, 100, 50)).toEqual([
      { x: 0, y: 0, width: 100, height: 50, color: 3, alpha: 0.5 },
      { x: 0, y: 0, width: 100, height: 50, color: 4, alpha: 0.5 },
    ]);
  });

  it('draws the gauge in steps, in two colours parted at the border', () => {
    const graph = {
      border: 0.5,
      points: [
        { progress: 0, value: 0.2 },
        { progress: 0.5, value: 1 },
      ],
      sections: [],
    };
    expect(layoutGaugeGraphLine(graph, COLORS, 100, 102)).toEqual([
      { x: 0, y: 80, width: 50, height: 2, ...COLORS.line },
      { x: 50, y: 52, width: 2, height: 30, ...COLORS.line },
      { x: 50, y: 0, width: 2, height: 52, ...COLORS.borderLine },
      { x: 50, y: 0, width: 50, height: 2, ...COLORS.borderLine },
    ]);
  });

  it('draws the gauge as wide a line as the skin asks for', () => {
    const graph = { border: 0, points: [{ progress: 0, value: 1 }], sections: [] };
    expect(layoutGaugeGraphLine(graph, COLORS, 100, 52, 5)).toEqual([
      { x: 0, y: 0, width: 100, height: 5, ...COLORS.borderLine },
    ]);
  });

  it('widens a line that would be thinner than a pixel of the canvas', () => {
    expect(visibleLineWidth(1, 0.5)).toBe(2);
    expect(visibleLineWidth(2, 1)).toBe(2);
    expect(visibleLineWidth(0, 0.5)).toBe(0);
    expect(visibleLineWidth(1, 0)).toBe(1);
  });

  it("draws a line where a course's stages meet", () => {
    const graph = { border: 0, points: [{ progress: 0, value: 1 }], sections: [0.25] };
    expect(layoutGaugeGraphLine(graph, COLORS, 100, 52)[0]).toEqual({
      x: 25,
      y: 0,
      width: 1,
      height: 52,
      color: 0xffffff,
    });
  });
});

describe('a graph that opens', () => {
  it('opens over its delay, at once without one', () => {
    expect(graphOpening(0, 500)).toBe(0);
    expect(graphOpening(125, 500)).toBe(0.25);
    expect(graphOpening(900, 500)).toBe(1);
    expect(graphOpening(0, 0)).toBe(1);
    expect(graphOpening(-10, 500)).toBe(0);
  });

  it('keeps what is left of its edge', () => {
    const rect = { y: 0, height: 1, color: 0 };
    expect(
      clipGraphRects(
        [
          { ...rect, x: 0, width: 5 },
          { ...rect, x: 5, width: 10 },
          { ...rect, x: 8, width: 1 },
        ],
        8,
      ),
    ).toEqual([
      { ...rect, x: 0, width: 5 },
      { ...rect, x: 5, width: 3 },
    ]);
  });
});

describe('recordNoteGraphCounts', () => {
  const seconds = { from: 1, to: 3 };

  it('reports the first counts, then only a change in the seconds it covers', () => {
    const painted: number[] = [];
    const buckets = [
      [9, 9],
      [1, 0],
      [0, 2],
      [9, 9],
    ];
    expect(recordNoteGraphCounts(painted, buckets, seconds)).toBe(true);
    expect(recordNoteGraphCounts(painted, buckets, seconds)).toBe(false);
    // A bridge moves the counts of a judged note in place.
    buckets[2]![0] = 1;
    expect(recordNoteGraphCounts(painted, buckets, seconds)).toBe(true);
    expect(recordNoteGraphCounts(painted, buckets, seconds)).toBe(false);
    buckets[0]![0] = 1;
    buckets[3]![0] = 1;
    expect(recordNoteGraphCounts(painted, buckets, seconds)).toBe(false);
  });

  it('reports fewer seconds, and the same numbers split over the seconds in another way', () => {
    const painted: number[] = [];
    expect(recordNoteGraphCounts(painted, [[], [1, 2], [3]], seconds)).toBe(true);
    expect(recordNoteGraphCounts(painted, [[], [1], [2, 3]], seconds)).toBe(true);
    expect(recordNoteGraphCounts(painted, [[], [1]], { from: 1, to: 2 })).toBe(true);
    expect(recordNoteGraphCounts(painted, [[], [1]], { from: 1, to: 2 })).toBe(false);
  });

  it('reports the empty chunk of a graph without seconds once it had some', () => {
    expect(recordNoteGraphCounts([], [], { from: 0, to: 0 })).toBe(false);
    expect(recordNoteGraphCounts([1, 5], [], { from: 0, to: 0 })).toBe(true);
  });
});
