/**
 * A chart's own images as a beatoraja skin draws them: its `#STAGEFILE`, `#BACKBMP` and `#BANNER` in the synthetic
 * image slots -100, -101 and -102 (ModernChic paints the stage file behind the decide screen's title, the default skin
 * under the result's score readouts).
 */

import type { LibraryChart } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { loadAssetBytes } from '../../collection/file-lookup.ts';
import type { BrowserAssetSource } from '../../collection/types.ts';
import {
  readLoadScreenImagePaths,
  resolveLoadScreenImage,
  type LoadScreenPhase,
} from '../../chart/load-screen-images.ts';
import { logger } from '../../logger.ts';
// Through the LR2 texture module, which registers the DDS decoder with the shared loader.
import { loadTextureFromBytes } from '../lr2/textures.ts';

const log = logger('beatoraja-tex');

/** A chart's images, decoded; an image the chart lacks, or one that cannot be read or decoded, is left out. */
export interface BeatorajaChartImages {
  stageFile?: Texture;
  backBMP?: Texture;
  banner?: Texture;
  /** KaleidBeat's `#LOADINGFILE`, shown in the stage file's slot while the play loads (`loadScreens`). */
  loadingFile?: Texture;
  /** KaleidBeat's `#READYFILE`, shown in the stage file's slot from READY on (`loadScreens`). */
  readyFile?: Texture;
}

/**
 * The image of a synthetic slot: -100 the stage file, -101 the back image, -102 the banner; `undefined` otherwise. With
 * a load-screen `phase` (a play), the stage file's slot shows the chart's image for that phase instead, when it has one.
 */
export function resolveBeatorajaChartImage(
  images: BeatorajaChartImages | undefined,
  syntheticId: number,
  phase?: LoadScreenPhase,
): Texture | undefined {
  if (images === undefined) return undefined;
  switch (syntheticId) {
    case -100:
      return phase === undefined ? images.stageFile : resolveLoadScreenImage(images, phase);
    case -101:
      return images.backBMP;
    case -102:
      return images.banner;
    default:
      return undefined;
  }
}

/**
 * Decodes a chart's `#STAGEFILE`, `#BACKBMP` and `#BANNER` from `source`, each looked up next to the chart, then at the
 * source's root. Each is best-effort: a missing or malformed image is left out, and nothing loads without a source.
 */
/**
 * Decodes one of a chart's images (`#STAGEFILE`, `#BACKBMP`, `#BANNER`) from `source`: next to the chart (a leading
 * slash dropped), then at the source's root. A missing or malformed image is `undefined`, and so is one that is listed
 * but cannot be read (a Bemuse server answers 404 for an image its chart names).
 */
export async function loadBeatorajaChartImage(
  chartPath: string,
  relPath: string | undefined,
  source: BrowserAssetSource,
): Promise<Texture | undefined> {
  if (relPath === undefined || relPath.length === 0) return undefined;
  const chartDir = chartPath.includes('/') ? chartPath.slice(0, chartPath.lastIndexOf('/')) : '';
  const normalized = relPath.replace(/^\/+/, '');
  const candidates = [chartDir.length > 0 ? `${chartDir}/${normalized}` : normalized, normalized];
  for (const candidate of candidates) {
    const entry = source.files.get(candidate);
    if (entry === undefined) continue;
    try {
      const bytes = await loadAssetBytes(entry);
      if (bytes === undefined) continue;
      return await loadTextureFromBytes(candidate, bytes);
    } catch (error) {
      log.info('chart image load failed', { path: candidate, error });
      return undefined;
    }
  }
  return undefined;
}

export async function loadBeatorajaChartImages(
  chart: Pick<LibraryChart, 'chart' | 'chartPath'>,
  source: BrowserAssetSource | undefined,
  options: { readonly loadScreens?: boolean } = {},
): Promise<BeatorajaChartImages> {
  if (source === undefined) return {};
  const meta = chart.chart.metadata;
  const decode = (relPath: string | undefined) => loadBeatorajaChartImage(chart.chartPath, relPath, source);
  const loadScreens = options.loadScreens === true ? readLoadScreenImagePaths(chart.chart.bms) : {};
  const [stageFile, backBMP, banner, loadingFile, readyFile] = await Promise.all([
    decode(meta.stageFile),
    decode(meta.backBMP),
    decode(meta.banner),
    decode(loadScreens.loadingFile),
    decode(loadScreens.readyFile),
  ]);
  const images: BeatorajaChartImages = {};
  if (stageFile !== undefined) images.stageFile = stageFile;
  if (backBMP !== undefined) images.backBMP = backBMP;
  if (banner !== undefined) images.banner = banner;
  if (loadingFile !== undefined) images.loadingFile = loadingFile;
  if (readyFile !== undefined) images.readyFile = readyFile;
  return images;
}
