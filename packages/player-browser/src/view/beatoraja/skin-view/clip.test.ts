import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureContext, fixtureDestination, fixtureView } from './view-fixture.ts';

const CLIP = { clip_x: 100, clip_y: 200, clip_w: 300, clip_h: 50 };
const RECT = { x: 0, y: 0, w: 400, h: 400 };

function clipped(id: string, dst: object[], extra: object = {}): object {
  return { ...fixtureDestination(id, RECT, extra), dst };
}

/** The clip a child of the skin is cut to, `[x, y, width, height]` in Pixi space. */
function maskRect(container: Container): number[] | undefined {
  const mask = container.mask as Container | null;
  return mask ? [mask.x, mask.y, mask.scale.x, mask.scale.y] : undefined;
}

describe('a destination with a clip', () => {
  const image = [
    { id: 'a', src: 0, x: 0, y: 0, w: 10, h: 10 },
    { id: 'b', src: 0, x: 0, y: 0, w: 10, h: 10 },
  ];

  it('is cut to it, in its place among the skin’s others', () => {
    const view = fixtureView({
      image,
      destination: [
        fixtureDestination('b', RECT),
        clipped('a', [{ time: 0, ...RECT, ...CLIP }]),
        fixtureDestination('b', RECT),
      ],
    });
    view.update(fixtureContext());
    const children = view.renderableChildren;
    expect(children.map((child) => child.label)).toEqual(['Sprite', 'clip-slot', 'Sprite']);
    // y counts from the bottom of the 1000-tall skin: 1000 - 200 - 50.
    expect(children.map(maskRect)).toEqual([undefined, [100, 750, 300, 50], undefined]);
    view.dispose();
  });

  it('is cut only while its keyframe has one', () => {
    const view = fixtureView({
      image,
      destination: [
        clipped(
          'a',
          [
            { time: 0, ...RECT },
            { time: 100, ...CLIP },
          ],
          { loop: 100 },
        ),
      ],
    });
    const [slot] = view.renderableChildren;
    view.update(fixtureContext(50));
    expect(maskRect(slot!)).toBeUndefined();
    view.update(fixtureContext(150));
    expect(maskRect(slot!)).toEqual([100, 750, 300, 50]);
    view.dispose();
  });

  it('stays a cover the host can place under the notes', () => {
    const view = fixtureView({
      slider: [{ id: 'cover', src: 0, x: 0, y: 0, w: 10, h: 10, angle: 2, range: 100, type: 4 }],
      destination: [clipped('cover', [{ time: 0, ...RECT, ...CLIP }])],
    });
    expect(view.laneCoverLayers).toEqual([view.renderableChildren[0]]);
    expect(view.laneCoverLayers[0]!.label).toBe('clip-slot');
    view.dispose();
  });
});
