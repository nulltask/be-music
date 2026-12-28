import { Container, Sprite, type Texture } from 'pixi.js';
import type { LR2DestinationRect, LR2TextElement } from '@be-music/skin-lr2';
import { stringToLR2CharCodes, type LR2BitmapFont, type LR2FontGlyph } from '@be-music/skin-lr2';
import { mapLR2BlendMode, resolveLR2DrawAlpha } from './blend.ts';
import { createCroppedTexture, filterLR2Texture } from './render.ts';

/**
 * Loaded LR2 font payload — the parsed `.lr2font` metadata plus one Pixi `Texture` per `#T <gr>` image declaration. The
 * renderer samples sub-rects from these textures by glyph and stamps them at the destination position.
 */
export interface LR2LoadedFont {
  font: LR2BitmapFont;
  /** `#T <gr>` index → loaded texture. */
  textures: Map<number, Texture>;
}

/** The character LR2 draws for one its font has no image for. */
const MISSING_GLYPH_CODE = '?'.charCodeAt(0);

/**
 * A `#SRC_TEXT` in an LR2 bitmap font, drawn as LR2 does (OpenLR2 `LRDrawText`): the font's reference size (`#S`) is
 * scaled to the destination's height, a string wider than the destination's width is squeezed to it, and `x` is the
 * string's left edge, centre or right edge by its alignment. A character the font has no image for draws as `?`. A
 * destination without a width or height draws nothing.
 *
 * It holds one sprite per character, so its owner keeps it from one frame to the next: {@link update} lays the
 * characters out again only when the string, the font or the size changes.
 */
export class LR2BitmapText {
  /** Stands at the destination, with its opacity. */
  public readonly node: Container = new Container();
  /** Holds the characters in the font's own pixels, scaled to the destination. */
  private readonly line = new Container();
  private readonly glyphs: Sprite[] = [];
  /** How many of {@link glyphs} the string uses; the ones past it are hidden. */
  private glyphCount = 0;
  private readonly element: LR2TextElement;
  private value: string | undefined;
  private loaded: LR2LoadedFont | undefined;
  private width = 0;
  private height = 0;
  private filter = 0;
  private tint = 0xffffff;
  private blend: number | undefined;

  public constructor(element: LR2TextElement) {
    this.element = element;
    this.node.label = `lr2-bitmap-text[st=${element.st},font=${element.font}]`;
    this.line.label = 'lr2-bitmap-text/inner';
    this.node.addChild(this.line);
  }

  /** Whether the last {@link update} drew `value`. */
  public shows(value: string): boolean {
    return this.value === value;
  }

  /** Draws `value` at `dst` in `loaded`. */
  public update(value: string, dst: LR2DestinationRect, loaded: LR2LoadedFont): void {
    this.node.alpha = resolveLR2DrawAlpha(dst);
    this.node.position.set(dst.x, dst.y);
    const tint = (dst.r << 16) | (dst.g << 8) | dst.b;
    let restyled = tint !== this.tint || dst.blend !== this.blend;
    if (
      value !== this.value ||
      loaded !== this.loaded ||
      dst.w !== this.width ||
      dst.h !== this.height ||
      dst.filter !== this.filter
    ) {
      this.layOut(value, dst, loaded);
      restyled = true;
    }
    if (!restyled) return;
    this.tint = tint;
    this.blend = dst.blend;
    const blendMode = mapLR2BlendMode(dst.blend);
    for (let index = 0; index < this.glyphCount; index += 1) {
      const glyph = this.glyphs[index]!;
      glyph.tint = tint;
      glyph.blendMode = blendMode;
    }
  }

  public destroy(): void {
    this.node.destroy({ children: true });
  }

  private layOut(value: string, dst: LR2DestinationRect, loaded: LR2LoadedFont): void {
    this.value = value;
    this.loaded = loaded;
    this.width = dst.w;
    this.height = dst.h;
    this.filter = dst.filter;
    const { font, textures } = loaded;
    const characters: LR2FontGlyph[] = [];
    if (dst.w !== 0 && dst.h !== 0) {
      for (const code of stringToLR2CharCodes(value)) {
        const glyph = (code === undefined ? undefined : font.glyphs.get(code)) ?? font.glyphs.get(MISSING_GLYPH_CODE);
        if (glyph !== undefined) characters.push(glyph);
      }
    }
    let count = 0;
    let x = 0;
    for (const glyph of characters) {
      const texture = createCroppedTexture(textures.get(glyph.gr), glyph);
      if (texture !== undefined) {
        const sprite = this.glyphAt(count);
        sprite.texture = filterLR2Texture(texture, dst);
        sprite.position.set(x, 0);
        sprite.visible = true;
        count += 1;
      }
      x += glyph.w + font.spacing;
    }
    for (let index = count; index < this.glyphs.length; index += 1) this.glyphs[index]!.visible = false;
    this.glyphCount = count;
    if (characters.length === 0) return;
    const width = x - font.spacing;
    const scaleY = dst.h / Math.max(1, font.baseSize);
    const scaleX = scaleY * (width > dst.w ? dst.w / width : 1);
    const { alignment } = this.element;
    const anchor = alignment === 'left' ? 0 : alignment === 'center' ? 0.5 : 1;
    this.line.scale.set(scaleX, scaleY);
    this.line.position.x = -Math.trunc(width * scaleX * anchor);
  }

  private glyphAt(index: number): Sprite {
    let glyph = this.glyphs[index];
    if (glyph === undefined) {
      glyph = new Sprite();
      this.glyphs.push(glyph);
      this.line.addChild(glyph);
    }
    return glyph;
  }
}
