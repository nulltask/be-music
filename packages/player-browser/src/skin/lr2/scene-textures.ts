import { Texture } from 'pixi.js';
import { BLACK_TEXTURE } from '../../stage/solid-textures.ts';
import {
  type LR2DestinationRect,
  type LR2ImageRect,
  type LR2Skin,
  type LR2SpecialGraphic,
  LR2_SPECIAL_GRAPHIC,
  isLR2SpecialGraphic,
} from '@be-music/skin-lr2';
import type { LR2LoadedFont } from './bitmap-text.ts';
import { filterLR2Texture } from './render.ts';
import {
  destroyTextureAndRevokeBlobURL,
  loadSkinAssetTexture,
  loadTextureFromBytes,
  prepareSkinVideos,
} from './textures.ts';
import { chartAssetKey } from '../../collection/chart-asset-key.ts';
import { logger } from '../../logger.ts';
import { loadAssetBytes, resolveChartImageAsset, resolveChartSource } from '../../collection/collection.ts';
import type { LibraryChart } from '@be-music/player-scene-model';
import type { BrowserAssetSource, BrowserChartCollection } from '../../collection/types.ts';

const log = logger('lr2-chart-graphic');

type TextureLoadValidity = () => boolean;
type SkinTextureSourceElement = { readonly source: { readonly imagePath: string } };

/** The images a skin draws without a file: `gr` 110 (black) and 111 (white). */
export const LR2_SOLID_TEXTURES: ReadonlyArray<readonly [LR2SpecialGraphic, Texture]> = [
  [LR2_SPECIAL_GRAPHIC.BLACK, BLACK_TEXTURE],
  [LR2_SPECIAL_GRAPHIC.WHITE, Texture.WHITE],
];

export class LR2SkinTextureStore {
  private readonly textures = new Map<string, Texture>(LR2_SOLID_TEXTURES);
  private loadSerial = 0;
  private disposed = false;

  public get(path: string): Texture | undefined {
    return this.textures.get(path);
  }

  public asReadonlyMap(): ReadonlyMap<string, Texture> {
    return this.textures;
  }

  public clear(): void {
    this.loadSerial += 1;
    destroyTextureMap(this.textures);
    for (const [path, texture] of LR2_SOLID_TEXTURES) this.textures.set(path, texture);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();
  }

  public async preload(
    skin: LR2Skin,
    paths: ReadonlySet<string>,
    isStillCurrent: TextureLoadValidity,
  ): Promise<boolean> {
    const serial = ++this.loadSerial;
    await Promise.all(
      [...paths].map(async (path) => {
        const texture = await loadSkinAssetTexture(skin, path);
        if (!texture) {
          return;
        }
        if (this.disposed || serial !== this.loadSerial || !isStillCurrent()) {
          destroyTextureAndRevokeBlobURL(texture, true);
          return;
        }
        this.textures.set(path, texture);
      }),
    );
    return !this.disposed && serial === this.loadSerial && isStillCurrent();
  }
}

/** How many chart graphics a scene keeps: the STAGEFILE, BACKBMP and BANNER of the last few charts it showed. */
const CHART_GRAPHIC_CAPACITY = 24;

/**
 * The STAGEFILE, BACKBMP and BANNER of the charts a scene shows. It keeps the graphics it drew last
 * ({@link CHART_GRAPHIC_CAPACITY}) and frees the others, so that browsing a library does not fill the GPU's memory.
 */
export class LR2ChartGraphicTextureStore {
  /** The loaded graphics, the least recently drawn first; `undefined` where a file could not be loaded. */
  private readonly textures = new Map<string, Texture | undefined>();
  private readonly pending = new Set<string>();
  private disposed = false;

  public resolve(
    collection: BrowserChartCollection,
    chartEntry: LibraryChart,
    path: LR2SpecialGraphic,
    onLoaded: () => void,
  ): Texture | undefined {
    return this.resolveWith(() => resolveChartSource(collection, chartEntry), chartEntry, path, onLoaded);
  }

  /**
   * As {@link resolve}, for a chart whose files are `source`: the texture of `path` for `chartEntry` once loaded.
   * Without a source nothing loads.
   */
  public resolveFromSource(
    source: BrowserAssetSource | undefined,
    chartEntry: LibraryChart,
    path: LR2SpecialGraphic,
    onLoaded: () => void,
  ): Texture | undefined {
    return this.resolveWith(() => source, chartEntry, path, onLoaded);
  }

  private resolveWith(
    resolveSource: () => BrowserAssetSource | undefined,
    chartEntry: LibraryChart,
    path: LR2SpecialGraphic,
    onLoaded: () => void,
  ): Texture | undefined {
    const cacheKey = chartGraphicCacheKey(chartEntry, path);
    if (this.textures.has(cacheKey)) {
      const cached = this.textures.get(cacheKey);
      this.textures.delete(cacheKey);
      this.textures.set(cacheKey, cached);
      return cached;
    }
    if (!this.pending.has(cacheKey)) {
      this.pending.add(cacheKey);
      void this.load(resolveSource, chartEntry, path, cacheKey, onLoaded);
    }
    return undefined;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    destroyTextureMap(this.textures);
    this.pending.clear();
  }

  /** Keeps a graphic, or that its file cannot be loaded, and frees the ones drawn longest ago. */
  private keep(cacheKey: string, texture: Texture | undefined): void {
    this.textures.set(cacheKey, texture);
    for (const [key, oldest] of this.textures) {
      if (this.textures.size <= CHART_GRAPHIC_CAPACITY) return;
      this.textures.delete(key);
      if (oldest !== undefined) destroyTextureAndRevokeBlobURL(oldest, true);
    }
  }

  private async load(
    resolveSource: () => BrowserAssetSource | undefined,
    chartEntry: LibraryChart,
    path: LR2SpecialGraphic,
    cacheKey: string,
    onLoaded: () => void,
  ): Promise<void> {
    try {
      const assetPath = resolveSpecialGraphicAssetPath(chartEntry, path);
      if (!assetPath) {
        return;
      }
      const source = resolveSource();
      if (!source) {
        return;
      }
      // Song-bundle assets are lazy `File` references — read the banner / stagefile / backbmp bytes on demand the
      // moment the user focuses this song.
      const bytes = await loadAssetBytes(resolveChartImageAsset(source, chartEntry.chartPath, assetPath));
      if (this.disposed) {
        return;
      }
      const texture = bytes && (await loadTextureFromBytes(assetPath, bytes));
      if (this.disposed) {
        if (texture) destroyTextureAndRevokeBlobURL(texture, true);
        return;
      }
      this.keep(cacheKey, texture || undefined);
      if (texture) onLoaded();
    } catch (error) {
      log.warn(`could not load ${cacheKey}`, error);
      if (!this.disposed) this.keep(cacheKey, undefined);
    } finally {
      this.pending.delete(cacheKey);
    }
  }
}

/**
 * Decodes one of a chart's images (`#STAGEFILE`, `#BACKBMP`, `#BANNER`) from `source`, found under another image
 * extension too. `undefined` for an image that is missing, cannot be read (a Bemuse server answers 404 for an image its
 * chart names) or does not decode: the skin draws without it.
 */
export async function loadLR2ChartImage(
  source: BrowserAssetSource,
  chartPath: string,
  assetPath: string,
): Promise<Texture | undefined> {
  try {
    const bytes = await loadAssetBytes(resolveChartImageAsset(source, chartPath, assetPath));
    return bytes && (await loadTextureFromBytes(assetPath, bytes));
  } catch (error) {
    log.info('chart image load failed', { path: assetPath, error });
    return undefined;
  }
}

/** The image files a select skin draws: its scene elements, hover pictures, mouse cursor and bar list. */
export function collectSelectSkinTexturePaths(skin: LR2Skin): Set<string> {
  const { barLayout } = skin;
  return collectTexturePaths([
    ...listSceneSources(skin),
    ...skin.onMouseElements,
    ...skin.mouseCursors,
    ...barLayout.bodies,
    ...barLayout.levels,
    ...barLayout.lamps,
    ...barLayout.ranks,
    ...barLayout.rivalIndicators,
    ...barLayout.myLamps,
    ...barLayout.rivalLamps,
    ...barLayout.labels,
    ...barLayout.trophies,
    ...(barLayout.graph ? [barLayout.graph] : []),
    ...(barLayout.flash ? [barLayout.flash] : []),
  ]);
}

/** The image files a decide, result or course-result skin draws. */
export function collectSceneSkinTexturePaths(skin: LR2Skin): Set<string> {
  return collectTexturePaths(listSceneSources(skin));
}

/**
 * Transcodes the videos of an LR2 decide skin that the browser cannot play, before the screen shows. The decide screen
 * lasts a few seconds, and two transcodes run at once for the screens: started with the decide screen, its video would
 * wait for those of the select screen, which stays loaded behind it, and come too late. Call it as the select screen
 * loads.
 */
export function prepareLR2DecideVideos(skin: LR2Skin): void {
  prepareSkinVideos(skin, collectSceneSkinTexturePaths(skin));
}

/** The image files a result skin draws, its gauge and score graphs' included: beatoraja's shows the final gauge too. */
export function collectResultSkinTexturePaths(skin: LR2Skin): Set<string> {
  return collectTexturePaths([
    ...listSceneSources(skin),
    // A graph in a skin without a single `#IMAGE` names no file.
    ...[...skin.gaugeCharts, ...skin.scoreCharts].filter(({ source }) => source.imagePath),
    ...(skin.dialect === 'beatoraja' ? skin.grooveGauges : []),
  ]);
}

/** The image files a play skin draws. */
export function collectPlaySkinTexturePaths(skin: LR2Skin): Set<string> {
  return collectTexturePaths([...listPlayElements(skin), ...listNoteSources(skin).map((source) => ({ source }))]);
}

function listPlayElements(skin: LR2Skin) {
  return [
    ...listSceneSources(skin),
    ...Object.values(skin.judges),
    ...Object.values(skin.judges2P),
    ...Object.values(skin.judges3P ?? {}),
    ...skin.nowCombos,
    ...skin.grooveGauges,
    ...skin.judgeLines,
    ...skin.measureLines,
    ...(skin.dialectElements?.covers ?? []),
    ...(skin.dialectElements?.guideLines ?? []),
  ];
}

function listNoteSources(skin: LR2Skin): LR2ImageRect[] {
  return Object.values(skin.notes).flatMap((sources) => sources ?? []);
}

/**
 * The textures a play draws `skin` from, to upload before it starts: each image and font sheet as the `filter` columns
 * of the elements that use it sample it (`filterLR2Texture`).
 */
export function listPlaySkinTextures(
  skin: LR2Skin,
  textures: ReadonlyMap<string, Texture>,
  fonts: ReadonlyMap<number, LR2LoadedFont>,
): Set<Texture> {
  const listed = new Set<Texture>();
  const add = (texture: Texture | undefined, rows: readonly Pick<LR2DestinationRect, 'filter'>[]): void => {
    if (texture === undefined) return;
    for (const row of rows) listed.add(filterLR2Texture(texture, row));
  };
  for (const { source, keyframes } of listPlayElements(skin)) add(textures.get(source.imagePath), keyframes);
  for (const { imagePath } of listNoteSources(skin)) add(textures.get(imagePath), [UNFILTERED]);
  for (const text of skin.texts) {
    for (const sheet of fonts.get(text.font)?.textures.values() ?? []) add(sheet, text.keyframes);
  }
  return listed;
}

const UNFILTERED = { filter: 0 } as const;

function listSceneSources(skin: LR2Skin) {
  const imageSets = (skin.dialectElements?.imageSets ?? []).flatMap(({ sources, keyframes }) =>
    sources.flatMap((source) => (source === undefined ? [] : [{ source, keyframes }])),
  );
  return [...skin.images, ...skin.buttons, ...skin.numbers, ...skin.bargraphs, ...skin.sliders, ...imageSets];
}

/** The files of `elements`; LR2's special images (`gr` 100-111) have none. */
function collectTexturePaths(elements: readonly SkinTextureSourceElement[]): Set<string> {
  return new Set(elements.map((element) => element.source.imagePath).filter((path) => !isLR2SpecialGraphic(path)));
}

function resolveSpecialGraphicAssetPath(chartEntry: LibraryChart, path: LR2SpecialGraphic): string | undefined {
  const meta = chartEntry.chart.metadata;
  return path === LR2_SPECIAL_GRAPHIC.BACKBMP
    ? meta.backBMP
    : path === LR2_SPECIAL_GRAPHIC.BANNER
      ? meta.banner
      : path === LR2_SPECIAL_GRAPHIC.STAGEFILE
        ? meta.stageFile
        : undefined;
}

/**
 * The texture key of a chart's graphic: its file ({@link chartAssetKey}), so the charts of a track that name one banner
 * share its texture and the select screen keeps it shown as the cursor moves between them.
 */
function chartGraphicCacheKey(chartEntry: LibraryChart, path: LR2SpecialGraphic): string {
  return chartAssetKey(chartEntry, resolveSpecialGraphicAssetPath(chartEntry, path)) ?? `${chartEntry.id}:${path}`;
}

function destroyTextureMap(textures: Map<string, Texture | undefined>): void {
  for (const texture of textures.values()) {
    if (texture !== undefined) destroyTextureAndRevokeBlobURL(texture, true);
  }
  textures.clear();
}
