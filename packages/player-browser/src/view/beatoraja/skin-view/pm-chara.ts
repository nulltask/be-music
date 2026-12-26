/** A POMYU character's sprites on one destination: its motions on the play timers, one motion, or a still image. */

import {
  compilePomyuChara,
  POMYU_CHARA_TYPE,
  resolvePomyuCharaPlayBinding,
  resolvePomyuCharaStill,
  resolvePomyuCharaTypeMotion,
  samplePomyuCharaSegment,
  type BeatorajaPmCharaElement,
  type PomyuCharaPart,
  type PomyuCharaRect,
} from '@be-music/skin-beatoraja';
import { Container, Sprite, Texture } from 'pixi.js';
import type { BeatorajaPomyuChara } from '../../../skin/beatoraja/pomyu-chara.ts';
import type { BeatorajaRenderContext, BeatorajaSpriteProps } from '../../../skin/beatoraja/render.ts';
import { destroyTextureView, updateDynamicCropTexture } from './common.ts';

/** A character on one destination: a sprite per motion line, or one for a still image. */
export interface PmCharaDrawing {
  readonly source: BeatorajaPomyuChara;
  readonly size: { readonly w: number; readonly h: number };
  readonly layers: Container;
  readonly parts: {
    readonly part: PomyuCharaPart;
    /** The timer the motion runs on; `undefined` runs it on the destination's own timer, which draws it whenever shown. */
    readonly timer: number | undefined;
    readonly ops: readonly number[];
    readonly sprite: Sprite;
    crop: Texture | undefined;
  }[];
  readonly still: { readonly sprite: Sprite; readonly crop: Texture | undefined } | undefined;
}

/**
 * The sprites of a character on a destination, in `layers`, which the caller puts in its scene. A play destination
 * (type 0) gets the motions of its side, each on its play timer; types 6-15 one motion on the destination's own timer;
 * types 1-5 a still image.
 */
export function createPmCharaDrawing(
  source: BeatorajaPomyuChara,
  { type, side, color }: Pick<BeatorajaPmCharaElement, 'type' | 'side' | 'color'>,
): PmCharaDrawing {
  const layers = new Container();
  const available = new Set(source.textures.keys());
  const motions = compilePomyuChara(source.file, { color, available });
  const drawing: PmCharaDrawing = { source, size: source.file.size, layers, parts: [], still: undefined };
  const sprite = () => layers.addChild(new Sprite({ texture: Texture.EMPTY, visible: false }));
  const stillOf = resolvePomyuCharaStill(source.file, type, { color: motions?.color ?? 1, available });
  if (stillOf !== undefined) {
    const texture = source.textures.get(stillOf.image);
    const crop = stillOf.rect === undefined ? undefined : updateDynamicCropTexture(undefined, texture, stillOf.rect);
    const shown = stillOf.rect === undefined ? texture : crop;
    if (shown === undefined) return drawing;
    const still = sprite();
    still.texture = shown;
    return { ...drawing, still: { sprite: still, crop } };
  }
  if (motions === undefined) return drawing;
  const single = resolvePomyuCharaTypeMotion(type);
  for (const part of motions.parts) {
    if (type === POMYU_CHARA_TYPE.PLAY) {
      const binding = resolvePomyuCharaPlayBinding(part.motion, side);
      if (binding === undefined) continue;
      drawing.parts.push({ part, timer: binding.timer, ops: binding.ops, sprite: sprite(), crop: undefined });
    } else if (single !== undefined && part.motion === single) {
      drawing.parts.push({ part, timer: undefined, ops: [], sprite: sprite(), crop: undefined });
    }
  }
  return drawing;
}

/** Destroys a character's sprites; its images stay their owner's. */
export function destroyPmCharaDrawing(drawing: PmCharaDrawing): void {
  for (const part of drawing.parts) part.crop = destroyTextureView(part.crop);
  destroyTextureView(drawing.still?.crop);
  if (!drawing.layers.destroyed) drawing.layers.destroy({ children: true, texture: false, textureSource: false });
}

/**
 * Draws a character inside the destination's rectangle, which stands for the character's own canvas (`#Size`). Each
 * motion line shows the frame of its segment at the time since its timer started; `destinationTimer` is the
 * destination's own, 0 for none.
 */
export function updatePmCharaDrawing(
  drawing: PmCharaDrawing,
  destinationTimer: number,
  props: Pick<BeatorajaSpriteProps, 'visible' | 'x' | 'y' | 'width' | 'height' | 'alpha' | 'angle' | 'blendMode'>,
  context: Pick<BeatorajaRenderContext, 'nowMs' | 'getTimerStart' | 'activeOps'>,
): void {
  drawing.layers.visible = props.visible;
  if (!props.visible) return;
  if (drawing.still !== undefined) {
    place(drawing.still.sprite, props.x, props.y, props.width, props.height, props.alpha, props.angle);
    drawing.still.sprite.blendMode = props.blendMode;
    return;
  }
  const scaleX = props.width / drawing.size.w;
  const scaleY = props.height / drawing.size.h;
  for (const item of drawing.parts) {
    item.sprite.visible = false;
    let elapsed: number;
    if (item.timer === undefined) {
      const started = destinationTimer > 0 ? context.getTimerStart(destinationTimer) : 0;
      if (started === undefined) continue;
      elapsed = context.nowMs - started;
    } else {
      const started = context.getTimerStart(item.timer);
      if (started === undefined || !item.ops.every((op) => opHolds(op, context.activeOps))) continue;
      elapsed = context.nowMs - started;
    }
    let state: ReturnType<typeof samplePomyuCharaSegment>;
    for (const segment of item.part.segments) {
      state = samplePomyuCharaSegment(segment, elapsed);
      if (state !== undefined) break;
    }
    if (state === undefined || state.source === undefined || state.w <= 0 || state.h <= 0) continue;
    const texture = cropOf(item, drawing.source.textures.get(item.part.image), state.source);
    if (texture === undefined) continue;
    item.sprite.texture = texture;
    place(
      item.sprite,
      props.x + state.x * scaleX,
      props.y + state.y * scaleY,
      state.w * scaleX,
      state.h * scaleY,
      (props.alpha * state.alpha) / 255,
      // Skin angles turn counter-clockwise with y up; Pixi turns clockwise with y down.
      -state.angle,
    );
  }
}

function cropOf(
  item: PmCharaDrawing['parts'][number],
  base: Texture | undefined,
  rect: PomyuCharaRect,
): Texture | undefined {
  const frame = item.crop?.frame;
  if (
    frame === undefined ||
    frame.x !== rect.x ||
    frame.y !== rect.y ||
    frame.width !== rect.w ||
    frame.height !== rect.h
  ) {
    item.crop = updateDynamicCropTexture(item.crop, base, rect);
  }
  return item.crop;
}

/** Puts a sprite on a rectangle, turned about the rectangle's centre. */
function place(
  sprite: Sprite,
  x: number,
  y: number,
  width: number,
  height: number,
  alpha: number,
  angle: number,
): void {
  sprite.visible = true;
  sprite.anchor.set(0.5, 0.5);
  sprite.x = x + width / 2;
  sprite.y = y + height / 2;
  sprite.width = width;
  sprite.height = height;
  sprite.alpha = alpha;
  sprite.angle = angle;
}

/** A draw condition: an op that must be on, or a negative one whose op must be off. */
function opHolds(op: number, active: ReadonlySet<number>): boolean {
  return op < 0 ? !active.has(-op) : active.has(op);
}
