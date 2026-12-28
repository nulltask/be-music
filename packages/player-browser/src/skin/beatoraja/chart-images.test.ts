import { createEmptyJSON } from '@be-music/chart-source';
import { Texture } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { BrowserAssetSource } from '../../collection/types.ts';
import { loadBeatorajaChartImage, loadBeatorajaChartImages, resolveBeatorajaChartImage } from './chart-images.ts';

const decoded = vi.hoisted(() => [] as string[]);

vi.mock('../lr2/textures.ts', () => ({
  loadTextureFromBytes: vi.fn(async (path: string, bytes: Uint8Array) => {
    decoded.push(path);
    if (bytes[0] === 0) throw new Error('malformed');
    return { label: path } as unknown as Texture;
  }),
}));

function source(paths: Record<string, number>): BrowserAssetSource {
  return {
    id: 'source',
    kind: 'directory',
    label: 'Source',
    files: new Map(Object.entries(paths).map(([path, byte]) => [path, new Uint8Array([byte])])),
  };
}

function chart(chartPath: string, images: { stageFile?: string; backBMP?: string; banner?: string }) {
  const json = createEmptyJSON('bms');
  Object.assign(json.metadata, images);
  return { chart: json, chartPath };
}

const labelOf = (texture: Texture | undefined): string | undefined => texture?.label;

describe('resolveBeatorajaChartImage', () => {
  it('maps synthetic chart image ids to supplied textures', () => {
    const stageFile = Texture.EMPTY;
    const backBMP = Texture.WHITE;
    const banner = Texture.EMPTY;

    expect(resolveBeatorajaChartImage({ stageFile, backBMP, banner }, -100)).toBe(stageFile);
    expect(resolveBeatorajaChartImage({ stageFile, backBMP, banner }, -101)).toBe(backBMP);
    expect(resolveBeatorajaChartImage({ stageFile, backBMP, banner }, -102)).toBe(banner);
    expect(resolveBeatorajaChartImage({ stageFile }, -999)).toBeUndefined();
    expect(resolveBeatorajaChartImage(undefined, -100)).toBeUndefined();
  });

  it("shows KaleidBeat's load-screen image for a play's phase in the stage file's slot", () => {
    const stageFile = { label: 'stage' } as unknown as Texture;
    const loadingFile = { label: 'loading' } as unknown as Texture;
    const readyFile = { label: 'ready' } as unknown as Texture;
    const images = { stageFile, loadingFile, readyFile };
    expect(resolveBeatorajaChartImage(images, -100, 'loading')).toBe(loadingFile);
    expect(resolveBeatorajaChartImage(images, -100, 'ready')).toBe(readyFile);
    expect(resolveBeatorajaChartImage({ stageFile, loadingFile }, -100, 'ready')).toBe(stageFile);
    // Outside a play the stage file's slot shows the stage file.
    expect(resolveBeatorajaChartImage(images, -100)).toBe(stageFile);
  });
});

describe('loadBeatorajaChartImages', () => {
  beforeEach(() => {
    decoded.length = 0;
  });

  it("decodes the stage file, back image and banner from the chart's folder", async () => {
    const images = await loadBeatorajaChartImages(
      chart('song/chart.bms', { stageFile: 'stage.png', backBMP: '/back.png', banner: 'banner.png' }),
      source({ 'song/stage.png': 1, 'song/back.png': 1, 'song/banner.png': 1 }),
    );
    expect(labelOf(images.stageFile)).toBe('song/stage.png');
    expect(labelOf(images.backBMP)).toBe('song/back.png');
    expect(labelOf(images.banner)).toBe('song/banner.png');
  });

  it("falls back to the source's root, and leaves out an image it lacks or cannot decode", async () => {
    const images = await loadBeatorajaChartImages(
      chart('song/chart.bms', { stageFile: 'stage.png', backBMP: 'broken.png', banner: 'missing.png' }),
      source({ 'stage.png': 1, 'song/broken.png': 0 }),
    );
    expect(labelOf(images.stageFile)).toBe('stage.png');
    expect(images).not.toHaveProperty('backBMP');
    expect(images).not.toHaveProperty('banner');
    expect(decoded).toEqual(['stage.png', 'song/broken.png']);
  });

  it.each([
    ['named in another case', 'song/chart.bms', 'STAGE.PNG', 'song/stage.png'],
    ['kept under another extension', 'song/chart.bms', 'stage.bmp', 'song/stage.png'],
    ['named with a backslash', 'song/chart.bms', 'images\\stage.png', 'song/images/stage.png'],
    ['one folder up from the chart', 'pack/song/extra/chart.bms', 'stage.png', 'pack/song/stage.png'],
  ])('finds an image %s, as the other skin families do', async (_name, chartPath, named, file) => {
    const files = source({ [file]: 1 });
    const images = await loadBeatorajaChartImages(chart(chartPath, { stageFile: named }), files);
    expect(labelOf(images.stageFile)).toBe(file);
    // The stages of a NONSTOP play load their back images one by one.
    expect(labelOf(await loadBeatorajaChartImage(chartPath, named, files))).toBe(file);
  });

  it('leaves out an image that is listed but cannot be read, as on a Bemuse server without it', async () => {
    const files = source({ 'song/stage.png': 1 });
    const unreadable = Object.assign(new File([], 'back.png'), {
      arrayBuffer: () => Promise.reject(new Error('HTTP 404')),
    });
    const images = await loadBeatorajaChartImages(
      chart('song/chart.bms', { stageFile: 'stage.png', backBMP: 'back.png', banner: 'banner.png' }),
      { ...files, files: new Map([...files.files, ['song/back.png', unreadable], ['song/banner.png', unreadable]]) },
    );
    expect(labelOf(images.stageFile)).toBe('song/stage.png');
    expect(images).not.toHaveProperty('backBMP');
    expect(images).not.toHaveProperty('banner');
  });

  it('decodes the load-screen images only when asked', async () => {
    const json = chart('song/chart.bmc', { stageFile: 'stage.png' });
    Object.assign(json.chart.bms, { loadingFile: 'loading.gif', readyFile: 'ready.png' });
    const files = source({ 'song/stage.png': 1, 'song/loading.gif': 1, 'song/ready.png': 1 });
    const play = await loadBeatorajaChartImages(json, files, { loadScreens: true });
    expect(labelOf(play.loadingFile)).toBe('song/loading.gif');
    expect(labelOf(play.readyFile)).toBe('song/ready.png');
    const decide = await loadBeatorajaChartImages(json, files);
    expect(decide).not.toHaveProperty('loadingFile');
    expect(decide).not.toHaveProperty('readyFile');
  });

  it('loads nothing without a source or for a chart without images', async () => {
    expect(await loadBeatorajaChartImages(chart('chart.bms', { stageFile: 'stage.png' }), undefined)).toEqual({});
    expect(await loadBeatorajaChartImages(chart('chart.bms', {}), source({ 'stage.png': 1 }))).toEqual({});
    expect(decoded).toEqual([]);
  });
});
