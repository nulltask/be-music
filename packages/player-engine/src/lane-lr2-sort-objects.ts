import type { ResolvedChart } from '@be-music/chart-model';
import type { LR2SortObject } from './lane-lr2-double.ts';

// These objects do not take a destination but still affect the permutation of equal-time notes.
const NON_LANE_OPS = new Map([
  ['01', 1],
  ['03', 3],
  ['04', 4],
  ['05', 5],
  ['06', 6],
  ['07', 7],
  ['08', 8],
  ['09', 9],
]);

/**
 * The non-lane objects LR2 sorts with a chart's notes before its double-play and scratch-inclusive lane options draw:
 * the measure records (bar lines) and the chart's non-lane objects. Outside a course, a BMS chart without a BGA channel
 * (`04` / `07`) also gets an implicit BGA object at its start.
 *
 * The blank measure in front of a moved chart (`applyOpeningMeasure`) holds none of them: LR2 adds both kinds before it
 * moves every object one measure later. So a seed draws the same lanes whether or not the chart moved.
 */
export function collectLR2SortObjects(chart: ResolvedChart, course = false): LR2SortObject[] {
  const { beatResolver, timing } = chart;
  const objects: LR2SortObject[] = [];
  if (chart.sourceFormat === 'bms') {
    const firstMeasure = chart.source.bms.openingMeasure === true ? 1 : 0;
    const start = beatResolver.measureToBeat(firstMeasure);
    if (!course && !chart.sortedEvents.some(({ channel }) => channel === '04' || channel === '07'))
      objects.push({ order: start, timeMs: timing.beatToSeconds(start) * 1000, op: 4 });
    // LR2's BMS loader creates 1,000 measure records per stage before it sorts.
    for (let measure = firstMeasure; measure < firstMeasure + 1000; measure++) {
      const beat = beatResolver.measureToBeat(measure);
      objects.push({ order: beat, timeMs: timing.beatToSeconds(beat) * 1000, op: 2 });
    }
  } else {
    for (const beat of chart.barLines) objects.push({ order: beat, timeMs: timing.beatToSeconds(beat) * 1000, op: 2 });
  }
  for (const event of chart.sortedEvents) {
    const op = NON_LANE_OPS.get(event.channel);
    if (op !== undefined)
      objects.push({ order: beatResolver.eventToBeat(event), timeMs: timing.eventToSeconds(event) * 1000, op });
  }
  return objects;
}
