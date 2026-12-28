import { describe, expect, it } from 'vite-plus/test';
import { parseLR2Font, stringToLR2CharCodes, unicodeToLR2CharCode } from './font.ts';

/** The LR2 code of a Shift_JIS double byte: minus 32832 up to 0x9FFC, minus 49281 from 0xE040 on. */
function codeOf(sjis: number): number {
  return sjis < 0xe000 ? sjis - 32832 : sjis - 49281;
}

describe('unicodeToLR2CharCode', () => {
  it('maps ASCII straight and the double bytes by their range', () => {
    expect(stringToLR2CharCodes('A~')).toEqual([0x41, 0x7e]);
    expect(unicodeToLR2CharCode('あ')).toBe(codeOf(0x82a0));
    expect(unicodeToLR2CharCode('熙')).toBe(codeOf(0xeaa4));
    expect(unicodeToLR2CharCode('😀')).toBeUndefined();
  });

  it('maps half-width katakana straight to their single byte', () => {
    expect(unicodeToLR2CharCode('｡')).toBe(0xa1);
    expect(unicodeToLR2CharCode('ｱ')).toBe(0xb1);
    expect(unicodeToLR2CharCode('ﾟ')).toBe(0xdf);
    expect(unicodeToLR2CharCode('\uffa0')).toBeUndefined();
    // Every byte of the range, as the platform decodes it.
    const bytes = Uint8Array.from({ length: 0xdf - 0xa1 + 1 }, (_, index) => 0xa1 + index);
    expect(stringToLR2CharCodes(new TextDecoder('shift-jis').decode(bytes))).toEqual([...bytes]);
  });

  it('draws a half-width title with the glyphs of a font that has them', () => {
    const rows = Array.from({ length: 63 }, (_, index) => `#R ${161 + index} 0 ${index * 10} 0 10 32`);
    const font = parseLR2Font(['#S 32', '#T 0 a.png', ...rows].join('\n'));
    const missing = stringToLR2CharCodes('ﾃｽﾄ｡').filter((code) => code === undefined || !font.glyphs.has(code));
    expect(missing).toEqual([]);
  });
});

describe('the IBM extension characters of an LR2 font', () => {
  it("have IBM's own codes, as Windows encodes them, not NEC's copy of them", () => {
    expect(['髙', '﨑', 'ⅰ'].map(unicodeToLR2CharCode)).toEqual([codeOf(0xfbfc), codeOf(0xfab1), codeOf(0xfa40)]);
    // Those in the older rows as well keep those codes.
    expect(['Ⅰ', '㈱', '∵', '￢'].map(unicodeToLR2CharCode)).toEqual([
      codeOf(0x8754),
      codeOf(0x878a),
      codeOf(0x81e6),
      codeOf(0x81ca),
    ]);
  });

  it("are all there without NEC's copy", () => {
    const decoder = new TextDecoder('shift-jis');
    const copies: string[] = [];
    for (const high of [0xed, 0xee]) {
      for (let low = 0x40; low <= 0xfc; low += 1) {
        const char = decoder.decode(Uint8Array.of(high, low));
        if (low !== 0x7f && char.length === 1 && char !== '\ufffd') copies.push(char);
      }
    }
    expect(copies.length).toBeGreaterThan(300);
    expect(copies.filter((char) => unicodeToLR2CharCode(char) === undefined)).toEqual([]);
  });
});

describe('parseLR2Font', () => {
  /** The one glyph of a font of this line, or `undefined`. */
  const glyphOf = (line: string) => [...parseLR2Font(line).glyphs][0];

  it('reads the lines a font tool writes, with either line end', () => {
    const lines = ['#S 32', '#M -2', '#T 0 a b.png', '#T 1 c.png', '#R 65 0 1 2 3 4', '#R\t12353\t1\t10\t20\t30\t40'];
    const font = parseLR2Font(lines.join('\r\n'));
    expect(font).toMatchObject({ baseSize: 32, spacing: -2 });
    expect([...font.images]).toEqual([
      [0, 'a b.png'],
      [1, 'c.png'],
    ]);
    expect([...font.glyphs]).toEqual([
      [65, { gr: 0, x: 1, y: 2, w: 3, h: 4 }],
      [12353, { gr: 1, x: 10, y: 20, w: 30, h: 40 }],
    ]);
    expect(parseLR2Font(lines.join('\n'))).toEqual(font);
  });

  it('reads a glyph however its line is written', () => {
    const glyph = [65, { gr: 1, x: 2, y: 3, w: 4, h: 5 }];
    for (const line of [
      '#R,65,1,2,3,4,5',
      '#r 65 1 2 3 4 5',
      '  #R  65 , 1,2,3,4,5,  ',
      '#R 65 1 2 3 4 5 99 98',
      '#R 65 1 2 3 4 5 // A',
      '#R 65 1 2 3 4 5//A',
      '#R 65 1 2 3 4 5 A',
      '#R 65x 1 2.9 3 +4 5',
      '#R\u300065 1 2 3 4 5',
    ]) {
      expect([line, glyphOf(line)]).toEqual([line, glyph]);
    }
    expect(glyphOf('#R 65 1 -2 -3 4 5')).toEqual([65, { gr: 1, x: -2, y: -3, w: 4, h: 5 }]);
  });

  it('skips a glyph without a size, a comment and what it does not know', () => {
    for (const line of [
      '#R 65 1 2 3 4',
      '#R 65 1 2 3 0 5',
      '#R 65 1 2 3 4 -5',
      '#R',
      '// #R 65 1 2 3 4 5',
      '#RX 65 1 2 3 4 5',
    ]) {
      expect([line, glyphOf(line)]).toEqual([line, undefined]);
    }
  });
});
