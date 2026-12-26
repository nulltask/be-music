// Letters drawn with a vector font, for a `.fnt` font that lacks them.

import { DOMAdapter, ImageSource, Rectangle, Texture } from 'pixi.js';

const PAGE_SIZE = 1024;
const MARGIN = 2;

export interface GeneratedGlyph {
  /** From the pen to the picture's left edge. */
  readonly xOffset: number;
  /** From the base line up to the picture's top edge. */
  readonly ascent: number;
  readonly xAdvance: number;
  /** Absent for a letter without ink. */
  readonly texture?: Texture;
}

export interface GlyphOutline {
  readonly width: number;
  /** A CSS color. */
  readonly color: string;
}

interface Page {
  readonly context: CanvasRenderingContext2D;
  readonly source: ImageSource;
}

/** Draws letters in white, one by one as they are asked for, onto pages shared by a font size and an outline. */
export class GeneratedGlyphs {
  private readonly font: string;
  private readonly outline: GlyphOutline | undefined;
  private readonly glyphs = new Map<string, GeneratedGlyph | undefined>();
  private readonly pages: Page[] = [];
  private x = 0;
  private y = 0;
  private rowHeight = 0;

  /** `families` is a CSS `font-family` list. */
  constructor(families: string, size: number, outline?: GlyphOutline) {
    this.font = `${size}px ${families}`;
    this.outline = outline;
  }

  /** The glyph of a letter, or `undefined` where there is no canvas to draw on. */
  glyph(letter: string): GeneratedGlyph | undefined {
    if (!this.glyphs.has(letter)) this.glyphs.set(letter, this.draw(letter));
    return this.glyphs.get(letter);
  }

  destroy(): void {
    for (const glyph of this.glyphs.values()) glyph?.texture?.destroy();
    for (const { source } of this.pages) source.destroy();
    this.glyphs.clear();
    this.pages.length = 0;
  }

  private draw(letter: string): GeneratedGlyph | undefined {
    const page = this.pages.at(-1) ?? this.addPage();
    if (page === undefined) return undefined;
    const metrics = page.context.measureText(letter);
    const margin = MARGIN + Math.ceil(this.outline?.width ?? 0);
    const left = Math.ceil(metrics.actualBoundingBoxLeft) + margin;
    const ascent = Math.ceil(metrics.actualBoundingBoxAscent) + margin;
    const width = Math.min(PAGE_SIZE, left + Math.ceil(metrics.actualBoundingBoxRight) + margin);
    const height = Math.min(PAGE_SIZE, ascent + Math.ceil(metrics.actualBoundingBoxDescent) + margin);
    const glyph = { xOffset: -left, ascent, xAdvance: metrics.width };
    if (width <= 2 * margin || height <= 2 * margin) return glyph;

    const { context, source } = this.place(page, width, height);
    if (this.outline !== undefined) {
      context.strokeStyle = this.outline.color;
      context.lineWidth = this.outline.width * 2;
      context.strokeText(letter, this.x + left, this.y + ascent);
    }
    context.fillText(letter, this.x + left, this.y + ascent);
    source.update();
    const texture = new Texture({ source, frame: new Rectangle(this.x, this.y, width, height) });
    this.x += width;
    this.rowHeight = Math.max(this.rowHeight, height);
    return { ...glyph, texture };
  }

  /** Moves to a free place of the size, on a new row or page when the current one is full. */
  private place(page: Page, width: number, height: number): Page {
    if (this.x + width > PAGE_SIZE) {
      this.x = 0;
      this.y += this.rowHeight;
      this.rowHeight = 0;
    }
    return this.y + height > PAGE_SIZE ? (this.addPage() ?? page) : page;
  }

  private addPage(): Page | undefined {
    if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return undefined;
    const canvas = DOMAdapter.get().createCanvas(PAGE_SIZE, PAGE_SIZE);
    const context = canvas.getContext('2d') as CanvasRenderingContext2D | null;
    if (context === null) return undefined;
    context.font = this.font;
    context.textBaseline = 'alphabetic';
    context.lineJoin = 'round';
    context.fillStyle = '#ffffff';
    const source = new ImageSource({ resource: canvas, alphaMode: 'premultiply-alpha-on-upload' });
    const page = { context, source };
    this.pages.push(page);
    this.x = 0;
    this.y = 0;
    this.rowHeight = 0;
    return page;
  }
}
