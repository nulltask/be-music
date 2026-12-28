import { describe, expect, it } from 'vite-plus/test';
import type { LR2SystemFont, LR2TextElement } from '@be-music/skin-lr2';
import { resolveLR2SystemTextStyle, resolveLR2TextScale } from './system-text.ts';

describe('resolveLR2TextScale', () => {
  it('scales the font to the height of the destination', () => {
    expect(resolveLR2TextScale(100, 12, { w: 200, h: 18 })).toEqual({ x: 1.5, y: 1.5 });
  });

  it('squeezes a string wider than the destination, measured in the declared font size', () => {
    expect(resolveLR2TextScale(400, 12, { w: 200, h: 12 })).toEqual({ x: 0.5, y: 1 });
    expect(resolveLR2TextScale(400, 12, { w: 200, h: 24 })).toEqual({ x: 1, y: 2 });
  });
});

describe('resolveLR2SystemTextStyle', () => {
  const text = { destination: { h: -24 } } as LR2TextElement;
  const font = (overrides: Partial<LR2SystemFont>): LR2SystemFont => ({
    size: 12,
    weight: undefined,
    edged: false,
    ...overrides,
  });

  it('draws at the height of the destination, with the weight of the font', () => {
    const style = resolveLR2SystemTextStyle(text, font({ weight: 700 }), 'sans-serif');
    expect([style.fontSize, style.fontWeight]).toEqual([24, '700']);
    expect(resolveLR2SystemTextStyle(text, undefined, 'sans-serif').fontWeight).toBe('400');
  });

  it('scales the black edge of an edged font with the text', () => {
    // One pixel of a 12-pixel font on each side of the line, drawn twice as large.
    expect(resolveLR2SystemTextStyle(text, font({ edged: true }), 'sans-serif').stroke).toMatchObject({
      color: 0x000000,
      width: 4,
    });
  });

  it('gives the same style object for the same look, so the text keeps its picture', () => {
    const style = resolveLR2SystemTextStyle(text, font({}), 'sans-serif');
    expect(resolveLR2SystemTextStyle(text, font({}), 'sans-serif')).toBe(style);
  });
});
