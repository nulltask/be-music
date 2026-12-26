import { describe, expect, test } from 'vite-plus/test';
import { Container, Graphics, Point } from 'pixi.js';
import { renderShutter } from './playfield/shutter.ts';
import { orderLaneCover, orderBGALayer, playEndingFadeAlpha } from './play-frame.ts';

describe('playEndingFadeAlpha', () => {
  test('fades from 1 to 0 over the fade-out, and stays at 1 without one', () => {
    expect(playEndingFadeAlpha(0, 1000)).toBe(1);
    expect(playEndingFadeAlpha(250, 1000)).toBe(0.75);
    expect(playEndingFadeAlpha(2000, 1000)).toBe(0);
    expect(playEndingFadeAlpha(500, 0)).toBe(1);
  });
});

describe('orderBGALayer', () => {
  test('moves the BGA over the skin while it overflows, and back under it after', () => {
    const parent = new Container();
    const [background, bga, skin, notes] = [new Container(), new Container(), new Container(), new Container()];
    parent.addChild(background, bga, skin, notes);
    orderBGALayer(parent, bga, skin, true);
    expect(parent.children).toEqual([background, skin, bga, notes]);
    orderBGALayer(parent, bga, skin, true);
    expect(parent.children).toEqual([background, skin, bga, notes]);
    orderBGALayer(parent, bga, skin, false);
    expect(parent.children).toEqual([background, bga, skin, notes]);
  });

  test('leaves layers that are not mounted alone', () => {
    const parent = new Container();
    const skin = new Container();
    parent.addChild(skin);
    expect(() => orderBGALayer(parent, new Container(), skin, true)).not.toThrow();
  });
});

test('overflow draws over covers and clips notes only inside SUD+, HID+ and LIFT', () => {
  const designRoot = new Container(),
    bgaLayer = new Container(),
    skin = new Container(),
    noteLayer = new Container(),
    shutterLayer = new Graphics(),
    overflowCoverMask = new Graphics();
  designRoot.addChild(bgaLayer, skin, noteLayer, shutterLayer, overflowCoverMask);
  const ctx = { designRoot, bgaLayer, noteLayer, shutterLayer, overflowCoverMask };
  const play = {
    laneX: new Map([['11', { x: 10, w: 50, top: 0, bottom: 100 }]]),
    resolveLaneCovers: () => [{ side: '1P', sudden: 0.2, hidden: 0.2, lift: 0.1 }],
  };
  renderShutter(
    { ...ctx, play, drawsLift: true, playfieldSkin: {} } as unknown as Parameters<typeof renderShutter>[0],
    overflowCoverMask,
  );
  for (let frame = 0; frame < 2; frame++) {
    orderBGALayer(designRoot, bgaLayer, skin, true);
    orderLaneCover(ctx, true);
    expect(designRoot.children).toEqual([skin, shutterLayer, bgaLayer, noteLayer, overflowCoverMask]);
    expect(noteLayer.mask).toBe(overflowCoverMask);
  }
  expect([10, 35, 75, 95].map((y) => overflowCoverMask.containsPoint(new Point(20, y)))).toEqual([
    true,
    false,
    true,
    true,
  ]);
  expect(overflowCoverMask.containsPoint(new Point(80, 10))).toBe(false);
  orderBGALayer(designRoot, bgaLayer, skin, false);
  orderLaneCover(ctx, false);
  expect(designRoot.children).toEqual([bgaLayer, skin, noteLayer, shutterLayer, overflowCoverMask]);
  expect(noteLayer.mask).toBeUndefined();
  expect(overflowCoverMask.visible).toBe(false);
});

test('a cover the skin draws itself is not painted, but still clips the notes', () => {
  const play = {
    laneX: new Map([['11', { x: 10, w: 50, top: 0, bottom: 100 }]]),
    resolveLaneCovers: () => [{ side: '1P', sudden: 0.2, hidden: 0.2, lift: 0.1 }],
  };
  const paint = (ownCovers: ReadonlySet<string>) => {
    const shutterLayer = new Graphics();
    const mask = new Graphics();
    const ctx = { shutterLayer, play, drawsLift: true, playfieldSkin: { ownCovers } };
    renderShutter(ctx as unknown as Parameters<typeof renderShutter>[0], mask);
    const at = (graphics: Graphics) => [10, 50, 75, 95].map((y) => graphics.containsPoint(new Point(20, y)));
    return { painted: at(shutterLayer), clipped: at(mask) };
  };
  expect(paint(new Set()).painted).toEqual([true, false, true, true]);
  expect(paint(new Set(['lift'])).painted).toEqual([true, false, true, false]);
  expect(paint(new Set(['sudden', 'hidden', 'lift'])).painted).toEqual([false, false, false, false]);
  expect(paint(new Set(['sudden', 'hidden', 'lift'])).clipped).toEqual(paint(new Set()).clipped);
});
