import { LR2_SPECIAL_GRAPHIC, loadLR2SkinFromSourceFiles, type LR2Skin } from '@be-music/skin-lr2';
import { Texture, type Container } from 'pixi.js';
import { beforeAll, describe, expect, test } from 'vite-plus/test';
import { BLACK_TEXTURE } from '../../stage/solid-textures.ts';
import { listLR2SceneElements, resolveLR2SceneDestination, type LR2SceneContext } from './scene-elements.ts';
import { LR2SkinText } from './skin-text.ts';
import { drawFrame, measureTextsWithoutCanvas } from './test-support.ts';

beforeAll(measureTextsWithoutCanvas);

/** The end of a `#DST_*` row after its height: acc, a, r, g, b, blend, filter, angle, center, loop, timer, op1-3. */
const dstTail = (timer = 0, op = 0): string => `0,255,255,255,255,1,0,0,0,0,${timer},${op},0,0`;

function load(...lines: string[]): LR2Skin {
  const csv = ['#IMAGE,sheet.png', ...lines].join('\n');
  return loadLR2SkinFromSourceFiles(new Map([['skin/main.csv', new TextEncoder().encode(csv)]]))!;
}

function contextOf(skin: LR2Skin, state: Partial<LR2SceneContext['state']> = {}, activeTimers = [0]): LR2SceneContext {
  return {
    skin,
    state: { ops: new Set(), number: () => 0, text: () => '', slider: () => 0, ...state },
    textures: new Map([
      ['sheet.png', new Texture({ source: Texture.EMPTY.source })],
      [LR2_SPECIAL_GRAPHIC.BLACK, BLACK_TEXTURE],
    ]),
    text: new LR2SkinText([]),
    elapsedSinceTimer: () => 0,
    timerActive: (timer) => activeTimers.includes(timer),
  };
}

/** What a frame of the skin's elements shows, bottom first. */
function drawElements(skin: LR2Skin, ctx: LR2SceneContext): Container[] {
  return drawFrame((slice) => {
    for (const element of listLR2SceneElements(skin)) element.draw(ctx, slice);
  });
}

function draw(skin: LR2Skin, ctx: LR2SceneContext): string[] {
  return drawElements(skin, ctx).map((node) => node.label.replace(/[[ ].*/, ''));
}

describe('listLR2SceneElements', () => {
  test('draws every kind of element in the order the skin declares them', () => {
    const skin = load(
      '#SRC_SLIDER,0,0,0,0,1,1,1,1,0,0,1,100,1,0',
      `#DST_SLIDER,0,0,0,0,10,10,${dstTail()}`,
      '#SRC_BARGRAPH,0,0,0,0,1,1,1,1,0,0,10,0',
      `#DST_BARGRAPH,0,0,0,0,10,10,${dstTail()}`,
      '#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0',
      `#DST_IMAGE,0,0,0,0,10,10,${dstTail()}`,
      '#SRC_BUTTON,0,0,0,0,1,1,1,1,0,0,42,1,0,0',
      `#DST_BUTTON,0,0,0,0,10,10,${dstTail()}`,
      '#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0',
      `#DST_IMAGE,0,0,0,0,10,10,${dstTail()}`,
    );
    expect(draw(skin, contextOf(skin, { bargraph: () => 0.5 }))).toEqual([
      'slider',
      'bargraph',
      'image',
      'button',
      'image',
    ]);
  });

  test('draws a text over the elements declared before it and under those after', () => {
    const skin = load(
      '#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0',
      `#DST_IMAGE,0,0,0,0,10,10,${dstTail()}`,
      '#SRC_TEXT,0,0,10,0,0',
      `#DST_TEXT,0,0,0,0,100,10,${dstTail()}`,
      '#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0',
      `#DST_IMAGE,0,0,0,0,10,10,${dstTail()}`,
    );
    expect(draw(skin, contextOf(skin, { text: () => 'Title' }))).toEqual(['image', 'text', 'image']);
    expect(draw(skin, contextOf(skin))).toEqual(['image', 'image']);
  });

  test("places a view's own elements among the skin's", () => {
    const skin = load('#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0', `#DST_IMAGE,0,0,0,0,10,10,${dstTail()}`);
    const order = skin.images[0]!.declarationOrder;
    const own = [order + 1, order - 1].map((at) => ({ order: at, draw: () => undefined }));
    expect(listLR2SceneElements(skin, own).map((element) => element.order)).toEqual([order - 1, order, order + 1]);
  });

  test('leaves out an element without a value, a button wider than its cells keeping the last one', () => {
    const skin = load(
      '#SRC_NUMBER,0,0,0,0,10,1,10,1,0,0,71,0,3',
      `#DST_NUMBER,0,0,0,0,10,10,${dstTail()}`,
      '#SRC_BUTTON,0,0,0,0,1,1,1,1,0,0,42,1,3,0',
      `#DST_BUTTON,0,0,0,0,10,10,${dstTail()}`,
    );
    const ctx = contextOf(skin, { number: () => undefined, button: () => 9 });
    // The button names panel 3, which limits its clicks alone.
    expect(drawElements(skin, ctx).map((node) => node.label)).toEqual(['button[type=42,state=0]']);
  });

  test('fills an image of the black graphic (`gr` 110) with black', () => {
    const skin = load('#SRC_IMAGE,0,110,0,0,1,1,1,1,0,0', `#DST_IMAGE,0,0,5,6,70,80,${dstTail()}`);
    expect(drawElements(skin, contextOf(skin))[0]).toMatchObject({
      texture: BLACK_TEXTURE,
      x: 5,
      y: 6,
      width: 70,
      height: 80,
    });
  });
});

describe("the elements of beatoraja's dialect", () => {
  const imageSet = [
    '#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0',
    '#IMAGESET,0,0,0,0,8,8,1,1',
    '#IMAGESET,1,0,8,0,8,8,1,1',
    '#SRC_IMAGESET,0,0,301,2,0,1',
    `#DST_IMAGE,0,0,0,0,10,10,${dstTail()}`,
  ];

  test('shows the picture of a set that its value picks', () => {
    const skin = load(...imageSet);
    const labels = (value: number): string[] => {
      const ctx = contextOf(skin, { button: (type) => (type === 301 ? value : undefined) });
      return drawElements(skin, ctx).map((node) => node.label);
    };
    expect(labels(1)).toEqual(['imageset[ref=301]']);
    expect(labels(-1)).toEqual([]);
  });

  test('moves a slider and fills a bar by a number between two values', () => {
    const skin = load(
      '#SRC_SLIDER_REFNUMBER,0,0,0,0,1,1,1,1,0,0,1,100,10,1,0,200',
      `#DST_SLIDER,0,0,0,0,10,10,${dstTail()}`,
      '#SRC_BARGRAPH_REFNUMBER,0,0,0,0,1,1,1,1,0,0,10,0,0,200',
      `#DST_BARGRAPH,0,0,0,0,40,10,${dstTail()}`,
    );
    const ctx = contextOf(skin, { number: (num) => (num === 10 ? 50 : undefined), slider: () => 1 });
    expect(drawElements(skin, ctx).map(({ x, width }) => [x, width])).toEqual([
      [25, 10],
      [0, 10],
    ]);
  });

  test("moves a destination by the player's offset", () => {
    const skin = load(
      '#CUSTOMOFFSET,Panel,40',
      '#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0',
      `#DST_IMAGE,0,0,0,50,10,10,${dstTail()},40`,
    );
    const ctx = contextOf({ ...skin, config: { offsets: { 40: { x: 7, y: 5 } } } });
    expect(resolveLR2SceneDestination(ctx, skin.images[0]!)).toMatchObject({ x: 7, y: 45 });
  });
});

describe('resolveLR2SceneDestination', () => {
  test('gives nothing while an op, the timer or the rows hide the element', () => {
    const elementWith = (time: number, tail: string) =>
      load('#SRC_IMAGE,0,0,0,0,1,1,1,1,0,0', `#DST_IMAGE,0,${time},0,0,10,10,${tail}`);
    const shown = (skin: LR2Skin, ops: number[], timers: number[]): boolean =>
      resolveLR2SceneDestination(contextOf(skin, { ops: new Set(ops) }, timers), skin.images[0]!) !== undefined;
    const gated = elementWith(0, dstTail(11, 5));
    expect(shown(gated, [5], [0, 11])).toBe(true);
    expect(shown(gated, [], [0, 11])).toBe(false);
    expect(shown(gated, [5], [0])).toBe(false);
    // Before its first row.
    expect(shown(elementWith(500, dstTail()), [], [0])).toBe(false);
  });
});
