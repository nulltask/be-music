import { FREE_ZONE_LOOK } from '@be-music/player-skin-sdk';
import type { Graphics } from 'pixi.js';

/**
 * Draw a FREE ZONE as the built-in skins do (`FREE_ZONE_LOOK`): a band from `top` (its end) down to `bottom` (its
 * start), filled with no line at either end. `alpha` scales the band (HIDDEN and the like).
 */
export function drawFreeZoneBand(
  graphics: Graphics,
  x: number,
  w: number,
  top: number,
  bottom: number,
  alpha: number,
): void {
  const height = bottom - top;
  if (height <= 0 || w <= 0 || alpha <= 0) return;
  graphics.rect(x, top, w, height).fill({ color: FREE_ZONE_LOOK.color, alpha: FREE_ZONE_LOOK.fillAlpha * alpha });
}
