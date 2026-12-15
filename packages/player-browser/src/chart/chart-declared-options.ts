import { resolveOptionWordFlags, type OptionWordFlags } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';

const NONE: OptionWordFlags = { constant: false, forecast: false, displayInvisible: false, strictMine: false };
const cache = new WeakMap<BeMusicJSON, OptionWordFlags>();

/**
 * The display aids the chart being played declares with KaleidBeat's `#OPTION` words (`CONSTANT`, `FORECAST`,
 * `DISPLAYINVISIBLE`). A view turns an aid on when the player's option or the chart's word asks for it; the player's
 * stored option is not changed. `chart` is the chart as it is played (its `#RANDOM` branches resolved). Read per frame,
 * so the result is kept per chart.
 */
export function chartDeclaredOptions(chart: BeMusicJSON | undefined): OptionWordFlags {
  if (chart === undefined) return NONE;
  let options = cache.get(chart);
  if (options === undefined) {
    options = resolveOptionWordFlags(chart);
    cache.set(chart, options);
  }
  return options;
}
