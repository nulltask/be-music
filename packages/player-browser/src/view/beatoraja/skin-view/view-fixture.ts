// What the element tests of the skin view share: a view over a small skin whose sources are blank textures.

import type { BeatorajaSkin } from '@be-music/skin-beatoraja';
import { Texture, TextureSource } from 'pixi.js';
import type { BeatorajaRenderContext } from '../../../skin/beatoraja/render.ts';
import { BeatorajaPlaySkinView, type BeatorajaPlaySkinViewOptions } from '../skin-view.ts';

/** A destination of `rect` in skin pixels (y up), shown from the start. */
export function fixtureDestination(
  id: number | string,
  rect: { x: number; y: number; w: number; h: number },
  extra: object = {},
): object {
  return { id, timer: 0, loop: 0, dst: [{ time: 0, ...rect, a: 255, r: 255, g: 255, b: 255 }], ...extra };
}

/** A view of `skin`, 1000 x 1000 with source 0 a blank 1000 x 1000 texture. */
export function fixtureView(
  skin: Record<string, unknown>,
  options: Partial<BeatorajaPlaySkinViewOptions> = {},
): BeatorajaPlaySkinView {
  const source = new TextureSource({ resource: new Uint8Array(4), width: 1000, height: 1000, scaleMode: 'nearest' });
  const textures = new Map<number | string, Texture>([[0, new Texture({ source })]]);
  return new BeatorajaPlaySkinView({
    skin: { type: 0, w: 1000, h: 1000, ...skin } as unknown as BeatorajaSkin,
    textures: { get: (id) => textures.get(id), values: () => textures.values(), pathOf: () => undefined },
    ...options,
  });
}

/** A frame `nowMs` into the scene, with every timer started at 0. */
export function fixtureContext(nowMs = 0, extra: Partial<BeatorajaRenderContext> = {}): BeatorajaRenderContext {
  return { activeOps: new Set(), getTimerStart: () => 0, nowMs, ...extra };
}
