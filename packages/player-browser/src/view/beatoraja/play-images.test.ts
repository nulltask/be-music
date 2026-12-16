import { createEmptyJSON } from '@be-music/chart-source';
import { Texture } from 'pixi.js';
import { expect, test, vi } from 'vite-plus/test';
import { BeatorajaViewChartImages } from './scene-frame.ts';

vi.mock('../../skin/beatoraja/chart-images.ts', () => ({
  loadBeatorajaChartImages: async () => ({
    stageFile: Texture.WHITE,
    banner: Texture.EMPTY,
    readyFile: new Texture({ label: 'ready' }),
  }),
  loadBeatorajaChartImage: async (_path: string, name: string) => new Texture({ label: name }),
}));

vi.mock('../../skin/beatoraja/pomyu-chara.ts', () => ({
  loadBeatorajaPomyuChara: async () => ({ textures: new Map([['pattern', new Texture({ label: 'pattern' })]]) }),
}));

const chart = { chart: createEmptyJSON(), chartPath: 'chart.bms' };

test('prepares the chart images, load-screen images and character sheets before a motion uses them', async () => {
  const images = new BeatorajaViewChartImages(chart, undefined, undefined, { pomyuChara: true });
  await images.load();
  expect([...images.textures()]).toEqual([
    Texture.WHITE,
    undefined,
    Texture.EMPTY,
    undefined,
    expect.objectContaining({ label: 'ready' }),
    expect.objectContaining({ label: 'pattern' }),
  ]);
});

test('prepares every NONSTOP background while the clock is still on the first stage', async () => {
  const images = new BeatorajaViewChartImages(
    chart,
    { id: 'chart', kind: 'directory', label: 'Chart', files: new Map() },
    {
      stages: [
        { windowStart: 0, backBMP: 'first' },
        { windowStart: 20, backBMP: 'second' },
      ],
      currentSeconds: () => 0,
    },
  );
  await images.load();
  expect([...images.textures()].slice(-2).map((texture) => texture?.label)).toEqual(['first', 'second']);
});
