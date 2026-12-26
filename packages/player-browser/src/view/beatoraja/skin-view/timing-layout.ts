// Where beatoraja's timing displays put their pixels: the timing visualizer (`SkinTimingVisualizer`), the hit error meter
// (`SkinHitErrorVisualizer`) and the timing distribution (`SkinTimingDistributionGraph`), as rects, y down.

import type {
  BeatorajaGraphColor,
  BeatorajaHitErrorVisualizerElement,
  BeatorajaTimingDistributionGraphElement,
  BeatorajaTimingVisualizerElement,
} from '@be-music/skin-beatoraja';
import type { GraphRect } from './graph-layout.ts';

/** How far a judgment reaches either side of its note, in ms. */
interface TimingWindow {
  readonly earlyMs: number;
  readonly lateMs: number;
}

/** The judge windows a timing display paints; a ruleset may have none for the empty POOR. */
export interface TimingWindows {
  readonly perfect: TimingWindow;
  readonly great: TimingWindow;
  readonly good: TimingWindow;
  readonly bad: TimingWindow;
  readonly emptyPoor?: TimingWindow;
}

/** The judgments the timing visualizer and the hit error meter keep (`AbstractJudgeManager.recentJudges`). */
export const RECENT_JUDGMENTS = 100;

/**
 * A judgment's timing offset in beatoraja's whole ms: the note's time less the press's, so early is above 0, where
 * Be-Music's `deltaMs` is above 0 for late.
 */
export function beatorajaTimingOffsetMs(deltaMs: number): number {
  // `0 - x` rather than `-x`: a dead-on judgment stays `0`, not `-0`.
  return Math.trunc(0 - deltaMs) + 0;
}

function columnRect(x: number, width: number, height: number, { color, alpha }: BeatorajaGraphColor): GraphRect {
  return { x, y: 0, width, height, color, alpha };
}

/**
 * The bands of the judge windows on a display of a pixel per ms, `center` ms either side of the middle one: PERFECT
 * innermost, each window out to its late ms on the left and its early ms on the right as far as those inside it leave
 * room, and a tick every ten ms, `tickHeight` high from the top.
 */
export function layoutTimingBands(
  windows: TimingWindows | undefined,
  judgeColors: readonly BeatorajaGraphColor[],
  centerColor: BeatorajaGraphColor,
  center: number,
  height: number,
  tickHeight: number,
): GraphRect[] {
  const rects: GraphRect[] = [columnRect(center, 1, height, centerColor)];
  const { perfect, great, good, bad, emptyPoor } = windows ?? {};
  let left = center;
  let right = center + 1;
  for (const [index, window] of [perfect, great, good, bad, emptyPoor].entries()) {
    if (window === undefined) continue;
    const color = judgeColors[index]!;
    const from = center - Math.min(center, Math.trunc(window.lateMs));
    const to = center + Math.min(center, Math.trunc(window.earlyMs)) + 1;
    if (from < left) {
      rects.push(columnRect(from, left - from, height, color));
      left = from;
    }
    if (to > right) {
      rects.push(columnRect(right, to - right, height, color));
      right = to;
    }
  }
  for (let x = center % 10; x < center * 2 + 1; x += 10) {
    rects.push({ x, y: 0, width: 1, height: tickHeight, color: 0x000000, alpha: 0.25 });
  }
  return rects;
}

/**
 * The lines of a timing visualizer on a destination of `width` x `height` skin pixels, for its latest judgments' offsets
 * (`deltasMs`, the oldest first): each fainter, and with `drawDecay` shorter, the more came after it, and none for a
 * judgment further off than the display reaches.
 */
export function layoutTimingLines(
  deltasMs: readonly number[],
  element: BeatorajaTimingVisualizerElement,
  width: number,
  height: number,
): GraphRect[] {
  const { judgeWidthMillis: reach, lineWidth, lineColor, drawDecay } = element;
  const rate = element.width / (reach * 2 + 1);
  const rects: GraphRect[] = [];
  const recent = deltasMs.slice(-RECENT_JUDGMENTS);
  for (const [index, deltaMs] of recent.entries()) {
    const early = beatorajaTimingOffsetMs(deltaMs);
    if (Math.abs(early) > reach) continue;
    const age = RECENT_JUDGMENTS - recent.length + index;
    const tall = drawDecay ? (height * age) / RECENT_JUDGMENTS : height;
    if (tall <= 0) continue;
    rects.push({
      x: (width - lineWidth) / 2 + early * rate,
      y: (height - tall) / 2,
      width: lineWidth,
      height: tall,
      color: lineColor.color,
      alpha: (lineColor.alpha * (age + 1)) / RECENT_JUDGMENTS,
    });
  }
  return rects;
}

/** A judgment's place on a hit error meter, early on the left. */
function hitErrorX(early: number, element: BeatorajaHitErrorVisualizerElement): number {
  const { width, judgeWidthMillis: reach, lineWidth } = element;
  const rate = width / (reach * 2 + 1);
  return Math.trunc((width - lineWidth) / 2) + Math.trunc(Math.min(reach, Math.max(-reach, early)) * -rate) + 0;
}

function isInside(early: number, { earlyMs, lateMs }: TimingWindow): boolean {
  return early > -Math.trunc(lateMs) && early < Math.trunc(earlyMs);
}

/** The size of a hit error meter's own pixels, which its destination stretches. */
export function hitErrorSize({ width, windowLength }: BeatorajaHitErrorVisualizerElement): {
  width: number;
  height: number;
} {
  return { width, height: windowLength * 2 };
}

/**
 * The moving average of a hit error meter after a judgment `deltaMs` off: `average` for one outside the BAD window, a
 * whole ms like beatoraja's.
 */
export function nextHitErrorAverage(
  average: number,
  deltaMs: number,
  weight: number,
  windows: TimingWindows | undefined,
): number {
  const early = beatorajaTimingOffsetMs(deltaMs);
  if (windows === undefined || !isInside(early, windows.bad)) return average;
  return average + Math.trunc(weight * (early - average)) + 0;
}

/** What a hit error meter shows: its ticks and lines, and the corners of the average's triangle. */
export interface HitErrorLayout {
  readonly rects: readonly GraphRect[];
  /** `x, y` of the triangle's three corners. */
  readonly triangle: readonly number[] | undefined;
}

/**
 * A hit error meter in its own pixels ({@link hitErrorSize}): a tick per judgment of `deltasMs` (the oldest first), the
 * centre line over them, and the marker of the moving `average` (in beatoraja's sign).
 */
export function layoutHitError(
  deltasMs: readonly number[],
  average: number,
  windows: TimingWindows | undefined,
  element: BeatorajaHitErrorVisualizerElement,
): HitErrorLayout {
  const { width, lineWidth, windowLength, judgeColors, lineColor, emaMode } = element;
  const height = windowLength * 2;
  const rects: GraphRect[] = [];
  const recent = element.hitErrorMode ? deltasMs.slice(-windowLength) : [];
  // The latest tick goes down first and is as high as the meter.
  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const early = beatorajaTimingOffsetMs(recent[index]!);
    const place = windowLength - (recent.length - 1 - index);
    const judged =
      windows === undefined
        ? -1
        : [windows.perfect, windows.great, windows.good, windows.bad].findIndex((window) => isInside(early, window));
    const { color, alpha } = element.colorMode ? judgeColors[judged < 0 ? 4 : judged]! : lineColor;
    rects.push({
      x: hitErrorX(early, element),
      y: element.drawDecay ? windowLength - place : 0,
      width: lineWidth,
      height: element.drawDecay ? place * 2 : height,
      color,
      alpha: element.colorMode ? alpha : Math.min(1, (alpha * place) / (windowLength / 2)),
    });
  }
  rects.push(columnRect(Math.trunc((width - lineWidth) / 2), lineWidth, height, element.centerColor));
  const x = hitErrorX(average, element);
  if (emaMode === 1 || emaMode === 3) rects.push(columnRect(x, lineWidth, height, element.emaColor));
  if (emaMode !== 2 && emaMode !== 3) return { rects, triangle: undefined };
  const tip = x + Math.trunc(lineWidth / 2);
  const half = Math.ceil(Math.trunc(width * 0.01) / 2) * 2;
  return { rects, triangle: [tip, Math.trunc(height / 3), tip + half, 0, tip - half, 0] };
}

/** How far off the note a judgment still counts in a timing distribution (`AbstractResult.distRange`), in ms. */
const TIMING_DISTRIBUTION_REACH_MS = 150;

/** The judgments of a play by the ms they were off. */
export interface TimingDistribution {
  /** The judgments per ms, from 150 ms late to 150 ms early. */
  readonly counts: readonly number[];
  /** Their average and deviation in ms, early above 0; absent without a judgment in reach. */
  readonly average?: number;
  readonly deviation?: number;
}

/** Counts judgments by the ms they were off (`AbstractResult.TimingDistribution`). */
export function countTimingDistribution(deltasMs: Iterable<number>): TimingDistribution {
  const reach = TIMING_DISTRIBUTION_REACH_MS;
  const counts = Array.from({ length: reach * 2 + 1 }, () => 0);
  let total = 0;
  let sum = 0;
  for (const deltaMs of deltasMs) {
    const early = beatorajaTimingOffsetMs(deltaMs);
    if (Math.abs(early) > reach) continue;
    counts[reach + early]! += 1;
    total += 1;
    sum += early;
  }
  if (total === 0) return { counts };
  const average = sum / total;
  const squares = counts.reduce((acc, count, index) => acc + count * (index - reach - average) ** 2, 0);
  return { counts, average, deviation: Math.sqrt(squares / total) };
}

/** The size of a timing distribution graph's own pixels: a ms across and a judgment up. */
export function timingDistributionSize(
  { counts }: TimingDistribution,
  element: Pick<BeatorajaTimingDistributionGraphElement, 'width' | 'lineWidth'>,
): { width: number; height: number } {
  let height = 10;
  for (const count of counts) {
    if (height < count) height = Math.trunc(count / 10) * 10 + 10;
  }
  return { width: Math.trunc(element.width / element.lineWidth), height };
}

/**
 * A timing distribution graph in its own pixels ({@link timingDistributionSize}): the bands of the judge `windows`, the
 * lines of the average and the deviation, and a bar per ms, early on the right.
 */
export function layoutTimingDistribution(
  distribution: TimingDistribution,
  windows: TimingWindows | undefined,
  element: BeatorajaTimingDistributionGraphElement,
): GraphRect[] {
  const { width, height } = timingDistributionSize(distribution, element);
  const center = Math.trunc(width / 2);
  const { judgeColors, graphColor } = element;
  const rects = layoutTimingBands(windows, judgeColors, judgeColors[0]!, center, height, 2);
  const { average, deviation, counts } = distribution;
  if (average !== undefined && deviation !== undefined) {
    const middle = center + Math.round(average);
    const spread = Math.round(deviation);
    if (element.drawAverage) rects.push(columnRect(middle, 1, height, element.averageColor));
    if (element.drawDev) {
      rects.push(columnRect(middle + spread, 1, height, element.devColor));
      rects.push(columnRect(middle - spread, 1, height, element.devColor));
    }
  }
  const reach = TIMING_DISTRIBUTION_REACH_MS;
  for (let x = 0; x < width; x += 1) {
    const early = x - center;
    const count = Math.abs(early) < reach ? counts[reach + early]! : 0;
    if (count > 0) rects.push({ ...columnRect(x, 1, count, graphColor), y: height - count });
  }
  // The graph's own pixels end at its edges.
  return rects.filter((rect) => rect.x >= 0 && rect.x < width).map((rect) => trimToWidth(rect, width));
}

function trimToWidth(rect: GraphRect, width: number): GraphRect {
  return rect.x + rect.width > width ? { ...rect, width: width - rect.x } : rect;
}
