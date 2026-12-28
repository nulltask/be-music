import { LR2_SPECIAL_GRAPHIC, type LR2ImageRect, type LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import { ImageSource, Texture } from 'pixi.js';
import { BLACK_TEXTURE } from '../../stage/solid-textures.ts';
import {
  collectPlaySkinTexturePaths,
  collectResultSkinTexturePaths,
  collectSceneSkinTexturePaths,
  collectSelectSkinTexturePaths,
  listPlaySkinTextures,
  LR2SkinTextureStore,
} from './scene-textures.ts';

function source(imagePath: string): LR2ImageRect {
  return {
    imagePath,
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    divx: 1,
    divy: 1,
    cycle: 0,
    timer: 0,
  };
}

function element(imagePath: string): { source: LR2ImageRect } {
  return { source: source(imagePath) };
}

function skinWith(overrides: { barLayout?: Record<string, unknown>; [key: string]: unknown } = {}): LR2Skin {
  const { barLayout, ...skinOverrides } = overrides;
  return {
    images: [],
    numbers: [],
    bargraphs: [],
    sliders: [],
    buttons: [],
    onMouseElements: [],
    mouseCursors: [],
    judges: {},
    judges2P: {},
    nowCombos: [],
    grooveGauges: [],
    gaugeCharts: [],
    scoreCharts: [],
    judgeLines: [],
    measureLines: [],
    notes: {},
    ...skinOverrides,
    barLayout: {
      bodies: [],
      slots: [],
      center: 0,
      levels: [],
      lamps: [],
      ranks: [],
      rivalIndicators: [],
      myLamps: [],
      rivalLamps: [],
      labels: [],
      trophies: [],
      ...barLayout,
    },
  } as unknown as LR2Skin;
}

function expectTexturePaths(paths: Set<string>, expected: string[]): void {
  expect([...paths].sort()).toEqual([...expected].sort());
}

describe('collectResultSkinTexturePaths', () => {
  const skin = {
    images: [element('frame.png')],
    gaugeCharts: [element('gauge-graph.png')],
    scoreCharts: [element('score-graph.png')],
    grooveGauges: [element('gauge.png')],
  };

  test("collects the pictures of the gauge and score graphs beside the scene's", () => {
    const paths = collectResultSkinTexturePaths(skinWith(skin));
    expectTexturePaths(paths, ['frame.png', 'gauge-graph.png', 'score-graph.png']);
  });

  test('leaves out a graph that names no picture', () => {
    const paths = collectResultSkinTexturePaths(skinWith({ ...skin, gaugeCharts: [element('')] }));
    expectTexturePaths(paths, ['frame.png', 'score-graph.png']);
  });

  test("adds the final gauge's in beatoraja's dialect", () => {
    const paths = collectResultSkinTexturePaths(skinWith({ ...skin, dialect: 'beatoraja' }));
    expectTexturePaths(paths, ['frame.png', 'gauge-graph.png', 'gauge.png', 'score-graph.png']);
  });
});

describe('collectSceneSkinTexturePaths', () => {
  test('collects every kind of element a scene draws, and no special graphic', () => {
    const skin = skinWith({
      images: [element('image.png'), element(LR2_SPECIAL_GRAPHIC.BANNER)],
      numbers: [element('number.png')],
      bargraphs: [element('bargraph.png'), element(LR2_SPECIAL_GRAPHIC.WHITE)],
      sliders: [element('slider.png'), element(LR2_SPECIAL_GRAPHIC.STAGEFILE)],
      buttons: [element('button.png')],
      dialectElements: { imageSets: [{ sources: [source('set-0.png'), undefined, source('set-2.png')] }] },
    });

    expectTexturePaths(collectSceneSkinTexturePaths(skin), [
      'bargraph.png',
      'button.png',
      'image.png',
      'set-0.png',
      'set-2.png',
      'number.png',
      'slider.png',
    ]);
  });
});

describe('collectPlaySkinTexturePaths', () => {
  test('adds the judges, combos, gauges, lines and notes of a play', () => {
    const skin = skinWith({
      images: [element('image.png')],
      judges: { perfect: element('judge-1p.png') },
      judges2P: { emptyPoor: element('judge-2p.png') },
      nowCombos: [element('combo.png')],
      grooveGauges: [element('gauge.png')],
      judgeLines: [element('judge-line.png')],
      measureLines: [element('line.png')],
      notes: { note: [source('note.png')], mine: undefined },
      dialectElements: { covers: [element('cover.png')], guideLines: [element('bpm-line.png')] },
    });

    expectTexturePaths(collectPlaySkinTexturePaths(skin), [
      'bpm-line.png',
      'combo.png',
      'cover.png',
      'gauge.png',
      'image.png',
      'judge-1p.png',
      'judge-2p.png',
      'judge-line.png',
      'line.png',
      'note.png',
    ]);
  });
});

describe('LR2SkinTextureStore', () => {
  test('holds the black and white images, also after it is cleared', () => {
    const store = new LR2SkinTextureStore();
    expect(store.get(LR2_SPECIAL_GRAPHIC.BLACK)).toBe(BLACK_TEXTURE);
    store.clear();
    expect(store.get(LR2_SPECIAL_GRAPHIC.BLACK)).toBe(BLACK_TEXTURE);
    expect(store.get(LR2_SPECIAL_GRAPHIC.WHITE)).toBe(Texture.WHITE);
    expect(BLACK_TEXTURE.destroyed).toBe(false);
  });
});

describe('collectSelectSkinTexturePaths', () => {
  test('collects song-select chrome and bar texture groups', () => {
    const skin = skinWith({
      images: [element('image.png'), element(LR2_SPECIAL_GRAPHIC.BACKBMP)],
      numbers: [element('number.png')],
      bargraphs: [element('bargraph.png')],
      sliders: [element('slider.png')],
      buttons: [element('button.png')],
      onMouseElements: [element('on-mouse.png')],
      mouseCursors: [element('cursor.png')],
      barLayout: {
        bodies: [element('bar-body.png')],
        levels: [element('bar-level.png')],
        lamps: [element('bar-lamp.png')],
        ranks: [element('bar-rank.png')],
        flash: element('bar-flash.png'),
        rivalIndicators: [element('bar-rival.png')],
        myLamps: [element('bar-my-lamp.png')],
        rivalLamps: [element('bar-rival-lamp.png')],
        labels: [element('bar-label.png')],
        trophies: [element('bar-trophy.png')],
        graph: element('bar-graph.png'),
      },
    });

    expectTexturePaths(collectSelectSkinTexturePaths(skin), [
      'bar-body.png',
      'bar-flash.png',
      'bar-graph.png',
      'bar-label.png',
      'bar-lamp.png',
      'bar-level.png',
      'bar-my-lamp.png',
      'bar-rank.png',
      'bar-rival-lamp.png',
      'bar-rival.png',
      'bar-trophy.png',
      'bargraph.png',
      'button.png',
      'cursor.png',
      'image.png',
      'number.png',
      'on-mouse.png',
      'slider.png',
    ]);
  });
});

describe('listPlaySkinTextures', () => {
  test('lists each image and font sheet as its elements filter it, and notes unfiltered', () => {
    const image = (): Texture =>
      new Texture({
        source: new ImageSource({ resource: { width: 8, height: 8 } as unknown as ImageBitmap, scaleMode: 'nearest' }),
      });
    const sharp = image();
    const both = image();
    const smooth = image();
    const note = image();
    const sheet = image();
    const drawn = (path: string, ...filters: number[]) => ({
      ...element(path),
      keyframes: filters.map((filter) => ({ filter })),
    });
    const skin = skinWith({
      images: [drawn('sharp.png', 0, 0), drawn('both.png', 0), drawn('missing.png', 1)],
      numbers: [drawn('both.png', 1), drawn('smooth.png', 1)],
      notes: { note: Object.assign([], { 1: source('note.png') }) },
      texts: [{ font: 2, keyframes: [{ filter: 1 }] }],
    });
    const listed = listPlaySkinTextures(
      skin,
      new Map(Object.entries({ 'sharp.png': sharp, 'both.png': both, 'smooth.png': smooth, 'note.png': note })),
      new Map([[2, { font: {} as never, textures: new Map([[0, sheet]]) }]]),
    );
    const modes = [...listed].map((texture) => [texture.source.resource, texture.source.scaleMode]);
    expect(modes).toEqual([
      [sharp.source.resource, 'nearest'],
      [both.source.resource, 'nearest'],
      [both.source.resource, 'linear'],
      [smooth.source.resource, 'linear'],
      [note.source.resource, 'nearest'],
      [sheet.source.resource, 'linear'],
    ]);
  });
});
