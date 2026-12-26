/**
 * The bar list of an LR2 select skin: where each bar of the frame stands ({@link resolveLR2SelectBars}), and the skin's
 * bodies, titles, levels, lamps and flash as scene elements ({@link listLR2SelectBarElements}). Each part has its own
 * place in the skin's declaration order, so every title lies over every body when the skin declares the titles later.
 */

import type { LR2BarLayout, LR2DestinationRect, LR2SkinDialect } from '@be-music/skin-lr2';
import { pickLR2BarBody, resolveLR2BarLamp, resolveLR2BarLevel } from '@be-music/skin-lr2/state';
import type { LibraryEntry } from '@be-music/player-scene-model';
import type { Container } from 'pixi.js';
import { evaluateKeyframes, mixDestinations, type LR2DestinationElement } from '../../skin/lr2/keyframes.ts';
import { containerSpriteSink, makeLR2StaticImageSprite, renderNumberElement } from '../../skin/lr2/render.ts';
import {
  resolveLR2SceneDestination,
  type LR2SceneContext,
  type LR2SceneElement,
} from '../../skin/lr2/scene-elements.ts';
import { makeLR2TextSprite } from '../../skin/lr2/scene-render.ts';
import type { SelectFrame } from '../types.ts';

/** The opacity of a folder that cannot be opened now. */
const DISABLED_FOLDER_ALPHA = 0.45;

/** One bar of the list on this frame. */
export interface LR2SelectBar {
  /** The slot of the skin it leaves (`#DST_BAR_BODY_*` index). */
  readonly slot: number;
  /** The entry it shows, by its place in the list; `undefined` while the list is empty. */
  readonly entryIndex: number | undefined;
  /** Whether it stands in the focused slot (`#BAR_CENTER`). */
  readonly focused: boolean;
  /** Where it stands now. */
  readonly rect: LR2DestinationRect;
  /** Where its slot is while the list rests. */
  readonly restRect: LR2DestinationRect;
}

/** What {@link resolveLR2SelectBars} reads. */
export interface LR2SelectBarsInput {
  readonly layout: Pick<LR2BarLayout, 'slots' | 'center'>;
  readonly dialect: LR2SkinDialect;
  /** How many entries the list has. */
  readonly count: number;
  /** The entry in the focused slot, with a fraction while the list moves: 3.25 is a quarter of the way from 3 to 4. */
  readonly position: number;
  /** Where a slot stands now, or `undefined` while it is hidden. */
  readonly evaluate: (placement: LR2DestinationElement) => LR2DestinationRect | undefined;
}

/**
 * The bars of a frame, as LR2 places them (OpenLR2 `Proc_Songselect_Draw`). The list is a ring: a slot past either end
 * shows the entries from the other one. While the list moves, a bar goes from its slot to the one before it, in
 * position, size and colour, so a list drawn on a curve follows the curve.
 *
 * LR2 therefore draws a slot only with the one before it; its first slot is where a leaving bar goes. beatoraja draws
 * every slot, the first one at rest.
 */
export function resolveLR2SelectBars(input: LR2SelectBarsInput): LR2SelectBar[] {
  const { layout, count, evaluate } = input;
  const slots = new Map(layout.slots.map((slot) => [slot.index, slot]));
  const base = Math.floor(input.position);
  const progress = input.position - base;
  const rectOf = (index: number): LR2DestinationRect | undefined => {
    const slot = slots.get(index);
    const placement = index === layout.center ? slot?.on : slot?.off;
    return placement && evaluate(placement);
  };
  const bars: LR2SelectBar[] = [];
  for (const { index, off } of layout.slots) {
    const restRect = off && rectOf(index);
    if (restRect === undefined) continue;
    const previous = slots.get(index - 1)?.off && rectOf(index - 1);
    if (previous === undefined && input.dialect === 'lr2') continue;
    bars.push({
      slot: index,
      entryIndex: wrapIndex(base + index - layout.center, count),
      focused: index === layout.center,
      rect: previous !== undefined && progress > 0 ? mixDestinations(restRect, previous, progress) : restRect,
      restRect,
    });
  }
  return bars;
}

/** What the bar elements read, besides the scene. */
export interface LR2SelectBarsContext extends LR2SceneContext {
  readonly bars: readonly LR2SelectBar[];
  readonly entries: readonly LibraryEntry[];
  readonly records: SelectFrame['records'];
}

/** The bar list as scene elements: one for each slot's body, then one for each part that draws on the bars. */
export function listLR2SelectBarElements<Context extends LR2SelectBarsContext>(
  layout: LR2BarLayout,
): LR2SceneElement<Context>[] {
  const elements: LR2SceneElement<Context>[] = [];
  for (const slot of layout.slots) {
    const placement = slot.index === layout.center ? slot.on : slot.off;
    if (placement === undefined) continue;
    elements.push({
      order: placement.declarationOrder,
      draw: (ctx, layer) => {
        const bar = ctx.bars.find((candidate) => candidate.slot === slot.index);
        if (bar !== undefined) drawBarBody(ctx, layer, layout, bar);
      },
    });
  }
  if (layout.title !== undefined) {
    const { title } = layout;
    elements.push(
      barPart(title, (ctx, layer, bar, dst) => {
        const entry = barEntry(ctx, bar);
        const label = entry && barTitleOf(entry);
        if (!label) return;
        const text = { ...title, st: 0, edit: 0, panel: 0 };
        const node = makeLR2TextSprite(label, text, dst, {
          bitmapFonts: ctx.bitmapFonts,
          systemFonts: ctx.skin.systemFonts,
        });
        node.label = `bar-title[${entry.kind}=${label}]`;
        node.alpha *= barAlphaOf(entry);
        layer.addChild(node);
      }),
    );
  }
  for (const level of layout.levels) {
    elements.push(
      barPart(level, (ctx, layer, bar, dst) => {
        const entry = barEntry(ctx, bar);
        const barLevel = entry?.kind === 'chart' ? resolveLR2BarLevel(entry.chart) : undefined;
        if (barLevel?.kind !== level.kind) return;
        renderNumberElement(containerSpriteSink(layer), level, barLevel.level, dst, ctx);
      }),
    );
  }
  for (const lamp of layout.lamps) {
    elements.push(
      barPart(lamp, (ctx, layer, bar, dst) => {
        const entry = barEntry(ctx, bar);
        if (entry === undefined || barLampOf(ctx, entry) !== lamp.kind) return;
        const sprite = makeLR2StaticImageSprite(lamp, dst, ctx);
        if (sprite === undefined) return;
        sprite.label = `bar-lamp[${lamp.kind}]`;
        layer.addChild(sprite);
      }),
    );
  }
  if (layout.flash !== undefined) {
    const { flash } = layout;
    elements.push({
      order: flash.declarationOrder,
      draw: (ctx, layer) => {
        const bar = ctx.bars.find((candidate) => candidate.focused);
        const dst = bar && resolveLR2SceneDestination(ctx, flash);
        if (dst === undefined) return;
        // The flash marks the slot, not the bar: it stays while the bars move through.
        const sprite = makeLR2StaticImageSprite(flash, offsetBy(dst, bar!.restRect), ctx);
        if (sprite === undefined) return;
        sprite.label = 'bar-flash';
        layer.addChild(sprite);
      },
    });
  }
  return elements;
}

/** A part drawn on every bar that has one. Its destination is relative to the bar's top left. */
function barPart<Context extends LR2SelectBarsContext>(
  part: LR2DestinationElement & { readonly declarationOrder: number },
  draw: (ctx: Context, layer: Container, bar: LR2SelectBar, dst: LR2DestinationRect) => void,
): LR2SceneElement<Context> {
  return {
    order: part.declarationOrder,
    draw: (ctx, layer) => {
      const dst = resolveLR2SceneDestination(ctx, part);
      if (dst === undefined) return;
      for (const bar of ctx.bars) draw(ctx, layer, bar, offsetBy(dst, bar.rect));
    },
  };
}

function drawBarBody(ctx: LR2SelectBarsContext, layer: Container, layout: LR2BarLayout, bar: LR2SelectBar): void {
  const entry = barEntry(ctx, bar);
  const body = pickLR2BarBody(layout.bodies, entry);
  if (body === undefined) return;
  const element = { source: body.source, destination: bar.rect, keyframes: [], declarationOrder: 0 };
  const sprite = makeLR2StaticImageSprite(element, bar.rect, ctx);
  if (sprite === undefined) return;
  sprite.label = `bar-body[slot=${bar.slot},kind=${body.kind}${bar.focused ? ',center' : ''}]`;
  if (entry !== undefined) sprite.alpha *= barAlphaOf(entry);
  layer.addChild(sprite);
}

function barEntry(ctx: LR2SelectBarsContext, bar: LR2SelectBar): LibraryEntry | undefined {
  return bar.entryIndex === undefined ? undefined : ctx.entries[bar.entryIndex];
}

function barTitleOf(entry: LibraryEntry): string {
  if (entry.kind === 'chart') return entry.chart.title;
  return entry.kind === 'course' ? entry.course.definition.name : entry.folder.label;
}

/** The clear lamp of a bar. LR2 draws NO PLAY on a folder, unless its folder lamps are on (off by default). */
function barLampOf(ctx: LR2SelectBarsContext, entry: LibraryEntry): ReturnType<typeof resolveLR2BarLamp> {
  if (entry.kind === 'folder') return 'noplay';
  const record = entry.kind === 'chart' ? ctx.records.chart(entry.chart) : ctx.records.course(entry.course);
  return resolveLR2BarLamp(record?.lamp);
}

function barAlphaOf(entry: LibraryEntry): number {
  return entry.kind === 'folder' && entry.folder.disabled ? DISABLED_FOLDER_ALPHA : 1;
}

function offsetBy(dst: LR2DestinationRect, bar: LR2DestinationRect): LR2DestinationRect {
  return { ...dst, x: dst.x + bar.x, y: dst.y + bar.y };
}

/**
 * Where a slot of the list stands. LR2 reads a bar's rows on the scene's own timer (0) and checks no op; beatoraja
 * gives the bars the timer and the ops of their rows.
 */
export function evaluateLR2BarSlot(
  ctx: Pick<LR2SceneContext, 'state' | 'timerActive' | 'elapsedSinceTimer'>,
  dialect: LR2SkinDialect,
  placement: LR2DestinationElement,
): LR2DestinationRect | undefined {
  return dialect === 'lr2'
    ? evaluateKeyframes(placement.keyframes, ctx.elapsedSinceTimer(0))
    : resolveLR2SceneDestination(ctx, placement);
}

/**
 * Maps any integer, negative or past the end, into `[0, count)`: the list is a ring. `undefined` when it is empty.
 */
export function wrapIndex(target: number, count: number): number | undefined {
  if (count <= 0) return undefined;
  return ((target % count) + count) % count;
}
