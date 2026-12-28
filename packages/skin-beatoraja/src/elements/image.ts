// Strict-typed normalization for beatoraja `image[]` entries.
//
// `BeatorajaSkin.image` arrives as a permissive `Record<string, unknown>[]` from the JSON / Lua loaders. The fields
// follow beatoraja's upstream schema (`bms.player.beatoraja.skin.json.JSONSkin.Image`), but their presence is
// inconsistent across hand-written skins — `divx` / `divy` default to 1, `timer` / `cycle` default to 0, and a missing
// `len` means "no dynamic frame selection". `normalizeBeatorajaImages` turns the loose objects into a flat
// list of `BeatorajaImageElement` with every field present and validated.

import { flattenBeatorajaElements, type NormalizedElement } from './base.ts';
import { boolField, numberField, positiveIntField, sourceIdField, timerIdField } from './fields.ts';
import { isBeatorajaLuaFunctionValue, type BeatorajaLuaFunctionValue } from '../lua.ts';
import type { BeatorajaSkinSourceId } from '../types.ts';

/**
 * `id` of an `image[]` entry. Skins use both numeric ids (`100`, `400`) for op-code-driven references and string ids
 * (`"keybeam1"`, `"close1"`) for symbolic names. We preserve whichever form the author used so downstream code can
 * match on the raw key.
 */
export type BeatorajaImageId = number | string;

export interface BeatorajaImageElement {
  /** Unique identifier within the skin. Other elements (`destination[]`, `value[]`, `imageset[]`) reference it. */
  id: BeatorajaImageId;
  /** `source[].id` reference. Numeric and symbolic string ids are both valid. */
  src: BeatorajaSkinSourceId;
  /** Source-rectangle origin within the texture, in source-pixel units. */
  x: number;
  y: number;
  /**
   * Source-rectangle size. `divx` / `divy` cells are calculated from this rect — a 200x220 image with `divy=11`
   * exposes 11 frames of 200x20 each.
   */
  w: number;
  h: number;
  /**
   * Cell grid for animated / multi-frame textures. `1` (the default) means the rect itself is the only frame.
   * Total frame count is `divx * divy`.
   */
  divx: number;
  divy: number;
  /**
   * Timer reference whose elapsed time selects the current frame for animations. `0` means "scene start" (which
   * effectively disables the animation when paired with `cycle = 0`).
   */
  timer: number;
  /** Runtime Lua timer function. When present, it supplies the timer start directly and takes precedence over `timer`. */
  timerFunction?: BeatorajaLuaFunctionValue;
  /**
   * Full animation period in milliseconds, of every cell or, with a {@link len} above 1, of one group's cells. `0`
   * disables the cycle (the first cell stays).
   */
  cycle: number;
  /**
   * Op-code reference whose runtime value picks the group of cells to show (e.g. the clear lamp's). Read only with a
   * {@link len} above 1, where `0` ("no ref") shows group 0.
   */
  ref: number;
  /**
   * Number of groups the cells are split into, each `divx * divy / len` cells in a row, for {@link ref} to pick from
   * ({@link imageRefFrame}). `1` or less means one group of every cell, whatever `ref` is.
   */
  len: number;
  /**
   * Click-event code (audit 2.5). Mirrors beatoraja's `Event act` field on `JSONSkin.Image`.
   * When non-zero, the renderer makes the sprite interactive and forwards this code to the
   * host's `onButtonAction` callback on tap. Beatoraja's reference theme uses
   *
   *   - `15` PLAY, `16` AUTO_PLAY, `19/316/317/318` REPLAY slots, `315` PRACTICE, `210` IR_OPEN,
   *   - `17` READ_TEXT, `89` FAVORITE_SONG, `90` FAVORITE_CHART, `74` JUDGE_TIMING,
   *   - `308` LN_MODE_CYCLE, `11` KEYS_FILTER, `12` SORT.
   *
   * Default `0` = "no action" (decorative sprite). The host scene resolves the code into its
   * real action — see `@be-music/player-browser`'s `view/beatoraja/select-view.ts` (`handleButtonAction`) for the mapping.
   */
  act: number;
  /** An `act` given as a Lua function, which a click runs with the step it makes (1 or -1). */
  actFunction?: BeatorajaLuaFunctionValue;
  /**
   * Which way a click steps the setting (`int click = 0` in beatoraja's `JSONSkin.Image`): 0 forward, 1 back, 2 by the
   * half it lands on (right forward, left back), 3 likewise (top forward, bottom back).
   */
  click: number;
  /**
   * Disappearance Y line in skin-pixel units (libGDX Y-UP — bigger = higher on screen). When set
   * (and the destination's lift offset is wired), the renderer hides the portion of the sprite
   * BELOW this line so the image looks like it's being clipped from the bottom up. Used by
   * `hiddenCover` entries: the reference theme writes `disapearLine = 140` so the cover starts
   * out drawn from y=140 upward, and the player's lift slider shifts that boundary further up.
   * `-1` (the default) means "no clip" — the renderer uses the full source rect.
   */
  disapearLine: number;
  /**
   * When `true`, the renderer adds the resolved `OFFSET_LIFT.y` shift to {@link disapearLine}
   * before clipping, so dragging the lift slider visually lifts the hidden-cover bottom edge.
   * False leaves the disappearance line static. The default of `hiddenCover[]` is true, any other kind's false.
   */
  isDisapearLineLinkLift: boolean;
  /**
   * Op-codes that gate visibility (from `if`/`values` flattening). Empty array means always visible.
   * Negative codes mean "must NOT be active". See {@link NormalizedElement.ifCodes} on `elements/base.ts`.
   */
  ifCodes: ReadonlyArray<number>;
}

/**
 * Convert a permissive `image[]` array (typically `BeatorajaSkin['image']`) into normalized rectangles. Any entry
 * that lacks `id` is dropped silently — those would be unreferenceable from `destination[]` so keeping them only
 * serves to surface confusing index drift in downstream code.
 *
 * `linksLift` is what an entry without `isDisapearLineLinkLift` has: true for `hiddenCover[]` (`JsonSkin.HiddenCover`),
 * false for `liftCover[]`.
 */
export function normalizeBeatorajaImages(input: unknown, linksLift = false): BeatorajaImageElement[] {
  const flattened = flattenBeatorajaElements(input);
  const out: BeatorajaImageElement[] = [];
  for (const entry of flattened) {
    const normalized = normalizeOne(entry, linksLift);
    if (normalized !== undefined) out.push(normalized);
  }
  return out;
}

function normalizeOne(entry: NormalizedElement, linksLift: boolean): BeatorajaImageElement | undefined {
  const f = entry.fields;
  const id = f.id;
  if (typeof id !== 'string' && typeof id !== 'number') return undefined;
  const timerFunction = isBeatorajaLuaFunctionValue(f.timer) ? f.timer : undefined;
  return {
    id,
    src: sourceIdField(f, 'src', -1),
    x: numberField(f, 'x', 0),
    y: numberField(f, 'y', 0),
    w: numberField(f, 'w', 0),
    h: numberField(f, 'h', 0),
    divx: positiveIntField(f, 'divx', 1),
    divy: positiveIntField(f, 'divy', 1),
    timer: timerIdField(f.timer),
    ...(timerFunction !== undefined ? { timerFunction } : {}),
    cycle: numberField(f, 'cycle', 0),
    ref: numberField(f, 'ref', 0),
    len: numberField(f, 'len', 0),
    act: numberField(f, 'act', 0),
    ...(isBeatorajaLuaFunctionValue(f.act) ? { actFunction: f.act } : {}),
    click: numberField(f, 'click', 0),
    disapearLine: numberField(f, 'disapearLine', -1),
    isDisapearLineLinkLift: boolField(f, 'isDisapearLineLinkLift', linksLift),
    ifCodes: entry.ifCodes,
  };
}

/**
 * Pick the source rect for a given frame index. `frameIndex` is clamped to `[0, divx*divy - 1]`. The cell width /
 * height are derived by integer-dividing `w` / `h` by the cell grid; for a 200x220 image with `divy=11` that yields
 * cells of 200x20 each.
 */
export function imageFrameRect(
  image: Pick<BeatorajaImageElement, 'x' | 'y' | 'w' | 'h' | 'divx' | 'divy'>,
  frameIndex: number,
  out: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: 0, h: 0 },
): { x: number; y: number; w: number; h: number } {
  const totalFrames = image.divx * image.divy;
  const safeIndex = totalFrames > 0 ? Math.max(0, Math.min(frameIndex, totalFrames - 1)) : 0;
  const cellW = image.divx > 0 ? Math.floor(image.w / image.divx) : image.w;
  const cellH = image.divy > 0 ? Math.floor(image.h / image.divy) : image.h;
  const col = image.divx > 0 ? safeIndex % image.divx : 0;
  const row = image.divx > 0 ? Math.floor(safeIndex / image.divx) : 0;
  out.x = image.x + col * cellW;
  out.y = image.y + row * cellH;
  out.w = cellW;
  out.h = cellH;
  return out;
}

/**
 * Pick the displayed frame for an animated image at a given elapsed-time tick, over every cell whatever its `len` and
 * `ref`: how beatoraja draws an image inside an `imageset[]`. {@link imageRefFrame} is the rule for an image drawn on
 * its own. Returns `0` when the cycle isn't set (frame stays on cell 0). Designed to be called per-frame from the
 * renderer alongside the runtime `timer` lookup.
 */
export function imageFrameAt(image: Pick<BeatorajaImageElement, 'cycle' | 'divx' | 'divy'>, elapsedMs: number): number {
  return animatedCell(image.divx * image.divy, image.cycle, elapsedMs);
}

/** The cell of `count` an animation of `cycle` ms shows (beatoraja `SkinSourceImage.getImageIndex`). */
function animatedCell(count: number, cycle: number, elapsedMs: number): number {
  if (cycle <= 0 || count <= 1) return 0;
  const t = ((elapsedMs % cycle) + cycle) % cycle;
  // Multiplied first, as beatoraja does: 29 / 100 * 100 would round down to cell 28.
  return Math.min(Math.floor((t * count) / cycle), count - 1);
}

/**
 * The image a value picks from a list of `count` (beatoraja `SkinImage.prepare`, L127-L136, for every image ref): the
 * one at its index, image 0 for a value past the end, and none (`undefined`, drawn as nothing) for a negative value. A
 * fraction is cut off, and a value that is no number picks image 0.
 */
export function imageListIndex(value: number, count: number): number | undefined {
  const index = Number.isFinite(value) ? Math.trunc(value) : 0;
  if (index < 0) return undefined;
  return index < count ? index : 0;
}

/**
 * Pick the displayed frame of an image drawn on its own (beatoraja `JsonSkinObjectLoader.loadSkinObject`, L49-L66).
 * With a `len` above 1 the cells are `len` groups in a row, `refValue` picks one by {@link imageListIndex}, and the
 * cycle animates the cells inside it; cells left over by the division are never shown. Any other `len` animates every
 * cell and ignores `refValue`. `undefined` draws nothing: for a negative value, and for a `len` above the number of
 * cells, whose groups are empty. `refValue` is whatever `ref` resolved to at runtime, 0 without one.
 */
export function imageRefFrame(
  image: Pick<BeatorajaImageElement, 'cycle' | 'divx' | 'divy' | 'len'>,
  refValue: number,
  elapsedMs: number,
): number | undefined {
  if (!(image.len > 1)) return imageFrameAt(image, elapsedMs);
  const cellsPerGroup = Math.floor((image.divx * image.divy) / image.len);
  const group = imageListIndex(refValue, image.len);
  if (cellsPerGroup === 0 || group === undefined) return undefined;
  return group * cellsPerGroup + animatedCell(cellsPerGroup, image.cycle, elapsedMs);
}
