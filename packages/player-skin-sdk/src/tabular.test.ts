import { describe, expect, it } from 'vite-plus/test';
import { layoutTabularRun } from './tabular.ts';

describe('layoutTabularRun', () => {
  // A proportional face where "1" is narrow and "0" is wide.
  const widths: Record<string, number> = { '0': 10, '1': 4, '2': 9, '/': 5, '%': 12 };
  const measure = (char: string) => widths[char] ?? 8;

  it('gives every digit the widest digit advance', () => {
    const { glyphs, width } = layoutTabularRun('101', measure);
    expect(glyphs.map((glyph) => [glyph.char, glyph.x, glyph.w])).toEqual([
      ['1', 0, 10],
      ['0', 10, 10],
      ['1', 20, 10],
    ]);
    expect(width).toBe(30);
  });

  it('keeps the natural advance for non-digits', () => {
    const { glyphs, width } = layoutTabularRun('1/2%', measure);
    expect(glyphs.map((glyph) => glyph.w)).toEqual([10, 5, 10, 12]);
    expect(glyphs.map((glyph) => glyph.x)).toEqual([0, 10, 15, 25]);
    expect(width).toBe(37);
  });

  it('makes equal-length numbers equally wide regardless of digits', () => {
    expect(layoutTabularRun('111', measure).width).toBe(layoutTabularRun('000', measure).width);
  });

  it("gives a number's sign the digit advance, so +, - and ± line up", () => {
    const signed = (text: string) => layoutTabularRun(text, measure);
    expect(signed('+12').glyphs.map((glyph) => glyph.w)).toEqual([10, 10, 10]);
    expect(signed('-12').width).toBe(signed('+12').width);
    expect(signed('\u00b10').width).toBe(signed('+1').width);
    expect(signed('\u22123 ms').glyphs[0]!.w).toBe(10);
    expect(signed('x -3').glyphs.map((glyph) => glyph.w)).toEqual([8, 8, 10, 10]);
  });

  it("keeps the natural advance for a hyphen or a sign that is not a number's", () => {
    expect(layoutTabularRun('2026-12', measure).glyphs[4]!.w).toBe(8);
    expect(layoutTabularRun('A-1', measure).glyphs[1]!.w).toBe(8);
    expect(layoutTabularRun('--', measure).glyphs.map((glyph) => glyph.w)).toEqual([8, 8]);
    expect(layoutTabularRun('+x', measure).glyphs[0]!.w).toBe(8);
  });

  it('reads the characters around a sign by code point, past a surrogate pair', () => {
    // A letter outside the BMP keeps the hyphen a hyphen; an emoji is neither a letter nor a digit.
    expect(layoutTabularRun('\u{1D400}-1', measure).glyphs.map((glyph) => [glyph.char, glyph.w])).toEqual([
      ['\u{1D400}', 8],
      ['-', 8],
      ['1', 10],
    ]);
    expect(layoutTabularRun('\u{1F600}-1', measure).glyphs[1]!.w).toBe(10);
    expect(layoutTabularRun('-\u{1F600}', measure).glyphs.map((glyph) => glyph.w)).toEqual([8, 8]);
  });
});
