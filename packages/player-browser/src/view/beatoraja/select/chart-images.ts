/**
 * The beatoraja select view's chart images and graphs (`BeatorajaSelectView`): the focused chart's `#STAGEFILE`,
 * `#BACKBMP` and `#BANNER` bitmaps for the skin's synthetic image ids (-100 / -101 / -102), decoded through the view, the
 * last few of them kept, and the data of its BPM graph and notes graph, worked out once per chart.
 *
 * The part reads the view's state through {@link BeatorajaSelectChartImagesContext}; the select view passes it.
 */

import type { Texture } from 'pixi.js';
import { computeBeatorajaShownBPMGraph, type BeatorajaBPMGraph } from '../../../chart/beatoraja/bpm-graph.ts';
import {
  computeBeatorajaChartNoteDistribution,
  type BeatorajaChartNoteDistribution,
} from '../../../chart/beatoraja/note-distribution.ts';
import type { LibraryChart, LibraryEntry } from '@be-music/player-scene-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { resolveShownChart } from '../../../chart/main-bpm.ts';
import { logger } from '../../../logger.ts';
import { destroyTextureAndRevokeBlobURL } from '../../../media/textures.ts';
import type { BeatorajaChartImages } from '../../../skin/beatoraja/chart-images.ts';
import { chartAssetKey } from '../../../collection/chart-asset-key.ts';

const log = logger('beatoraja-select');

/** What the chart images read on the select view: its fields of these names. */
export interface BeatorajaSelectChartImagesContext {
  /** Decodes a chart's own images; without it the synthetic image ids stay hidden. */
  readonly decodeChartImages: ((chartEntry: LibraryChart) => Promise<BeatorajaChartImages>) | undefined;
  readonly disposed: boolean;
  readonly entries: ReadonlyArray<LibraryEntry>;
  /** The cursor: `entries[currentIndex]` is the focused bar. */
  readonly currentIndex: number;
}

/** The focused chart's images and graphs. See the module comment. */
export class BeatorajaSelectChartImages {
  private readonly ctx: BeatorajaSelectChartImagesContext;

  /**
   * The decoded images by the file they came from ({@link chartImageKey}), the least recently drawn first: a chart of
   * the same track naming the same `#BANNER` shows it at once, with no gap while its own decode runs. At most
   * {@link CHART_IMAGE_CAPACITY} are kept, so that browsing a library does not fill the GPU's memory.
   */
  private readonly images = new Map<string, Texture>();
  /**
   * The {@link images} keys of each chart decoded so far, by `LibraryChart.id`: a chart decodes again once one of them
   * was let go. Empty while its decode is in flight, for a chart without images, and after a decode that failed, so we
   * don't retry every cursor move.
   */
  private readonly decoded = new Map<string, readonly string[]>();
  private disposed = false;

  constructor(ctx: BeatorajaSelectChartImagesContext) {
    this.ctx = ctx;
  }

  /**
   * Lazily decode the focused song's `#STAGEFILE` / `#BACKBMP` / `#BANNER` bitmaps via the context's
   * `decodeChartImages`. Re-focusing a song whose images are still kept skips the IO. Images that land after the cursor
   * moved on are kept for when it comes back; those that land after the part is disposed are destroyed.
   */
  refreshChartImagesForFocus(chartEntry: LibraryChart | undefined): void {
    if (chartEntry === undefined) return;
    const decoder = this.ctx.decodeChartImages;
    if (decoder === undefined) return;
    if (this.decoded.get(chartEntry.id)?.every((key) => this.images.has(key)) === true) return;
    // Mark as in-flight so concurrent focus changes don't fire duplicate decodes.
    this.decoded.set(chartEntry.id, []);
    void decoder(chartEntry)
      .then((images) => {
        if (this.ctx.disposed || this.disposed) {
          destroyChartImages(images);
          return;
        }
        // The next frame picks up the new texture via `chartImageProvider`, which reads the images every frame.
        this.keep(chartEntry, images);
      })
      .catch((error: unknown) => {
        // Decode failed; the chart stays marked as decoded so we don't retry on every cursor settle. User-visible: the
        // banner / stagefile / backbmp slot stays hidden.
        log.warn('chart-image decode failed', { chartId: chartEntry.id, error });
      });
  }

  /**
   * Keeps the images of a chart, and frees the ones drawn longest ago beyond the capacity. An image already kept from
   * the same file stays, and the new copy goes. The focused chart's images are never freed: they are on the screen, and
   * a sprite must not draw a destroyed texture. The others are safe to free, and to decode again when their chart comes
   * back, as each decode makes a texture of its own.
   */
  private keep(chartEntry: LibraryChart, images: BeatorajaChartImages): void {
    const keys: string[] = [];
    for (const slot of CHART_IMAGE_SLOTS) {
      const texture = images[slot.field];
      if (texture === undefined) continue;
      const key = chartImageKey(chartEntry, slot);
      keys.push(key);
      const held = this.images.get(key);
      if (held === undefined) this.images.set(key, texture);
      else if (held !== texture) destroyTextureAndRevokeBlobURL(texture, true);
    }
    this.decoded.set(chartEntry.id, keys);
    if (this.images.size <= CHART_IMAGE_CAPACITY) return;
    const focused = this.ctx.entries[this.ctx.currentIndex];
    const shown = focused?.kind === 'chart' ? CHART_IMAGE_SLOTS.map((slot) => chartImageKey(focused.chart, slot)) : [];
    for (const [key, texture] of this.images) {
      if (this.images.size <= CHART_IMAGE_CAPACITY) return;
      if (shown.includes(key)) continue;
      this.images.delete(key);
      destroyTextureAndRevokeBlobURL(texture, true);
    }
  }

  /** Destroys the decoded images; nothing decodes after. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const texture of this.images.values()) destroyTextureAndRevokeBlobURL(texture, true);
    this.images.clear();
    this.decoded.clear();
  }

  /**
   * Per-frame resolver for the synthetic chart-bitmap ids. Returns the FOCUSED song's matching texture, or `undefined`
   * (= destination hides) when the chart didn't ship that bitmap or the decode is still in flight / failed.
   */
  resolveChartImageForFocus(syntheticId: number): Texture | undefined {
    const entry = this.ctx.entries[this.ctx.currentIndex];
    if (entry?.kind !== 'chart') return undefined;
    const slot = CHART_IMAGE_SLOTS.find((candidate) => candidate.id === syntheticId);
    if (slot === undefined) return undefined;
    // The same file another chart decoded first, so moving between the charts of a track keeps the image up.
    const key = chartImageKey(entry.chart, slot);
    const texture = this.images.get(key);
    if (texture === undefined) return undefined;
    // Drawn just now, so it is the last to go.
    this.images.delete(key);
    this.images.set(key, texture);
    return texture;
  }

  // The graphs are kept by the parsed chart, so moving through a folder works each out once, and a Registry chart's
  // entry, which takes another parsed chart once its file is read, gets new ones.
  private readonly distributions = new WeakMap<BeMusicJSON, BeatorajaChartNoteDistribution>();
  private readonly bpmGraphs = new WeakMap<BeMusicJSON, { readonly graph: BeatorajaBPMGraph | undefined }>();

  /** The focused chart's BPM graph, worked out once per chart; `undefined` on another row or for a chart without one. */
  resolveBPMGraphDataForFocus(): BeatorajaBPMGraph | undefined {
    const entry = this.ctx.entries[this.ctx.currentIndex];
    if (entry?.kind !== 'chart') return undefined;
    const { chart, chartPath } = entry.chart;
    let kept = this.bpmGraphs.get(chart);
    if (kept === undefined) {
      kept = { graph: computeBeatorajaShownBPMGraph(chart, { chartPath }) };
      this.bpmGraphs.set(chart, kept);
    }
    return kept.graph;
  }

  /** The focused chart's notes per second, for the note graph; `undefined` on another row. */
  resolveNoteDistributionForFocus(): BeatorajaChartNoteDistribution | undefined {
    const entry = this.ctx.entries[this.ctx.currentIndex];
    if (entry?.kind !== 'chart') return undefined;
    const { chart, chartPath } = entry.chart;
    let distribution = this.distributions.get(chart);
    if (distribution === undefined) {
      const resolved = resolveShownChart(chart, chartPath);
      if (resolved === undefined) return undefined;
      distribution = computeBeatorajaChartNoteDistribution(resolved);
      this.distributions.set(chart, distribution);
    }
    return distribution;
  }
}

/** The synthetic image ids, the image each draws and the header that names its file. */
const CHART_IMAGE_SLOTS = [
  { id: -100, field: 'stageFile', metadata: 'stageFile' },
  { id: -101, field: 'backBMP', metadata: 'backBMP' },
  { id: -102, field: 'banner', metadata: 'banner' },
] as const;

/** How many chart images are kept: the ones of the last few charts shown, as many as the LR2 select screen keeps. */
const CHART_IMAGE_CAPACITY = 24;

/** The file a slot's image comes from, which the charts of a track share ({@link chartAssetKey}). */
function chartImageKey(chartEntry: LibraryChart, slot: (typeof CHART_IMAGE_SLOTS)[number]): string {
  return chartAssetKey(chartEntry, chartEntry.chart.metadata[slot.metadata]) ?? `${chartEntry.id}\u0000${slot.field}`;
}

function destroyChartImages(images: BeatorajaChartImages): void {
  for (const texture of [images.stageFile, images.backBMP, images.banner]) {
    if (texture !== undefined) destroyTextureAndRevokeBlobURL(texture, true);
  }
}
