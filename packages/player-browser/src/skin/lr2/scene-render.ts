import { type Container, Text } from 'pixi.js';
import type { LR2DestinationRect, LR2SystemFont, LR2TextElement } from '@be-music/skin-lr2';
import { makeLR2BitmapTextSprite, type LR2LoadedFont } from './bitmap-text.ts';
import { placeLR2SystemText, resolveLR2SystemTextStyle } from './system-text.ts';

const FALLBACK_TEXT_FONT = 'ui-sans-serif, system-ui, sans-serif';

export { resolveScaledViewport, type ScaledViewport } from '../../stage/viewport.ts';

export interface LR2TextSpriteOptions {
  /**
   * Loaded LR2 bitmap fonts keyed by font index (`#LR2FONT` declaration order). When the element's `font` field hits a
   * loaded entry, `makeLR2TextSprite` returns a bitmap-text `Container` instead of the system-font `Text` fallback —
   * matching what real LR2 paints with `#SRC_TEXT`.
   */
  bitmapFonts?: ReadonlyMap<number, LR2LoadedFont>;
  /** The skin's `#FONT` declarations, indexed by the same per-kind font index as `bitmapFonts`. */
  systemFonts?: ReadonlyArray<LR2SystemFont>;
}

/** Whether an evaluated destination draws: it is on screen now, its timer runs and its ops hold. */
export function isDestinationVisible(
  destination: LR2DestinationRect | undefined,
  ops: ReadonlySet<number>,
  timerActive: (timer: number) => boolean,
): destination is LR2DestinationRect {
  if (destination === undefined || !timerActive(destination.timer)) {
    return false;
  }
  for (const op of destination.ops) {
    if (op === 0) continue;
    if (op > 0) {
      if (!ops.has(op)) {
        return false;
      }
    } else if (ops.has(-op)) {
      return false;
    }
  }
  return true;
}

/**
 * Renders an LR2 `#SRC_TEXT` element into a Pixi node — a bitmap- font `Container` when the element's `font` index
 * points at a loaded `#LR2FONT`, or a system-font `Text` fallback otherwise.
 *
 * Returning a `Container` (instead of `Text` specifically) is the union of both paths; callers attach the result with
 * `addChild` either way, which is the only API contract the scene renderers rely on.
 */
export function makeLR2TextSprite(
  value: string,
  element: LR2TextElement,
  dst: LR2DestinationRect = element.destination,
  options: LR2TextSpriteOptions = {},
): Container {
  // Bitmap path — chosen when the host loaded the matching `#LR2FONT` payload. Empty strings are still painted as an
  // empty Container so the caller's `addChild` doesn't need to null-check; the visible result is just nothing, same as
  // the text fallback would produce for "".
  const loaded = options.bitmapFonts?.get(element.font);
  if (loaded) {
    return makeLR2BitmapTextSprite(value, element, dst, loaded);
  }
  const font = options.systemFonts?.[element.font];
  const text = new Text({ text: value, style: resolveLR2SystemTextStyle(element, font, FALLBACK_TEXT_FONT) });
  text.label = `text[st=${element.st}]`;
  text.visible = dst.w !== 0 && dst.h !== 0;
  if (text.visible) placeLR2SystemText(text, element, dst, font);
  return text;
}
