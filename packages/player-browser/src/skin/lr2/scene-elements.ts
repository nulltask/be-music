/**
 * The elements of an LR2 skin that every scene outside the play draws the same way: images, buttons, numbers, texts,
 * bar graphs and sliders. LR2 draws a scene in the order its skin declares the elements, whatever their kind, so a
 * scene view adds its own elements to {@link listLR2SceneElements} and draws the one list.
 */

import type { LR2ButtonElement, LR2DestinationRect, LR2ImageSetElement, LR2Skin } from '@be-music/skin-lr2';
import type { LR2SceneState } from '@be-music/skin-lr2/state';
import type { Container, Sprite } from 'pixi.js';
import type { LR2LoadedFont } from './bitmap-text.ts';
import { pickLR2ImageSetSource, resolveLR2RateValue } from './dialect-elements.ts';
import { evaluateElementDestination, type LR2DestinationElement } from './keyframes.ts';
import { applyLR2Offsets, lr2ConfigOffsets } from './offsets.ts';
import {
  containerSpriteSink,
  createLR2CellSprite,
  makeLR2BargraphSprite,
  makeLR2SliderSprite,
  makeLR2SourceSprite,
  makeLR2StaticImageSprite,
  renderNumberElement,
  resolveLR2CellTexture,
  resolveLR2ButtonCell,
  resolveSourceCell,
  type LR2StaticImageSpriteOptions,
} from './render.ts';
import { isDestinationVisible, makeLR2TextSprite } from './scene-render.ts';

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
  /** The skin's `#LR2FONT` fonts by index, once loaded. */
  readonly bitmapFonts: ReadonlyMap<number, LR2LoadedFont>;
}

/** One element of a scene with the function that draws it. */
export interface LR2SceneElement<Context extends LR2SceneContext = LR2SceneContext> {
  /** Its place in the skin (`declarationOrder`): a later element covers an earlier one. */
  readonly order: number;
  readonly draw: (ctx: Context, layer: Container) => void;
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
    ...toLR2SceneElements<Context, (typeof skin.images)[number]>(skin.images, (ctx, layer, image, dst) =>
      add(layer, makeLR2StaticImageSprite(image, dst, ctx)),
    ),
    ...toLR2SceneElements<Context, LR2ButtonElement>(skin.buttons, (ctx, layer, button, dst) =>
      add(layer, makeButtonSprite(ctx, button, dst)),
    ),
    ...toLR2SceneElements<Context, (typeof skin.numbers)[number]>(skin.numbers, (ctx, layer, number, dst) => {
      const value = ctx.state.number(number.source.num);
      if (value !== undefined) renderNumberElement(containerSpriteSink(layer), number, value, dst, ctx);
    }),
    ...toLR2SceneElements<Context, (typeof skin.texts)[number]>(skin.texts, (ctx, layer, text, dst) => {
      const value = ctx.state.text(text.st);
      if (!value) return;
      add(
        layer,
        makeLR2TextSprite(value, text, dst, { bitmapFonts: ctx.bitmapFonts, systemFonts: ctx.skin.systemFonts }),
      );
    }),
    ...toLR2SceneElements<Context, (typeof skin.bargraphs)[number]>(skin.bargraphs, (ctx, layer, bargraph, dst) => {
      const value = resolveLR2RateValue(
        bargraph,
        (num) => ctx.state.number(num),
        (type) => ctx.state.bargraph?.(type),
      );
      if (value !== undefined) add(layer, makeLR2BargraphSprite(bargraph, dst, value, ctx));
    }),
    ...toLR2SceneElements<Context, (typeof skin.sliders)[number]>(skin.sliders, (ctx, layer, slider, dst) => {
      const value = resolveLR2RateValue(
        slider,
        (num) => ctx.state.number(num),
        (type) => ctx.state.slider(type),
      );
      if (value !== undefined) add(layer, makeLR2SliderSprite(slider, dst, value, ctx));
    }),
    ...toLR2SceneElements<Context, LR2ImageSetElement>(
      skin.dialectElements?.imageSets ?? [],
      (ctx, layer, imageSet, dst) => {
        const source = pickLR2ImageSetSource(imageSet, ctx.state.button?.(imageSet.ref));
        if (source !== undefined) add(layer, makeLR2SourceSprite(source, dst, ctx, `imageset[ref=${imageSet.ref}]`));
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
  draw: (ctx: Context, layer: Container, element: Element, dst: LR2DestinationRect) => void,
): LR2SceneElement<Context>[] {
  return elements.map((element) => ({
    order: element.declarationOrder,
    draw: (ctx, layer) => {
      const dst = resolveLR2SceneDestination(ctx, element);
      if (dst !== undefined) draw(ctx, layer, element, dst);
    },
  }));
}

function add(layer: Container, child: Container | undefined): void {
  if (child !== undefined) layer.addChild(child);
}

/**
 * A `#SRC_BUTTON` on the cell of its value, the last one for a value past its cells. The panel it names limits its
 * clicks alone: LR2 draws a button wherever its ops hold. A source without a size is a click area with no picture.
 */
function makeButtonSprite(ctx: LR2SceneContext, button: LR2ButtonElement, dst: LR2DestinationRect): Sprite | undefined {
  const { source } = button;
  const texture = ctx.textures.get(source.imagePath);
  if (texture === undefined) return undefined;
  const value = ctx.state.button?.(button.type) ?? 0;
  const index = resolveLR2ButtonCell(button, value, ctx.elapsedSinceTimer(source.timer));
  const cell = resolveLR2CellTexture(source.imagePath, texture, resolveSourceCell(source, index, texture));
  return createLR2CellSprite(cell, dst, dst, `button[type=${button.type},state=${index}]`);
}
