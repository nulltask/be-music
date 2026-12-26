// Where a beatoraja text sits: libGDX draws one with the top of its capitals on the destination's top, whatever rises
// above them (accents, most kanji), while a Pixi text starts at the top of its tallest glyphs.

import { CanvasTextMetrics, DOMAdapter, fontStringFromTextStyle, type BitmapFontData, type TextStyle } from 'pixi.js';

/** The capitals libGDX takes the height of one from, the first a font has (`BitmapFontData.capChars`). */
const CAPITALS = 'MNBDCEFKAGHIJLOPQRSTUVWXYZ';

/** What {@link bitmapFontBaseLineOffset} reads of a parsed `.fnt` font. */
export type BitmapFontLayout = Pick<BitmapFontData, 'lineHeight' | 'baseLineOffset' | 'fontSize'> & {
  readonly chars: Readonly<Record<string, { readonly width: number; readonly height: number }>>;
};

/** How far under a text's top its capitals start, in the text's own pixels; 0 where there is no canvas to measure on. */
export function measureCapitalTop(style: TextStyle): number {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return 0;
  const context = DOMAdapter.get().createCanvas(1, 1).getContext('2d');
  if (context === null) return 0;
  const font = fontStringFromTextStyle(style);
  context.font = font;
  return CanvasTextMetrics.measureFont(font).ascent - context.measureText(CAPITALS[0]!).actualBoundingBoxAscent;
}

/**
 * The `baseLineOffset` that has Pixi start a `.fnt` font's capitals at the text's top. `verticalPadding` is the padding
 * its glyphs carry above and below ({@link bitmapFontVerticalPadding}).
 */
export function bitmapFontBaseLineOffset(font: BitmapFontLayout, verticalPadding: number): number {
  const baseLine = font.lineHeight - font.baseLineOffset;
  const aboveCapitals = baseLine - (capitalHeight(font) - verticalPadding);
  // Pixi also centres the font's size in its line height, unless that would lift the text above its top.
  const centring = (font.lineHeight - font.fontSize) / 2;
  const offset = -aboveCapitals - centring;
  return centring >= offset ? offset : -aboveCapitals;
}

/** The padding above and below each glyph that a `.fnt` file's `info` line gives (`padding=top,right,bottom,left`). */
export function bitmapFontVerticalPadding(fnt: string): number {
  const [top = 0, , bottom = 0] = /^info\b.*?\bpadding=([-\d,]+)/m.exec(fnt)?.[1]?.split(',').map(Number) ?? [];
  return top + bottom;
}

/**
 * What of a text fits into a width, as libGDX cuts one off: whole letters, without a mark in place of the rest, and
 * nothing of the lines after the one that is cut. `measure` gives the width of a part of a line.
 */
export function truncateText(text: string, width: number, measure: (part: string) => number): string {
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    if (line === '' || measure(line) <= width) {
      kept.push(line);
      continue;
    }
    const letters = CanvasTextMetrics.graphemeSegmenter(line);
    let fitting = 0;
    let over = letters.length;
    while (over - fitting > 1) {
      const middle = (fitting + over) >> 1;
      if (measure(letters.slice(0, middle).join('')) <= width) fitting = middle;
      else over = middle;
    }
    kept.push(letters.slice(0, fitting).join(''));
    break;
  }
  return kept.join('\n');
}

function capitalHeight({ chars }: BitmapFontLayout): number {
  for (const capital of CAPITALS) {
    const char = chars[capital];
    if (char !== undefined) return char.height;
  }
  return Object.values(chars).reduce(
    (tallest, { width, height }) => (width > 0 ? Math.max(tallest, height) : tallest),
    1,
  );
}
