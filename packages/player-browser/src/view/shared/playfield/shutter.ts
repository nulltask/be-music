/** The lane covers of the shared playfield: each side's SUDDEN / HIDDEN masks over its lanes. */

import type { Graphics } from 'pixi.js';
import { clearGraphics } from '../../../stage/pixi-utils.ts';
import { resolvePlayLaneSide } from '../../../skin/be-music/play-lane.ts';
import type { BeMusicLaneCoverStyle } from '@be-music/player-skin-sdk';
import { resolveCoverStripes, type CoverRect } from './cover-pattern.ts';
import type { PlayfieldLaneRect } from '../../types.ts';
import type { PlayfieldContext } from './context.ts';

/**
 * Draws the LR2 HIDDEN / SUDDEN / HID+SUD masks over the playfield, opaque and striped in the skin's
 * {@link BeMusicLaneCoverStyle}: each side's {@link resolveLaneCovers} cover (the
 * `shutter` fraction at the top, the bottom or both ends, nothing while LANE COVER is off, or what a replay shows),
 * over the union of that side's lanes' top/bottom from `laneX`, so the mask exactly covers the lane area however the
 * theme laid the lanes out (single-side, DP, etc.). A foot pedal's lane standing apart from its side (on the second
 * scratch of a double-play skin) is covered on its own, not across the gap. A cover the skin draws itself
 * (`PlayfieldSkin.ownCovers`) goes into the mask alone.
 */
export function renderShutter(ctx: PlayfieldContext, mask?: Graphics): void {
  if (mask) clearGraphics(mask);
  clearGraphics(ctx.shutterLayer);
  // A Be-Music Skin that draws its own covers reads them from `runtime.laneCovers` instead.
  if (ctx.skinBinding?.drawsLaneCover && !mask) return;
  if (ctx.play.laneX.size === 0) return;
  for (const cover of ctx.play.resolveLaneCovers()) {
    for (const bounds of collectSideBounds(ctx.play, cover.side)) {
      paintSideShutter(ctx, bounds, cover.sudden, cover.hidden, ctx.drawsLift ? cover.lift : 0, mask);
    }
  }
}

interface CoverBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The areas `side`'s covers go over: its lanes', and the foot pedal's own when that lane stands apart from them. */
export function collectSideBounds(
  play: Pick<PlayfieldContext['play'], 'laneX' | 'chartPlayVariant' | 'footPedalChannel'>,
  side: '1P' | '2P',
): CoverBounds[] {
  const pedal = play.footPedalChannel;
  const onSide = [...play.laneX].filter(([channel]) => resolvePlayLaneSide(play, channel) === side);
  const lanes = laneBounds(onSide.filter(([channel]) => channel !== pedal));
  const pedalLane = laneBounds(onSide.filter(([channel]) => channel === pedal));
  if (!lanes || !pedalLane) return [lanes, pedalLane].filter((bounds) => bounds !== undefined);
  const gap = Math.max(pedalLane.left - lanes.right, lanes.left - pedalLane.right);
  if (gap >= pedalLane.right - pedalLane.left) return [lanes, pedalLane];
  return [
    {
      left: Math.min(lanes.left, pedalLane.left),
      right: Math.max(lanes.right, pedalLane.right),
      top: Math.min(lanes.top, pedalLane.top),
      bottom: Math.max(lanes.bottom, pedalLane.bottom),
    },
  ];
}

function laneBounds(lanes: ReadonlyArray<readonly [string, PlayfieldLaneRect]>): CoverBounds | undefined {
  let left = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const [, lane] of lanes) {
    left = Math.min(left, lane.x);
    right = Math.max(right, lane.x + lane.w);
    top = Math.min(top, lane.top);
    bottom = Math.max(bottom, lane.baseBottom ?? lane.bottom);
  }
  if (!Number.isFinite(left) || !Number.isFinite(right) || bottom - top <= 0) return undefined;
  return { left, right, top, bottom };
}

function paintSideShutter(
  ctx: PlayfieldContext,
  bounds: CoverBounds,
  sudden: number,
  hidden: number,
  lift: number,
  mask?: Graphics,
): void {
  const style = ctx.skinBinding?.laneCoverStyle ?? DEFAULT_LANE_COVER_STYLE;
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  if (mask) {
    if (sudden > 0) mask.rect(bounds.left, bounds.top, width, height * sudden).fill(0xffffff);
    const bottom = height * (lift + hidden);
    if (bottom > 0) mask.rect(bounds.left, bounds.bottom - bottom, width, bottom).fill(0xffffff);
  }
  if (ctx.skinBinding?.drawsLaneCover) return;
  const own = ctx.playfieldSkin.ownCovers;
  // SUDDEN+ at the top of the lanes, its inner edge at its bottom; notes emerge below it.
  if (sudden > 0 && !own?.has('sudden'))
    paintCover(ctx, style, { x: bounds.left, y: bounds.top, w: width, h: height * sudden }, 'bottom');
  // LIFT at the bottom, its inner edge at its top: the raised judgement line.
  if (lift > 0 && !own?.has('lift'))
    paintCover(ctx, style, { x: bounds.left, y: bounds.bottom - height * lift, w: width, h: height * lift }, 'top');
  // HIDDEN+ just above the LIFT (or the judgement line), its inner edge at its top.
  if (hidden > 0 && !own?.has('hidden')) {
    paintCover(
      ctx,
      style,
      { x: bounds.left, y: bounds.bottom - height * (lift + hidden), w: width, h: height * hidden },
      'top',
    );
  }
}

/** The covers of a skin that gives no {@link BeMusicLaneCoverStyle}: black with faint grey stripes. */
export const DEFAULT_LANE_COVER_STYLE: BeMusicLaneCoverStyle = {
  color: 0x000000,
  stripeColor: 0xffffff,
  stripeAlpha: 0.05,
};

/** One opaque cover over `rect`, striped from its `inner` edge (the one facing the notes). */
function paintCover(
  ctx: PlayfieldContext,
  style: BeMusicLaneCoverStyle,
  rect: CoverRect,
  inner: 'top' | 'bottom',
): void {
  const layer = ctx.shutterLayer;
  layer.rect(rect.x, rect.y, rect.w, rect.h).fill({ color: style.color, alpha: 1 });
  if (style.stripeAlpha > 0) {
    const anchorY = inner === 'top' ? rect.y : rect.y + rect.h;
    for (const stripe of resolveCoverStripes(rect, anchorY)) layer.poly(stripe);
    layer.fill({ color: style.stripeColor, alpha: style.stripeAlpha });
  }
  if (style.edgeColor !== undefined && rect.h >= 1) {
    const edgeY = inner === 'top' ? rect.y : rect.y + rect.h - 1;
    layer.rect(rect.x, edgeY, rect.w, 1).fill({ color: style.edgeColor, alpha: style.edgeAlpha ?? 1 });
  }
}
