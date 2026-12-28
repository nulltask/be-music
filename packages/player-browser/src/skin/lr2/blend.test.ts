import { describe, expect, test } from 'vite-plus/test';
import { blendSkinState, premultiplyBlendColor, type BlendColor } from '../blend-state.ts';
import { invertsLR2SourceColor, LR2_BLEND_STATES, mapLR2BlendMode, resolveLR2DrawAlpha } from './blend.ts';

const close = (actual: readonly number[], expected: readonly number[]) =>
  expected.forEach((value, index) => expect(actual[index]).toBeCloseTo(value, 9));

describe('LR2 blend codes', () => {
  test.each([
    [0, 'normal'],
    [1, 'normal'],
    [2, 'add'],
    [3, 'lr2-subtract'],
    [4, 'beatoraja-multiply'],
    [5, 'lr2-subtract-from-source'],
    [6, 'normal'],
    [9, 'beatoraja-invert'],
    [10, 'normal'],
    [11, 'beatoraja-multiply'],
    [99, 'normal'],
  ])('code %i draws as %s', (code, mode) => {
    expect(mapLR2BlendMode(code)).toBe(mode);
  });

  test('code 3 takes the source, by its alpha, away from the destination', () => {
    const dst: BlendColor = [0.9, 0.5, 0.2, 1];
    const blend = (src: BlendColor) =>
      blendSkinState(LR2_BLEND_STATES['lr2-subtract'], premultiplyBlendColor(src), dst);
    close(blend([0.5, 0.5, 0.5, 1]), [0.4, 0, 0, 1]);
    close(blend([0.4, 0.4, 0.4, 0.5]), [0.7, 0.3, 0, 1]);
    close(blend([1, 1, 1, 0]), dst);
  });

  test('code 5 takes the destination away from the source', () => {
    const src = premultiplyBlendColor([0.8, 0.4, 0.2, 1]);
    close(blendSkinState(LR2_BLEND_STATES['lr2-subtract-from-source'], src, [0.5, 0.5, 0, 1]), [0.3, 0, 0.2, 1]);
  });

  test('only code 10 inverts the source', () => {
    expect(invertsLR2SourceColor(10)).toBe(true);
    expect(invertsLR2SourceColor(9)).toBe(false);
  });
});

describe('resolveLR2DrawAlpha', () => {
  test('blend 0 ignores the alpha column', () => {
    expect(resolveLR2DrawAlpha({ blend: 0, alpha: 0 })).toBe(1);
    expect(resolveLR2DrawAlpha({ blend: 0, alpha: 0.3 })).toBe(1);
  });

  test('other blends keep it, and draw nothing below 2 of 255', () => {
    expect(resolveLR2DrawAlpha({ blend: 1, alpha: 0.3 })).toBe(0.3);
    expect(resolveLR2DrawAlpha({ blend: 2, alpha: 1 / 255 })).toBe(0);
    expect(resolveLR2DrawAlpha({ blend: 2, alpha: 2 / 255 })).toBe(2 / 255);
  });
});
