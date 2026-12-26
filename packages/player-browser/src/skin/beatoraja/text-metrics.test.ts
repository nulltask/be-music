import { TextStyle } from 'pixi.js';
import { describe, expect, it } from 'vite-plus/test';
import {
  bitmapFontBaseLineOffset,
  bitmapFontVerticalPadding,
  measureCapitalTop,
  truncateText,
} from './text-metrics.ts';

/** Where Pixi draws the top of a glyph `yOffset` down the line, under the text's top (`AbstractBitmapTextPipe`). */
function pixiGlyphTop(font: { lineHeight: number; fontSize: number }, baseLineOffset: number, yOffset: number): number {
  const centring = (font.lineHeight - font.fontSize) / 2;
  return baseLineOffset + yOffset + (centring - baseLineOffset < 0 ? 0 : centring);
}

describe('the base line of a bitmap font', () => {
  // A 90 px font of a skin: its capitals are 66 px tall, 10 px of padding on each side, and stand on the base line.
  const font = { fontSize: 90, lineHeight: 134, baseLineOffset: 33, chars: { M: { width: 90, height: 86 } } };

  it('puts the capitals at the top of the text, the padding around them left out', () => {
    const capitalTop = 101 - 66;
    expect(pixiGlyphTop(font, bitmapFontBaseLineOffset(font, 20), capitalTop)).toBe(0);
  });

  it('does so for a line lower than the font', () => {
    const low = { fontSize: 29, lineHeight: 27, baseLineOffset: 0, chars: { M: { width: 20, height: 21 } } };
    expect(pixiGlyphTop(low, bitmapFontBaseLineOffset(low, 0), 27 - 21)).toBe(0);
  });

  it('takes the first capital the font has, else its tallest glyph', () => {
    const height = (chars: Record<string, { width: number; height: number }>) =>
      font.lineHeight - font.baseLineOffset + bitmapFontBaseLineOffset({ ...font, chars }, 0) + 22;
    expect(height({ Z: { width: 9, height: 60 }, N: { width: 9, height: 64 }, g: { width: 9, height: 80 } })).toBe(64);
    expect(height({ 1: { width: 9, height: 50 }, 2: { width: 9, height: 52 }, 3: { width: 0, height: 70 } })).toBe(52);
    expect(height({})).toBe(1);
  });

  it('reads the padding above and below the glyphs from the info line', () => {
    expect(bitmapFontVerticalPadding('info face="A" size=48 padding=6,1,4,1 spacing=0,0\ncommon base=1')).toBe(10);
    expect(bitmapFontVerticalPadding('info face="A" size=48\ncommon base=1')).toBe(0);
  });
});

it('leaves a text where it is without a canvas to measure its font on', () => {
  expect(measureCapitalTop(new TextStyle({ fontSize: 24 }))).toBe(0);
});

describe('truncateText', () => {
  const measure = (part: string): number => part.length * 10;

  it('keeps the letters that fit into the width, without a mark in place of the rest', () => {
    expect(truncateText('abcdef', 35, measure)).toBe('abc');
    expect(truncateText('abcdef', 60, measure)).toBe('abcdef');
    expect(truncateText('abcdef', 5, measure)).toBe('');
    expect(truncateText('', 0, measure)).toBe('');
  });

  it('ends at the first line that is cut', () => {
    expect(truncateText('ab\nabcd\nab', 30, measure)).toBe('ab\nabc');
  });

  it('does not part a letter from its marks', () => {
    expect(truncateText('ae\u0301', 20, measure)).toBe('a');
  });
});
