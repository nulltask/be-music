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
