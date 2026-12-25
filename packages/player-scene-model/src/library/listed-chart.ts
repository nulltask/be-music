import { resolveUndrawnControlFlow } from '@be-music/chart-parser/core';
import type { BeMusicJSON } from '@be-music/chart-source';

/** Only charts that `resolveUndrawnControlFlow` changes: any other is its own listed chart. */
const LISTED_BY_CHART = new WeakMap<BeMusicJSON, BeMusicJSON>();

/**
 * The chart a list reads a library chart's facts from (the notes, the length, the BPM range, the lanes in use): its
 * unconditional content plus the `#DEFAULT` branches of its `#CONDITIONAL` blocks, before any `#RANDOM` / `#SWITCH` draw
 * (`resolveUndrawnControlFlow`). A chart without `#CONDITIONAL`, or already resolved for a play, is returned as it is;
 * the others are resolved once per chart object, since a select screen asks on every frame.
 *
 * Whether a chart draws, its hashes and its play come from the library chart itself, not from this one.
 */
export function resolveListedChart(chart: BeMusicJSON): BeMusicJSON {
  const cached = LISTED_BY_CHART.get(chart);
  if (cached !== undefined) return cached;
  const listed = resolveUndrawnControlFlow(chart);
  if (listed !== chart) LISTED_BY_CHART.set(chart, listed);
  return listed;
}
