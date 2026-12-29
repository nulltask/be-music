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
  const lengths = new Map<number, number>();
  let defined = 0;
  for (const { index, length } of measures) {
    if (!(length > 0)) continue;
    lengths.set(index, length);
    defined = Math.max(defined, index + 1);
  }
  const grid = STITCHED_GRID_PER_MEASURE % ticksPerMeasure === 0 ? STITCHED_GRID_PER_MEASURE : ticksPerMeasure;
  return (event, pulses) => {
    let measure = Math.max(0, Math.floor(event.measure));
    let span = (lengths.get(measure) ?? 1) * ticksPerMeasure;
    let offset = (event.position[0] / event.position[1]) * span + pulses;
    while (measure < defined && offset >= span - PULSE_EPSILON) {
      offset -= span;
      measure += 1;
      span = (lengths.get(measure) ?? 1) * ticksPerMeasure;
    }
    if (measure >= defined) {
      const whole = Math.max(0, Math.floor((offset + PULSE_EPSILON) / ticksPerMeasure));
      measure += whole;
      offset -= whole * ticksPerMeasure;
    }
    const denominator = Math.max(1, Math.round((span / ticksPerMeasure) * grid));
    return { measure, numerator: Math.max(0, Math.round((offset / span) * denominator)), denominator };
  };
}
