import { describe, expect, it } from 'vite-plus/test';
import {
  breaksChartTextWord,
  layoutChartText,
  resolveChartTextArea,
  type ChartTextArea,
  type ChartTextLane,
  type ChartTextRect,
  type MeasureChartText,
} from './chart-text-layout.ts';

const STAGE = { width: 854, height: 480 };
/** The cabinet layout's monitor in single play. */
const MONITOR: ChartTextRect = { x: 400, y: 98, w: 254, h: 254 };
const lanes = (x: number, w: number, count = 8): ChartTextLane[] =>
  Array.from({ length: count }, (_, index) => ({ x: x + (w / count) * index, w: w / count, top: 0, bottom: 340 }));

/** Every letter is half its size wide; lines break anywhere. */
const measure: MeasureChartText = (text, size, maxWidth) => {
  const perLine = Math.max(1, Math.floor(maxWidth / (size / 2)));
  const lines: string[] = [];
  for (let at = 0; at < text.length; at += perLine) lines.push(text.slice(at, at + perLine));
  return { lines, width: Math.max(...lines.map((line) => line.length * (size / 2))) };
};

function overlaps(area: ChartTextArea, rect: ChartTextRect): boolean {
  return area.left < rect.x + rect.w && area.right > rect.x && area.top < rect.y + rect.h && area.bottom > rect.y;
}

describe('resolveChartTextArea', () => {
  it('keeps inside the BGA frame, 2 text sizes above its lower edge', () => {
    expect(resolveChartTextArea({ stage: STAGE, frames: [MONITOR], lanes: lanes(20, 240) })).toEqual({
      left: 407.5,
      right: 646.5,
      top: 105.5,
      bottom: 322,
      size: 15,
      comfortableHeight: 89.5,
    });
  });

  it('follows the frame to either side of the lanes', () => {
    const right = resolveChartTextArea({ stage: STAGE, frames: [{ ...MONITOR, x: 200 }], lanes: lanes(594, 240) });
    expect([right.left, right.right]).toEqual([207.5, 446.5]);
  });

  it('sizes the text by the shorter side of the stage, so a portrait stage keeps the landscape size', () => {
    const portrait = resolveChartTextArea({
      stage: { width: 480, height: 854 },
      frames: [{ x: 16, y: 40, w: 206, h: 206 }],
      lanes: [],
    });
    expect(portrait.size).toBe(15);
    expect(resolveChartTextArea({ stage: { width: 1920, height: 1080 }, frames: [], lanes: [] }).size).toBe(33.75);
  });

  it('takes less of a small frame for the gap under the caption', () => {
    const area = resolveChartTextArea({ stage: STAGE, frames: [{ x: 378, y: 8, w: 96, h: 96 }], lanes: [] });
    expect(area.bottom).toBeCloseTo(104 - 96 * 0.15);
  });

  it('prefers a frame the lanes do not cross over a larger one behind them', () => {
    const area = resolveChartTextArea({
      stage: { width: 1920, height: 1080 },
      frames: [
        { x: 0, y: 0, w: 1920, h: 1080 },
        { x: 953, y: 210, w: 960, h: 720 },
      ],
      lanes: [{ x: 60, w: 500, top: 0, bottom: 800 }],
    });
    expect(area.left).toBeGreaterThan(953);
    expect(area.bottom).toBeLessThan(930);
  });

  it('takes the largest of several frames, and the first of equals', () => {
    const small = { x: 4, y: 56, w: 116, h: 178 };
    const frames = [small, { ...small, y: 243 }, { ...small, x: 520 }];
    expect(resolveChartTextArea({ stage: { width: 640, height: 480 }, frames, lanes: [] }).left).toBe(11.5);
    const large = { x: 90, y: 35, w: 285, h: 380 };
    expect(
      resolveChartTextArea({ stage: { width: 640, height: 480 }, frames: [...frames, large], lanes: [] }).left,
    ).toBe(97.5);
  });

  it('uses the widest part beside the lanes when they cross the only frame', () => {
    const area = resolveChartTextArea({
      stage: STAGE,
      frames: [{ x: 0, y: 0, w: 854, h: 480 }],
      lanes: lanes(100, 240),
    });
    expect([area.left, area.right]).toEqual([347.5, 846.5]);
  });

  it('does not take a lane that touches the frame for one that crosses it', () => {
    const area = resolveChartTextArea({ stage: STAGE, frames: [MONITOR], lanes: lanes(160.5, 240) });
    expect(area.left).toBe(407.5);
  });

  it('stays above a graph along the lower edge of the frame, whatever part of the width it takes', () => {
    const graph = { x: 740, y: 520, w: 450, h: 150 };
    const title = { x: 450, y: 30, w: 700, h: 24 };
    const area = resolveChartTextArea({
      stage: { width: 1280, height: 720 },
      frames: [{ x: 440, y: 20, w: 800, h: 650 }],
      lanes: [],
      obstacles: [graph, title],
    });
    expect(area.bottom).toBe(520 - 11.25);
    expect(area.top).toBe(54 + 11.25);
    expect(overlaps(area, graph)).toBe(false);
    expect(overlaps(area, title)).toBe(false);
  });

  it('passes over a space between obstacles too low for two lines', () => {
    const area = resolveChartTextArea({
      stage: STAGE,
      frames: [MONITOR],
      lanes: [],
      obstacles: [{ x: 480, y: 260, w: 60, h: 20 }],
    });
    // 34.5 px are left under it: less than the 46.5 px two lines take.
    expect(area.bottom).toBe(252.5);
  });

  it('stays low and in the middle beside a readout at the side of the frame', () => {
    const area = resolveChartTextArea({
      stage: STAGE,
      frames: [MONITOR],
      lanes: [],
      // A judgement count that hangs 30 px into the frame, and a tall graph on the other side.
      obstacles: [
        { x: 370, y: 300, w: 60, h: 80 },
        { x: 634, y: 98, w: 40, h: 254 },
      ],
    });
    expect([area.left, area.right, area.bottom]).toEqual([437.5, 616.5, 322]);
  });

  it('keeps its width under a readout in an upper corner of the frame', () => {
    const area = resolveChartTextArea({
      stage: STAGE,
      frames: [MONITOR],
      lanes: [],
      obstacles: [{ x: 400, y: 98, w: 40, h: 20 }],
    });
    expect([area.left, area.right]).toEqual([407.5, 646.5]);
  });

  it('ignores an obstacle that covers the whole frame', () => {
    const plain = resolveChartTextArea({ stage: STAGE, frames: [MONITOR], lanes: [] });
    expect(resolveChartTextArea({ stage: STAGE, frames: [MONITOR], lanes: [], obstacles: [MONITOR] })).toEqual(plain);
  });

  it('stands on the judgement line beside the lanes without a frame', () => {
    const area = resolveChartTextArea({ stage: STAGE, frames: [], lanes: lanes(64, 616) });
    expect(area).toMatchObject({ left: 687.5, right: 846.5, top: 244, bottom: 340 });
  });

  it('does not use a frame that is empty or too narrow to read', () => {
    const beside = resolveChartTextArea({ stage: STAGE, frames: [], lanes: lanes(64, 616) });
    const frames = [
      { x: 0, y: 0, w: 0, h: 0 },
      { x: 10, y: 10, w: 40, h: 200 },
    ];
    expect(resolveChartTextArea({ stage: STAGE, frames, lanes: lanes(64, 616) })).toEqual(beside);
  });

  it('goes over the top of lanes that fill the stage', () => {
    expect(resolveChartTextArea({ stage: STAGE, frames: [], lanes: lanes(0, 854) })).toMatchObject({
      left: 7.5,
      right: 846.5,
      top: 7.5,
    });
  });
});

describe('layoutChartText', () => {
  const area = resolveChartTextArea({ stage: STAGE, frames: [MONITOR], lanes: [] });

  it('centres one line in a band sized to it', () => {
    const layout = layoutChartText('0123456789', area, measure);
    expect(layout).toEqual({
      left: 527 - 45,
      top: 322 - 27,
      width: 90,
      height: 27,
      size: 15,
      lineHeight: 19.5,
      lines: ['0123456789'],
    });
  });

  it('grows upward as the text wraps, keeping its lower edge', () => {
    const layout = layoutChartText('x'.repeat(58), area, measure);
    expect(layout.lines).toHaveLength(2);
    expect(layout.size).toBe(15);
    expect(layout.top + layout.height).toBe(area.bottom);
    expect([layout.left, layout.width]).toEqual([area.left, area.right - area.left]);
  });

  it('shrinks a little to stay in the lower half of the frame', () => {
    const layout = layoutChartText('x'.repeat(140), area, measure);
    expect(layout.size).toBeLessThan(15);
    expect(layout.size).toBeGreaterThanOrEqual(12);
    expect(layout.height).toBeLessThanOrEqual(area.comfortableHeight);
  });

  it('takes the frame height rather than shrink text past reading', () => {
    const small = resolveChartTextArea({ stage: STAGE, frames: [{ x: 378, y: 8, w: 96, h: 96 }], lanes: [] });
    const layout = layoutChartText('x'.repeat(40), small, measure);
    expect(layout.height).toBeGreaterThan(small.comfortableHeight);
    expect(layout.top).toBeGreaterThanOrEqual(small.top);
    expect(layout.size).toBeGreaterThan(10);
  });

  it('shrinks a little rather than break a word', () => {
    // 80 px across: 9 letters of 15 px take 67.5 px and leave 66 px to write in; at 14 px they fit.
    const narrow = { ...area, left: 0, right: 81 };
    const text = 'PRISMATIC TOYBOX';
    const words: MeasureChartText = (value, size, maxWidth) => {
      const perLine = Math.floor(maxWidth / (size / 2));
      return perLine >= 9
        ? { lines: value.split(' '), width: 4.5 * size }
        : { lines: ['PRISMAT', 'IC', 'TOYBOX'], width: 4 * size };
    };
    expect(layoutChartText(text, narrow, words)).toMatchObject({ size: 14, lines: ['PRISMATIC', 'TOYBOX'] });
  });

  it('never leaves the area, however long the text', () => {
    const layout = layoutChartText('x'.repeat(1500), area, measure);
    expect(layout.top).toBeGreaterThanOrEqual(area.top);
    expect(layout.top + layout.height).toBe(area.bottom);
  });
});

describe('breaksChartTextWord', () => {
  it('finds a line that ends inside a word', () => {
    expect(breaksChartTextWord('PRISMATIC TOYBOX', ['PRISMAT', 'IC', 'TOYBOX'])).toBe(true);
    expect(breaksChartTextWord('PRISMATIC TOYBOX', ['PRISMATIC', 'TOYBOX'])).toBe(false);
    expect(breaksChartTextWord('PRISMATIC TOYBOX', ['PRISMATIC TOYBOX'])).toBe(false);
  });

  it('lets Japanese break anywhere', () => {
    expect(breaksChartTextWord('おもちゃ箱のワルツ', ['おもちゃ箱', 'のワルツ'])).toBe(false);
  });
});
