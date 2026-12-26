/**
 * The texts of an LR2 play skin: the `#LR2FONT` bitmap fonts once loaded, and the glyph containers of the texts drawn
 * with them.
 */

import type { LR2DestinationRect, LR2SystemFont, LR2TextElement } from '@be-music/skin-lr2';
import { type Container, TextStyle } from 'pixi.js';
import { makeLR2BitmapTextSprite, type LR2LoadedFont } from '../../skin/lr2/bitmap-text.ts';
import { placeLR2SystemText, resolveLR2SystemTextStyle } from '../../skin/lr2/system-text.ts';
import { drawLabel } from '../../stage/draw-label.ts';
import { LR2_JUDGE_FALLBACK_FONT, LR2_TEXT_FALLBACK_FONT } from '../shared/fonts.ts';
import { BLUE } from '../shared/play-constants.ts';
import type { LR2DrawSlice } from './draw-slice.ts';

/**
 * Draws the skin's texts and keeps what they are made of.
 *
 * A bitmap-font text is a whole `Container` of glyph sprites (`makeLR2BitmapTextSprite`), which a pool cannot recycle,
 * so each element keeps its container while everything but its position stays the same.
 */
export class LR2PlayText {
  private fonts: ReadonlyMap<number, LR2LoadedFont> = new Map();
  private readonly cache = new Map<LR2TextElement, { key: string; font: LR2LoadedFont; node: Container }>();
  /** The skin's `#FONT` fonts, by the font index of its texts. */
  private readonly systemFonts: readonly LR2SystemFont[];
  private judgeStyle: TextStyle | undefined;

  public constructor(systemFonts: readonly LR2SystemFont[]) {
    this.systemFonts = systemFonts;
  }

  /** The skin's bitmap fonts have loaded. */
  public setFonts(fonts: ReadonlyMap<number, LR2LoadedFont>): void {
    this.fonts = fonts;
  }

  /**
   * Draws `value` as `element` at `dst`, in the skin's `#LR2FONT` bitmap font when it has loaded, else in a system font.
   * Either is as high as the destination, a wider string is squeezed to its width, and a destination without a width or
   * height draws nothing.
   */
  public draw(slice: LR2DrawSlice, element: LR2TextElement, value: string, dst: LR2DestinationRect): void {
    if (dst.w === 0 || dst.h === 0) return;
    const font = this.fonts.get(element.font);
    if (font === undefined) this.drawSystemText(slice, element, value, dst);
    else slice.addNode(this.bitmapText(element, value, dst, font));
  }

  /** The style of the judgement drawn as text when the skin draws none. */
  public fallbackJudgeStyle(): TextStyle {
    this.judgeStyle ??= new TextStyle({
      fill: BLUE,
      stroke: { color: 0xffffff, width: 2 },
      fontSize: 32,
      fontWeight: '800',
      fontFamily: LR2_JUDGE_FALLBACK_FONT,
    });
    return this.judgeStyle;
  }

  /** Drops the cached containers and the fonts: the skin is gone. */
  public clear(): void {
    for (const { node } of this.cache.values()) node.destroy({ children: true });
    this.cache.clear();
    this.fonts = new Map();
  }

  private bitmapText(element: LR2TextElement, value: string, dst: LR2DestinationRect, font: LR2LoadedFont): Container {
    const key = [value, dst.w, dst.h, dst.r, dst.g, dst.b, dst.alpha, dst.blend].join('\u0000');
    const cached = this.cache.get(element);
    if (cached !== undefined && cached.key === key && cached.font === font) {
      cached.node.position.set(dst.x, dst.y);
      return cached.node;
    }
    cached?.node.destroy({ children: true });
    const node = makeLR2BitmapTextSprite(value, element, dst, font);
    this.cache.set(element, { key, font, node });
    return node;
  }

  private drawSystemText(slice: LR2DrawSlice, element: LR2TextElement, value: string, dst: LR2DestinationRect): void {
    const systemFont = this.systemFonts[element.font];
    const style = resolveLR2SystemTextStyle(element, systemFont, LR2_TEXT_FALLBACK_FONT);
    const node = slice.acquireText(value, style);
    if (node.style !== style) node.style = style;
    node.text = value;
    node.label = drawLabel(element, 'text', element.st);
    placeLR2SystemText(node, element, dst, systemFont);
  }
}
