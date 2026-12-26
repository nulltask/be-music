import { describe, expect, it, vi } from 'vite-plus/test';
import { Texture, TextureSource } from 'pixi.js';
import { parseBeatorajaBitmapFont } from './bitmap-font-data.ts';
import { BeatorajaBitmapFont, bitmapFontBaseline, cssFontFamilies } from './bitmap-font.ts';

/** A font whose letters are 10 wide and 20 high, `yOffset` under the top of a line of 40. */
function fontData(letters: string, yOffset = 5) {
  const chars = Array.from(letters, (letter, index) => {
    const id = letter.codePointAt(0)!;
    return `char id=${id} x=${index * 10} y=0 width=10 height=20 xoffset=1 yoffset=${yOffset} xadvance=12 page=0`;
  });
  return parseBeatorajaBitmapFont(`info face="F" size=30 padding=2,2,2,2
common lineHeight=40 base=30 scaleW=256 scaleH=128 pages=1
page id=0 file="0.png"
${chars.join('\n')}`)!;
}

function page(): Texture {
  return new Texture({ source: new TextureSource({ width: 256, height: 128 }) });
}

describe('BeatorajaBitmapFont', () => {
  it('takes a letter it lacks from the first fallback that has it, lined up by the anchor letters', async () => {
    const loaded = page();
    const loadPage = vi.fn(async () => loaded);
    const font = new BeatorajaBitmapFont({
      data: fontData('SA', 5),
      textures: [page()],
      fallbacks: [
        { data: fontData('Sb', 9), type: 0, loadPage },
        { data: fontData('Sbc', 0), type: 0, loadPage },
      ],
    });
    expect(font.chars['b']).toBeUndefined();
    font.ensureCharacters('Ab\nb');
    // 9 under its own line, whose S stands 4 lower than this font's.
    expect(font.chars['b']).toMatchObject({ xOffset: 1, yOffset: 5, xAdvance: 12 });
    // The page is loaded once, and the letter keeps its place until then.
    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(font.chars['b']!.texture).toBeUndefined();
    expect(font.revision).toBe(0);
    await Promise.resolve();
    expect(font.revision).toBe(1);
    expect(font.chars['b']!.texture!.frame).toMatchObject({ x: 10, y: 0, width: 10, height: 20 });
    expect(font.chars['b']!.texture!.source).toBe(loaded.source);

    font.ensureCharacters('c');
    expect(font.chars['c']).toMatchObject({ yOffset: 5 });
    font.destroy();
    expect(loaded.destroyed).toBe(true);
  });

  it('draws the wave dash and the full-width tilde for each other', () => {
    const font = new BeatorajaBitmapFont({ data: fontData('S～'), textures: [page()] });
    font.ensureCharacters('〜');
    expect(font.chars['〜']).toBe(font.chars['～']);
    font.destroy();
  });

  it('draws a letter with a variation selector as the letter', () => {
    const font = new BeatorajaBitmapFont({ data: fontData('S❤'), textures: [page()] });
    font.ensureCharacters('❤\ufe0f');
    expect(font.chars['❤\ufe0f']).toBe(font.chars['❤']);
    font.destroy();
  });

  it('tells the letters of distances from plain ones', async () => {
    const loadPage = async () => page();
    const font = new BeatorajaBitmapFont({
      data: fontData('S'),
      textures: [page()],
      type: 1,
      fallbacks: [
        { data: fontData('Sa'), type: 1, loadPage },
        { data: fontData('Sb'), type: 0, loadPage },
      ],
    });
    font.ensureCharacters('Sab');
    expect(['S', 'a', 'b'].map((letter) => font.holdsDistances(letter))).toEqual([true, true, false]);
    // Only a letter drawn with a vector font can be drawn again with an outline.
    expect(font.outlinedGlyph('b', { width: 2, color: '#000' })).toBeUndefined();
    await Promise.resolve();
    font.destroy();

    const plain = new BeatorajaBitmapFont({ data: fontData('S'), textures: [page()] });
    expect(plain.holdsDistances('S')).toBe(false);
    plain.destroy();
  });

  it('leaves the letters of a page that could not be read without a picture', () => {
    const font = new BeatorajaBitmapFont({ data: fontData('S'), textures: [Texture.EMPTY] });
    expect(font.chars['S']).toMatchObject({ xAdvance: 12 });
    expect(font.chars['S']!.texture).toBeUndefined();
    font.destroy();
  });

  it('frees a page that arrives after the font is gone', async () => {
    const late = page();
    const font = new BeatorajaBitmapFont({
      data: fontData('S'),
      textures: [page()],
      fallbacks: [{ data: fontData('a'), type: 0, loadPage: async () => late }],
    });
    font.ensureCharacters('a');
    font.destroy();
    await Promise.resolve();
    expect(late.destroyed).toBe(true);
  });
});

describe('bitmapFontBaseline', () => {
  it('is the foot of a capital without its padding, or the base of the font', () => {
    expect(bitmapFontBaseline(fontData('H', 5))).toBe(23);
    expect(bitmapFontBaseline(fontData('x', 5))).toBe(30);
  });
});

describe('cssFontFamilies', () => {
  it('lists the families in their order before the system one', () => {
    expect(cssFontFamilies(['a', 'b'])).toBe("'a', 'b', sans-serif");
    expect(cssFontFamilies([])).toBe('sans-serif');
  });
});
