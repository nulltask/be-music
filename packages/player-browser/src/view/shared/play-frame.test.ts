import { describe, expect, test } from 'vite-plus/test';
import { Container } from 'pixi.js';
import { orderBGALayer, playEndingFadeAlpha } from './play-frame.ts';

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
