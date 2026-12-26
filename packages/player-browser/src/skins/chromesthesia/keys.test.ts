import { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import { drawPedalKey, drawRoundKey } from './keys.ts';

function bounds(draw: (graphics: Graphics) => void) {
  const graphics = new Graphics();
  draw(graphics);
  const { minX, minY, maxX, maxY } = graphics.getLocalBounds();
  return { left: minX, top: minY, right: maxX, bottom: maxY };
}

describe('drawRoundKey', () => {
  it('stays inside its circle, at rest and pressed', () => {
    const circle = { left: 40, top: 90, right: 60, bottom: 110 };
    for (const lit of [0, 0.5, 1]) {
      expect(bounds((graphics) => drawRoundKey(graphics, { x: 50, y: 100, radius: 10 }, 0xff5252, lit))).toEqual(
        circle,
      );
    }
  });
});

describe('drawPedalKey', () => {
  it('lies in the lower half of the key strip, inside its lane', () => {
    const strip = { x: 100, y: 300, w: 40, h: 46 };
    for (const lit of [0, 1]) {
      expect(bounds((graphics) => drawPedalKey(graphics, strip, 0xa4e84a, lit))).toEqual({
        left: 102,
        top: 323,
        right: 138,
        bottom: 346,
      });
    }
  });
});
