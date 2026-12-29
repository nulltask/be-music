import type { BeMusicJSON } from '@be-music/chart-source';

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
