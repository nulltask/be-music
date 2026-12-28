import { LR2_SPECIAL_GRAPHIC } from '@be-music/skin-lr2';
import type { Texture } from 'pixi.js';
import { beforeEach, describe, expect, test, vi } from 'vite-plus/test';
import { makeChartWith } from '../../../../player-scene-model/src/test-support/library.ts';
import type { BrowserAssetSource } from '../../collection/types.ts';

const mocks = vi.hoisted(() => ({
  loadTextureFromBytes: vi.fn(async (path: string) => ({ label: path }) as unknown as Texture),
}));

vi.mock('./textures.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./textures.ts')>()),
  loadTextureFromBytes: mocks.loadTextureFromBytes,
}));

const { LR2ChartGraphicTextureStore, loadLR2ChartImage } = await import('./scene-textures.ts');

const SOURCE: BrowserAssetSource = {
  id: 'src',
  kind: 'directory',
  label: 'src',
  files: new Map([
    ['track/banner.png', new Uint8Array([1])],
    ['track/other.png', new Uint8Array([2])],
  ]),
};

function chart(id: string, banner: string) {
  const entry = makeChartWith(id, 'track', { chartPath: `track/${id}.bms` }, { sourceId: SOURCE.id });
  entry.chart.metadata.banner = banner;
  return entry;
}

beforeEach(() => mocks.loadTextureFromBytes.mockClear());

describe('LR2ChartGraphicTextureStore', () => {
  test('shares the texture of a file between the charts naming it, so the banner stays shown', async () => {
    const store = new LR2ChartGraphicTextureStore();
    const normal = chart('normal', 'banner.png');
    const hyper = chart('hyper', 'BANNER.PNG');
    expect(store.resolveFromSource(SOURCE, normal, LR2_SPECIAL_GRAPHIC.BANNER, () => undefined)).toBeUndefined();
    await vi.waitFor(() =>
      expect(store.resolveFromSource(SOURCE, normal, LR2_SPECIAL_GRAPHIC.BANNER, () => undefined)).toBeDefined(),
    );
    const texture = store.resolveFromSource(SOURCE, normal, LR2_SPECIAL_GRAPHIC.BANNER, () => undefined);
    expect(store.resolveFromSource(SOURCE, hyper, LR2_SPECIAL_GRAPHIC.BANNER, () => undefined)).toBe(texture);
    expect(mocks.loadTextureFromBytes).toHaveBeenCalledTimes(1);
  });

  test('loads another file for a chart naming another banner', async () => {
    const store = new LR2ChartGraphicTextureStore();
    const normal = chart('normal', 'banner.png');
    const other = chart('other', 'other.png');
    store.resolveFromSource(SOURCE, normal, LR2_SPECIAL_GRAPHIC.BANNER, () => undefined);
    await vi.waitFor(() => expect(mocks.loadTextureFromBytes).toHaveBeenCalledTimes(1));
    expect(store.resolveFromSource(SOURCE, other, LR2_SPECIAL_GRAPHIC.BANNER, () => undefined)).toBeUndefined();
    await vi.waitFor(() => expect(mocks.loadTextureFromBytes).toHaveBeenCalledTimes(2));
  });

  test('tries a file it cannot load once, not on every frame', async () => {
    const store = new LR2ChartGraphicTextureStore();
    const draw = (entry: ReturnType<typeof chart>) =>
      store.resolveFromSource(SOURCE, entry, LR2_SPECIAL_GRAPHIC.BANNER, () => undefined);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    mocks.loadTextureFromBytes.mockResolvedValueOnce(undefined as unknown as Texture);
    mocks.loadTextureFromBytes.mockRejectedValueOnce(new Error('broken'));
    for (const entry of [chart('empty', 'banner.png'), chart('broken', 'other.png')]) {
      for (let frame = 0; frame < 3; frame += 1) {
        expect(draw(entry)).toBeUndefined();
        await settle();
      }
    }
    expect(mocks.loadTextureFromBytes).toHaveBeenCalledTimes(2);
  });

  test('frees the graphics drawn longest ago, and loads them again when they come back', async () => {
    const names = Array.from({ length: 30 }, (_, index) => `banner${index}.png`);
    const source = { ...SOURCE, files: new Map(names.map((name) => [`track/${name}`, new Uint8Array([1])])) };
    const destroyed: string[] = [];
    mocks.loadTextureFromBytes.mockImplementation(
      async (path: string) => ({ label: path, destroy: () => destroyed.push(path) }) as unknown as Texture,
    );
    const store = new LR2ChartGraphicTextureStore();
    const draw = (name: string) =>
      store.resolveFromSource(source, chart(name, name), LR2_SPECIAL_GRAPHIC.BANNER, () => undefined);
    for (const name of names) {
      draw(name);
      await vi.waitFor(() => expect(draw(name)).toBeDefined());
      // The first one is drawn all along.
      expect(draw(names[0]!)).toBeDefined();
    }
    expect(destroyed).toEqual(names.slice(1, 7));
    expect(draw(names[1]!)).toBeUndefined();
    await vi.waitFor(() => expect(draw(names[1]!)).toBeDefined());
    store.dispose();
    expect(new Set(destroyed)).toEqual(new Set(names));
  });
});

describe('loadLR2ChartImage', () => {
  beforeEach(() => {
    mocks.loadTextureFromBytes.mockReset();
    mocks.loadTextureFromBytes.mockImplementation(async (path: string) => ({ label: path }) as unknown as Texture);
  });

  test("decodes an image next to the chart, under another extension than the chart's too", async () => {
    expect((await loadLR2ChartImage(SOURCE, 'track/a.bms', 'banner.png'))?.label).toBe('banner.png');
    expect(await loadLR2ChartImage(SOURCE, 'track/a.bms', 'banner.bmp')).toBeDefined();
  });

  test('gives nothing for an image that is missing, unreadable or malformed', async () => {
    const unreadable = Object.assign(new File([], 'back.png'), {
      arrayBuffer: () => Promise.reject(new Error('HTTP 404')),
    });
    const source = { ...SOURCE, files: new Map([...SOURCE.files, ['track/back.png', unreadable] as const]) };
    expect(await loadLR2ChartImage(source, 'track/a.bms', 'missing.png')).toBeUndefined();
    expect(await loadLR2ChartImage(source, 'track/a.bms', 'back.png')).toBeUndefined();
    expect(mocks.loadTextureFromBytes).not.toHaveBeenCalled();
    mocks.loadTextureFromBytes.mockRejectedValueOnce(new Error('malformed'));
    expect(await loadLR2ChartImage(source, 'track/a.bms', 'banner.png')).toBeUndefined();
  });
});
