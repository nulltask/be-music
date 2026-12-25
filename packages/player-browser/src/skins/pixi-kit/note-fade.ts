import type { Graphics } from 'pixi.js';
import type { ChildPool } from './pools.ts';

/**
 * The `Graphics` a note is drawn into at the opacity the player gives it (`BeMusicNote.alpha`): the shared `opaque` one
 * at full opacity, else one of `faded` to itself, whose alpha fades whatever look the skin draws.
 */
export function noteGraphicsAt(opaque: Graphics, faded: ChildPool, alpha = 1): Graphics {
  if (alpha === 1) return opaque;
  const graphics = faded.acquireGraphics();
  graphics.alpha = alpha;
  return graphics;
}
