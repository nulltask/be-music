import type { LibraryChart, LibraryEntry } from '@be-music/player-scene-model';

/** How many rows either side of the cursor `on.around` reports: a screen's rows and another screen's past its edge. */
export const AROUND_ROWS = 30;

/** The charts on the rows of `entries` within `rows` of `cursor`, the nearest first. */
export function chartsAround(entries: readonly LibraryEntry[], cursor: number, rows: number): LibraryChart[] {
  const charts: LibraryChart[] = [];
  for (let distance = 0; distance <= rows; distance += 1) {
    for (const index of distance === 0 ? [cursor] : [cursor + distance, cursor - distance]) {
      const entry = entries[index];
      if (entry?.kind === 'chart') charts.push(entry.chart);
    }
  }
  return charts;
}
