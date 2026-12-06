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

const { LR2ChartGraphicTextureStore } = await import('./scene-textures.ts');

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
});
