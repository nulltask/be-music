/**
 * The offsets of a skin of beatoraja's LR2 dialect: a destination names them (`LR2DestinationRect.offsets`), and the
 * player's values (`LR2Skin.config`) or the play's (LIFT, the lane cover) move, resize, turn and fade it.
 */

import type { LR2DestinationRect, LR2Skin, LR2SkinConfig, LR2SkinOffset } from '@be-music/skin-lr2';
import type { LR2DestinationElement } from './keyframes.ts';

/** The value of an offset id now, or `undefined` for one nothing sets. */
export type LR2OffsetResolver = (id: number) => LR2SkinOffset | undefined;

export const ZERO_LR2_OFFSET: LR2SkinOffset = { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 };

const CONFIG_OFFSETS = new WeakMap<
  object,
  { readonly config: LR2SkinConfig | undefined; resolve: LR2OffsetResolver }
>();

/** The offsets the player set on `skin`, each on the axes the skin offers alone. */
export function lr2ConfigOffsets(skin: Pick<LR2Skin, 'customOffsets' | 'config'>): LR2OffsetResolver {
  const { config } = skin;
  const kept = CONFIG_OFFSETS.get(skin);
  if (kept !== undefined && kept.config === config) return kept.resolve;
  const values = new Map<number, LR2SkinOffset>();
  for (const offered of skin.customOffsets) {
    const set = config?.offsets?.[offered.id];
    if (set === undefined) continue;
    const pick = (axis: keyof LR2SkinOffset): number => (offered[axis] ? (set[axis] ?? 0) : 0);
    values.set(offered.id, { x: pick('x'), y: pick('y'), w: pick('w'), h: pick('h'), r: pick('r'), a: pick('a') });
  }
  const resolve: LR2OffsetResolver = (id) => values.get(id);
  CONFIG_OFFSETS.set(skin, { config, resolve });
  return resolve;
}

/**
 * `dst`, where `element` stands on this frame, with the element's offsets (`SkinObject.prepareRegion`, `prepareColor`,
 * `prepareAngle`): it moves by `x` and up by `y`, grows by `w` and `h` about its middle, turns counter-clockwise by `r`
 * degrees and changes its alpha by `a` / 255. The alpha stays while the element fades or changes colour between two rows.
 */
export function applyLR2Offsets(
  element: LR2DestinationElement,
  dst: LR2DestinationRect,
  resolve: LR2OffsetResolver,
): LR2DestinationRect {
  const ids = element.destination.offsets;
  if (ids === undefined) return dst;
  let { x, y, w, h, angle, alpha } = dst;
  const fades = changesColor(element.keyframes) && !element.keyframes.includes(dst);
  let isMoved = false;
  for (const id of ids) {
    const offset = resolve(id);
    if (offset === undefined) continue;
    isMoved = true;
    // A negative size counts from the rectangle's other edge.
    x += offset.x - (w < 0 ? -offset.w : offset.w) / 2;
    y -= offset.y + (h < 0 ? -offset.h : offset.h) / 2;
    w += w < 0 ? -offset.w : offset.w;
    h += h < 0 ? -offset.h : offset.h;
    angle -= offset.r;
    if (!fades) alpha = Math.min(1, Math.max(0, alpha + offset.a / 255));
  }
  return isMoved ? { ...dst, x, y, w, h, angle, alpha } : dst;
}

/** {@link applyLR2Offsets} for an element placed from another one, whose offsets it already follows: its size alone. */
export function resizeByLR2Offsets(
  element: LR2DestinationElement,
  dst: LR2DestinationRect,
  resolve: LR2OffsetResolver,
): LR2DestinationRect {
  const moved = applyLR2Offsets(element, dst, resolve);
  return moved === dst ? dst : { ...moved, x: dst.x, y: dst.y };
}

/** The sum of the offsets `ids` name. */
export function sumLR2Offsets(ids: readonly number[] | undefined, resolve: LR2OffsetResolver): LR2SkinOffset {
  let sum = ZERO_LR2_OFFSET;
  for (const id of ids ?? []) {
    const offset = resolve(id);
    if (offset === undefined) continue;
    sum = {
      x: sum.x + offset.x,
      y: sum.y + offset.y,
      w: sum.w + offset.w,
      h: sum.h + offset.h,
      r: sum.r + offset.r,
      a: sum.a + offset.a,
    };
  }
  return sum;
}

/** Whether the rows of an element differ in colour or alpha. */
function changesColor(keyframes: readonly LR2DestinationRect[]): boolean {
  const first = keyframes[0];
  return keyframes.some(
    (row) => row.r !== first?.r || row.g !== first.g || row.b !== first.b || row.alpha !== first.alpha,
  );
}
