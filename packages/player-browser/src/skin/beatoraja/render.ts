import { clamp } from '@be-music/shared-utils/core';
// Pure helpers for translating beatoraja `destination[]` samples into PixiJS `Sprite` props.
//
// Keeping the math pure (no Pixi imports here) means the test suite can exercise every keyframe interaction
// without touching a GPU. The actual `Sprite` mutation is a one-liner in the skin view's draw loop:
//
//     sprite.x = props.x;
//     sprite.y = props.y;
//     sprite.width = props.width;
//     sprite.height = props.height;
//     sprite.alpha = props.alpha;
//     sprite.tint = props.tint;
//     sprite.angle = props.angle;
//     sprite.visible = props.visible;
//     sprite.blendMode = props.blendMode;

import { Texture, type BLEND_MODES } from 'pixi.js';
import {
  applyBeatorajaOffsetAlpha,
  BEATORAJA_LUA_TIMER_OFF_VALUE,
  beatorajaOffsetShift,
  combineBeatorajaOffsets,
  evaluateBeatorajaLuaBoolean,
  evaluateBeatorajaLuaNumber,
  isElementVisible,
  sampleBeatorajaDestination,
  type BeatorajaDestinationGroup,
  type BeatorajaDestinationKeyframe,
  type BeatorajaLuaFunctionValue,
  type BeatorajaLuaInput,
  type BeatorajaLuaRuntimeContext,
  type BeatorajaSkinOffsetValue,
} from '@be-music/skin-beatoraja';
import { createCachedCroppedTexture, type PixiCropRect } from '../pixi-texture.ts';

export interface BeatorajaSpriteProps {
  visible: boolean;
  /**
   * Top-left x of the rendered rect in Pixi screen-space, after libGDX → Pixi Y-flip AND after
   * negative-width normalization. Beatoraja allows negative width (mirrors the texture
   * horizontally and extends the rect LEFT of the authored x); the props normalize that into a
   * positive {@link width} with the x shifted to the actual left edge. The {@link mirrorX}
   * flag preserves the mirror behavior for the consumer to apply via `scale.x`.
   */
  x: number;
  y: number;
  /** Always non-negative — mirroring is surfaced via {@link mirrorX} / {@link mirrorY}. */
  width: number;
  /** Always non-negative — mirroring is surfaced via {@link mirrorX} / {@link mirrorY}. */
  height: number;
  /**
   * `true` when the destination authored a NEGATIVE width (`w < 0`). Beatoraja mirrors the
   * texture horizontally in this case — the reference play7 skin uses it for the lane
   * background when scratch is on the right side. Renderers should multiply `scale.x` by `-1`
   * to honor the mirror; geometry-only renderers can ignore this and the texture will appear
   * at the correct position with its original orientation.
   */
  mirrorX: boolean;
  /** Companion to {@link mirrorX}. Negative-height destinations don't appear in stock skins but the flag is symmetric. */
  mirrorY: boolean;
  /** 0..1 (PixiJS uses 0..1 for `Sprite.alpha`, beatoraja uses 0..255 — this scaling is applied here). */
  alpha: number;
  /** Packed RGB tint as `0xRRGGBB` for `Sprite.tint`. */
  tint: number;
  /** Rotation in degrees — assign directly to `Sprite.angle`. */
  angle: number;
  /** PixiJS `BlendMode` string, derived from beatoraja's numeric blend code. */
  blendMode: BeatorajaPixiBlendMode;
  /** The rect of the canvas the element shows in, in Pixi space; the whole canvas without one. */
  clip?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined;
}

/**
 * PixiJS v8 blend mode strings the renderer assigns to `Sprite.blendMode`. Mapping covers the modes beatoraja's
 * reference theme actually uses; the rest fall back to `'normal'`.
 */
export type BeatorajaPixiBlendMode = BLEND_MODES;

const HIDDEN_PROPS: BeatorajaSpriteProps = {
  visible: false,
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  mirrorX: false,
  mirrorY: false,
  alpha: 0,
  tint: 0xffffff,
  angle: 0,
  blendMode: 'normal',
};

export interface BeatorajaRenderContext {
  /** Set of currently-active op-codes (option picks + runtime timer / judge / lamp ops). */
  activeOps: ReadonlySet<number>;
  /** Lookup `(timerId) → start-time-ms-since-scene-start`. Returns `undefined` when the timer hasn't fired yet. */
  getTimerStart: (timerId: number) => number | undefined;
  /** Current scene-relative time in milliseconds. */
  nowMs: number;
  /** Runtime Lua context used when a skin authored Lua functions in BooleanProperty / TimerProperty fields. */
  lua?: BeatorajaLuaRuntimeContext;
  /**
   * Lookup `(offsetId) → user-adjustable offset shift`. Used by destinations whose `offsets[]`
   * lists `OFFSET_*` ids (judge offset slider, lanecover position, etc.). Returning `undefined`
   * defaults to no shift. Optional — hosts that don't expose offset adjustment can omit it.
   */
  resolveOffset?: (offsetId: number) => Readonly<BeatorajaSkinOffsetValue> | undefined;
  /**
   * Optional full gauge state for the spec-correct `pickBeatorajaGaugeNode` (audit 1.4).
   * Exposes `value / max / border / mode` together so the gauge renderer can compute the
   * correct per-cell node index. When omitted, the gauge renderer falls back to the legacy
   * percent-only path via `BeatorajaPlaySkinView`'s `resolveGaugePercent` option.
   */
  resolveGaugeState?: () => { value: number; max: number; border: number; mode: number } | undefined;
  /** Set on a result screen, whose gauge fills up from its minimum when the scene opens (`SkinGauge.prepare`). */
  gaugeFillsUp?: boolean;
  /**
   * Optional audio hooks for `main_state.audio_play / audio_loop / audio_stop` calls fired
   * from BooleanProperty / TimerProperty / customEvent action closures at draw time.
   * ModernChic's `Root/customsound.lua` exposes functions like `m.fcSound` that watch a
   * fullcombo timer and call `audio_play` when it flips on; without these forwarded into the
   * per-frame Lua runtime context, those callbacks see a `nil` `audio_play` and either crash
   * or silently no-op. Hosts that don't want SE leave them undefined.
   */
  audioPlay?: (path: string, volume: number) => boolean | undefined;
  audioLoop?: (path: string, volume: number) => boolean | undefined;
  audioStop?: (path: string) => boolean | undefined;
  /**
   * Current mouse position in PIXI-SPACE coordinates (top-left origin, y-down). Used by the
   * `mouseRect` hover-visibility gate — destinations with an authored `mouseRect` only paint
   * when the cursor is inside the rect (relative to the destination's libGDX bottom-left).
   * Mirrors upstream `SkinObject.java:513-517`'s `mouseRect.contains(mouseX - region.x,
   * mouseY - region.y)` check, with X/Y converted from libGDX Y-UP into Pixi Y-DOWN at the
   * call site.
   *
   * `undefined` (or omitted) = no hover gate applied — destinations with `mouseRect` paint
   * unconditionally. Hosts that want the upstream-faithful hover-visibility behavior pass
   * the live cursor coords every frame.
   */
  mousePosition?: { x: number; y: number };
  /** The keyboard and the pointer in this frame, for the skin's Lua; without it they read untouched. */
  input?: BeatorajaLuaInput;
}

/**
 * Merge the destination's singular `offset` and plural `offsets[]` into one id list for the
 * combiner. Beatoraja's `JSONSkinLoader.setDestination` does the same — appends the singular
 * value onto the array before passing it to `SkinObject.setOffsetID(int[])`. Returns
 * `undefined` when there's nothing to apply (no plural list AND no non-zero singular), so the
 * caller can short-circuit to no offset without allocating.
 *
 * `0` (the singular default) is filtered out — it's the "no offset" sentinel, not a valid
 * `OFFSET_*` id. Values inside `offsets[]` are passed through as-is; the resolver decides how
 * to handle out-of-range entries.
 */
function collectOffsetIds(group: BeatorajaDestinationGroup): ReadonlyArray<number> | undefined {
  // A destination group does not change once the skin is loaded, and this runs for every element every frame: its ids
  // are worked out once (`null` records "none").
  const cached = OFFSET_IDS_BY_GROUP.get(group);
  if (cached !== undefined) return cached ?? undefined;
  const ids = collectOffsetIdsOnce(group);
  OFFSET_IDS_BY_GROUP.set(group, ids ?? null);
  return ids;
}

const OFFSET_IDS_BY_GROUP = new WeakMap<BeatorajaDestinationGroup, ReadonlyArray<number> | null>();

function collectOffsetIdsOnce(group: BeatorajaDestinationGroup): ReadonlyArray<number> | undefined {
  const hasPlural = group.offsets.length > 0;
  const hasSingular = group.offset !== 0;
  if (!hasPlural && !hasSingular) return undefined;
  if (hasPlural && !hasSingular) return group.offsets;
  if (!hasPlural && hasSingular) return [group.offset];
  // Both forms present — concat. Reference themes don't typically mix the two but the spec
  // treats them as additive, so we follow.
  return [...group.offsets, group.offset];
}

/** Where a destination stands this frame, y up, with the sizes signed as beatoraja keeps them. */
interface BeatorajaRegion {
  keyframe: BeatorajaDestinationKeyframe | undefined;
  offsetIds: ReadonlyArray<number> | undefined;
  /** The sum of its offsets. */
  readonly offset: BeatorajaSkinOffsetValue;
  /** How far its offsets, and the word it belongs to, move its corner. */
  readonly shift: { x: number; y: number };
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The region {@link destinationToSpriteProps} works in: a skin asks for hundreds of them every frame. */
const REGION: BeatorajaRegion = {
  keyframe: undefined,
  offsetIds: undefined,
  offset: { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 },
  shift: { x: 0, y: 0 },
  x: 0,
  y: 0,
  w: 0,
  h: 0,
};

/** Whether the destination's op functions all pass. */
function passesOpFunctions(ops: ReadonlyArray<BeatorajaLuaFunctionValue>, context: BeatorajaRenderContext): boolean {
  for (let index = 0; index < ops.length; index += 1) {
    if (!evaluateBeatorajaLuaBoolean(ops[index]!, context.lua)) return false;
  }
  return true;
}

/** Whether the destination's `draw` passes: an op code, or a function of the skin's. */
function passesDraw(draw: number | BeatorajaLuaFunctionValue, context: BeatorajaRenderContext): boolean {
  if (typeof draw !== 'number') return evaluateBeatorajaLuaBoolean(draw, context.lua) === true;
  if (draw === 0) return true;
  return draw > 0 ? context.activeOps.has(draw) : !context.activeOps.has(-draw);
}

/**
 * Writes a destination's region at the current frame (`SkinObject.prepare`) into `out`; false while it hides:
 *
 * - its parent `if` codes, its `op` codes and functions, or its `draw` don't pass, or
 * - its timer hasn't started, or
 * - its animation is over (`loop = -1`) or yet to begin, or
 * - the pointer is outside its `mouseRect`, or
 * - the judge word it belongs to hides ({@link BeatorajaDestinationGroup.parent}).
 */
function resolveRegion(
  out: BeatorajaRegion,
  group: BeatorajaDestinationGroup,
  context: BeatorajaRenderContext,
  canvasHeight: number,
): boolean {
  if (!isElementVisible(group.ifCodes, context.activeOps)) return false;
  if (!isElementVisible(group.op, context.activeOps)) return false;
  if (group.opFunctions !== undefined && !passesOpFunctions(group.opFunctions, context)) return false;
  if (group.draw !== undefined && !passesDraw(group.draw, context)) return false;
  let parentX = 0;
  let parentY = 0;
  if (group.parent !== undefined) {
    // Read before this region takes its place in `out`.
    if (!resolveRegion(out, group.parent, context, canvasHeight)) return false;
    parentX = out.x;
    parentY = out.y;
  }

  const timerStart =
    group.timerFunction !== undefined
      ? timerStartFromLuaFunction(group.timerFunction, context)
      : group.timer === 0
        ? 0
        : context.getTimerStart(group.timer);
  if (timerStart === undefined) return false;

  const elapsed = context.nowMs - timerStart;
  if (elapsed < 0) return false;

  const keyframe = sampleBeatorajaDestination(group, elapsed);
  if (keyframe === undefined) return false;

  // The offsets come from the plural `offsets[]` and the singular `offset`, which beatoraja's
  // `JSONSkinLoader.setDestination` appends to it: `"offset":3` is `"offsets":[3]`.
  const offsetIds = collectOffsetIds(group);
  const { offset, shift } = out;
  combineBeatorajaOffsets(
    context.resolveOffset === undefined ? NO_OFFSET_IDS : (offsetIds ?? NO_OFFSET_IDS),
    context.resolveOffset ?? resolveNoOffset,
    offset,
  );
  beatorajaOffsetShift(group, offset, shift);
  shift.x += parentX;
  shift.y += parentY;
  const x = keyframe.x + shift.x;
  const y = keyframe.y + shift.y;
  const w = keyframe.w + offset.w;
  const h = keyframe.h + offset.h;
  if (group.mouseRect !== undefined && context.mousePosition !== undefined) {
    // `SkinObject.prepare` hides the element while the pointer is outside the rect, which starts at the region's corner.
    const mouseX = context.mousePosition.x - Math.min(x, x + w);
    const mouseY = canvasHeight - context.mousePosition.y - Math.min(y, y + h);
    const rect = group.mouseRect;
    if (mouseX < rect.x || mouseX > rect.x + rect.w || mouseY < rect.y || mouseY > rect.y + rect.h) return false;
  }
  out.keyframe = keyframe;
  out.offsetIds = offsetIds;
  out.x = x;
  out.y = y;
  out.w = w;
  out.h = h;
  return true;
}

const NO_OFFSET_IDS: ReadonlyArray<number> = [];
const resolveNoOffset = (): undefined => undefined;

/**
 * Compute the sprite props for a destination group at the current frame: hidden while {@link resolveRegion} has no
 * region for it, and while its alpha is 0.
 *
 * `canvasHeight` is the skin's authored canvas height — needed to flip beatoraja's libGDX Y-UP
 * dst coordinates (origin at canvas bottom-left) into Pixi Y-DOWN (origin at canvas top-left).
 * Each renderer holds the canvasHeight as state (`view.height` for the play skin view, or the
 * stored `skin.h` for sibling layers like BGALayer) and passes it through here.
 *
 * A destination without a width or a height shows nothing, except with `keepsEmpty`: a text is as wide as its letters.
 */
export function destinationToSpriteProps(
  group: BeatorajaDestinationGroup,
  context: BeatorajaRenderContext,
  canvasHeight: number,
  out?: BeatorajaSpriteProps,
  keepsEmpty = false,
): BeatorajaSpriteProps {
  const region = REGION;
  if (!resolveRegion(region, group, context, canvasHeight)) return HIDDEN_PROPS;
  const { offsetIds, offset } = region;
  const keyframe = region.keyframe!;

  // `SkinObject.prepareColor` clamps the alpha after each offset, so a saturating step "burns off" the excess before the
  // next is applied. See `applyBeatorajaOffsetAlpha`.
  const alpha =
    offsetIds !== undefined && context.resolveOffset !== undefined
      ? clampUnit(applyBeatorajaOffsetAlpha(keyframe.a / 255, offsetIds, context.resolveOffset))
      : clampUnit(keyframe.a / 255);
  if (alpha <= 0) return HIDDEN_PROPS;

  // Y-flip from beatoraja's libGDX Y-UP coordinates (origin at canvas bottom-left, with `(x, y)` pointing at the rect's
  // bottom-left corner) into Pixi Y-DOWN (origin at canvas top-left, with `(x, y)` pointing at the sprite's top-left
  // corner). The skin parser stays in Y-UP space; this renderer is the only place the flip happens.
  //
  // Negative width / height handling: libGDX's `SpriteBatch.draw` mirrors the texture and spans `[x + w, x]`. The
  // reference play7 skin uses this for the lane background when "Scratch Side = Right". The props carry the actual left
  // edge and a non-negative size, plus the {@link BeatorajaSpriteProps.mirrorX} flag for the texture's orientation.
  const mirrorX = region.w < 0;
  const mirrorY = region.h < 0;
  const width = Math.abs(region.w);
  const height = Math.abs(region.h);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return HIDDEN_PROPS;
  if (!keepsEmpty && (width <= 0 || height <= 0)) return HIDDEN_PROPS;
  const x = mirrorX ? region.x + region.w : region.x;
  const y = canvasHeight - (mirrorY ? region.y + region.h : region.y) - height;
  const angle = -(keyframe.angle + offset.r);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) return HIDDEN_PROPS;

  const result = out && out !== HIDDEN_PROPS ? out : { ...HIDDEN_PROPS };
  result.visible = true;
  result.x = x;
  result.y = y;
  result.width = width;
  result.height = height;
  result.mirrorX = mirrorX;
  result.mirrorY = mirrorY;
  result.alpha = alpha;
  result.tint = packRGBTint(keyframe.r, keyframe.g, keyframe.b);
  // Negate the authored angle to convert libGDX (Y-UP, CCW-positive) into Pixi (Y-DOWN,
  // CW-positive). The Y-flip of the rect's POSITION is just a translation; it doesn't change the handedness of rotations
  // applied to the sprite itself. Without this negation every authored rotation runs
  // visually backwards — most visible on ModernChic Play's `attack.lua` 14 keyframe attack
  // motion (was rotating the wrong way), 7K-skin scratch wheels, and Select-scene focus
  // rings (audit 1.8).
  result.angle = angle;
  result.blendMode = blendCodeToPixi(group.blend);
  result.clip = keyframe.clip === undefined ? undefined : resolveClip(keyframe.clip, region, canvasHeight);
  return result;
}

/**
 * The clip of a region in Pixi space (`SkinObject.prepareClip`): it takes the destination's offsets as the region does,
 * and one left without a width or a height clips nothing.
 */
function resolveClip(
  clip: NonNullable<BeatorajaDestinationKeyframe['clip']>,
  region: BeatorajaRegion,
  canvasHeight: number,
): BeatorajaSpriteProps['clip'] {
  const width = clip.w + region.offset.w;
  const height = clip.h + region.offset.h;
  if (!(width > 0 && height > 0)) return undefined;
  return { x: clip.x + region.shift.x, y: canvasHeight - (clip.y + region.shift.y) - height, width, height };
}

/**
 * When a timer computed in Lua started, in ms, or `undefined` while it is off: beatoraja's `Long.MIN_VALUE`, which a
 * function that fails gives too. Any other value is a start, one before the scene's own included.
 */
export function timerStartFromLuaFunction(
  timerFunction: BeatorajaLuaFunctionValue,
  context: BeatorajaRenderContext,
): number | undefined {
  const value = evaluateBeatorajaLuaNumber(timerFunction, context.lua);
  if (value === undefined || value <= BEATORAJA_LUA_TIMER_OFF_VALUE) return undefined;
  return Number.isNaN(value) ? 0 : value / 1000;
}

/**
 * Convert a raw skin-space rect (libGDX Y-UP, origin at canvas bottom-left) into a Pixi-space
 * rect (Y-DOWN, origin at canvas top-left). Use this for layers that consume raw skin rects
 * outside the `destination[]` keyframe pipeline — note lane geometry, marker prototypes, etc.
 */
export function flipRectToPixi(
  rect: { x: number; y: number; w: number; h: number },
  canvasHeight: number,
): { x: number; y: number; w: number; h: number } {
  return {
    x: rect.x,
    y: canvasHeight - rect.y - rect.h,
    w: rect.w,
    h: rect.h,
  };
}

/**
 * StretchType enum — mirrors `bms.player.beatoraja.skin.StretchType`. Listed for documentation;
 * authors generally cite the integer code (0..10) rather than the symbolic name.
 *
 * - `0` STRETCH — fill the dst rect, ignore aspect ratio (default).
 * - `1` FIT_INNER — preserve aspect, scale to FIT INSIDE dst rect (smaller axis wins).
 * - `2` FIT_OUTER — preserve aspect, scale to COVER dst rect entirely (larger axis wins).
 * - `3` FIT_OUTER_TRIMMED — like FIT_OUTER but the source texture is cropped to dst rect.
 * - `4` FIT_WIDTH — match dst width, height scales proportionally.
 * - `5` FIT_WIDTH_TRIMMED — match dst width, source cropped to dst height.
 * - `6` FIT_HEIGHT — match dst height, width scales proportionally.
 * - `7` FIT_HEIGHT_TRIMMED — match dst height, source cropped to dst width.
 * - `8` NO_EXPANDING — preserve aspect, scale down only when source exceeds dst (otherwise NO_RESIZE).
 * - `9` NO_RESIZE — keep source size verbatim, recenter on dst rect.
 * - `10` NO_RESIZE_TRIMMED — keep source size verbatim, source cropped to dst rect.
 *
 * The TRIMMED variants (3 / 5 / 7 / 10) crop the source to what shows inside the dst rect.
 * {@link applyBeatorajaStretchRect} returns the same dst geometry as the non-trimmed variant for
 * those modes, plus a flag; {@link resolveBeatorajaStretch} works out the crop as well.
 */
export const BEATORAJA_STRETCH = {
  STRETCH: 0,
  FIT_INNER: 1,
  FIT_OUTER: 2,
  FIT_OUTER_TRIMMED: 3,
  FIT_WIDTH: 4,
  FIT_WIDTH_TRIMMED: 5,
  FIT_HEIGHT: 6,
  FIT_HEIGHT_TRIMMED: 7,
  NO_EXPANDING: 8,
  NO_RESIZE: 9,
  NO_RESIZE_TRIMMED: 10,
} as const;

export interface BeatorajaStretchedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * `true` when the stretch mode wants the texture cropped to the returned rect (TRIMMED
   * variants). The non-trimmed variants leave this `false`. Renderers that don't support
   * per-call source cropping can ignore this flag — the geometry alone is the FIT_OUTER /
   * FIT_WIDTH / FIT_HEIGHT / NO_RESIZE result for the matching trimmed mode.
   */
  trim: boolean;
}

/**
 * Compute the post-stretch rect for a given destination rect + source-sprite natural
 * dimensions. Mirrors beatoraja's `StretchType.stretch(rectangle, image, image)` —
 * `StretchType` mutates `rectangle` in place; we return a new record. The Y-flip / mirror /
 * angle math is unaffected (this only resizes / recenters within the same Pixi space).
 *
 * Behavior per mode:
 *
 *   - **STRETCH (0)** — pass-through.
 *   - **FIT_INNER (1) / FIT_OUTER (2 / 3) / NO_EXPANDING (8)** — scale uniformly, recenter.
 *   - **FIT_WIDTH (4 / 5)** — match dst width, height = sourceH × dstW / sourceW; recenter.
 *   - **FIT_HEIGHT (6 / 7)** — match dst height, width = sourceW × dstH / sourceH; recenter.
 *   - **NO_RESIZE (9 / 10)** — keep source dimensions, recenter.
 *
 * Source dimensions ≤ 0 fall through to STRETCH (degenerate texture; no aspect to preserve).
 */
export function applyBeatorajaStretchRect(
  dst: BeatorajaRect,
  source: { width: number; height: number },
  stretch: number,
): BeatorajaStretchedRect {
  const out = { x: 0, y: 0, width: 0, height: 0, trim: false };
  out.trim = stretchRectInto(out, dst, source.width, source.height, stretch);
  return out;
}

interface BeatorajaRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Writes the rect {@link applyBeatorajaStretchRect} describes into `out`, and gives its `trim`. */
function stretchRectInto(
  out: { -readonly [Key in keyof BeatorajaRect]: number },
  dst: BeatorajaRect,
  sw: number,
  sh: number,
  stretch: number,
): boolean {
  let { width, height } = dst;
  let trim = false;
  if (stretch > BEATORAJA_STRETCH.STRETCH && sw > 0 && sh > 0) {
    switch (stretch) {
      case BEATORAJA_STRETCH.FIT_INNER:
        // Pick the SMALLER scale so the source fits inside the dst rect.
        if (dst.width / sw <= dst.height / sh) height = sh * (dst.width / sw);
        else width = sw * (dst.height / sh);
        break;
      case BEATORAJA_STRETCH.FIT_OUTER:
      case BEATORAJA_STRETCH.FIT_OUTER_TRIMMED:
        // Pick the LARGER scale so the source covers the dst rect.
        trim = stretch === BEATORAJA_STRETCH.FIT_OUTER_TRIMMED;
        if (dst.width / sw >= dst.height / sh) height = sh * (dst.width / sw);
        else width = sw * (dst.height / sh);
        break;
      case BEATORAJA_STRETCH.FIT_WIDTH:
      case BEATORAJA_STRETCH.FIT_WIDTH_TRIMMED:
        trim = stretch === BEATORAJA_STRETCH.FIT_WIDTH_TRIMMED;
        height = (sh * dst.width) / sw;
        break;
      case BEATORAJA_STRETCH.FIT_HEIGHT:
      case BEATORAJA_STRETCH.FIT_HEIGHT_TRIMMED:
        trim = stretch === BEATORAJA_STRETCH.FIT_HEIGHT_TRIMMED;
        width = (sw * dst.height) / sh;
        break;
      case BEATORAJA_STRETCH.NO_EXPANDING: {
        // Scale down only when the source exceeds the dst — otherwise leave at source dimensions.
        const scale = Math.min(1, dst.width / sw, dst.height / sh);
        width = sw * scale;
        height = sh * scale;
        break;
      }
      case BEATORAJA_STRETCH.NO_RESIZE:
      case BEATORAJA_STRETCH.NO_RESIZE_TRIMMED:
        trim = stretch === BEATORAJA_STRETCH.NO_RESIZE_TRIMMED;
        width = sw;
        height = sh;
        break;
      default:
      // Unknown stretch code → STRETCH for defensive sanity. Keeps the renderer from blowing up on a future enum
      // addition.
    }
  }
  // What changed size stays centred on the destination.
  out.x = width === dst.width ? dst.x : dst.x + dst.width * 0.5 - width * 0.5;
  out.y = height === dst.height ? dst.y : dst.y + dst.height * 0.5 - height * 0.5;
  out.width = width;
  out.height = height;
  return trim;
}

/** Where a cell goes under a stretch, and the part of it that shows; see {@link resolveBeatorajaStretch}. */
export interface BeatorajaStretchedCell {
  readonly rect: { x: number; y: number; width: number; height: number };
  readonly source: PixiCropRect;
}

/**
 * The rect `cell` of a texture takes in `dst` under `stretch`, and the part of the cell it shows: a TRIMMED stretch
 * keeps the picture inside the destination and cuts the cell around its middle (`StretchType.fitWidthTrimmed` /
 * `fitHeightTrimmed`, whole pixels), and the others show the whole cell. Written into `out`, which a renderer that asks
 * for many every frame gives it.
 */
export function resolveBeatorajaStretch(
  dst: BeatorajaRect,
  cell: Readonly<PixiCropRect>,
  stretch: number,
  out: BeatorajaStretchedCell = { rect: { x: 0, y: 0, width: 0, height: 0 }, source: { x: 0, y: 0, w: 0, h: 0 } },
): BeatorajaStretchedCell {
  const { rect, source } = out;
  source.x = cell.x;
  source.y = cell.y;
  source.w = cell.w;
  source.h = cell.h;
  if (stretchRectInto(rect, dst, cell.w, cell.h, stretch)) {
    if (rect.width > dst.width) {
      const shown = (dst.width * cell.w) / rect.width;
      source.x = Math.trunc(cell.x + (cell.w - shown) / 2);
      source.w = Math.trunc(shown);
      rect.x = dst.x;
      rect.width = dst.width;
    }
    if (rect.height > dst.height) {
      const shown = (dst.height * cell.h) / rect.height;
      source.y = Math.trunc(cell.y + (cell.h - shown) / 2);
      source.h = Math.trunc(shown);
      rect.y = dst.y;
      rect.height = dst.height;
    }
  }
  return out;
}

function clampUnit(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return clamp(v, 0, 1);
}

function packRGBTint(r: number, g: number, b: number): number {
  const cr = clamp255(r);
  const cg = clamp255(g);
  const cb = clamp255(b);
  return (cr << 16) | (cg << 8) | cb;
}

function clamp255(v: number): number {
  return Math.round(clamp(v, 0, 255));
}

/**
 * Build a `Texture` view that crops `texture` to `rect`. Reuses the same `TextureSource` (no GPU re-upload). Returns
 * `undefined` for empty / missing rectangles. Cached — repeated calls with the same `(texture, x, y, w, h)` return
 * the same `Texture` instance.
 */
export function createCroppedBeatorajaTexture(texture: Texture | undefined, rect: PixiCropRect): Texture | undefined {
  // PixiJS v8 + WebGPU crashes inside `BindGroupSystem._createBindGroup` (`Cannot read properties of null
  // (reading 'textureSource1')`) when a sub-texture is created with a zero-extent or NaN frame — the source
  // never finishes its GPU upload and the bind group lookup deref's a null. Guard against every degenerate rect
  // here so the renderer can simply skip the sprite when the source cell is empty.
  return createCachedCroppedTexture(texture, rect, { requireFiniteFrame: true });
}

/**
 * Translate beatoraja's numeric blend code (LR2-compatible) into PixiJS v8's `BlendMode` string.
 * Mapping:
 *
 *   - `0`, `1` → `'normal'` — standard alpha compositing.
 *   - `2` → `'add'` — additive (keybeam glows, judge flashes, etc.).
 *   - `3` → `'add'`: beatoraja sets `GL_FUNC_SUBTRACT`, then the add blend's factors, then `GL_FUNC_ADD` again before
 *     the batch draws the sprite (`Skin.java` `preDraw`, marked there as unfinished), so the sprite itself is added.
 *   - `4` → `'beatoraja-multiply'` and `9` → `'beatoraja-invert'`: beatoraja's own factor pairs, registered as blend
 *     states by the host (`blend.ts` gives the equations and where Be-Music adapts them).
 *
 * Codes outside this set silently fall back to `'normal'`.
 */
export function blendCodeToPixi(code: number): BeatorajaPixiBlendMode {
  switch (code) {
    case 0:
    case 1:
      return 'normal';
    case 2:
    case 3:
      return 'add';
    case 4:
      return 'beatoraja-multiply' as BLEND_MODES;
    case 9:
      return 'beatoraja-invert' as BLEND_MODES;
    default:
      return 'normal';
  }
}
