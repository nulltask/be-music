import { resolveChart, resolveChartMainBPM, type ResolvedChart } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveListedChart } from '@be-music/player-scene-model';

const mainBPMByChart = new WeakMap<BeMusicJSON, number | null>();

/** The chart {@link resolveShownChart} resolved last: a screen reads many things off the one chart it shows. */
let lastShown: { chart: BeMusicJSON; chartPath: string | undefined; resolved: ResolvedChart | undefined } | undefined;

/**
 * A chart for what a screen outside its play reads off it: resolved as the play resolves it (`5x` / `6x` long notes
 * without `#LNTYPE` read as `#LNTYPE 1`; `chartPath` names a `.pms` chart's 9 KEY), one not resolved for a play as a
 * list shows it (`resolveListedChart`). `undefined` for a chart that does not resolve, so reading one never throws.
 */
export function resolveShownChart(chart: BeMusicJSON, chartPath?: string): ResolvedChart | undefined {
  if (lastShown?.chart !== chart || lastShown.chartPath !== chartPath) {
    lastShown = { chart, chartPath, resolved: tryResolveChart(chart, chartPath) };
  }
  return lastShown.resolved;
}

function tryResolveChart(chart: BeMusicJSON, chartPath: string | undefined): ResolvedChart | undefined {
  try {
    return resolveChart(resolveListedChart(chart), {
      inferBmsLNTypeWhenMissing: false,
      ...(chartPath !== undefined ? { chartPath } : {}),
    });
  } catch {
    return undefined;
  }
}

/**
 * A chart's main BPM for a screen that shows it before the play (beatoraja's select and decide screens, number 92): the
 * BPM the most judged notes sit at, by the rule the play takes its main BPM by (`resolveChartMainBPM`), on the chart as
 * {@link resolveShownChart} resolves it. `undefined` for a chart without notes or one that does not resolve. Cached per
 * chart object, since song select asks again on every frame.
 */
export function resolveShownChartMainBPM(chart: BeMusicJSON, chartPath?: string): number | undefined {
  const cached = mainBPMByChart.get(chart);
  if (cached !== undefined) return cached ?? undefined;
  let mainBPM: number | undefined;
  try {
    const resolved = resolveShownChart(chart, chartPath);
    mainBPM = resolved === undefined ? undefined : resolveChartMainBPM(resolved);
  } catch {
    mainBPM = undefined;
  }
  mainBPMByChart.set(chart, mainBPM ?? null);
  return mainBPM;
}
