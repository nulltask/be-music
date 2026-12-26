import { parseChart } from '@be-music/chart-parser';
import type { LibraryChart, LibraryEntry } from '@be-music/player-scene-model';
import type { Texture } from 'pixi.js';
import { describe, expect, test, vi } from 'vite-plus/test';
import { makeChartWith } from '../../../../../player-scene-model/src/test-support/library.ts';
import type { BeatorajaChartImages } from '../../../skin/beatoraja/chart-images.ts';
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
    finishHyper!({ banner: { label: 'hyper' } as unknown as Texture });
    await Promise.resolve();
    expect(images.resolveChartImageForFocus(-102)).toBe(normalBanner);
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
