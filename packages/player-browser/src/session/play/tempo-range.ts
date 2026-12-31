import { resolveChartMainBPM, type MainBPMChart, type TimingResolver } from '@be-music/chart-model';
import type { NonstopTempoPoint } from '@be-music/player-engine/course';

/**
 * The lowest, highest, and main BPM a play scrolls at: HS-FIX `AVERAGE`, the replay's visible time and the HUD's main BPM
 * read the main one, on every family's play screen. A view shows {@link ShownBPMRange} for the other two. Not the select
 * screen's `ChartBPMRange` (`chart/bpm-range.ts`), which counts the header `#BPM` too, as beatoraja's `getMinBPM` /
 * `getMaxBPM` do.
 */
export interface PlayTempoRange {
  minBPM: number;
  maxBPM: number;
  mainBPM: number;
}

/** What {@link resolvePlayTempoRange} reads of the play's resolved chart (`ResolvedChart`). */
export interface PlayTempoChart extends MainBPMChart {
  readonly timing: Pick<TimingResolver, 'bpmAtBeat' | 'tempoPoints'>;
}

/**
 * Works out a play's BPM range from its resolved chart. `minBPM` and `maxBPM` are the lowest and highest BPM of the
 * tempo map; `mainBPM` is the chart's main BPM, the BPM the most judged notes sit at (`resolveChartMainBPM` in
 * `@be-music/chart-model`, beatoraja's), else the start BPM for a chart without notes. Tempo points with a non-positive or
 * non-finite BPM are ignored. Returns `fallbackBPM` for all three when no tempo point is usable, and `undefined` when
 * there is no usable fallback either.
 */
export function resolvePlayTempoRange(chart: PlayTempoChart, fallbackBPM?: number): PlayTempoRange | undefined {
  let minBPM = Number.POSITIVE_INFINITY;
  let maxBPM = Number.NEGATIVE_INFINITY;
  let startBPM: number | undefined;
  for (const { bpm } of chart.timing.tempoPoints) {
    if (!Number.isFinite(bpm) || bpm <= 0) continue;
    startBPM ??= bpm;
    if (bpm < minBPM) minBPM = bpm;
    if (bpm > maxBPM) maxBPM = bpm;
  }
  if (startBPM === undefined) {
    if (fallbackBPM === undefined || !Number.isFinite(fallbackBPM) || fallbackBPM <= 0) return undefined;
    return { minBPM: fallbackBPM, maxBPM: fallbackBPM, mainBPM: fallbackBPM };
  }
  return { minBPM, maxBPM, mainBPM: resolveChartMainBPM(chart) ?? startBPM };
}

/** The lowest and highest BPM the BPM readout of a play shows (`PlaySession.displayBPM`). */
export type ShownBPMRange = Pick<PlayTempoRange, 'minBPM' | 'maxBPM'>;

/**
 * The range beside a play's BPM readout: `scrolled`, or for a stitched NONSTOP chart, which scrolls at a constant 150
 * BPM, the lowest and highest BPM of its stages' readout (`tempo`, `NonstopStitchMap.tempo`). A point another one
 * replaces at the same second never shows, so it does not count.
 */
export function resolveShownBPMRange(
  scrolled: ShownBPMRange | undefined,
  tempo: readonly NonstopTempoPoint[] | undefined,
): ShownBPMRange | undefined {
  const shown = (tempo ?? []).filter(
    ({ seconds, bpm }, index, points) => bpm > 0 && Number.isFinite(bpm) && points[index + 1]?.seconds !== seconds,
  );
  if (shown.length === 0)
    return scrolled === undefined ? undefined : { minBPM: scrolled.minBPM, maxBPM: scrolled.maxBPM };
  return {
    minBPM: shown.reduce((lowest, { bpm }) => Math.min(lowest, bpm), Number.POSITIVE_INFINITY),
    maxBPM: shown.reduce((highest, { bpm }) => Math.max(highest, bpm), 0),
  };
}
