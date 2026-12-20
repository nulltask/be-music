// Finds the library's charts by chart fingerprint, for the charts the Scoreboard names. A fingerprint takes a few
// milliseconds to work out, so a large library cannot be fingerprinted to open one folder: only the charts that look
// like one asked for (by title and note count) are, and each once (`libraryChartFingerprint` keeps it).

import type { LibraryChart } from '@be-music/player-scene-model';
import { libraryChartFingerprint } from './library-chart-fingerprint.ts';

/** A chart to find: its fingerprint, and what the library's row of it likely shares. */
export interface WantedChart {
  readonly chartFingerprint: string;
  readonly title: string | null;
  readonly noteCount: number;
}

/** How long the finder works before it lets the screen draw. */
const SLICE_MS = 8;

export interface LibraryChartFinderDeps {
  readonly fingerprintOf: (chart: LibraryChart) => string | undefined;
  readonly now: () => number;
  /** Lets the screen draw between two slices. */
  readonly pause: () => Promise<void>;
}

const titleKey = (title: string): string => title.trim().toLowerCase();

/**
 * The first library chart of each fingerprint in `wanted`, in library order, by fingerprint; a chart the library does
 * not hold is left out. The charts with the same title and note count are tried first, then those with the same title,
 * then those with the same note count (a chart whose title was edited, or was never sent).
 */
export async function findLibraryCharts(
  charts: readonly LibraryChart[],
  wanted: readonly WantedChart[],
  deps: Partial<LibraryChartFinderDeps> = {},
): Promise<Map<string, LibraryChart>> {
  const {
    fingerprintOf = libraryChartFingerprint,
    now = () => performance.now(),
    pause = () => new Promise<void>((resolve) => setTimeout(resolve)),
  } = deps;
  const found = new Map<string, LibraryChart>();
  const missing = new Set(wanted.map(({ chartFingerprint }) => chartFingerprint));
  const passes: ((chart: LibraryChart, titles: ReadonlySet<string>, notes: ReadonlySet<number>) => boolean)[] = [
    (chart, titles, notes) => notes.has(chart.totalNotes) && titles.has(titleKey(chart.title)),
    (chart, titles) => titles.has(titleKey(chart.title)),
    (chart, _titles, notes) => notes.has(chart.totalNotes),
  ];
  let until = now() + SLICE_MS;
  for (const looksAlike of passes) {
    if (missing.size === 0) break;
    const rest = wanted.filter(({ chartFingerprint }) => missing.has(chartFingerprint));
    const titles = new Set(rest.flatMap(({ title }) => (title === null ? [] : [titleKey(title)])));
    const notes = new Set(rest.map(({ noteCount }) => noteCount));
    for (const chart of charts) {
      if (!looksAlike(chart, titles, notes)) continue;
      const fingerprint = fingerprintOf(chart);
      if (fingerprint !== undefined && missing.delete(fingerprint)) found.set(fingerprint, chart);
      if (missing.size === 0) break;
      if (now() >= until) {
        await pause();
        until = now() + SLICE_MS;
      }
    }
  }
  return found;
}
