/**
 * The inputs of KaleidBeat's BGA overflow (`#BGAOVERFLOW`) that only the loaded play knows: the size of each BGA image
 * and the date of the song folder's oldest file. `@be-music/chart-model`'s `resolveBGAOverflow` decides from them.
 */
import { resolveBGAOverflow, type BGAOverflow } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { BrowserAssetEntry } from '../collection/types.ts';

/** A loaded BGA texture, as far as its pixel size goes. */
interface SizedTexture {
  readonly source: { readonly width: number; readonly height: number };
}

/**
 * When the oldest file directly in the chart's folder was last changed. Only a file that came with its date (a `File`)
 * counts; bytes already read into memory have none. `undefined` when no file there has a date. A missing date can only
 * make the result later than the truth, so it never makes an overflow guess pass that should fail.
 */
export function resolveSongFolderOldestFileTime(
  files: ReadonlyMap<string, BrowserAssetEntry>,
  chartPath: string,
): number | undefined {
  const folder = folderOf(chartPath);
  let oldest: number | undefined;
  for (const [path, entry] of files) {
    if (folderOf(path) !== folder) continue;
    const time = (entry as { readonly lastModified?: unknown }).lastModified;
    if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0) continue;
    if (oldest === undefined || time < oldest) oldest = time;
  }
  return oldest;
}

function folderOf(path: string): string {
  const normalized = path.replaceAll('\\', '/').toLowerCase();
  const slash = normalized.lastIndexOf('/');
  return slash < 0 ? '' : normalized.slice(0, slash);
}

/**
 * The play's BGA overflow: the chart's declaration, else KaleidBeat's guess from the chart's `#BMP` paths, the sizes of
 * the images that loaded (`textures`) and the date of the song folder's oldest file.
 */
export function resolvePlayBGAOverflow(input: {
  readonly chart: Pick<BeMusicJSON, 'bms' | 'bmson' | 'resources'>;
  readonly chartPath: string;
  readonly files: ReadonlyMap<string, BrowserAssetEntry>;
  readonly textures: Iterable<SizedTexture>;
}): BGAOverflow | undefined {
  const imageSizes: Array<{ width: number; height: number }> = [];
  const seen = new Set<SizedTexture['source']>();
  for (const { source } of input.textures) {
    if (seen.has(source)) continue;
    seen.add(source);
    imageSizes.push({ width: source.width, height: source.height });
  }
  return resolveBGAOverflow(input.chart, {
    imagePaths: Object.values(input.chart.resources.bmp),
    imageSizes,
    oldestFileTime: resolveSongFolderOldestFileTime(input.files, input.chartPath),
  });
}
