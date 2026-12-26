import type { Sprite } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureContext, fixtureDestination, fixtureView } from './view-fixture.ts';

const image = { id: 'picture', src: 0, x: 0, y: 0, w: 100, h: 100 };
const skins = {
  image: (dst: object) => ({ image: [image], destination: [dst] }),
  imageset: (dst: object) => ({
    image: [image],
    imageset: [{ id: 'set', images: ['picture'] }],
    destination: [{ ...dst, id: 'set' }],
  }),
};

describe.each(['image', 'imageset'] as const)('%s entry', (kind) => {
  const draw = (rect: { x: number; y: number; w: number; h: number }, extra: object = {}) => {
    const view = fixtureView(skins[kind](fixtureDestination('picture', rect, extra)));
    view.update(fixtureContext());
    return { view, sprite: view.renderableChildren[0] as unknown as Sprite };
  };

  it('mirrors a negative width in its rect, whatever the rotation centre', () => {
    // Centre 1 is the bottom-left corner of the signed rect, so the mirrored rect's right edge.
    const { view, sprite } = draw({ x: 300, y: 0, w: -200, h: 100 }, { center: 1 });
    expect(sprite.scale.x).toBeLessThan(0);
    const bounds = sprite.getBounds();
    expect([bounds.x, bounds.width]).toEqual([100, 200]);
    view.dispose();
  });

  it('keeps the aspect ratio of a stretch, and cuts a trimmed one to the destination', () => {
    const outer = draw({ x: 100, y: 100, w: 200, h: 100 }, { stretch: 2 });
    expect([outer.sprite.width, outer.sprite.height, outer.sprite.texture.frame.height]).toEqual([200, 200, 100]);
    outer.view.dispose();
    const trimmed = draw({ x: 100, y: 100, w: 200, h: 100 }, { stretch: 3 });
    const { frame } = trimmed.sprite.texture;
    expect([trimmed.sprite.width, trimmed.sprite.height, frame.y, frame.height]).toEqual([200, 100, 25, 50]);
    trimmed.view.dispose();
  });

  it('smooths the picture for any filter but 0', () => {
    for (const [filter, scaleMode] of [
      [0, 'nearest'],
      [2, 'linear'],
    ] as const) {
      const { view, sprite } = draw({ x: 0, y: 0, w: 10, h: 10 }, { filter });
      expect(sprite.texture.source.scaleMode).toBe(scaleMode);
      view.dispose();
    }
  });
});
