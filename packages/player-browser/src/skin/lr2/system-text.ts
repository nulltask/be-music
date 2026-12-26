import { TextStyle, type Text, type TextStyleFontWeight } from 'pixi.js';
import type { LR2DestinationRect, LR2SystemFont, LR2TextElement } from '@be-music/skin-lr2';
import { mapLR2BlendMode, resolveLR2DrawAlpha } from './blend.ts';

/** How far the black edge of an edged `#FONT` reaches around its characters, in pixels of the font's own size. */
const EDGE_WIDTH = 1;

/** The horizontal and vertical scale of a string `width` wide in a font `fontSize` high. */
export function resolveLR2TextScale(
  width: number,
  fontSize: number,
  dst: { readonly w: number; readonly h: number },
): { x: number; y: number } {
  const y = Math.abs(dst.h) / fontSize;
  const limit = Math.abs(dst.w);
  // LR2 measures the string before it scales it (OpenLR2 `LRDrawText`).
  return { x: width > limit ? (limit / width) * y : y, y };
}

const styles = new Map<string, TextStyle>();

/**
 * The style `element` draws in with a system font, white for the destination's colour to tint. It rasterizes at the
 * height it is drawn with, so it stays sharp whatever size the skin's `#FONT` (`font`) declares; the height is the
 * element's first row's, so a text whose size animates keeps its picture. The same object each time, as a new one makes
 * Pixi lay the text out again.
 */
export function resolveLR2SystemTextStyle(
  element: LR2TextElement,
  font: LR2SystemFont | undefined,
  fontFamily: string,
): TextStyle {
  const fontSize = Math.max(1, Math.round(Math.abs(element.destination.h)));
  const weight = font?.weight ?? 400;
  const edge = font?.edged === true ? EDGE_WIDTH * (fontSize / font.size) : 0;
  const key = `${fontSize}:${weight}:${edge}:${fontFamily}`;
  let style = styles.get(key);
  if (style === undefined) {
    style = new TextStyle({
      fill: 0xffffff,
      fontSize,
      fontWeight: `${weight}` as TextStyleFontWeight,
      fontFamily,
      ...(edge > 0 ? { stroke: { color: 0x000000, width: edge * 2, join: 'round' } } : {}),
    });
    styles.set(key, style);
  }
  return style;
}

/**
 * Places a system-font `node` that holds a `#SRC_TEXT`'s string in its {@link resolveLR2SystemTextStyle} as LR2 draws
 * it: `font` (the skin's `#FONT`) scaled to the destination's height and squeezed to its width, with
 * the destination's x at the string's left edge, centre or right edge by its alignment.
 */
export function placeLR2SystemText(
  node: Text,
  element: LR2TextElement,
  dst: LR2DestinationRect,
  font: LR2SystemFont | undefined,
): void {
  const drawnSize = node.style.fontSize;
  const fontSize = font?.size ?? drawnSize;
  node.scale.set(1, 1);
  const scale = resolveLR2TextScale((node.width * fontSize) / drawnSize, fontSize, dst);
  node.scale.set((scale.x * fontSize) / drawnSize, (scale.y * fontSize) / drawnSize);
  node.anchor.set(element.alignment === 'left' ? 0 : element.alignment === 'center' ? 0.5 : 1, 0.5);
  node.position.set(dst.x, dst.y + dst.h / 2);
  node.alpha = resolveLR2DrawAlpha(dst);
  node.tint = (dst.r << 16) | (dst.g << 8) | dst.b;
  node.blendMode = mapLR2BlendMode(dst.blend);
}
