import { drawLabel } from '../../../stage/draw-label.ts';
/** The mines of the shared playfield: one mine with the skin's cell, the Be-Music Skin, or a caution-striped bar. */

import { resolveButtonColor } from '@be-music/player-skin-sdk';
import { resolvePlayLaneKind } from '../../../skin/be-music/play-lane.ts';
import { CAUTION_MINE_HEIGHT, drawCautionMine } from '../../../skins/pixi-kit/mine.ts';
import { resolveInvertedTexture } from '../../../stage/inverted-texture.ts';
import type { PlayfieldLaneRect } from '../../types.ts';
import type { PlayfieldContext } from './context.ts';

/**
 * Renders one landmine sprite. Tries the skin's mine cell first (e.g. the LR2 skin's `#SRC_NOTE` `mine` slot,
 * animated per its `divX/divY/cycle`), then hands it to a Be-Music Skin that draws mines itself; otherwise falls back
 * to the caution-striped bar ({@link drawCautionMine}) so the hazard still reads distinctly from playable notes.
 */
export function renderMineNote(
  ctx: PlayfieldContext,
  laneIndex: number,
  channel: string,
  lane: PlayfieldLaneRect,
  y: number,
  alpha = 1,
  potion = false,
): void {
  // A KaleidBeat potion takes the skin's potion image, else the mine's in inverted colours, as KaleidBeat draws it.
  const potionCell = potion ? ctx.playfieldSkin.noteCell('potion', channel) : undefined;
  const cell = potionCell ?? ctx.playfieldSkin.noteCell('mine', channel);
  if (cell?.texture) {
    const sprite = ctx.noteLayerPool.acquireSprite();
    sprite.texture =
      potion && potionCell === undefined ? (resolveInvertedTexture(cell.texture) ?? cell.texture) : cell.texture;
    sprite.label = drawLabel(ctx, 'mine', laneIndex, channel);
    sprite.x = lane.x + (lane.w - cell.width) / 2 + (cell.dx ?? 0);
    sprite.y = y - cell.height + (cell.dy ?? 0);
    sprite.width = cell.width;
    sprite.height = cell.height;
    return;
  }
  const binding = ctx.skinBinding;
  const button = resolveButtonColor(laneIndex, ctx.play.chartPlayVariant);
  if (binding?.drawsMines) {
    binding.addMine({
      ...(alpha !== 1 ? { alpha } : {}),
      ...(potion ? { potion: true as const } : {}),
      ...(button !== undefined ? { button } : {}),
      kind: resolvePlayLaneKind(ctx.play, channel, laneIndex),
      x: lane.x,
      w: lane.w,
      y,
    });
    return;
  }
  const graphic = ctx.noteLayerPool.acquireGraphics();
  graphic.label = drawLabel(ctx, 'mine-fallback', laneIndex, channel);
  // A Be-Music Skin centres its 9 KEY notes on the judgement position, so a mine beside them is centred too.
  const mineY = binding && button !== undefined ? y + CAUTION_MINE_HEIGHT / 2 : y;
  drawCautionMine(graphic, lane.x, lane.w, mineY, potion);
}
