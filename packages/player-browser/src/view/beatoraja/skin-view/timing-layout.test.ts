import {
  normalizeBeatorajaHitErrorVisualizers,
  normalizeBeatorajaTimingDistributionGraphs,
  normalizeBeatorajaTimingVisualizers,
} from '@be-music/skin-beatoraja';
import { describe, expect, it } from 'vite-plus/test';
import {
  beatorajaTimingOffsetMs,
  countTimingDistribution,
  hitErrorSize,
  layoutHitError,
  layoutTimingBands,
  layoutTimingDistribution,
  layoutTimingLines,
  nextHitErrorAverage,
  RECENT_JUDGMENTS,
  timingDistributionSize,
  type TimingWindows,
} from './timing-layout.ts';

const window = (earlyMs: number, lateMs = earlyMs) => ({ earlyMs, lateMs });
/** beatoraja's 7 KEY NORMAL: BAD reaches 220 ms early and 280 ms late. */
const WINDOWS: TimingWindows = {
  perfect: window(20),
  great: window(60),
  good: window(150),
  bad: window(220, 280),
  emptyPoor: window(500, 150),
};
const color = (value: number, alpha = 1) => ({ color: value, alpha });
const JUDGE_COLORS = [color(1), color(2), color(3), color(4), color(5)];

describe('beatorajaTimingOffsetMs', () => {
  it("turns Be-Music's offset (> 0 late) into beatoraja's whole ms (> 0 early)", () => {
    expect(beatorajaTimingOffsetMs(12)).toBe(-12);
    expect(beatorajaTimingOffsetMs(-30.5)).toBe(30);
    expect(beatorajaTimingOffsetMs(0)).toBe(0);
    expect(beatorajaTimingOffsetMs(0.4)).toBe(0);
  });
});

describe('layoutTimingBands', () => {
  const bandsOf = (windows: TimingWindows | undefined, center: number) =>
    layoutTimingBands(windows, JUDGE_COLORS, color(9), center, 4, 1)
      .filter(({ color: value }) => value !== 0)
      .map(({ x, width, color: value }) => [x, width, value]);

  it("reaches a window's late ms to the left and its early ms to the right, outside the windows within it", () => {
    expect(bandsOf(WINDOWS, 300)).toEqual([
      [300, 1, 9],
      [280, 20, 1],
      [301, 20, 1],
      [240, 40, 2],
      [321, 40, 2],
      [150, 90, 3],
      [361, 90, 3],
      [20, 130, 4],
      [451, 70, 4],
      [521, 80, 5],
    ]);
  });

  it('ends at the edges of the display', () => {
    expect(bandsOf(WINDOWS, 50)).toEqual([
      [50, 1, 9],
      [30, 20, 1],
      [51, 20, 1],
      [0, 30, 2],
      [71, 30, 2],
    ]);
  });

  it('paints no bands before the windows are known, and a tick every ten ms from the middle', () => {
    expect(bandsOf(undefined, 12)).toEqual([[12, 1, 9]]);
    const ticks = layoutTimingBands(undefined, JUDGE_COLORS, color(9), 12, 4, 1).slice(1);
    expect(ticks).toEqual([2, 12, 22].map((x) => ({ x, y: 0, width: 1, height: 1, color: 0, alpha: 0.25 })));
  });
});

describe('layoutTimingLines', () => {
  const [element] = normalizeBeatorajaTimingVisualizers([
    { id: 't', width: 301, judgeWidthMillis: 150, lineWidth: 1, lineColor: 'FF0000FF', drawDecay: 0 },
  ]);

  it('draws an early judgment right of the middle and a late one left, the older the fainter', () => {
    const [late, early] = layoutTimingLines([35, -20], element!, 301, 40);
    expect(late).toMatchObject({ x: 115, y: 0, width: 1, height: 40, color: 0xff0000 });
    expect(late!.alpha).toBeCloseTo(0.99);
    expect(early).toMatchObject({ x: 170 });
    expect(early!.alpha).toBeCloseTo(1);
  });

  it('leaves out a judgment beyond the display and those before the latest hundred', () => {
    expect(layoutTimingLines([151, -151], element!, 301, 40)).toEqual([]);
    const many = Array.from({ length: RECENT_JUDGMENTS + 20 }, () => 0);
    expect(layoutTimingLines(many, element!, 301, 40)).toHaveLength(RECENT_JUDGMENTS);
  });

  it('shortens the older lines about the middle with drawDecay', () => {
    const [line] = layoutTimingLines([0], { ...element!, drawDecay: true }, 301, 100);
    expect(line!.height).toBeCloseTo(99);
    expect(line!.y).toBeCloseTo(0.5);
  });
});

describe('the hit error meter', () => {
  const meter = (fields: object) =>
    normalizeBeatorajaHitErrorVisualizers([
      { id: 'h', width: 301, judgeWidthMillis: 150, lineWidth: 1, windowLength: 30, ...fields },
    ])[0]!;

  it('is as wide as authored and two pixels high per judgment it shows', () => {
    expect(hitErrorSize(meter({}))).toEqual({ width: 301, height: 60 });
  });

  it('puts an early judgment left of the centre, coloured by the window it falls in', () => {
    const element = meter({ colorMode: 1, drawDecay: 1, emaMode: 0 });
    const { rects, triangle } = layoutHitError([200, 100, -40, 0], 0, WINDOWS, element);
    expect(rects.map(({ x, y, height }) => [x, y, height])).toEqual([
      [150, 0, 60],
      [110, 1, 58],
      [250, 2, 56],
      // Beyond the meter's reach at its edge.
      [300, 3, 54],
      [150, 0, 60],
    ]);
    expect(rects.slice(0, 4).map((rect) => rect.color)).toEqual(
      [0, 1, 2, 3].map((index) => element.judgeColors[index]!.color),
    );
    expect(triangle).toBeUndefined();
  });

  it('colours a judgment outside every window by the last colour', () => {
    const element = meter({ colorMode: 1 });
    expect(layoutHitError([290], 0, WINDOWS, element).rects[0]).toMatchObject(element.judgeColors[4]!);
  });

  it('fades the older half of the judgments in one colour', () => {
    const element = meter({ colorMode: 0, lineColor: 'FFFFFFFF', drawDecay: 0 });
    const { rects } = layoutHitError(
      Array.from({ length: 40 }, () => 0),
      0,
      WINDOWS,
      element,
    );
    expect(rects[0]).toMatchObject({ y: 0, height: 60, alpha: 1 });
    expect(rects[15]!.alpha).toBe(1);
    expect(rects[29]!.alpha).toBeCloseTo(1 / 15);
    // The centre line follows the thirty judgments the meter shows.
    expect(rects[30]).toMatchObject({ x: 150, height: 60, color: element.centerColor.color });
  });

  it('marks the average with a line, a triangle or both', () => {
    const at = (emaMode: number) => layoutHitError([], 20, WINDOWS, meter({ emaMode, hiterrorMode: 0 }));
    expect(at(1)).toMatchObject({ rects: [{ x: 150 }, { x: 130, height: 60 }], triangle: undefined });
    expect(at(2).rects).toHaveLength(1);
    expect(at(2).triangle).toEqual([130, 20, 134, 0, 126, 0]);
    expect(at(3).rects).toHaveLength(2);
    expect(at(3).triangle).toBeDefined();
  });

  it('moves the average by whole ms, and not for a judgment outside the BAD window', () => {
    expect(nextHitErrorAverage(0, -50, 0.1, WINDOWS)).toBe(5);
    expect(nextHitErrorAverage(5, 40, 0.1, WINDOWS)).toBe(1);
    expect(nextHitErrorAverage(5, 0, 0.1, WINDOWS)).toBe(5);
    expect(nextHitErrorAverage(5, 280, 0.1, WINDOWS)).toBe(5);
    expect(nextHitErrorAverage(5, -50, 0.1, undefined)).toBe(5);
  });
});

describe('the timing distribution', () => {
  const [element] = normalizeBeatorajaTimingDistributionGraphs([
    { id: 'd', width: 301, lineWidth: 1, drawAverage: 1, drawDev: 1 },
  ]);

  it('counts the judgments per ms of 150 either side, with their average and deviation', () => {
    const { counts, average, deviation } = countTimingDistribution([-10, -10.9, 10, 151, -400]);
    expect(counts).toHaveLength(301);
    expect(counts[160]).toBe(2);
    expect(counts[140]).toBe(1);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(3);
    expect(average).toBeCloseTo(10 / 3);
    expect(deviation).toBeCloseTo(Math.sqrt(800 / 9));
  });

  it('has no average without a judgment', () => {
    const empty = countTimingDistribution([]);
    expect(empty).toEqual({ counts: Array.from({ length: 301 }, () => 0) });
    expect(layoutTimingDistribution(empty, undefined, element!).every(({ y }) => y === 0)).toBe(true);
  });

  it('is ten judgments high, or the next ten above its highest bar', () => {
    const heightOf = (count: number) =>
      timingDistributionSize(countTimingDistribution(Array.from({ length: count }, () => 0)), element!).height;
    expect([heightOf(1), heightOf(10), heightOf(11), heightOf(20)]).toEqual([10, 10, 20, 30]);
    expect(timingDistributionSize(countTimingDistribution([]), { width: 300, lineWidth: 4 }).width).toBe(75);
  });

  it('draws a bar per ms from the bottom, early on the right, over the average and the deviation', () => {
    const rects = layoutTimingDistribution(countTimingDistribution([-5, -5, 5]), WINDOWS, element!);
    expect(rects.slice(-2)).toEqual([
      { x: 145, y: 9, width: 1, height: 1, ...element!.graphColor },
      { x: 155, y: 8, width: 1, height: 2, ...element!.graphColor },
    ]);
    const { averageColor, devColor } = element!;
    expect(rects.slice(-5, -2)).toEqual([
      { x: 152, y: 0, width: 1, height: 10, ...averageColor },
      { x: 157, y: 0, width: 1, height: 10, ...devColor },
      { x: 147, y: 0, width: 1, height: 10, ...devColor },
    ]);
  });
});
