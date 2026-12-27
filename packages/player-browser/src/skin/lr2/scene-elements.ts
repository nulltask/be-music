/**
 * The elements of an LR2 skin that every scene outside the play draws the same way: images, buttons, numbers, texts,
 * bar graphs and sliders. LR2 draws a scene in the order its skin declares the elements, whatever their kind, so a
 * scene view adds its own elements to {@link listLR2SceneElements} and draws the one list on an {@link LR2DrawSlice},
 * which keeps the sprites and texts from one frame to the next.
 */

import type { LR2ButtonElement, LR2DestinationRect, LR2ImageSetElement, LR2Skin } from '@be-music/skin-lr2';
import type { LR2SceneState } from '@be-music/skin-lr2/state';
import { drawLabel } from '../../stage/draw-label.ts';
import { pickLR2ImageSetSource, resolveLR2RateValue } from './dialect-elements.ts';
import type { LR2DrawSlice } from './draw-slice.ts';
import { evaluateElementDestination, type LR2DestinationElement } from './keyframes.ts';
import { applyLR2Offsets, lr2ConfigOffsets } from './offsets.ts';
import {
  drawLR2Bargraph,
  drawLR2Cell,
  drawLR2Image,
  drawLR2Slider,
  drawLR2Source,
  renderNumberElement,
  resolveLR2CellTexture,
  resolveLR2ButtonCell,
  resolveSourceCell,
  type LR2StaticImageSpriteOptions,
} from './render.ts';
import { isDestinationVisible } from './scene-render.ts';
import type { LR2SkinText } from './skin-text.ts';

/** What the elements of a scene read on one frame. */
export interface LR2SceneContext extends LR2StaticImageSpriteOptions {
  readonly skin: LR2Skin;
  readonly state: LR2SceneState & {
    /** How full a `#SRC_BARGRAPH` of this type is (0..1). */
    bargraph?(type: number): number | undefined;
    /** The cell a `#SRC_BUTTON` of this type shows. */
    button?(type: number): number | undefined;
  };
  readonly timerActive: (timer: number) => boolean;
  /** Draws the skin's texts, and keeps them between frames. */
  readonly text: LR2SkinText;
}

/** One element of a scene with the function that draws it. */
export interface LR2SceneElement<Context extends LR2SceneContext = LR2SceneContext> {
  /** Its place in the skin (`declarationOrder`): a later element covers an earlier one. */
  readonly order: number;
  readonly draw: (ctx: Context, slice: LR2DrawSlice) => void;
}

/**
 * Where an element stands this frame, or `undefined` when it does not show: its ops, its timer, its rows and the
 * player's offsets.
 */
export function resolveLR2SceneDestination(
  ctx: Pick<LR2SceneContext, 'state' | 'timerActive' | 'elapsedSinceTimer'> & Partial<Pick<LR2SceneContext, 'skin'>>,
  element: LR2DestinationElement,
): LR2DestinationRect | undefined {
  if (!isDestinationVisible(element.destination, ctx.state.ops, ctx.timerActive)) return undefined;
  const dst = evaluateElementDestination(element, ctx.elapsedSinceTimer);
  if (dst === undefined || ctx.skin === undefined || element.destination.offsets === undefined) return dst;
  return applyLR2Offsets(element, dst, lr2ConfigOffsets(ctx.skin));
}

/**
 * The scene elements of `skin` and the view's `extra` ones, in declaration order. A view builds the list once per skin.
 */
export function listLR2SceneElements<Context extends LR2SceneContext>(
  skin: Pick<LR2Skin, 'images' | 'buttons' | 'numbers' | 'texts' | 'bargraphs' | 'sliders' | 'dialectElements'>,
  extra: readonly LR2SceneElement<Context>[] = [],
): readonly LR2SceneElement<Context>[] {
  const elements = [
    ...toLR2SceneElements<Context, (typeof skin.images)[number]>(skin.images, (ctx, slice, image, dst) => {
      drawLR2Image(slice, image, dst, ctx);
    }),
    ...toLR2SceneElements<Context, LR2ButtonElement>(skin.buttons, drawButton),
    ...toLR2SceneElements<Context, (typeof skin.numbers)[number]>(skin.numbers, (ctx, slice, number, dst) => {
      const value = ctx.state.number(number.source.num);
      if (value !== undefined) renderNumberElement(slice, number, value, dst, ctx);
    }),
    ...toLR2SceneElements<Context, (typeof skin.texts)[number]>(skin.texts, (ctx, slice, text, dst) => {
      const value = ctx.state.text(text.st);
      if (value) ctx.text.draw(slice, text, value, dst);
    }),
    ...toLR2SceneElements<Context, (typeof skin.bargraphs)[number]>(skin.bargraphs, (ctx, slice, bargraph, dst) => {
      const value = resolveLR2RateValue(
        bargraph,
        (num) => ctx.state.number(num),
        (type) => ctx.state.bargraph?.(type),
      );
      if (value !== undefined) drawLR2Bargraph(slice, bargraph, dst, value, ctx);
    }),
    ...toLR2SceneElements<Context, (typeof skin.sliders)[number]>(skin.sliders, (ctx, slice, slider, dst) => {
      const value = resolveLR2RateValue(
        slider,
        (num) => ctx.state.number(num),
        (type) => ctx.state.slider(type),
      );
      if (value !== undefined) drawLR2Slider(slice, slider, dst, value, ctx);
    }),
    ...toLR2SceneElements<Context, LR2ImageSetElement>(
      skin.dialectElements?.imageSets ?? [],
      (ctx, slice, imageSet, dst) => {
        const source = pickLR2ImageSetSource(imageSet, ctx.state.button?.(imageSet.ref));
        if (source !== undefined) {
          drawLR2Source(slice, source, dst, ctx, drawLabel(imageSet, 'imageset', imageSet.ref));
        }
      },
    ),
    ...extra,
  ];
  return elements.sort((a, b) => a.order - b.order);
}

/** Turns one kind of element into scene elements; `draw` runs for the ones that show, with where they stand. */
export function toLR2SceneElements<
  Context extends LR2SceneContext,
  Element extends LR2DestinationElement & { readonly declarationOrder: number },
>(
  elements: readonly Element[],
  draw: (ctx: Context, slice: LR2DrawSlice, element: Element, dst: LR2DestinationRect) => void,
): LR2SceneElement<Context>[] {
  return elements.map((element) => ({
    order: element.declarationOrder,
    draw: (ctx, slice) => {
      const dst = resolveLR2SceneDestination(ctx, element);
      if (dst !== undefined) draw(ctx, slice, element, dst);
    },
  }));
}

/**
 * A `#SRC_BUTTON` on the cell of its value, the last one for a value past its cells. The panel it names limits its
 * clicks alone: LR2 draws a button wherever its ops hold. A source without a size is a click area with no picture.
 */
function drawButton(
  ctx: LR2SceneContext,
  slice: LR2DrawSlice,
  button: LR2ButtonElement,
  dst: LR2DestinationRect,
): void {
  const { source } = button;
  const texture = ctx.textures.get(source.imagePath);
  if (texture === undefined) return;
  const value = ctx.state.button?.(button.type) ?? 0;
  const index = resolveLR2ButtonCell(button, value, ctx.elapsedSinceTimer(source.timer));
  const cell = resolveLR2CellTexture(source.imagePath, texture, resolveSourceCell(source, index, texture));
  drawLR2Cell(slice, cell, dst, dst, drawLabel(button, 'button-state', button.type, index));
}
