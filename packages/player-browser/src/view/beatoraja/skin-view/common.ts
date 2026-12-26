// Helpers shared by the skin view and its element renderers.

import { centerToAnchor, evaluateBeatorajaLuaNumber, type BeatorajaSourceAnimation } from '@be-music/skin-beatoraja';
import { Rectangle, Texture, type Sprite } from 'pixi.js';
import type { BeatorajaRenderContext, BeatorajaSpriteProps } from '../../../skin/beatoraja/render.ts';

export const BEATORAJA_VIEW_DIAGNOSTICS = false;

/**
 * Apply the destination's `filter` field to the underlying texture source. Any value but `0` requests
 * bilinear filtering (`SkinObject.draw`); `0` is a no-op (sources default to `'nearest'` at decode
 * time, set by `decodeAsset` in `skin/beatoraja/textures.ts`). Filter is set on the source rather
 * than the sprite — Pixi v8 exposes scale mode at the source level — so every sprite sharing
 * the source picks up the change. In practice skin authors apply `filter` to atlases where
 * every cell wants the same treatment, so the source-level scope is the right granularity.
 */
export function applyTextureFilterMode(texture: Texture | undefined, filter: number): void {
  if (filter === 0) return;
  if (texture === undefined || texture === Texture.EMPTY) return;
  if (texture.source) texture.source.scaleMode = 'linear';
}

/**
 * Puts `sprite` at `rect` with a destination's rotation centre, mirroring, tint, angle and blend mode; the alpha is the
 * caller's. A mirrored sprite (a destination's negative width or height) turns about the centre counted from its
 * mirrored edge, as `SpriteBatch.draw` does with the signed size.
 */
export function placeBeatorajaSprite(
  sprite: Sprite,
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  center: number,
  props: Pick<BeatorajaSpriteProps, 'mirrorX' | 'mirrorY' | 'tint' | 'angle' | 'blendMode'>,
): void {
  const anchor = centerToAnchor(center);
  sprite.anchor.set(anchor.x, anchor.y);
  sprite.x = rect.x + (props.mirrorX ? 1 - anchor.x : anchor.x) * rect.width;
  sprite.y = rect.y + (props.mirrorY ? 1 - anchor.y : anchor.y) * rect.height;
  sprite.width = rect.width;
  sprite.height = rect.height;
  sprite.scale.x = Math.abs(sprite.scale.x) * (props.mirrorX ? -1 : 1);
  sprite.scale.y = Math.abs(sprite.scale.y) * (props.mirrorY ? -1 : 1);
  sprite.tint = props.tint;
  sprite.angle = props.angle;
  sprite.blendMode = props.blendMode;
}

export function updateDynamicCropTexture(
  current: Texture | undefined,
  baseTexture: Texture | undefined,
  rect: { x: number; y: number; w: number; h: number },
): Texture | undefined {
  if (
    baseTexture === undefined ||
    baseTexture === Texture.EMPTY ||
    rect.w <= 0 ||
    rect.h <= 0 ||
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.w) ||
    !Number.isFinite(rect.h)
  ) {
    return destroyTextureView(current);
  }
  const frame = new Rectangle(rect.x, rect.y, rect.w, rect.h);
  if (current !== undefined && !current.destroyed && current.source === baseTexture.source) {
    const { x, y, width, height } = current.frame;
    if (x === rect.x && y === rect.y && width === rect.w && height === rect.h) return current;
    current.frame.copyFrom(frame);
    current.update();
    return current;
  }
  destroyTextureView(current);
  return new Texture({ source: baseTexture.source, frame, dynamic: true });
}

/**
 * How long a source's cells have been stepping, in ms: since its timer started, or since the scene did for timer 0. 0
 * while the timer is off, which keeps the first cell, so a key bomb only moves once its key's timer has started.
 */
export function sourceAnimationElapsed(
  source: Pick<BeatorajaSourceAnimation, 'timer' | 'timerFunction'>,
  context: BeatorajaRenderContext,
): number {
  let start: number | undefined;
  if (source.timerFunction !== undefined) {
    const value = evaluateBeatorajaLuaNumber(source.timerFunction, context.lua);
    if (value !== undefined && value >= 0) start = value / 1000;
  } else {
    start = source.timer === 0 ? 0 : context.getTimerStart(source.timer);
  }
  return start === undefined ? 0 : Math.max(0, context.nowMs - start);
}

/** The element with a `w` or `h` of -1 replaced by the texture's own size, as beatoraja reads it (`getSourceImage`). */
export function withNaturalSourceSize<T extends { readonly w: number; readonly h: number }>(
  element: T,
  texture: Texture | undefined,
): T {
  if ((element.w !== -1 && element.h !== -1) || texture === undefined || texture === Texture.EMPTY) return element;
  return {
    ...element,
    w: element.w === -1 ? texture.width : element.w,
    h: element.h === -1 ? texture.height : element.h,
  };
}

export function destroyTextureView(texture: Texture | undefined): undefined {
  if (texture !== undefined && !texture.destroyed) {
    texture.destroy(false);
  }
  return undefined;
}
