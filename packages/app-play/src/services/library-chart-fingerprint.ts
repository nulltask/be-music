// The chart fingerprint of a chart in the web player's library: the one place the player works it out, so every caller
// (replay slots, ghosts, ranking targets, Scoreboard links, course replays) names a chart alike. Oxlint keeps
// `computeChartFingerprint` out of the rest of the player (vite.config.ts).
//
// A chart listed before it is read stands for a chart it does not hold: a Registry chart is listed with an empty
// placeholder chart carrying only its metadata, and gets its parsed chart in place when it loads. Fingerprinting the
// placeholder would name another chart (the empty chart at the listed BPM), so a placeholder is seeded with the
// fingerprint its catalog states, and only a chart that is read is fingerprinted from its content.

import { computeChartFingerprint } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { canStartChart, type LibraryChart } from '@be-music/player-scene-model';

/** The fingerprints the catalog states for placeholder charts ({@link seedPlaceholderChartFingerprint}). */
const placeholderFingerprints = new WeakMap<BeMusicJSON, string>();

/** Fingerprints worked out from charts' content, by chart and path (the path's extension decides PMS). */
const computedFingerprints = new WeakMap<BeMusicJSON, { readonly chartPath: string; readonly id: string | null }>();

/**
 * Marks `chart` as a placeholder for a chart not read yet, which the catalog names by `fingerprint`. The placeholder is
 * never fingerprinted from its content; the chart that replaces it is.
 */
export function seedPlaceholderChartFingerprint(chart: BeMusicJSON, fingerprint: string): void {
  placeholderFingerprints.set(chart, fingerprint);
}

/** Whether `chart` stands for a chart not read yet, so its content says nothing of the chart it names. */
export function isPlaceholderChart(chart: BeMusicJSON): boolean {
  return placeholderFingerprints.has(chart);
}

/**
 * The chart fingerprint of a library chart: the catalog's for a placeholder, else the fingerprint of the chart it
 * holds (computed once per chart and path). `undefined` for a chart that cannot be fingerprinted.
 */
export function libraryChartFingerprint(entry: {
  readonly chart: BeMusicJSON;
  readonly chartPath: string | undefined;
}): string | undefined {
  const seeded = placeholderFingerprints.get(entry.chart);
  if (seeded !== undefined) return seeded;
  const chartPath = entry.chartPath ?? '';
  const cached = computedFingerprints.get(entry.chart);
  if (cached !== undefined && cached.chartPath === chartPath) return cached.id ?? undefined;
  let id: string | null;
  try {
    id = computeChartFingerprint(entry.chart, { chartPath: entry.chartPath });
  } catch {
    id = null;
  }
  computedFingerprints.set(entry.chart, { chartPath, id });
  return id ?? undefined;
}

/**
 * The chart fingerprint of a select screen's row, or `undefined` for one that stands for a chart nobody has: a difficulty
 * table's chart not found, or a play kept of a folder that is not open. Such a row holds an empty chart, whose own
 * fingerprint would name another.
 */
export function rowChartFingerprint(
  row: Pick<LibraryChart, 'availability' | 'chart' | 'chartPath'>,
): string | undefined {
  return canStartChart(row) ? libraryChartFingerprint(row) : placeholderFingerprints.get(row.chart);
}
