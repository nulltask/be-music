import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';

/**
 * The most `lines` a bmson chart may have. A few bytes of Be-Music JSON can state any count, and every line of it takes
 * time and memory. A chart of an hour at 400 BPM has 6,000 measures.
 */
export const MAX_BMSON_BAR_LINES = 100_000;

/** The count of `lines` of a bmson chart, 0 without any. Throws for more than {@link MAX_BMSON_BAR_LINES}. */
export function countBmsonBarLines({ bmson }: Pick<BeMusicJSON, 'bmson'>): number {
  const count = bmson.barLines ?? 0;
  if (count > MAX_BMSON_BAR_LINES)
    throw new RangeError(`A bmson chart has more than ${MAX_BMSON_BAR_LINES} bar lines.`);
  return count;
}

/**
 * The pulses of the `lines` of a bmson chart, at `resolution` pulses a beat: the starts of its first `bmson.barLines`
 * measures. Empty without `lines` and for `lines: []`, and exact for the measure lengths the parser made of `lines`.
 */
export function createBmsonLinePulses(json: Pick<BeMusicJSON, 'bmson' | 'measures'>, resolution: number): number[] {
  const count = countBmsonBarLines(json);
  if (count === 0) return [];
  const ticksPerMeasure = Math.max(1, Math.floor(resolution * 4));
  const lengths = new Map(json.measures.map(({ index, length }) => [index, length]));
  const lines = [0];
  for (let measure = 0, pulse = 0; measure + 1 < count; measure += 1) {
    pulse += Math.max(1, Math.round((lengths.get(measure) ?? 1) * ticksPerMeasure));
    lines.push(pulse);
  }
  return lines;
}

/** The grid a stitched NONSTOP chart places its objects on, per 4/4 measure (`layOnGrid` in the player engine). */
const STITCHED_GRID_PER_MEASURE = 9600;
/** How far short of a measure's end a position may fall, in pulses, and still be the start of the next. */
const PULSE_EPSILON = 1e-3;

/** A position some pulses after an event. `numerator` may equal `denominator`, for the start of the next measure. */
export interface PulsePosition {
  measure: number;
  numerator: number;
  denominator: number;
}

/**
 * Finds the position a number of pulses after an event in a chart without `lines` to count the pulses along. Each
 * measure is `ticksPerMeasure` pulses, or the length it has: a stitched NONSTOP chart has measures of any length, and
 * long notes that end between two pulses.
 */
export function createPulseWalker(
  measures: BeMusicJSON['measures'],
  ticksPerMeasure: number,
): (event: Pick<BeMusicEvent, 'measure' | 'position'>, pulses: number) => PulsePosition {
  // Where each measure with a length of its own starts and ends, in pulses from the chart's start.
  const listed: Array<{ index: number; start: number; end: number }> = [];
  const lengths = new Map(measures.filter(({ length }) => length > 0).map(({ index, length }) => [index, length]));
  for (const [index, length] of [...lengths].sort(([left], [right]) => left - right)) {
    const last = listed.at(-1);
    const start = last === undefined ? index * ticksPerMeasure : last.end + (index - last.index - 1) * ticksPerMeasure;
    listed.push({ index, start, end: start + length * ticksPerMeasure });
  }
  const startOf = (measure: number): { start: number; span: number } => {
    const last = findLastSorted(listed, ({ index }) => index <= measure);
    if (last?.index === measure) return { start: last.start, span: last.end - last.start };
    const start =
      last === undefined ? measure * ticksPerMeasure : last.end + (measure - last.index - 1) * ticksPerMeasure;
    return { start, span: ticksPerMeasure };
  };
  const grid = STITCHED_GRID_PER_MEASURE % ticksPerMeasure === 0 ? STITCHED_GRID_PER_MEASURE : ticksPerMeasure;
  return (event, pulses) => {
    const from = startOf(Math.max(0, Math.floor(event.measure)));
    const pulse = from.start + (event.position[0] / event.position[1]) * from.span + pulses;
    const last = findLastSorted(listed, ({ start }) => start <= pulse + PULSE_EPSILON);
    const isInside = last !== undefined && pulse + PULSE_EPSILON < last.end;
    const measure = isInside
      ? last.index
      : (last === undefined ? 0 : last.index + 1) +
        Math.max(0, Math.floor((pulse + PULSE_EPSILON - (last?.end ?? 0)) / ticksPerMeasure));
    const { start, span } = startOf(measure);
    const denominator = Math.max(1, Math.round((span / ticksPerMeasure) * grid));
    return { measure, numerator: Math.max(0, Math.round(((pulse - start) / span) * denominator)), denominator };
  };
}

/** The last item of `items` that `holds`, which is true up to some item and false after it. */
function findLastSorted<T>(items: readonly T[], holds: (item: T) => boolean): T | undefined {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (holds(items[middle]!)) low = middle + 1;
    else high = middle;
  }
  return items[low - 1];
}
