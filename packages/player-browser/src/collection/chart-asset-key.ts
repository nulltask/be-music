/**
 * Which file a chart-relative asset path names, as a string to compare: two charts whose keys for an asset are equal
 * read the same file, so the select screen keeps a `#BANNER` shown, or a `#PREVIEW` playing, as the cursor moves
 * between them (the charts of one track usually share both).
 *
 * The asset lookup (`resolveChartAsset`, `resolveChartAudioAsset`) looks next to the chart, then at the top of its
 * source and one folder up, by the path as written without regard to case, under `#PATH_WAV` for a sound. So the same
 * source, the same chart folder, the same `prefix` and the same path (ignoring case and the separator) resolve to the
 * same file. Charts in different folders never share a key, even when their paths reach the same file.
 */
import type { LibraryChart } from '@be-music/player-scene-model';

/** The key of `assetPath` as `chartEntry` names it, or `undefined` for an empty path. See the module comment. */
export function chartAssetKey(
  chartEntry: Pick<LibraryChart, 'sourceId' | 'chartPath'>,
  assetPath: string | undefined,
  prefix?: string,
): string | undefined {
  const path = normalizeAssetPath(assetPath);
  if (path === '') return undefined;
  return [chartFolderKey(chartEntry), normalizeAssetPath(prefix), path].join('\u0000');
}

/** The source and folder of `chartEntry`: the charts of a track share it, and only they share {@link chartAssetKey}s. */
export function chartFolderKey(chartEntry: Pick<LibraryChart, 'sourceId' | 'chartPath'>): string {
  const chartPath = chartEntry.chartPath.replaceAll('\\', '/');
  const slash = chartPath.lastIndexOf('/');
  return `${chartEntry.sourceId}\u0000${slash < 0 ? '' : chartPath.slice(0, slash).toLowerCase()}`;
}

function normalizeAssetPath(path: string | undefined): string {
  return (path ?? '').trim().replaceAll('\\', '/').toLowerCase();
}
