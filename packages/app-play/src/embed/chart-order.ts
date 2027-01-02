// The order of the embed's list and playlist (docs/player-browser-integration.md, "Preview screens").
import {
  resolveLibraryChartDifficultyValue,
  resolveLibraryChartPlayVariant,
  type LibraryChart,
} from '@be-music/player-scene-model';
import { dirname } from '@be-music/shared-utils/core';

/** A missing value, or a level that is no number, sorts last. */
const sortKey = (value: string | number | undefined): number => {
  const key = value === undefined || String(value).trim() === '' ? Number.NaN : Number(value);
  return Number.isFinite(key) ? key : Number.MAX_VALUE;
};

/**
 * The charts of each folder by key count, then difficulty, then level, easiest first, as a new array. Folders keep the
 * order they first appear in, so the songs of an archive and the releases of a catalog stay apart and in their order;
 * charts that compare equal keep theirs. A chart that names no difficulty sorts by its estimated one.
 */
export function orderChartsByDifficulty(charts: readonly LibraryChart[]): LibraryChart[] {
  const folders = new Map<string, number>();
  return charts
    .map((chart) => {
      const folder = dirname(chart.chartPath);
      if (!folders.has(folder)) folders.set(folder, folders.size);
      return {
        chart,
        keys: [
          folders.get(folder)!,
          sortKey(resolveLibraryChartPlayVariant(chart).replace('generic-', '')),
          sortKey(resolveLibraryChartDifficultyValue(chart)),
          sortKey(chart.playLevel),
        ],
      };
    })
    .sort((a, b) => {
      const at = a.keys.findIndex((key, index) => key !== b.keys[index]);
      return at === -1 ? 0 : a.keys[at]! - b.keys[at]!;
    })
    .map(({ chart }) => chart);
}
