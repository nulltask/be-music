import { LR2_SPECIAL_GRAPHIC, type LR2ImageRect, type LR2Skin } from '@be-music/skin-lr2';
import { describe, expect, test } from 'vite-plus/test';
import { Texture } from 'pixi.js';
import { BLACK_TEXTURE } from '../../stage/solid-textures.ts';
import {
  collectPlaySkinTexturePaths,
  collectSceneSkinTexturePaths,
  collectSelectSkinTexturePaths,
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
      ...barLayout,
    },
  } as unknown as LR2Skin;
}

function expectTexturePaths(paths: Set<string>, expected: string[]): void {
  expect([...paths].sort()).toEqual([...expected].sort());
}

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
      },
    });

    expectTexturePaths(collectSelectSkinTexturePaths(skin), [
      'bar-body.png',
      'bar-flash.png',
      'bar-lamp.png',
      'bar-level.png',
      'bar-my-lamp.png',
      'bar-rank.png',
      'bar-rival-lamp.png',
      'bar-rival.png',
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
