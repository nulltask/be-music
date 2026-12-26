import type { BeMusicRect, ButtonKeyCircle } from '@be-music/player-skin-sdk';
import type { Graphics } from 'pixi.js';
import { INK, STAR, VOID } from './style.ts';

/**
 * A round 9 KEY button. It shows its colour dimly at rest, so the row reads as the controller's; a press fills it with
 * light and sinks it a little. `lit` is the lane's key beam (0..1).
 */
export function drawRoundKey(graphics: Graphics, { x, y, radius }: ButtonKeyCircle, color: number, lit: number): void {
  const press = lit * lit;
  // It sinks inside its own ring, which stays where it is.
  const face = Math.max(1, radius - press);
  graphics.circle(x, y, radius).fill({ color: VOID, alpha: 0.9 });
  graphics.circle(x, y, face).fill({ color, alpha: 0.3 + 0.7 * lit });
  if (lit > 0) graphics.circle(x, y, face * 0.55).fill({ color: STAR, alpha: press * 0.4 });
  graphics.circle(x, y, radius).stroke({ color, width: 1, alpha: 0.6 + 0.4 * lit, alignment: 1 });
}

/** The foot pedal: a flat plate with two treads in the lower half of the key strip `strip`, down at the player's feet. */
export function drawPedalKey(graphics: Graphics, strip: BeMusicRect, color: number, lit: number): void {
  const x = strip.x + 2;
  const w = Math.max(2, strip.w - 4);
  const h = Math.round(strip.h / 2);
  const y = strip.y + strip.h - h;
  graphics.rect(x, y, w, h).fill({ color: INK, alpha: 0.75 });
  if (lit > 0) graphics.rect(x, y, w, h).fill({ color, alpha: 0.75 * lit });
  for (const share of [1 / 3, 2 / 3]) {
    graphics.rect(x + 3, y + Math.round(h * share), Math.max(1, w - 6), 1).fill({ color, alpha: 0.4 + 0.4 * lit });
  }
  graphics.rect(x, y, w, h).stroke({ color, width: 1, alpha: 0.4 + 0.55 * lit, alignment: 1 });
}
