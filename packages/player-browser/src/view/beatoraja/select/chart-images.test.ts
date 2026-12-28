import { parseChart } from '@be-music/chart-parser';
import type { LibraryChart, LibraryEntry } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { makeChartWith } from '../../../../../player-scene-model/src/test-support/library.ts';
import type { BrowserAssetSource } from '../../../collection/types.ts';
import { loadBeatorajaChartImages, type BeatorajaChartImages } from '../../../skin/beatoraja/chart-images.ts';
import { BeatorajaSelectChartImages } from './chart-images.ts';

function chart(id: string, banner: string): LibraryChart {
  const entry = makeChartWith(id, 'track', { chartPath: `track/${id}.bms` }, { sourceId: 'src' });
  entry.chart.metadata.banner = banner;
  return entry;
}

describe('BeatorajaSelectChartImages', () => {
  test("shows the banner another chart decoded from the same file while the focused chart's own decodes", async () => {
    const normal = chart('normal', 'banner.png');
    const hyper = chart('hyper', 'Banner.png');
    const normalBanner = { label: 'normal' } as unknown as Texture;
    let finishHyper: ((images: BeatorajaChartImages) => void) | undefined;
    const decodeChartImages = vi.fn((entry: LibraryChart) =>
      entry === normal
        ? Promise.resolve<BeatorajaChartImages>({ banner: normalBanner })
        : new Promise<BeatorajaChartImages>((resolve) => (finishHyper = resolve)),
    );
    const ctx = {
      decodeChartImages,
      disposed: false,
      entries: [normal, hyper].map((entry): LibraryEntry => ({ kind: 'chart', chart: entry }) as LibraryEntry),
      currentIndex: 0,
    };
    const images = new BeatorajaSelectChartImages(ctx);

    images.refreshChartImagesForFocus(normal);
    await vi.waitFor(() => expect(images.resolveChartImageForFocus(-102)).toBe(normalBanner));

    ctx.currentIndex = 1;
    images.refreshChartImagesForFocus(hyper);
    // Its own decode has not landed: the same file's texture shows meanwhile, and stays after.
    expect(images.resolveChartImageForFocus(-102)).toBe(normalBanner);
    const hyperBanner = { label: 'hyper', destroy: vi.fn() };
    finishHyper!({ banner: hyperBanner as unknown as Texture });
    await Promise.resolve();
    expect(images.resolveChartImageForFocus(-102)).toBe(normalBanner);
    expect(hyperBanner.destroy).toHaveBeenCalledTimes(1);
    // A chart without a stage file shows none.
    expect(images.resolveChartImageForFocus(-100)).toBeUndefined();
  });

  test("works out the focused chart's BPM graph once, and has none for another kind of bar", () => {
    const parsed = parseChart(['#BPM 120', '#BPM01 240', '#00111:01', '#00208:01', '#00211:01'].join('\n'), 'bms');
    const entry = makeChartWith('soflan', 'track', { chartPath: 'track/soflan.bms' }, { chart: parsed });
    const ctx = {
      decodeChartImages: undefined,
      disposed: false,
      entries: [{ kind: 'chart', chart: entry }, { kind: 'folder' }] as unknown as LibraryEntry[],
      currentIndex: 0,
    };
    const images = new BeatorajaSelectChartImages(ctx);
    const graph = images.resolveBPMGraphDataForFocus();
    expect(graph?.segments.map((segment) => segment.bpm)).toEqual([120, 240]);
    expect(images.resolveBPMGraphDataForFocus()).toBe(graph);
    ctx.currentIndex = 1;
    expect(images.resolveBPMGraphDataForFocus()).toBeUndefined();
  });
});

describe('the chart images a beatoraja select screen keeps', () => {
  class FakeBitmap {
    readonly width = 8;
    readonly height = 8;
    close(): void {}
  }

  beforeEach(() => {
    vi.stubGlobal('ImageBitmap', FakeBitmap);
    vi.stubGlobal('createImageBitmap', async () => new FakeBitmap());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A library of `count` tracks with a banner each, their images decoded from its files into Pixi textures. */
  function library(count: number) {
    const charts = Array.from({ length: count }, (_, index) => {
      const entry = makeChartWith(`c${index}`, 'track', { chartPath: `t${index}/a.bms` }, { sourceId: 'src' });
      entry.chart.metadata.banner = 'banner.png';
      return entry;
    });
    const source: BrowserAssetSource = {
      id: 'src',
      kind: 'directory',
      label: 'src',
      files: new Map(charts.map((_, index) => [`t${index}/banner.png`, new Uint8Array([1])])),
    };
    const textures: Texture[] = [];
    const ctx = {
      decodeChartImages: vi.fn(async (entry: LibraryChart) => {
        const images = await loadBeatorajaChartImages(entry, source);
        textures.push(images.banner!);
        return images;
      }),
      disposed: false,
      entries: charts.map((entry): LibraryEntry => ({ kind: 'chart', chart: entry }) as LibraryEntry),
      currentIndex: 0,
    };
    const images = new BeatorajaSelectChartImages(ctx);
    return {
      ctx,
      images,
      textures,
      alive: () => textures.filter((texture) => !texture.destroyed).length,
      /** Moves the cursor to a chart, as a frame does, without waiting for its decode. */
      moveTo(index: number): Texture | undefined {
        ctx.currentIndex = index;
        images.refreshChartImagesForFocus(charts[index]);
        return images.resolveChartImageForFocus(-102);
      },
      /** The banner of the focused chart once it has landed. */
      async land(): Promise<Texture | undefined> {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
        return images.resolveChartImageForFocus(-102);
      },
    };
  }

  test('stay bounded while the cursor walks a library, and go with the screen', async () => {
    const { images, textures, alive, moveTo, land } = library(100);
    for (let index = 0; index < 100; index += 1) {
      moveTo(index);
      const banner = await land();
      expect(banner?.destroyed).toBe(false);
      expect(alive()).toBeLessThanOrEqual(24);
    }
    // Every banner was decoded and shown, and the last ones are kept: going back to one shows it at once.
    expect(textures).toHaveLength(100);
    expect(alive()).toBe(24);
    expect(moveTo(98)).toBe(textures[98]);
    images.dispose();
    expect(alive()).toBe(0);
  });

  test('decode again into a live texture when the cursor returns to a chart let go', async () => {
    const { ctx, textures, moveTo, land } = library(40);
    moveTo(0);
    const first = (await land())!;
    const firstSource = first.source;
    for (let index = 1; index < 40; index += 1) {
      moveTo(index);
      await land();
    }
    expect(first.destroyed).toBe(true);
    expect(firstSource.destroyed).toBe(true);

    // Nothing shows while the image decodes again, rather than the destroyed texture.
    expect(moveTo(0)).toBeUndefined();
    const again = (await land())!;
    expect(ctx.decodeChartImages).toHaveBeenCalledTimes(41);
    expect(again).toBe(textures[40]);
    expect(again).not.toBe(first);
    expect(again.destroyed).toBe(false);
    // The same bytes, but a source of its own with what the renderer reads of it.
    expect(again.source).not.toBe(firstSource);
    expect(again.source.uid).not.toBe(firstSource.uid);
    expect(again.source.destroyed).toBe(false);
    expect(again.source.resource).toBeInstanceOf(FakeBitmap);
    expect(again.source.style).toBeDefined();
  });

  test("never lose the focused chart's while the others' land", async () => {
    const { images, alive, ctx, moveTo, land } = library(60);
    moveTo(0);
    const shown = (await land())!;
    // The cursor passed over the other charts without a frame that drew chart 0 again, and came back before they landed.
    for (let index = 1; index < 60; index += 1) {
      const { chart: passed } = ctx.entries[index] as Extract<LibraryEntry, { kind: 'chart' }>;
      images.refreshChartImagesForFocus(passed);
    }
    expect(await land()).toBe(shown);
    expect(shown.destroyed).toBe(false);
    expect(alive()).toBe(24);
  });
});
