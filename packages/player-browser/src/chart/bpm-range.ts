import { resolveChart, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveListedChart } from '@be-music/player-scene-model';

export interface ChartBPMRange {
  readonly min: number;
  readonly max: number;
}

const bpmRangeByChart = new WeakMap<BeMusicJSON, ChartBPMRange>();

/**
 * The lowest and highest BPM of a chart, as beatoraja's `BMSModel.getMinBPM` / `getMaxBPM` report them: the header
 * BPM and every tempo the resolved chart's tempo map (`ResolvedChart.timing`) plays at — channel `03` and `#BPMxx`
 * (`08`) changes and bmson `bpm_events`, with the format rules applied once (non-positive values ignored, `08` winning
 * over `03` at one position, object keys normalized). A chart not resolved for a play reads as a list shows it
 * (`resolveListedChart`). Cached per chart object, since song select asks again on every cursor move.
 */
export function resolveChartBPMRange(chart: BeMusicJSON): ChartBPMRange {
  const cached = bpmRangeByChart.get(chart);
  if (cached !== undefined) return cached;
  const range = readResolvedBPMRange(resolveChart(resolveListedChart(chart)));
  bpmRangeByChart.set(chart, range);
  return range;
}

/** {@link resolveChartBPMRange} of a chart already resolved. */
export function readResolvedBPMRange(chart: ResolvedChart): ChartBPMRange {
  const header = chart.source.metadata.bpm;
  let min = header > 0 ? header : Number.POSITIVE_INFINITY;
  let max = header > 0 ? header : 0;
  for (const point of chart.timing.tempoPoints) {
    if (point.bpm < min) min = point.bpm;
    if (point.bpm > max) max = point.bpm;
  }
  return Number.isFinite(min) ? { min, max } : { min: 0, max: 0 };
}
