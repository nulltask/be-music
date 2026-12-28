import type { LR2DestinationRect, LR2SystemFont, LR2TextElement } from '@be-music/skin-lr2';
import { Container, Text, Texture } from 'pixi.js';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import type { LR2LoadedFont } from './bitmap-text.ts';
import { LR2DrawSlice } from './draw-slice.ts';
import { LR2SkinText } from './skin-text.ts';
import { drawnNodes, measureTextsWithoutCanvas } from './test-support.ts';

beforeAll(measureTextsWithoutCanvas);

const DST = {
  x: 10,
  y: 20,
  w: 200,
  h: 20,
  alpha: 1,
  r: 255,
  g: 255,
  b: 255,
  blend: 0,
  filter: 0,
} as LR2DestinationRect;

const TITLE = { st: 10, font: 0, alignment: 'left', destination: DST } as LR2TextElement;
const GENRE = { st: 13, font: 0, alignment: 'left', destination: DST } as LR2TextElement;

function fontOf(characters: string): LR2LoadedFont {
  return {
    font: {
      baseSize: 20,
      spacing: 0,
      images: new Map([[0, 'font.png']]),
      glyphs: new Map(
        Array.from(characters, (character, index) => [
          character.charCodeAt(0),
          { gr: 0, x: index * 10, y: 0, w: 10, h: 20 },
        ]),
      ),
    },
    textures: new Map([[0, Texture.WHITE]]),
  };
}

/** A screen's texts, and a frame of them: each drawn as the element at its place. */
function screen(systemFonts: LR2SystemFont[] = []) {
  const text = new LR2SkinText(systemFonts);
  const layer = new Container();
  const slice = new LR2DrawSlice(layer);
  const frame = (...drawn: [LR2TextElement, string, Partial<LR2DestinationRect>?][]): Container[] => {
    text.begin();
    slice.begin();
    for (const [element, value, dst] of drawn) text.draw(slice, element, value, { ...DST, ...dst });
    slice.end();
    return drawnNodes(layer);
  };
  return { text, slice, layer, frame };
}

/** How many characters a bitmap-font node shows. */
function glyphCount(node: Container | undefined): number {
  return node!.children[0]!.children.filter((glyph) => glyph.visible).length;
}

describe('LR2SkinText', () => {
  it('draws with a system font until the bitmap fonts have loaded', () => {
    const { text, frame } = screen();
    const [before] = frame([TITLE, 'AB']);
    expect(before).toBeInstanceOf(Text);
    expect(before).toMatchObject({ text: 'AB', label: 'text[st=10]' });
    text.fonts = new Map([[0, fontOf('AB')]]);
    const [after, ...rest] = frame([TITLE, 'AB']);
    expect(rest).toEqual([]);
    expect(after).not.toBeInstanceOf(Text);
    expect(glyphCount(after)).toBe(2);
  });

  it('keeps the nodes of a text from one frame to the next, whatever it says', () => {
    for (const fonts of [new Map<number, LR2LoadedFont>(), new Map([[0, fontOf('ABC')]])]) {
      const { text, frame } = screen();
      text.fonts = fonts;
      const first = frame([TITLE, 'AB'], [GENRE, 'C']);
      const second = frame([TITLE, 'AB', { x: 50 }], [GENRE, 'C']);
      expect(second).toEqual(first);
      expect(second[0]!.x).toBe(50);
    }
  });

  it('draws one element several times in a frame, each with the node that showed its string', () => {
    const { text, frame } = screen();
    text.fonts = new Map([[0, fontOf('ABCD')]]);
    const [a, b, c] = frame([TITLE, 'A', { y: 0 }], [TITLE, 'B', { y: 20 }], [TITLE, 'C', { y: 40 }]);
    expect(new Set([a, b, c]).size).toBe(3);
    // The list scrolled by a bar: only the one that came in is laid out.
    const scrolled = frame([TITLE, 'B', { y: 0 }], [TITLE, 'C', { y: 20 }], [TITLE, 'D', { y: 40 }]);
    expect(scrolled.slice(0, 2)).toEqual([b, c]);
    expect(scrolled.map((node) => node.y)).toEqual([0, 20, 40]);
    expect(scrolled[2]).not.toBe(a);
    // The one that left is free from the frame after.
    expect(frame([TITLE, 'B'], [TITLE, 'C'], [TITLE, 'D'], [TITLE, 'AB'])[3]).toBe(a);
  });

  it('draws the same string twice as two nodes', () => {
    const { text, frame } = screen();
    text.fonts = new Map([[0, fontOf('A')]]);
    const twice = (): Container[] => frame([TITLE, 'A', { x: 0 }], [TITLE, 'A', { x: 90 }]);
    expect(twice().map((node) => node.x)).toEqual([0, 90]);
    expect(twice().map((node) => node.x)).toEqual([0, 90]);
  });

  it('draws nothing at a destination without an area', () => {
    const { text, frame } = screen();
    expect(frame([TITLE, 'A', { w: 0 }])).toEqual([]);
    text.fonts = new Map([[0, fontOf('A')]]);
    expect(frame([TITLE, 'A', { h: 0 }])).toEqual([]);
  });

  it('frees its nodes with the skin, and starts anew with the next', () => {
    const { text, slice, layer, frame } = screen();
    text.fonts = new Map([[0, fontOf('A')]]);
    const [node] = frame([TITLE, 'A']);
    slice.destroy();
    text.clear();
    expect(node!.destroyed).toBe(true);
    expect(text.fonts.size).toBe(0);
    expect(layer.children).toEqual([]);
    expect(frame([TITLE, 'A'])[0]).toBeInstanceOf(Text);
  });
});
