import { drawLabel } from '../../stage/draw-label.ts';
import { resolveInvertedCrop } from '../../stage/inverted-texture.ts';
import { resolveSmoothTexture } from '../../stage/smooth-texture.ts';
import type { Sprite, Texture } from 'pixi.js';
import type {
  LR2BarGraphElement,
  LR2DestinationRect,
  LR2ImageElement,
  LR2ImageRect,
  LR2NumberElement,
  LR2NumberSourceRect,
  LR2SliderElement,
  LR2SpecialGraphic,
} from '@be-music/skin-lr2';
import { isLR2SpecialGraphic } from '@be-music/skin-lr2';
import { createCachedCroppedTexture, type PixiCropRect } from '../pixi-texture.ts';
import { invertsLR2SourceColor, mapLR2BlendMode, resolveLR2DrawAlpha } from './blend.ts';
import { layoutBeatorajaNumber, layoutLR2Number, type LR2NumberLayout } from './number-layout.ts';

/**
 * Shared LR2 sprite-rendering helpers used by both the play view (`view/lr2/play-elements.ts`) and the song-select view
 * (`view/lr2/select-view.ts`).
 *
 * These helpers cover the parts of LR2's `#SRC_*` / `#DST_*` model that are screen-agnostic — sprite tinting,
 * blend-mode mapping, source cropping, and NUMBER-cell layout. View-specific code (timer driving, op evaluation,
 * song-state resolution) stays in the per-view module.
 */

/** Where the sprites of a frame come from, over everything drawn so far: an `LR2DrawSlice` or a `ChildPool`. */
export interface SpriteSink {
  /** A sprite without a transform, colour or label; its size and blend mode are whatever it drew last. */
  acquireSprite(): Sprite;
}

/**
 * Applies an LR2 `#DST_*` row's per-frame transforms (alpha, tint, blend mode, rotation, rotation pivot) onto a Pixi
 * `Sprite`.
 *
 * The `center` field is LR2's numpad-layout pivot for rotation:
 *
 * ```
 *   7 8 9   = top-left / top / top-right
 *   4 5 6   = mid-left / center / mid-right
 *   1 2 3   = bot-left / bot / bot-right
 *   other   = center
 * ```
 *
 * Pixi's anchor is normalized (0..1), so we map each numpad position onto the corresponding `(anchorX, anchorY)`. The
 * sprite's screen position is shifted by the same fraction so the painted rectangle stays put — only the rotation pivot
 * moves.
 */
export function applyDestinationToSprite(sprite: Sprite, destination: LR2DestinationRect): void {
  sprite.alpha = resolveLR2DrawAlpha(destination);
  const tint = (destination.r << 16) | (destination.g << 8) | destination.b;
  // Pixi parses a colour before it compares it.
  if (sprite.tint !== tint) sprite.tint = tint;
  sprite.blendMode = mapLR2BlendMode(destination.blend);
  if (invertsLR2SourceColor(destination.blend)) {
    sprite.texture = resolveInvertedCrop(sprite.texture) ?? sprite.texture;
  }
  if (destination.angle !== 0) {
    sprite.rotation = (destination.angle * Math.PI) / 180;
    const pivot = resolveCenterAnchor(destination.center);
    if (pivot.x !== 0 || pivot.y !== 0) {
      // Move the anchor and offset the position so the sprite visually stays in place — only the rotation pivot
      // changes.
      sprite.anchor.set(pivot.x, pivot.y);
      sprite.position.set(sprite.position.x + sprite.width * pivot.x, sprite.position.y + sprite.height * pivot.y);
    }
  }
}

function resolveCenterAnchor(center: number): { x: number; y: number } {
  switch (center) {
    case 1:
      return { x: 0, y: 1 };
    case 2:
      return { x: 0.5, y: 1 };
    case 3:
      return { x: 1, y: 1 };
    case 4:
      return { x: 0, y: 0.5 };
    case 6:
      return { x: 1, y: 0.5 };
    case 7:
      return { x: 0, y: 0 };
    case 8:
      return { x: 0.5, y: 0 };
    case 9:
      return { x: 1, y: 0 };
    default:
      return { x: 0.5, y: 0.5 };
  }
}

/**
 * Returns a `Texture` view that crops `texture` to `rect`. Reuses the same `BaseTexture` (no GPU re-upload). Returns
 * `undefined` for empty or absent rectangles. Cached: repeated calls with the same `(texture, x, y, w, h)` return the
 * same `Texture` instance.
 */
export function createCroppedTexture(texture: Texture | undefined, rect: PixiCropRect): Texture | undefined {
  return createCachedCroppedTexture(texture, rect, FINITE_FRAME);
}

const FINITE_FRAME = { requireFiniteFrame: true } as const;

/** The cell being drawn: every sprite of every frame takes one, to look its texture up and no longer. */
const CELL: PixiCropRect = { x: 0, y: 0, w: 0, h: 0 };

/**
 * `texture` sampled as the `filter` column of `dst` asks: by the nearest pixel (0), as skin images load, or bilinearly
 * (LR2's 1; beatoraja takes any other value).
 */
export function filterLR2Texture(texture: Texture, dst: Pick<LR2DestinationRect, 'filter'>): Texture {
  return dst.filter === 0 ? texture : resolveSmoothTexture(texture);
}

/**
 * The picture of a source's `cell`. LR2's special images (`gr` 100-111: the chart's own, black and white) are one
 * picture each, whatever rectangle the source gives.
 */
export function resolveLR2CellTexture(
  path: string,
  texture: Texture | undefined,
  cell: PixiCropRect,
): Texture | undefined {
  return isLR2SpecialGraphic(path) ? texture : createCroppedTexture(texture, cell);
}

/**
 * LR2 sprite destinations may carry negative `w`/`h` values to indicate the rectangle "grows" in the opposite direction
 * (e.g. h=-321 at y=321 means a 321-tall rect whose bottom edge sits at y=321). PixiJS expects positive extents
 * anchored at the top-left, so we convert here.
 */
export function normalizeRect(rect: { x: number; y: number; w: number; h: number }): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  let { x, y, w, h } = rect;
  if (w < 0) {
    x += w;
    w = -w;
  }
  if (h < 0) {
    y += h;
    h = -h;
  }
  return { x, y, w, h };
}

type LR2DrawRect = Parameters<typeof normalizeRect>[0];

/** What an element is drawn from: the skin's images, and the time since each timer started. */
export interface LR2ElementSpriteOptions {
  textures: ReadonlyMap<string, Texture>;
  elapsedSinceTimer: (timer: number) => number;
}

export interface LR2StaticImageSpriteOptions extends LR2ElementSpriteOptions {
  resolveSpecialGraphicTexture?: (path: LR2SpecialGraphic) => Texture | undefined;
}

/** Draws a `#SRC_IMAGE` at `dst`; nothing while its image is not there. */
export function drawLR2Image(
  sink: SpriteSink,
  image: Pick<LR2ImageElement, 'source' | 'destination' | 'keyframes'>,
  dst: LR2DestinationRect,
  options: LR2StaticImageSpriteOptions,
  label: string = drawLabel(image, 'image', image.source.imagePath),
): Sprite | undefined {
  const { source } = image;
  const path = source.imagePath;
  let texture = options.textures.get(path);
  if (texture === undefined && isLR2SpecialGraphic(path)) texture = options.resolveSpecialGraphicTexture?.(path);
  if (texture === undefined) return undefined;
  const cell = pickAnimatedCell(source, resolveSourceElapsed(image, options.elapsedSinceTimer), texture, CELL);
  return drawLR2Cell(sink, resolveLR2CellTexture(path, texture, cell), dst, dst, label);
}

/** Draws the cell `source` shows on its own timer, over `dst`; nothing while its image is not there. */
export function drawLR2Source(
  sink: SpriteSink,
  source: LR2ImageRect,
  dst: LR2DestinationRect,
  options: LR2ElementSpriteOptions,
  label: string,
): Sprite | undefined {
  const texture = options.textures.get(source.imagePath);
  if (texture === undefined) return undefined;
  const cell = pickAnimatedCell(source, options.elapsedSinceTimer(source.timer), texture, CELL);
  return drawLR2Cell(sink, resolveLR2CellTexture(source.imagePath, texture, cell), dst, dst, label);
}

/**
 * Draws a `#SRC_BARGRAPH` (OpenLR2 `AddDrawingBuffer_BarGraph`): the current cell stretched to `value` (0..1) of the
 * destination's width or height, from the destination's origin. A bar that grows upward or leftward is authored with a
 * negative height or width. An empty bar draws nothing.
 */
export function drawLR2Bargraph(
  sink: SpriteSink,
  element: LR2BarGraphElement,
  dst: LR2DestinationRect,
  value: number,
  options: LR2ElementSpriteOptions,
): Sprite | undefined {
  const { source } = element;
  const bar = resolveLR2BargraphRect(element, dst, value);
  const texture = options.textures.get(source.imagePath);
  if (bar === undefined || texture === undefined) return undefined;
  const cell = pickAnimatedCell(source, options.elapsedSinceTimer(source.timer), texture, CELL);
  const label = drawLabel(element, 'bargraph', element.type);
  return drawLR2Cell(sink, resolveLR2CellTexture(source.imagePath, texture, cell), bar, dst, label);
}

/** The rectangle a bar graph fills at `value`, or `undefined` when it is empty. */
export function resolveLR2BargraphRect(
  element: Pick<LR2BarGraphElement, 'muki'>,
  dst: LR2DestinationRect,
  value: number,
): LR2DrawRect | undefined {
  const ratio = Math.min(1, value);
  if (!(ratio > 0)) return undefined;
  const horizontal = element.muki === 'horizontal';
  return { x: dst.x, y: dst.y, w: horizontal ? dst.w * ratio : dst.w, h: horizontal ? dst.h : dst.h * ratio };
}

/** Draws a `#SRC_SLIDER`'s knob, moved along its `muki` by `value` (0..1) of its range. */
export function drawLR2Slider(
  sink: SpriteSink,
  element: LR2SliderElement,
  dst: LR2DestinationRect,
  value: number,
  options: LR2ElementSpriteOptions,
): Sprite | undefined {
  const { source } = element;
  const texture = options.textures.get(source.imagePath);
  if (texture === undefined) return undefined;
  const cell = pickAnimatedCell(source, resolveSourceElapsed(element, options.elapsedSinceTimer), texture, CELL);
  const shift = resolveLR2SliderShift(element, value);
  const knob = { x: dst.x + shift.x, y: dst.y + shift.y, w: dst.w, h: dst.h };
  const label = drawLabel(element, 'slider', element.type);
  return drawLR2Cell(sink, resolveLR2CellTexture(source.imagePath, texture, cell), knob, dst, label);
}

/** How far a slider's knob stands from its destination at `value` (0..1): whole design pixels, as LR2 moves it. */
export function resolveLR2SliderShift(
  element: Pick<LR2SliderElement, 'muki' | 'range'>,
  value: number,
): { x: number; y: number } {
  const distance = Math.trunc(element.range * Math.max(0, Math.min(1, value)));
  switch (element.muki) {
    case 'down':
      return { x: 0, y: distance };
    case 'up':
      return { x: 0, y: -distance };
    case 'right':
      return { x: distance, y: 0 };
    case 'left':
      return { x: -distance, y: 0 };
  }
}

/** Draws `texture` over `rect` with the colour, blend and angle of `dst`; nothing without a picture or an area. */
export function drawLR2Cell(
  sink: SpriteSink,
  texture: Texture | undefined,
  rect: LR2DrawRect,
  dst: LR2DestinationRect,
  label: string,
): Sprite | undefined {
  const { w, h } = rect;
  // `!(> 0)` holds for a size that is no number too.
  if (texture === undefined || !(Math.abs(w) > 0) || !(Math.abs(h) > 0)) return undefined;
  const sprite = sink.acquireSprite();
  sprite.texture = filterLR2Texture(texture, dst);
  sprite.label = label;
  // See `normalizeRect`.
  sprite.position.set(w < 0 ? rect.x + w : rect.x, h < 0 ? rect.y + h : rect.y);
  sprite.width = Math.abs(w);
  sprite.height = Math.abs(h);
  applyDestinationToSprite(sprite, dst);
  return sprite;
}

/**
 * How long an element's `#SRC_*` animation has run. Where the source and the destination share a timer, LR2 starts the
 * animation when the destination first shows (its first row's `time`), so an effect that appears late still plays from
 * its first cell.
 */
export function resolveSourceElapsed(
  element: {
    source: Pick<LR2ImageRect, 'timer'>;
    destination: Pick<LR2DestinationRect, 'timer' | 'time'>;
    keyframes: ReadonlyArray<Pick<LR2DestinationRect, 'time'>>;
  },
  elapsedSinceTimer: (timer: number) => number,
): number {
  const { source, destination, keyframes } = element;
  const elapsed = elapsedSinceTimer(source.timer);
  return source.timer === destination.timer ? elapsed - (keyframes[0] ?? destination).time : elapsed;
}

/**
 * The cell an animated `#SRC_*` shows after `elapsedMs`: its rectangle is a `divx × divy` grid whose cells play row by
 * row, one round every `cycle` ms, for as long as the element draws (OpenLR2 `GetSRCcycleNow`). Without a `cycle` it is
 * the first cell. A negative width or height reads the whole image's; cells are whole pixels. The rectangle is written
 * to `out`.
 */
export function pickAnimatedCell(
  source: Pick<LR2ImageRect, 'x' | 'y' | 'w' | 'h' | 'divx' | 'divy' | 'cycle'>,
  elapsedMs: number,
  textureSize: { width: number; height: number },
  out: PixiCropRect = { x: 0, y: 0, w: 0, h: 0 },
): PixiCropRect {
  const cells = source.divx * source.divy;
  const elapsed = Math.trunc(elapsedMs);
  const frame = source.cycle > 0 && elapsed > 0 ? Math.trunc(((elapsed % source.cycle) * cells) / source.cycle) : 0;
  return resolveSourceCell(source, frame, textureSize, out);
}

/**
 * The cell a `#SRC_BUTTON` shows for `value` after `elapsedMs`, counted row by row: the value's own, the last one for a
 * value past the cells. On a skin of beatoraja's dialect a button may split its cells into `states` that each play
 * their share over the `cycle`; a value past those shows the first.
 */
export function resolveLR2ButtonCell(
  button: { readonly source: Pick<LR2ImageRect, 'divx' | 'divy' | 'cycle'>; readonly states?: number },
  value: number,
  elapsedMs: number,
): number {
  const { source, states } = button;
  const cells = source.divx * source.divy;
  if (states === undefined) return Math.max(0, Math.min(value, cells - 1));
  const frames = Math.trunc(cells / states);
  const elapsed = Math.trunc(elapsedMs);
  const frame = source.cycle > 0 && elapsed > 0 ? Math.trunc(((elapsed % source.cycle) * frames) / source.cycle) : 0;
  return (value >= 0 && value < states ? value : 0) * frames + frame;
}

/** The rectangle of a `#SRC_*`'s cell `index`, counted row by row (see {@link pickAnimatedCell}), written to `out`. */
export function resolveSourceCell(
  source: Pick<LR2ImageRect, 'x' | 'y' | 'w' | 'h' | 'divx' | 'divy'>,
  index: number,
  textureSize: { width: number; height: number },
  out: PixiCropRect = { x: 0, y: 0, w: 0, h: 0 },
): PixiCropRect {
  const w = Math.trunc((source.w < 0 ? textureSize.width : source.w) / source.divx);
  const h = Math.trunc((source.h < 0 ? textureSize.height : source.h) / source.divy);
  out.x = source.x + w * (index % source.divx);
  out.y = source.y + h * Math.trunc(index / source.divx);
  out.w = w;
  out.h = h;
  return out;
}

/**
 * Draws a `#SRC_NUMBER` or `#SRC_NOWCOMBO` with the value it shows, one sprite per character of
 * {@link layoutLR2Number}, or of {@link layoutBeatorajaNumber} on a skin of beatoraja's dialect. `shift` moves the number from
 * its destination.
 */
export function renderNumberElement(
  sink: SpriteSink,
  element: Pick<LR2NumberElement, 'declarationOrder'> & {
    readonly source: Omit<LR2NumberSourceRect, 'num'> & Partial<Pick<LR2NumberSourceRect, 'num'>>;
  },
  value: number,
  dst: LR2DestinationRect,
  options: LR2ElementSpriteOptions,
  shift: { readonly x: number; readonly y: number } = NO_SHIFT,
): void {
  const { source } = element;
  const texture = options.textures.get(source.imagePath);
  if (!texture || dst.w === 0 || dst.h === 0) return;
  const layout = layoutNumber(source, value, options.elapsedSinceTimer(source.timer));
  if (layout === undefined) return;
  const { cells, offset } = layout;
  const step = dst.w + (source.beatorajaDigits?.space ?? 0);
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells[index];
    if (cell === undefined) continue;
    const cropped = createCroppedTexture(texture, resolveSourceCell(source, cell, texture, CELL));
    DIGIT.x = dst.x + shift.x + (offset + index) * step;
    DIGIT.y = dst.y + shift.y;
    DIGIT.w = dst.w;
    DIGIT.h = dst.h;
    const label =
      source.num === undefined ? drawLabel(element, 'nowcombo', cell) : drawLabel(element, 'number', source.num, cell);
    drawLR2Cell(sink, cropped, DIGIT, dst, label);
  }
}

const NO_SHIFT = { x: 0, y: 0 } as const;

/** The place of the digit being drawn, and the layout and sheet of its number. */
const DIGIT: PixiCropRect = { x: 0, y: 0, w: 0, h: 0 };
const LAYOUT: LR2NumberLayout = { cells: [], offset: 0 };

function layoutNumber(
  source: Omit<LR2NumberSourceRect, 'num'>,
  value: number,
  elapsedMs: number,
): LR2NumberLayout | undefined {
  const { alignment, beatorajaDigits, cycle: cycleMs } = source;
  const cells = source.divx * source.divy;
  return beatorajaDigits === undefined
    ? layoutLR2Number({ value, cells, alignment, cycleMs, elapsedMs, digits: source.padding }, LAYOUT)
    : layoutBeatorajaNumber({ value, cells, alignment, cycleMs, elapsedMs, layout: beatorajaDigits }, LAYOUT);
}
