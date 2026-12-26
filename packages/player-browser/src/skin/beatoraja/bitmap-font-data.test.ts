import { describe, expect, it } from 'vite-plus/test';
import { parseBeatorajaBitmapFont } from './bitmap-font-data.ts';

const FNT = `info face="Two words" size=-40 bold=0 padding=8,7,6,5 spacing=-16,-16
common lineHeight=60 base=45 scaleW=512 scaleH=256 pages=2 packed=0
page id=0 file="a b.png"
page id=1 file=c.png
chars count=4
char id=0 x=1 y=1 width=9 height=9 xoffset=0 yoffset=0 xadvance=9 page=0 chnl=15
char id=108 x=1 y=2 width=3 height=4 xoffset=-5 yoffset=6 xadvance=7 page=1 chnl=15
char id=80   x=10    y=20    width=30    height=40    xoffset=-8    yoffset=9    xadvance=25    page=0     chnl=15
char id=128512 x=5 y=6 width=7 height=8 xoffset=1 yoffset=2 xadvance=33 page=1 chnl=15
kernings count=1
kerning first=80 second=108 amount=-3
`;

describe('parseBeatorajaBitmapFont', () => {
  it('reads the font, its pages and its glyphs under their characters', () => {
    const font = parseBeatorajaBitmapFont(FNT.replaceAll('\n', '\r\n'))!;
    expect(font).toMatchObject({
      fontFamily: 'Two words',
      fontSize: -40,
      lineHeight: 60,
      baseLineOffset: 15,
      pageWidth: 512,
      pageHeight: 256,
      verticalPadding: 14,
      bottomPadding: 6,
      pages: [
        { id: 0, file: 'a b.png' },
        { id: 1, file: 'c.png' },
      ],
    });
    expect(Object.keys(font.chars).sort()).toEqual([' ', 'P', 'l', '😀'].sort());
    expect(font.chars['P']).toMatchObject({ x: 10, y: 20, width: 30, height: 40, xOffset: -8, yOffset: 9, page: 0 });
    // A code point above U+FFFF keeps its own place.
    expect(font.chars['😀']).toMatchObject({ id: 128512, xAdvance: 33, page: 1 });
    expect(font.chars['l']!.kerning).toEqual({ P: -3 });
  });

  it('gives a font without a space one as wide as its l', () => {
    expect(parseBeatorajaBitmapFont(FNT)!.chars[' ']).toMatchObject({ xAdvance: 7, width: 0 });
  });

  it('lines fonts up by the first anchor letter they have, or by their first letter', () => {
    expect(parseBeatorajaBitmapFont(FNT)!.anchorOffset).toBe(9);
    expect(parseBeatorajaBitmapFont(FNT.replace('id=80 ', 'id=81 '))!.anchorOffset).toBe(6);
  });

  it('refuses another format', () => {
    expect(parseBeatorajaBitmapFont('<?xml version="1.0"?>')).toBeUndefined();
    expect(parseBeatorajaBitmapFont('BMF\u0003')).toBeUndefined();
  });
});
