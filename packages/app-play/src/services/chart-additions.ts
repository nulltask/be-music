// When the library first held each chart (`LibraryChart.addedAtMs`), for the skins that mark a new chart: LR2 and
// beatoraja date a chart as a scan writes it to their database, and call it new for a day.

import type { LibraryChart } from '@be-music/player-scene-model';

/** When the chart files of one load were first in the library, by path. */
export interface ChartDateBook {
  addedAtMs(path: string): number | undefined;
}

/** A load of the library, as its charts are dated. */
export interface DatedChartLoad {
  readonly sourceIds: readonly string[];
  readonly chartDates?: ChartDateBook;
}

/**
 * Dates `charts`: a chart of a remembered folder by when the folder's walks found its file, and any other by
 * `addedAtByChart`, when the player added its source. A chart neither knows has no date, so it is not called new.
 */
export function dateLibraryCharts(
  charts: readonly LibraryChart[],
  loads: readonly DatedChartLoad[],
  addedAtByChart: ReadonlyMap<string, number>,
): void {
  const books = new Map<string, ChartDateBook>();
  for (const { sourceIds, chartDates } of loads) {
    if (chartDates !== undefined) for (const id of sourceIds) books.set(id, chartDates);
  }
  for (const chart of charts) {
    const at = books.get(chart.sourceId)?.addedAtMs(chart.chartPath) ?? addedAtByChart.get(chart.id);
    if (chart.addedAtMs !== at) chart.addedAtMs = at;
  }
}
