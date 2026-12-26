import { describe, expect, it, vi } from 'vite-plus/test';
import { Mesh, Sprite, Texture, TextureSource } from 'pixi.js';
import { parseBeatorajaBitmapFont } from '../../../skin/beatoraja/bitmap-font-data.ts';
import { BeatorajaBitmapFont } from '../../../skin/beatoraja/bitmap-font.ts';
import { DistanceFieldText, distanceFieldParameters, placeLetters } from './distance-field-text.ts';

// A program of shaders needs a canvas to ask for the precision.
vi.mock('./distance-field-shader.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./distance-field-shader.ts')>()),
  createDistanceFieldShader: () => ({ destroy() {} }),
}));

function fontData(letters: string) {
  const chars = Array.from(letters, (letter, index) => {
    return `char id=${letter.codePointAt(0)} x=${index * 10} y=0 width=10 height=20 xoffset=-1 yoffset=5 xadvance=12 page=0`;
  });
  return parseBeatorajaBitmapFont(`info face="F" size=20 padding=0,0,0,0
common lineHeight=20 base=20 scaleW=200 scaleH=100 pages=1
page id=0 file="0.png"
${chars.join('\n')}`)!;
}

const page = (): Texture => new Texture({ source: new TextureSource({ width: 200, height: 100 }) });
const LOOK = {
  outlineColor: { rgb: 0xff0000, alpha: 1 },
  outlineWidth: 0.4,
  shadowColor: { rgb: 0x0000ff, alpha: 0.5 },
  shadowOffsetX: 4,
  shadowOffsetY: 2,
  shadowSmoothness: 0.2,
};

describe('distanceFieldParameters', () => {
  it('starts the outline half its width under the edge, and gives the shadow offset in parts of the page', () => {
    const [outline, edge, u, v] = distanceFieldParameters(LOOK, { pageWidth: 200, pageHeight: 100 });
    expect([outline, edge, u, v].map((value) => Number(value.toFixed(3)))).toEqual([0.3, 0.1, 0.02, 0.02]);
    expect(distanceFieldParameters({ ...LOOK, outlineWidth: 1 }, { pageWidth: 0, pageHeight: 0 })).toEqual([
      0.1, 0.1, 4, 2,
    ]);
  });
});

describe('placeLetters', () => {
  it('puts each letter with a picture at its offset in its line', () => {
    const texture = page();
    const glyph = { id: 1, xOffset: -1.2, yOffset: 5, xAdvance: 12, kerning: {}, texture };
    const letters = placeLetters(
      {
        lines: [
          { width: 0, spaceWidth: 0, spacesIndex: [], chars: ['a', ' '], charPositions: [0, 12] },
          { width: 0, spaceWidth: 0, spacesIndex: [], chars: ['a'], charPositions: [30] },
        ],
      },
      {
        chars: { a: glyph, ' ': { id: 2, xOffset: 0, yOffset: 0, xAdvance: 5, kerning: {} } },
        lineHeight: 40,
        baseLineOffset: -3,
        fontMetrics: { ascent: 0, descent: 0, fontSize: 30 },
      },
    );
    expect(letters.map(({ letter, x, y }) => [letter, x, y])).toEqual([
      ['a', -1, 7],
      ['a', 29, 47],
    ]);
  });
});

describe('DistanceFieldText', () => {
  it('draws the letters of distances as one mesh a page and the plain ones as pictures', async () => {
    const font = new BeatorajaBitmapFont({
      data: fontData('ST'),
      textures: [page()],
      type: 1,
      fallbacks: [{ data: fontData('Sx'), type: 0, loadPage: async () => page() }],
    });
    const text = new DistanceFieldText(font, LOOK, { fontFamily: 'f', fontSize: 40 });
    text.anchor.set(1, 0);
    text.text = 'STx';
    text.setColor(0x102030, 0.5);
    text.refresh();
    expect(text.children).toHaveLength(1);
    const mesh = text.children[0] as Mesh;
    expect(mesh).toBeInstanceOf(Mesh);
    // Three letters of 12 at twice the font's size, right-aligned.
    expect(text.width).toBe(72);
    const { positions, uvs } = mesh.geometry as unknown as { positions: Float32Array; uvs: Float32Array };
    expect(positions[0]).toBe(-74);
    expect(positions[8]! - positions[0]!).toBe(24);
    expect(Array.from(uvs.slice(8, 12), (value) => Number(value.toFixed(3)))).toEqual([0.05, 0, 0.1, 0]);

    // The page of the last letter arrives.
    await Promise.resolve();
    text.refresh();
    expect(text.children).toHaveLength(2);
    const sprite = text.children[1] as Sprite;
    expect(sprite).toBeInstanceOf(Sprite);
    expect(sprite.x).toBe(-26);
    expect(sprite.tint).toBe(0x102030);
    expect(sprite.alpha).toBeCloseTo(0.5);

    text.scale.set(0.5, 1);
    expect(text.width).toBe(36);
    text.text = '';
    text.refresh();
    expect(text.children).toHaveLength(0);
    expect(text.width).toBe(0);
    text.destroy();
    font.destroy();
  });
});
