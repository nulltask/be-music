import { Container, Sprite, Texture, Rectangle } from 'pixi.js';
import type { LR2DestinationRect, LR2TextElement } from '@be-music/skin-lr2';
import { stringToLR2CharCodes, type LR2BitmapFont, type LR2FontGlyph } from '@be-music/skin-lr2';
import { mapLR2BlendMode, resolveLR2DrawAlpha } from './blend.ts';
import { filterLR2Texture } from './render.ts';

/**
 * Loaded LR2 font payload — the parsed `.lr2font` metadata plus one Pixi `Texture` per `#T <gr>` image declaration. The
 * renderer samples sub-rects from these textures by glyph and stamps them at the destination position.
 */
export interface LR2LoadedFont {
  font: LR2BitmapFont;
  /** `#T <gr>` index → loaded texture. */
  textures: Map<number, Texture>;
}

/**
 * Stub-cache reused across renders. Pixi v8 holds renderer-side state per `Texture` (atlas page, GraphicsContext), so
 * re-using the same cropped textures across frames keeps GPU memory bounded even as the bar list rebuilds glyph sprites
 * every frame.
 */
const glyphTextureCache = new WeakMap<Texture, Map<string, Texture>>();

function getGlyphTexture(baseTexture: Texture, glyph: LR2FontGlyph): Texture {
  let perBase = glyphTextureCache.get(baseTexture);
  if (!perBase) {
    perBase = new Map();
    glyphTextureCache.set(baseTexture, perBase);
  }
  const key = `${glyph.x}|${glyph.y}|${glyph.w}|${glyph.h}`;
  const cached = perBase.get(key);
  if (cached) return cached;
  const cropped = new Texture({
    source: baseTexture.source,
    frame: new Rectangle(glyph.x, glyph.y, glyph.w, glyph.h),
  });
  perBase.set(key, cropped);
  return cropped;
}

/** The character LR2 draws for one its font has no image for. */
const MISSING_GLYPH_CODE = '?'.charCodeAt(0);

/**
 * Renders `value` into a Pixi `Container` with an LR2 bitmap font, as LR2 does (OpenLR2 `LRDrawText`): the font's
 * reference size (`#S`) is scaled to the destination's height, a string wider than the destination's width is squeezed
 * to it, and `x` is the string's left edge, centre or right edge by its alignment. A character the font has no image
 * for draws as `?`. A destination without a width or height draws nothing. The container stands at the destination, so
 * the caller can move the text by its position.
 */
export function makeLR2BitmapTextSprite(
  value: string,
  element: LR2TextElement,
  dst: LR2DestinationRect,
  loaded: LR2LoadedFont,
): Container {
  const root = new Container();
  root.label = `lr2-bitmap-text[st=${element.st},font=${element.font}]`;
  root.alpha = resolveLR2DrawAlpha(dst);
  root.position.set(dst.x, dst.y);
  const { font } = loaded;
  const glyphs: LR2FontGlyph[] = [];
  if (dst.w !== 0 && dst.h !== 0) {
    for (const code of stringToLR2CharCodes(value)) {
      const glyph = (code === undefined ? undefined : font.glyphs.get(code)) ?? font.glyphs.get(MISSING_GLYPH_CODE);
      if (glyph !== undefined) glyphs.push(glyph);
    }
  }
  if (glyphs.length === 0) return root;

  const width = glyphs.reduce((sum, glyph) => sum + glyph.w, 0) + font.spacing * (glyphs.length - 1);
  const scaleY = dst.h / Math.max(1, font.baseSize);
  const scaleX = scaleY * (width > dst.w ? dst.w / width : 1);
  const anchor = element.alignment === 'left' ? 0 : element.alignment === 'center' ? 0.5 : 1;
  const inner = new Container();
  inner.label = 'lr2-bitmap-text/inner';
  inner.scale.set(scaleX, scaleY);
  inner.position.x = -Math.trunc(width * scaleX * anchor);
  const tint = (dst.r << 16) | (dst.g << 8) | dst.b;
  const blendMode = mapLR2BlendMode(dst.blend);
  let x = 0;
  for (const glyph of glyphs) {
    const baseTexture = loaded.textures.get(glyph.gr);
    if (baseTexture && glyph.w > 0 && glyph.h > 0) {
      const sprite = new Sprite(filterLR2Texture(getGlyphTexture(baseTexture, glyph), dst));
      sprite.position.set(x, 0);
      sprite.tint = tint;
      sprite.blendMode = blendMode;
      inner.addChild(sprite);
    }
    x += glyph.w + font.spacing;
  }
  root.addChild(inner);
  return root;
}
