import { Rectangle, Texture, type Container, type Sprite } from 'pixi.js';
import { describe, expect, test } from 'vite-plus/test';
import { LR2BitmapText, type LR2LoadedFont } from './bitmap-text.ts';
import type { LR2DestinationRect, LR2TextElement } from '@be-music/skin-lr2';

function destination(overrides: Partial<LR2DestinationRect> = {}): LR2DestinationRect {
  return {
    time: 0,
    x: 120,
    y: 40,
    w: 200,
    h: 20,
    acc: 0,
    alpha: 0.75,
    r: 255,
    g: 255,
    b: 255,
    blend: 0,
    filter: 0,
    angle: 0,
    center: 0,
    loop: -1,
    timer: 0,
    ops: [],
    op4: 0,
    ...overrides,
  };
}

function textElement(alignment: LR2TextElement['alignment']): LR2TextElement {
  return {
    font: 0,
    st: 60,
    alignment,
    edit: 0,
    panel: 0,
    destination: destination(),
    keyframes: [],
    declarationOrder: 0,
  };
}

function loadedFont(): LR2LoadedFont {
  const source = Texture.EMPTY.source;
  return {
    font: {
      baseSize: 20,
      spacing: 2,
      images: new Map([[0, 'font.png']]),
      glyphs: new Map([
        [65, { gr: 0, x: 0, y: 0, w: 10, h: 20 }],
        [66, { gr: 0, x: 10, y: 0, w: 16, h: 10 }],
      ]),
    },
    textures: new Map([
      [
        0,
        new Texture({
          source,
          frame: new Rectangle(0, 0, 32, 32),
        }),
      ],
    ]),
  };
}

/** The line of characters in the text's node. */
function lineOf({ node }: LR2BitmapText): Container {
  return node.children[0]!;
}

/** The characters `text` shows, from the left. */
function glyphsOf(text: LR2BitmapText): Sprite[] {
  return (lineOf(text).children as Sprite[]).filter((glyph) => glyph.visible);
}

function draw(
  value: string,
  alignment: LR2TextElement['alignment'],
  dst: LR2DestinationRect,
  font: LR2LoadedFont,
): LR2BitmapText {
  const text = new LR2BitmapText(textElement(alignment));
  text.update(value, dst, font);
  return text;
}

describe('LR2BitmapText', () => {
  test('draws nothing for a character the font lacks, or its `?` when it has one', () => {
    const text = draw('AZ', 'left', destination({ blend: 1 }), loadedFont());
    expect(text.node.alpha).toBe(0.75);
    expect(glyphsOf(text)).toHaveLength(1);

    const font = loadedFont();
    font.font.glyphs.set(63, { gr: 0, x: 0, y: 0, w: 8, h: 20 });
    expect(glyphsOf(draw('AZ', 'left', destination(), font))).toHaveLength(2);
  });

  test('anchors right-aligned text at the destination x coordinate', () => {
    const text = draw('AB', 'right', destination(), loadedFont());

    expect(text.node.position.x).toBe(120);
    // Glyphs keep their own size, whatever their height: 10 + 2 + 16.
    expect(lineOf(text).position.x).toBe(-28);
    expect(glyphsOf(text)[0]!.position.x).toBe(0);
  });

  test('shrinks horizontally when the rendered bitmap text exceeds dst.w', () => {
    const line = lineOf(draw('ABAB', 'left', destination({ w: 40 }), loadedFont()));

    expect(line.scale.x).toBeCloseTo(40 / 58);
    expect(line.scale.y).toBe(1);
  });

  test('draws another frame as a new text would, whatever changed', () => {
    const font = loadedFont();
    const look = (text: LR2BitmapText) => ({
      node: [text.node.x, text.node.y, text.node.alpha],
      // Without a character, where the line would start does not matter.
      line: glyphsOf(text).length > 0 && [lineOf(text).x, lineOf(text).scale.x, lineOf(text).scale.y],
      glyphs: glyphsOf(text).map((glyph) => [
        glyph.x,
        glyph.texture.frame.x,
        glyph.texture.frame.width,
        glyph.texture.source.scaleMode,
        glyph.tint,
        glyph.blendMode,
      ]),
    });
    const kept = new LR2BitmapText(textElement('center'));
    const frames: [string, Partial<LR2DestinationRect>][] = [
      ['AB', {}],
      ['AB', { x: 30, y: 7, alpha: 0.4, blend: 1 }],
      ['AB', { r: 10, g: 20, b: 30, blend: 2 }],
      ['ABBA', { r: 10, g: 20, b: 30, blend: 2 }],
      ['ABBA', { w: 24 }],
      ['B', { h: 60 }],
      ['', {}],
      ['A', { h: 0 }],
      ['A', {}],
    ];
    for (const [value, row] of frames) {
      kept.update(value, destination(row), font);
      expect(look(kept)).toEqual(look(draw(value, 'center', destination(row), font)));
      expect(kept.shows(value)).toBe(true);
    }
  });

  test('takes the glyphs of a font that loaded since', () => {
    const text = draw('A', 'left', destination(), loadedFont());
    const font = loadedFont();
    font.font.glyphs.set(65, { gr: 0, x: 4, y: 0, w: 12, h: 20 });
    text.update('A', destination(), font);
    expect(glyphsOf(text)[0]!.texture.frame.x).toBe(4);
  });
});
