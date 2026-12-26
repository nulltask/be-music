/** A line of the skin that scrolls over the lanes: a measure line, or a guide line at a tempo change or a stop. */

import type { ChildPool } from '../../../stage/pixi-utils.ts';
import type { PlayfieldMeasureLine } from '../../types.ts';

/** Draws `line` for a place on the lanes at `y`. A line whose image is not ready draws nothing. */
export function drawSkinLine(
  pool: ChildPool,
  line: PlayfieldMeasureLine,
  y: number,
  alpha: number,
  label: string,
): void {
  const { texture } = line.cell;
  if (texture === undefined) return;
  const sprite = pool.acquireSprite();
  sprite.texture = texture;
  sprite.label = label;
  sprite.position.set(line.x, Math.round(y + (line.yOffset ?? 0)));
  sprite.width = line.width;
  sprite.height = line.height;
  line.applyToSprite?.(sprite);
  if (alpha !== 1) sprite.alpha *= alpha;
}
