/**
 * The texts of an LR2 skin on one screen: in the skin's `#LR2FONT` bitmap fonts once they have loaded, and in a system
 * font before that and for a `#FONT`.
 *
 * A bitmap-font text is a container of glyph sprites, which the pools of an {@link LR2DrawSlice} cannot recycle, so it
 * is kept here from one frame to the next, by element. An element may draw several texts a frame, as a bar title does on
 * every bar: each takes the node that drew the same string on the last frame, so a list that scrolls lays out only the
 * titles that come in.
 */

import type { LR2DestinationRect, LR2SystemFont, LR2TextElement } from '@be-music/skin-lr2';
import type { Container } from 'pixi.js';
import { drawLabel } from '../../stage/draw-label.ts';
import { LR2BitmapText, type LR2LoadedFont } from './bitmap-text.ts';
import type { LR2DrawSlice } from './draw-slice.ts';
import { placeLR2SystemText, resolveLR2SystemTextStyle } from './system-text.ts';

const SYSTEM_FONT = 'ui-sans-serif, system-ui, sans-serif';

/** A bitmap-font text with the frame that last drew it. */
interface KeptText {
  readonly text: LR2BitmapText;
  drawnAt: number;
}

/** See the module comment. A frame draws after {@link begin}. */
export class LR2SkinText {
  /** The skin's bitmap fonts by index; empty until they have loaded. */
  public fonts: ReadonlyMap<number, LR2LoadedFont> = new Map();
  /** The skin's `#FONT` fonts, by the font index of its texts. */
  private readonly systemFonts: readonly LR2SystemFont[];
  private readonly kept = new Map<LR2TextElement, KeptText[]>();
  private frame = 0;

  public constructor(systemFonts: readonly LR2SystemFont[]) {
    this.systemFonts = systemFonts;
  }

  /** Starts a frame. */
  public begin(): void {
    this.frame += 1;
  }

  /**
   * Draws `value` as `element` at `dst`, over everything `slice` has drawn this frame. The text is as high as the
   * destination, a wider string is squeezed to its width, and a destination without a width or height draws nothing.
   */
  public draw(
    slice: LR2DrawSlice,
    element: LR2TextElement,
    value: string,
    dst: LR2DestinationRect,
  ): Container | undefined {
    if (dst.w === 0 || dst.h === 0) return undefined;
    const font = this.fonts.get(element.font);
    if (font === undefined) return this.drawSystemText(slice, element, value, dst);
    const text = this.bitmapText(element, value);
    text.update(value, dst, font);
    slice.addNode(text.node);
    return text.node;
  }

  /** Frees the texts and forgets the fonts: the skin is gone. No slice may still hold one. */
  public clear(): void {
    for (const texts of this.kept.values()) for (const { text } of texts) text.destroy();
    this.kept.clear();
    this.fonts = new Map();
  }

  /**
   * The node `element` draws `value` with: the one that showed it last, or else one the last frame did not draw, which
   * no other text of this frame can ask for.
   */
  private bitmapText(element: LR2TextElement, value: string): LR2BitmapText {
    let texts = this.kept.get(element);
    if (texts === undefined) this.kept.set(element, (texts = []));
    let found: KeptText | undefined;
    for (let index = 0; index < texts.length; index += 1) {
      const each = texts[index]!;
      if (each.drawnAt === this.frame) continue;
      if (each.text.shows(value)) {
        found = each;
        break;
      }
      if (each.drawnAt < this.frame - 1) found ??= each;
    }
    if (found === undefined) texts.push((found = { text: new LR2BitmapText(element), drawnAt: 0 }));
    found.drawnAt = this.frame;
    return found.text;
  }

  private drawSystemText(
    slice: LR2DrawSlice,
    element: LR2TextElement,
    value: string,
    dst: LR2DestinationRect,
  ): Container {
    const font = this.systemFonts[element.font];
    const style = resolveLR2SystemTextStyle(element, font, SYSTEM_FONT);
    const node = slice.acquireText(value, style);
    if (node.style !== style) node.style = style;
    node.text = value;
    node.label = drawLabel(element, 'text', element.st);
    placeLR2SystemText(node, element, dst, font);
    return node;
  }
}
