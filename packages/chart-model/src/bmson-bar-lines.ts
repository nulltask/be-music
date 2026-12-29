import type { BeMusicJSON } from '@be-music/chart-source';

/**
 * The pulses of the `lines` of a bmson chart, at `resolution` pulses a beat: the starts of its first `bmson.barLines`
 * measures. Empty without `lines` and for `lines: []`, and exact for the measure lengths the parser made of `lines`.
 */
export function createBmsonLinePulses(json: Pick<BeMusicJSON, 'bmson' | 'measures'>, resolution: number): number[] {
  const count = json.bmson.barLines ?? 0;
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
