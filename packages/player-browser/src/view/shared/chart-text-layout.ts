/**
 * Where the chart's `#TEXT` (channel `99`) goes on the play screen. The formats name no place for it, so this is
 * Be-Music's own policy (ADR 0025): a caption along the lower edge of the skin's BGA frame, where it covers neither the
 * lanes nor the HUD. Canvas and DOM skins draw the same {@link ChartTextLayout}, so the caption sits in one place on
 * both.
 *
 * Every length is in design pixels, top-left origin.
 */

export interface ChartTextRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A lane as the play views lay it out: `top` to `bottom`, where the notes scroll. */
export interface ChartTextLane {
  readonly x: number;
  readonly w: number;
  readonly top: number;
  readonly bottom: number;
}

export interface ChartTextPlaceInput {
  readonly stage: { readonly width: number; readonly height: number };
  /** The rects the skin shows the chart's BGA in. Empty when it shows none. */
  readonly frames: readonly ChartTextRect[];
  readonly lanes: readonly ChartTextLane[];
  /** What the skin draws over its BGA: readouts, graphs and labels the caption keeps clear of. */
  readonly obstacles?: readonly ChartTextRect[];
}

/** The area a caption may use. It is centred across the area and stands on its bottom edge. */
export interface ChartTextArea {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  /** The text size to use while the caption fits. */
  readonly size: number;
  /** The height a caption keeps to while its text stays readable, so it leaves the picture's upper half clear. */
  readonly comfortableHeight: number;
}

/** A caption ready to draw: its band, and its lines from the top. */
export interface ChartTextLayout {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly lineHeight: number;
  readonly lines: readonly string[];
}

/** Breaks `text` at `size` into lines at most `maxWidth` wide, and measures the widest. */
export type MeasureChartText = (
  text: string,
  size: number,
  maxWidth: number,
) => { readonly lines: readonly string[]; readonly width: number };

/** The text size, as a share of the stage's shorter side: 15 px on a 480 px stage. */
const TEXT_SIZE = 1 / 32;
/** The lengths below are in units of the text size. */
const LINE_HEIGHT = 1.3;
const PADDING_X = 0.5;
/** The band's padding above and below the lines, in units of the text size. */
export const CHART_TEXT_PADDING_Y = 0.25;
/** The gap kept to the frame's sides, the lanes and the obstacles. */
const GAP = 0.5;
/** The gap under the caption inside a BGA frame. It clears the label Synesthesia's monitor shows without a BGA. */
const FRAME_BOTTOM_GAP = 2;
/** The most of a small frame's height the gap under the caption takes. */
const FRAME_BOTTOM_GAP_SHARE = 0.15;
/** A space narrower than this holds too few letters a line. */
const MIN_WIDTH = 5;
/** Two lines and their padding: a space between obstacles lower than this is passed over for a higher one. */
const TWO_LINES = 2 * LINE_HEIGHT + 2 * CHART_TEXT_PADDING_Y;
/** The share of the area's width, from either side, that a readout at the side stays within. */
const SIDE_SHARE = 0.2;
/** The share of the size text may shrink to before the caption grows over the picture's upper half instead. */
const READABLE_SHARE = 0.8;
/** The size steps a caption shrinks by, as a share of the size: 1 px of 15. */
const SIZE_STEP = 1 / 15;
/** Beside the lanes, the caption's height as a share of the stage's. */
const LANE_SIDE_HEIGHT = 0.2;

interface Span {
  readonly from: number;
  readonly to: number;
}

const spanLength = (span: Span): number => span.to - span.from;

/** The parts of `from`–`to` that no `blocks` cover, in order. */
function freeSpans(from: number, to: number, blocks: readonly Span[]): Span[] {
  const spans: Span[] = [];
  let at = from;
  for (const block of [...blocks].sort((a, b) => a.from - b.from)) {
    if (block.from > at) spans.push({ from: at, to: Math.min(block.from, to) });
    at = Math.max(at, block.to);
    if (at >= to) return spans;
  }
  if (to > at) spans.push({ from: at, to });
  return spans;
}

/** The longest of `spans`, the first of equals. */
function longestSpan(spans: readonly Span[]): Span | undefined {
  let best: Span | undefined;
  for (const span of spans) if (best === undefined || spanLength(span) > spanLength(best)) best = span;
  return best;
}

const laneSpan = (lane: ChartTextLane): Span => ({ from: lane.x, to: lane.x + lane.w });

/**
 * The frame's part a caption can use: the frame on the stage, less the lanes that run through it. `undefined` when
 * what is left is too small to read a caption in.
 */
function usableFrame(input: ChartTextPlaceInput, frame: ChartTextRect, size: number) {
  const { stage, lanes } = input;
  const across = { from: Math.max(0, frame.x), to: Math.min(stage.width, frame.x + frame.w) };
  const down = { from: Math.max(0, frame.y), to: Math.min(stage.height, frame.y + frame.h) };
  if (spanLength(down) < TWO_LINES * size) return undefined;
  // A lane that only touches the frame's edge does not cross it.
  const crossing = lanes.filter(
    (lane) =>
      lane.top < down.to && lane.bottom > down.from && lane.x < across.to - 1 && lane.x + lane.w > across.from + 1,
  );
  const span = longestSpan(freeSpans(across.from, across.to, crossing.map(laneSpan)));
  if (span === undefined || spanLength(span) < MIN_WIDTH * size) return undefined;
  return { span, down, crossed: crossing.length > 0, area: spanLength(span) * spanLength(down) };
}

/**
 * `area` less the obstacles. A readout at its side makes it narrower by as much on both sides, so the caption stays in
 * the middle and low; past the others it takes the lowest space that holds two lines, else the tallest one.
 */
function clearOfObstacles(area: ChartTextArea, obstacles: readonly ChartTextRect[]): ChartTextArea {
  const { size, bottom } = area;
  const width = area.right - area.left;
  const gap = GAP * size;
  // Where the caption stands while its text keeps its size: a readout higher up is not beside it.
  const captionTop = Math.max(area.top, bottom - area.comfortableHeight);
  let inset = 0;
  const rows: Span[] = [];
  for (const rect of obstacles) {
    const from = Math.max(rect.x, area.left);
    const to = Math.min(rect.x + rect.w, area.right);
    if (!(to > from) || !(rect.h > 0) || rect.y >= bottom || rect.y + rect.h <= area.top) continue;
    const side = Math.min(to - area.left, area.right - from);
    if (side <= width * SIDE_SHARE) {
      if (rect.y + rect.h > captionTop) inset = Math.max(inset, side + gap);
    } else if (rect.h <= (bottom - area.top) / 2) {
      rows.push({ from: rect.y - gap, to: rect.y + rect.h + gap });
    }
  }
  const spans = freeSpans(area.top, bottom, rows);
  const span = spans.filter((entry) => spanLength(entry) >= TWO_LINES * size).at(-1) ?? longestSpan(spans);
  return {
    ...area,
    left: area.left + inset,
    right: area.right - inset,
    ...(span !== undefined ? { top: span.from, bottom: span.to } : {}),
  };
}

/**
 * The area for the chart's text: inside the skin's BGA frame, along its lower edge.
 *
 * - Of several frames, one the lanes do not cross comes first, then the largest, then the first authored. Where the
 *   lanes cross the only frame (a full-screen BGA), its widest part beside them is used.
 * - Without a frame, the widest space beside the lanes is used, standing on the judgement line.
 * - Without that either, the lanes fill the stage and the text goes over their top.
 */
export function resolveChartTextArea(input: ChartTextPlaceInput): ChartTextArea {
  const { stage, obstacles = [] } = input;
  const lanes = input.lanes.filter((lane) => lane.w > 0 && lane.bottom > lane.top);
  const size = Math.min(stage.width, stage.height) * TEXT_SIZE;
  const gap = GAP * size;

  let best: ReturnType<typeof usableFrame>;
  for (const frame of input.frames) {
    const candidate = usableFrame({ ...input, lanes }, frame, size);
    if (candidate === undefined) continue;
    const better =
      best === undefined ||
      (best.crossed && !candidate.crossed) ||
      (best.crossed === candidate.crossed && candidate.area > best.area);
    if (better) best = candidate;
  }
  if (best !== undefined) {
    const height = spanLength(best.down);
    const bottomGap = Math.min(FRAME_BOTTOM_GAP * size, height * FRAME_BOTTOM_GAP_SHARE);
    return clearOfObstacles(
      {
        left: best.span.from + gap,
        right: best.span.to - gap,
        top: best.down.from + gap,
        bottom: best.down.to - bottomGap,
        size,
        comfortableHeight: height / 2 - bottomGap - gap,
      },
      obstacles,
    );
  }

  const comfortableHeight = stage.height * LANE_SIDE_HEIGHT;
  const beside = longestSpan(freeSpans(0, stage.width, lanes.map(laneSpan)));
  if (beside !== undefined && spanLength(beside) >= MIN_WIDTH * size) {
    const bottom = lanes.length > 0 ? Math.max(...lanes.map((lane) => lane.bottom)) : stage.height - gap;
    return clearOfObstacles(
      {
        left: beside.from + gap,
        right: beside.to - gap,
        top: Math.max(0, bottom - comfortableHeight),
        bottom,
        size,
        comfortableHeight,
      },
      obstacles,
    );
  }
  return {
    left: gap,
    right: stage.width - gap,
    top: gap,
    bottom: gap + comfortableHeight,
    size,
    comfortableHeight,
  };
}

/** Whether a line of `lines` ends inside a word written with letters and digits of an alphabet that spaces its words. */
export function breaksChartTextWord(text: string, lines: readonly string[]): boolean {
  let at = 0;
  for (const line of lines) {
    const start = text.indexOf(line, at);
    if (start < 0) return false;
    at = start + line.length;
    if (/[\p{Script=Latin}\d]/u.test(text.charAt(at - 1)) && /[\p{Script=Latin}\d]/u.test(text.charAt(at))) return true;
  }
  return false;
}

/**
 * Lays `text` out in `area`. The caption keeps to the comfortable height and to whole words while its text stays
 * readable, then takes the area's whole height, then breaks its words, and past that shrinks until it fits.
 */
export function layoutChartText(text: string, area: ChartTextArea, measure: MeasureChartText): ChartTextLayout {
  const areaWidth = area.right - area.left;
  const areaHeight = area.bottom - area.top;
  const steps = Math.round(1 / SIZE_STEP);
  const readable = Math.ceil(steps * READABLE_SHARE);
  const layouts = new Map<number, { layout: ChartTextLayout; breaksWord: boolean }>();
  const at = (step: number) => {
    const known = layouts.get(step);
    if (known !== undefined) return known;
    const size = (area.size * step) / steps;
    const { lines, width } = measure(text, size, areaWidth - 2 * PADDING_X * size);
    const lineHeight = LINE_HEIGHT * size;
    const height = lines.length * lineHeight + 2 * CHART_TEXT_PADDING_Y * size;
    // The band of one line follows its text; wrapped lines share a band across the area, so it does not change width
    // with where the lines break.
    const bandWidth = lines.length > 1 ? areaWidth : Math.min(areaWidth, width + 2 * PADDING_X * size);
    const layout = {
      left: area.left + (areaWidth - bandWidth) / 2,
      top: area.bottom - height,
      width: bandWidth,
      height,
      size,
      lineHeight,
      lines,
    };
    const result = { layout, breaksWord: breaksChartTextWord(text, lines) };
    layouts.set(step, result);
    return result;
  };
  const comfortable = Math.min(area.comfortableHeight, areaHeight);
  const tries = [
    { height: comfortable, wholeWords: true, from: readable },
    { height: areaHeight, wholeWords: true, from: readable },
    { height: comfortable, wholeWords: false, from: readable },
    { height: areaHeight, wholeWords: false, from: 1 },
  ];
  for (const { height, wholeWords, from } of tries) {
    for (let step = steps; step >= from; step -= 1) {
      const { layout, breaksWord } = at(step);
      if (layout.height <= height && !(wholeWords && breaksWord)) return layout;
    }
  }
  return at(1).layout;
}
