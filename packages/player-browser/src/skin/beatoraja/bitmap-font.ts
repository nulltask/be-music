// A `.fnt` font of a beatoraja skin with the fonts its `fallback` names: a letter the font lacks comes from the `.fnt`
// fonts in their order, then from the vector fonts, then from the player's system.

import type { BeatorajaFontType } from '@be-music/skin-beatoraja';
import { BitmapFont, CanvasTextMetrics, Rectangle, Texture, type CharData } from 'pixi.js';
import type { BeatorajaBitmapFontData } from './bitmap-font-data.ts';
import { bitmapFontBaseLineOffset } from './text-metrics.ts';
import { GeneratedGlyphs, type GeneratedGlyph, type GlyphOutline } from './generated-glyphs.ts';

/** A `.fnt` font of a `fallback`. Its pages are loaded when a letter on them is first needed. */
export interface BeatorajaFallbackBitmapFont {
  readonly data: BeatorajaBitmapFontData;
  readonly type: BeatorajaFontType;
  /** Loads the page of an id, or gives `undefined` when it cannot be read. */
  readonly loadPage: (id: number) => Promise<Texture | undefined>;
}

export interface BeatorajaBitmapFontOptions {
  readonly data: BeatorajaBitmapFontData;
  /** The pages, by id; `Texture.EMPTY` for one that could not be read. */
  readonly textures: Texture[];
  readonly type?: BeatorajaFontType;
  readonly fallbacks?: readonly BeatorajaFallbackBitmapFont[];
  /** CSS family names of the vector fonts, in their order. */
  readonly vectorFamilies?: readonly string[];
}

/** Letters that stand in for each other: the wave dash and the full-width tilde. */
const EQUIVALENTS: Readonly<Record<string, string>> = { '\u301c': '\uff5e', '\uff5e': '\u301c' };

/** The letters whose feet give a font's base line, the first a font has. */
const BASELINE_LETTERS = ['H', 'E', 'T', 'M', 'N', 'P', 'R', 'A'];

interface BorrowedPage {
  texture?: Texture;
  /** What to do once the page is loaded. */
  waiting: ((texture: Texture) => void)[];
}

/**
 * Pixi asks a font for the letters of a text before it lays the text out ({@link ensureCharacters}); a letter on a page
 * that is still loading takes its place without a picture, and {@link revision} grows when the picture arrives.
 */
export class BeatorajaBitmapFont extends BitmapFont {
  readonly type: BeatorajaFontType;
  readonly pageWidth: number;
  readonly pageHeight: number;
  /** Grows when a text drawn with this font must be drawn again. */
  revision = 0;
  private readonly anchorOffset: number;
  /** The base line, from a line's top. */
  private readonly baseline: number;
  private readonly fallbacks: readonly BeatorajaFallbackBitmapFont[];
  private readonly borrowedPages = new Map<BeatorajaFallbackBitmapFont, Map<number, BorrowedPage>>();
  private readonly families: string;
  private readonly generated = new Map<string, GeneratedGlyphs>();
  /** The letters this font does not hold itself, with whether their picture is of distances. */
  private readonly borrowed = new Map<string, { readonly distances: boolean; readonly generated: boolean }>();
  private disposed = false;

  constructor(options: BeatorajaBitmapFontOptions) {
    const { data, textures } = options;
    super({ data: { ...data, baseLineOffset: bitmapFontBaseLineOffset(data, data.verticalPadding) }, textures });
    // The letters of a page that could not be read keep their places.
    if (textures.includes(Texture.EMPTY)) {
      for (const [letter, { page }] of Object.entries(data.chars)) {
        if (textures[page] === Texture.EMPTY) delete this.chars[letter]!.texture;
      }
    }
    this.type = options.type ?? 0;
    this.pageWidth = data.pageWidth;
    this.pageHeight = data.pageHeight;
    this.anchorOffset = data.anchorOffset;
    this.baseline = bitmapFontBaseline(data);
    this.fallbacks = options.fallbacks ?? [];
    this.families = cssFontFamilies(options.vectorFamilies ?? []);
  }

  /** Finds the letters of a text that the font lacks. */
  ensureCharacters(text: string): void {
    for (const letter of CanvasTextMetrics.graphemeSegmenter(text)) {
      if (letter in this.chars || letter === '\n' || letter === '\r' || letter === '\r\n') continue;
      const found = this.borrow(letter);
      if (found !== undefined) this.chars[letter] = found;
    }
  }

  /** Whether a letter's picture holds distances to its edges, to draw with the distance-field shader. */
  holdsDistances(letter: string): boolean {
    return this.type !== 0 && (this.borrowed.get(letter)?.distances ?? true);
  }

  /** A letter drawn with a vector font once more with an outline, or `undefined` for one of a `.fnt` font. */
  outlinedGlyph(letter: string, outline: GlyphOutline): CharData | undefined {
    return this.borrowed.get(letter)?.generated === true ? this.generate(letter, outline) : undefined;
  }

  override destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    // These share the pictures of other letters, or of the pages freed below.
    for (const letter of this.borrowed.keys()) delete this.chars[letter];
    for (const pages of this.borrowedPages.values()) for (const { texture } of pages.values()) texture?.destroy(true);
    for (const glyphs of this.generated.values()) glyphs.destroy();
    super.destroy();
  }

  private borrow(letter: string): CharData | undefined {
    // A variation selector chooses between pictures of the letter before it; a `.fnt` font has one.
    const plain = letter.replace(/[\ufe00-\ufe0f]/g, '');
    const own = plain === letter ? undefined : this.chars[plain];
    if (own !== undefined) return this.keep(letter, own, true);
    const equivalent = EQUIVALENTS[plain];
    return (
      this.borrowFromBitmapFonts(letter, plain) ??
      (equivalent === undefined
        ? undefined
        : equivalent in this.chars
          ? this.keep(letter, this.chars[equivalent]!, true)
          : this.borrowFromBitmapFonts(letter, equivalent)) ??
      this.borrowFromVectorFonts(letter)
    );
  }

  private keep(letter: string, glyph: CharData, distances: boolean, generated = false): CharData {
    this.borrowed.set(letter, { distances, generated });
    return glyph;
  }

  private borrowFromBitmapFonts(letter: string, wanted: string): CharData | undefined {
    for (const fallback of this.fallbacks) {
      const glyph = fallback.data.chars[wanted];
      if (glyph === undefined) continue;
      const char: CharData = {
        id: glyph.id,
        xOffset: glyph.xOffset,
        yOffset: glyph.yOffset + this.anchorOffset - fallback.data.anchorOffset,
        xAdvance: glyph.xAdvance,
        kerning: {},
      };
      if (glyph.width > 0 && glyph.height > 0) {
        this.withPage(fallback, glyph.page, (page) => {
          const { x, y, width, height } = glyph;
          char.texture = new Texture({ source: page.source, frame: new Rectangle(x, y, width, height) });
        });
      }
      return this.keep(letter, char, fallback.type !== 0);
    }
    return undefined;
  }

  private withPage(font: BeatorajaFallbackBitmapFont, id: number, use: (texture: Texture) => void): void {
    let pages = this.borrowedPages.get(font);
    if (pages === undefined) this.borrowedPages.set(font, (pages = new Map()));
    const known = pages.get(id);
    if (known !== undefined) {
      if (known.texture === undefined) known.waiting.push(use);
      else use(known.texture);
      return;
    }
    const page: BorrowedPage = { waiting: [use] };
    pages.set(id, page);
    void font.loadPage(id).then((texture) => {
      if (texture === undefined) return;
      if (this.disposed) {
        texture.destroy(true);
        return;
      }
      page.texture = texture;
      for (const waiting of page.waiting) waiting(texture);
      page.waiting.length = 0;
      this.revision += 1;
    });
  }

  private borrowFromVectorFonts(letter: string): CharData | undefined {
    const glyph = this.generate(letter);
    return glyph === undefined ? undefined : this.keep(letter, glyph, false, true);
  }

  private generate(letter: string, outline?: GlyphOutline): CharData | undefined {
    const key = outline === undefined ? '' : `${outline.width} ${outline.color}`;
    let glyphs = this.generated.get(key);
    if (glyphs === undefined) {
      glyphs = new GeneratedGlyphs(this.families, this.baseMeasurementFontSize, outline);
      this.generated.set(key, glyphs);
    }
    const glyph = glyphs.glyph(letter);
    return glyph === undefined ? undefined : charData(letter, glyph, this.baseline);
  }
}

/** The CSS `font-family` list of fonts to try in turn, ending with the player's system fonts. */
export function cssFontFamilies(families: readonly string[]): string {
  return [...families.map((family) => `'${family}'`), 'sans-serif'].join(', ');
}

/** Where a `.fnt` font's letters stand, from a line's top. */
export function bitmapFontBaseline(data: BeatorajaBitmapFontData): number {
  const letter = BASELINE_LETTERS.map((name) => data.chars[name]).find((glyph) => (glyph?.height ?? 0) > 0);
  return letter === undefined
    ? data.lineHeight - data.baseLineOffset
    : letter.yOffset + letter.height - data.bottomPadding;
}

function charData(letter: string, glyph: GeneratedGlyph, baseline: number): CharData {
  return {
    id: letter.codePointAt(0)!,
    xOffset: glyph.xOffset,
    yOffset: baseline - glyph.ascent,
    xAdvance: glyph.xAdvance,
    kerning: {},
    ...(glyph.texture === undefined ? {} : { texture: glyph.texture }),
  };
}
