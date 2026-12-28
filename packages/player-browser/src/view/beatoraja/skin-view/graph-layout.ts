// Where beatoraja's graphs put their pixels: the bars (`SkinGraph`), and the drawn graphs: the note and judge graphs
// (`SkinNoteDistributionGraph`), the BPM graph (`SkinBPMGraph`) and the gauge graph (`SkinGaugeGraphObject`). beatoraja
// paints each of the latter into a texture of its own size and stretches that over the destination; these return the
// same pixels as rects, y down, for the renderer to fill and stretch.

import type {
  BeatorajaBPMGraphElement,
  BeatorajaGaugeGraphColors,
  BeatorajaGraphFillDirection,
  BeatorajaJudgeGraphElement,
} from '@be-music/skin-beatoraja';
import type { BeatorajaBPMGraph } from '../../../chart/beatoraja/bpm-graph.ts';

/** A filled rect of a graph, y down from its top-left corner. */
export interface GraphRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: number;
  /** 1 without it. */
  readonly alpha?: number;
}

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The part of its cell a `graph[]` bar shows at `ratio` (0..1), and where (`SkinGraph.draw`): the bottom of the cell
 * from the destination's bottom up, or with a `horizontal` one the left of the cell from its left on. A destination
 * with a negative width or height is drawn mirrored, so its bar grows from the opposite edge.
 */
export function layoutGraphBar(
  cell: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  destination: Rect & { readonly mirrorX: boolean; readonly mirrorY: boolean },
  angle: BeatorajaGraphFillDirection,
  ratio: number,
): { crop: { x: number; y: number; w: number; h: number }; rect: Rect } {
  const { x, y, width, height, mirrorX, mirrorY } = destination;
  if (angle === 'vertical') {
    const tall = height * ratio;
    return {
      crop: { x: cell.x, y: cell.y + cell.h * (1 - ratio), w: cell.w, h: cell.h * ratio },
      rect: { x, y: mirrorY ? y : y + height - tall, width, height: tall },
    };
  }
  const wide = width * ratio;
  return {
    crop: { x: cell.x, y: cell.y, w: cell.w * ratio, h: cell.h },
    rect: { x: mirrorX ? x + width - wide : x, y, width: wide, height },
  };
}

/** The side of a note's cell in a note graph: a second is one cell wide and a note one cell high. */
export const NOTE_GRAPH_CELL = 5;

/** The notes per kind (type 0), per judgment (1) and per judgment, early and late (2): `JGRAPH`. */
const NOTE_GRAPH_COLORS: readonly (readonly number[])[] = [
  [0x44ff44, 0x228822, 0xff4444, 0x4444ff, 0x222288, 0xcccccc, 0x880000],
  [0x555555, 0x0088ff, 0x00ff88, 0xffff00, 0xff8800, 0xff0000],
  [0x555555, 0x44ff44, 0x0088ff, 0x0066cc, 0x004488, 0x002244, 0xff8800, 0xcc6600, 0x884400, 0x442200],
];

/** The judgments' colours on a 9 KEY chart: `PMSGRAPH`. */
const POPN_JUDGE_GRAPH_COLORS: readonly (readonly number[])[] = [
  [0x555555, 0xff5eb0, 0xffbe32, 0xdc463c, 0x6cc6ff, 0x6cc6ff],
  [0x555555, 0xff5eb0, 0x0088ff, 0x0066cc, 0x004488, 0x002244, 0xff8800, 0xcc6600, 0x884400, 0x442200],
];

const NO_COLORS: readonly number[] = [];

/** The colours of a note graph of `type`, in the order of its counts: the same array for the same colours. */
export function noteGraphColors(type: number, popn: boolean): readonly number[] {
  return (popn && type > 0 ? POPN_JUDGE_GRAPH_COLORS[type - 1] : NOTE_GRAPH_COLORS[type]) ?? NO_COLORS;
}

/** A colour whose channels are fractions of white, as libGDX rounds them down. */
function greyChannels(red: number, green: number, blue: number): number {
  const channel = (value: number): number => Math.min(255, Math.trunc(value * 255));
  return (channel(red) << 16) | (channel(green) << 8) | channel(blue);
}

/** The backdrop of a note graph `columns` seconds wide and `max` notes high: a band per ten notes, a line per ten seconds. */
export function layoutNoteGraphBackdrop(columns: number, max: number): GraphRect[] {
  const width = columns * NOTE_GRAPH_CELL;
  const height = max * NOTE_GRAPH_CELL;
  const bandHeight = 10 * NOTE_GRAPH_CELL;
  const lowest = Math.min(bandHeight, height);
  const rects: GraphRect[] = [{ x: 0, y: height - lowest, width, height: lowest, color: 0x000000, alpha: 0.8 }];
  for (let notes = 10; notes < max; notes += 10) {
    const bottom = notes * NOTE_GRAPH_CELL;
    const tall = Math.min(bandHeight, height - bottom);
    const shade = 0.007 * notes;
    rects.push({ x: 0, y: height - bottom - tall, width, height: tall, color: greyChannels(shade, shade, 0) });
  }
  for (let second = 0; second < columns; second += 10) {
    const shade = second % 60 === 0 ? 0.25 : 0.125;
    const color = greyChannels(shade, shade, shade);
    rects.push({ x: second * NOTE_GRAPH_CELL, y: 0, width: 1, height, color });
  }
  return rects;
}

/**
 * The notes of a note graph's seconds `from` to `to`: each second's counts stacked from the bottom, the first colour
 * lowest (the last with `orderReverse`), up to `max` notes.
 */
export function layoutNoteGraphStacks(
  buckets: readonly (readonly number[])[],
  range: { readonly from: number; readonly to: number },
  max: number,
  colors: readonly number[],
  style: Pick<BeatorajaJudgeGraphElement, 'orderReverse' | 'noGap' | 'noGapX'>,
): GraphRect[] {
  const width = style.noGapX === 1 ? NOTE_GRAPH_CELL : NOTE_GRAPH_CELL - 1;
  const chip = style.noGap === 1 ? NOTE_GRAPH_CELL : NOTE_GRAPH_CELL - 1;
  const rects: GraphRect[] = [];
  for (let second = range.from; second < Math.min(range.to, buckets.length); second += 1) {
    const counts = buckets[second]!;
    let stacked = 0;
    for (let step = 0; step < counts.length && stacked < max; step += 1) {
      const kind = style.orderReverse === 1 ? counts.length - 1 - step : step;
      const count = Math.min(counts[kind]!, max - stacked);
      if (count <= 0) continue;
      const color = colors[kind] ?? 0xffffff;
      const x = second * NOTE_GRAPH_CELL;
      if (chip === NOTE_GRAPH_CELL) {
        rects.push({
          x,
          y: (max - stacked - count) * NOTE_GRAPH_CELL,
          width,
          height: count * NOTE_GRAPH_CELL,
          color,
        });
      } else {
        for (let note = 0; note < count; note += 1) {
          // A note's cell keeps its gap at the top: beatoraja draws its texture upside down.
          const y = (max - stacked - note) * NOTE_GRAPH_CELL - chip;
          rects.push({ x, y, width, height: chip, color });
        }
      }
      stacked += count;
    }
  }
  return rects;
}

/** A BPM graph reaches from an eighth of the main BPM to eight times it. */
const BPM_GRAPH_REACH = 8;

/** The lines of a BPM graph on `width` x `height` pixels; none without a main BPM. */
export function layoutBPMGraph(
  graph: BeatorajaBPMGraph,
  style: Omit<BeatorajaBPMGraphElement, 'id' | 'delay' | 'ifCodes'>,
  width: number,
  height: number,
): GraphRect[] {
  const { segments, mainBPM, minBPM, maxBPM, totalMs } = graph;
  const { lineWidth } = style;
  if (mainBPM <= 0) return [];
  const xAt = (timeMs: number): number => Math.trunc((width * timeMs) / totalMs);
  /** How far up a tempo's line is. */
  const riseOf = (bpm: number): number => {
    const ratio = Math.min(Math.max(bpm / mainBPM, 1 / BPM_GRAPH_REACH), BPM_GRAPH_REACH);
    const share = (Math.log10(ratio) / Math.log10(BPM_GRAPH_REACH) + 1) / 2;
    return Math.trunc(share * (height - lineWidth));
  };
  const colorOf = (bpm: number): number => {
    if (bpm === mainBPM) return style.mainBPMColor;
    if (bpm === minBPM) return style.minBPMColor;
    if (bpm === maxBPM) return style.maxBPMColor;
    return bpm <= 0 ? style.stopLineColor : style.otherBPMColor;
  };
  const rects: GraphRect[] = [];
  for (const [index, { timeMs, bpm }] of segments.entries()) {
    const x = xAt(timeMs);
    const rise = riseOf(bpm);
    if (index > 0) {
      const before = riseOf(segments[index - 1]!.bpm);
      const tall = Math.abs(rise - before) - lineWidth;
      if (tall > 0) {
        const bottom = Math.min(rise, before) + lineWidth;
        rects.push({ x, y: height - bottom - tall, width: lineWidth, height: tall, color: style.transitionLineColor });
      }
    }
    const end = index + 1 < segments.length ? xAt(segments[index + 1]!.timeMs) + lineWidth : width;
    if (end > x) {
      rects.push({ x, y: height - rise - lineWidth, width: end - x, height: lineWidth, color: colorOf(bpm) });
    }
  }
  // A tempo may change after the chart's end, past the graph.
  return clipGraphRects(rects, width);
}

/** A gauge over a play: from `progress` (0..1) on it holds `value` (0..1). */
export interface GaugeGraphData {
  /** The clear border (0..1), where the colours change. */
  readonly border: number;
  readonly points: readonly { readonly progress: number; readonly value: number }[];
  /** Where a course's stages meet (0..1). */
  readonly sections: readonly number[];
}

/** The width of a gauge graph's line (`SkinGaugeGraphObject.lineWidth`), where the skin sets none. */
export const GAUGE_LINE_WIDTH = 2;

/** A gauge graph's backdrop: one colour over all of it, and another over that from the clear border up. */
export function layoutGaugeGraphBackdrop(
  border: number,
  colors: BeatorajaGaugeGraphColors,
  width: number,
  height: number,
): GraphRect[] {
  const rise = Math.trunc(height * border);
  const rects: GraphRect[] = [{ x: 0, y: 0, width, height, ...colors.fill }];
  if (rise < height) rects.push({ x: 0, y: 0, width, height: height - rise, ...colors.borderFill });
  return rects;
}

/**
 * How wide a line of `width` skin pixels is drawn on a canvas showing the skin at `scale`: at least a pixel of the
 * canvas, since a thinner one falls between two and goes missing.
 */
export function visibleLineWidth(width: number, scale: number): number {
  return width > 0 && scale > 0 ? Math.max(width, 1 / scale) : Math.max(0, width);
}

/**
 * The gauge's line, `line` wide, in steps and in two colours parted at the border, over the lines between a course's
 * stages.
 */
export function layoutGaugeGraphLine(
  { border, points, sections }: GaugeGraphData,
  colors: BeatorajaGaugeGraphColors,
  width: number,
  height: number,
  line: number = GAUGE_LINE_WIDTH,
): GraphRect[] {
  const rects: GraphRect[] = sections.map((progress) => ({
    x: Math.trunc(width * progress),
    y: 0,
    width: 1,
    height,
    color: 0xffffff,
  }));
  const xAt = (progress: number): number => Math.trunc(width * progress);
  const riseOf = (value: number): number => Math.trunc(value * (height - line));
  const borderRise = riseOf(border);
  /** A line from `low` up to `high` above the bottom, in the colours of the parts below and above the border. */
  const upright = (x: number, low: number, high: number): void => {
    if (low < borderRise) {
      const top = Math.min(high, borderRise);
      rects.push({ x, y: height - top, width: line, height: top - low, ...colors.line });
    }
    if (high > borderRise) {
      const bottom = Math.max(low, borderRise);
      rects.push({ x, y: height - high, width: line, height: high - bottom, ...colors.borderLine });
    }
  };
  for (const [index, { progress, value }] of points.entries()) {
    const x = xAt(progress);
    const rise = riseOf(value);
    if (index > 0) {
      const before = riseOf(points[index - 1]!.value);
      if (before !== rise) upright(x, Math.min(rise, before), Math.max(rise, before) + line);
    }
    const end = index + 1 < points.length ? xAt(points[index + 1]!.progress) : width;
    if (end > x) {
      const paint = value < border ? colors.line : colors.borderLine;
      rects.push({ x, y: height - rise - line, width: end - x, height: line, ...paint });
    }
  }
  return rects;
}

/**
 * Notes the counts the seconds `from` to `to` of a note graph are painted from in `painted`, and returns whether any
 * differs from what was there. It runs every frame, so it compares the counts in place: a key built to compare them
 * would be garbage each time.
 */
export function recordNoteGraphCounts(
  painted: number[],
  buckets: readonly (readonly number[])[],
  { from, to }: { from: number; to: number },
): boolean {
  let changed = false;
  let size = 0;
  const record = (value: number): void => {
    if (painted[size] !== value) {
      painted[size] = value;
      changed = true;
    }
    size += 1;
  };
  for (let second = from; second < to; second += 1) {
    const counts = buckets[second]!;
    record(counts.length);
    for (let kind = 0; kind < counts.length; kind += 1) record(counts[kind]!);
  }
  if (painted.length !== size) {
    painted.length = size;
    changed = true;
  }
  return changed;
}

/** What of `rects` is left of `limit`, for a graph that opens from the left. */
export function clipGraphRects(rects: readonly GraphRect[], limit: number): GraphRect[] {
  const clipped: GraphRect[] = [];
  for (const rect of rects) {
    if (rect.x >= limit) continue;
    clipped.push(rect.x + rect.width <= limit ? rect : { ...rect, width: limit - rect.x });
  }
  return clipped;
}

/** How much of a graph has opened `nowMs` into the scene (0..1), `delayMs` after which all of it shows. */
export function graphOpening(nowMs: number, delayMs: number): number {
  return nowMs >= delayMs ? 1 : Math.max(0, nowMs / delayMs);
}
