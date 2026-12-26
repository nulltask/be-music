/**
 * The bar list of an LR2 select skin: where each bar of the frame stands ({@link resolveLR2SelectBars}), and the skin's
 * bodies, titles, levels, lamps and flash as scene elements ({@link listLR2SelectBarElements}). What each bar shows comes
 * from `select-bar-facts.ts`.
 */

import type {
  LR2BarGraphPart,
  LR2BarIndexedPart,
  LR2BarLayout,
  LR2BarTitleElement,
  LR2DestinationRect,
  LR2ImageRect,
  LR2SkinDialect,
} from '@be-music/skin-lr2';
import { pickLR2BarBody } from '@be-music/skin-lr2/state';
import type { LibraryEntry } from '@be-music/player-scene-model';
import type { Container } from 'pixi.js';
import { evaluateKeyframes, mixDestinations, type LR2DestinationElement } from '../../skin/lr2/keyframes.ts';
import {
  containerSpriteSink,
  createLR2CellSprite,
  makeLR2StaticImageSprite,
  renderNumberElement,
  resolveLR2CellTexture,
  resolveSourceCell,
} from '../../skin/lr2/render.ts';
import {
  resolveLR2SceneDestination,
  type LR2SceneContext,
  type LR2SceneElement,
} from '../../skin/lr2/scene-elements.ts';
import { makeLR2TextSprite } from '../../skin/lr2/scene-render.ts';
import type { LR2BarFacts } from './select-bar-facts.ts';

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

/** The row pitch of a list whose slots do not tell one, in design pixels. */
const DEFAULT_ROW_PITCH = 30;

/**
 * How far apart the skin places the rows around the focused one, in design pixels: how far a swipe goes per bar. A bar
 * at rest stands on its last row.
 */
export function resolveLR2ListRowPitch({ slots, center }: Pick<LR2BarLayout, 'slots' | 'center'>): number {
  const topOf = (index: number): number | undefined =>
    slots.find((slot) => slot.index === index)?.off?.keyframes.at(-1)?.y;
  for (const [from, to] of [
    [center - 1, center + 1],
    [center + 1, center + 2],
    [center - 2, center - 1],
  ] as const) {
    const [top, bottom] = [topOf(from), topOf(to)];
    const pitch = top !== undefined && bottom !== undefined ? Math.abs(bottom - top) / (to - from) : 0;
    if (pitch > 0) return pitch;
  }
  return DEFAULT_ROW_PITCH;
}

/** A bar of the frame with what it shows; without a chart, folder or course while the list is empty. */
export interface LR2ShownBar extends LR2SelectBar {
  readonly facts?: LR2BarFacts;
}

/** What the bar elements read, besides the scene. */
export interface LR2SelectBarsContext extends LR2SceneContext {
  readonly bars: readonly LR2ShownBar[];
}

/** The order beatoraja draws a bar's labels in: the long notes', the mines', `#RANDOM`'s. */
const LABEL_ORDER: readonly number[] = [0, 3, 4, 2, 1];

type BarElement<Context extends LR2SelectBarsContext> = LR2SceneElement<Context>;

/**
 * The bar list as scene elements: one for each slot's body, then one for each part that draws on the bars.
 *
 * LR2 draws each part at its own place in the skin's declaration order. beatoraja draws the whole list where the skin
 * first places a bar, part by part: the bodies, the folders' distributions, the titles, trophies, lamps, levels and
 * labels. It draws no flash and no mark against the rival.
 */
export function listLR2SelectBarElements<Context extends LR2SelectBarsContext>(
  layout: LR2BarLayout,
  dialect: LR2SkinDialect,
): LR2SceneElement<Context>[] {
  const bodies = listBodies<Context>(layout);
  const titles = (dialect === 'beatoraja' ? layout.titles : [layout.title, layout.newTitle]).flatMap(
    (title, index): BarElement<Context>[] => (title !== undefined ? [barTitle(title, index)] : []),
  );
  const levels = layout.levels.map((level): BarElement<Context> =>
    barPart(level, (ctx, layer, bar, dst) => {
      const shown = bar.facts?.level;
      if (shown?.kind !== level.kind) return;
      renderNumberElement(containerSpriteSink(layer), level, shown.level, dst, ctx);
    }),
  );
  const lamps = [
    ...layout.lamps.map((lamp): BarElement<Context> =>
      barPicture(lamp, `bar-lamp[${lamp.kind}]`, ({ lamps }) => lamps.lamp === lamp.kind),
    ),
    ...layout.myLamps.map((lamp): BarElement<Context> =>
      barPicture(lamp, `bar-my-lamp[${lamp.kind}]`, ({ lamps }) => lamps.myLamp === lamp.kind),
    ),
    ...layout.rivalLamps.map((lamp): BarElement<Context> =>
      barPicture(lamp, `bar-rival-lamp[${lamp.kind}]`, ({ lamps }) => lamps.rivalLamp === lamp.kind),
    ),
  ];
  if (dialect === 'lr2') {
    const marks = layout.rivalIndicators.map((mark): BarElement<Context> =>
      barPicture(mark, `bar-rival[${mark.kind}]`, ({ rival }) => rival === mark.kind),
    );
    return [...bodies, ...titles, ...levels, ...lamps, ...marks, ...listFlash<Context>(layout)];
  }
  const order = Math.min(...layout.slots.flatMap(({ off }) => (off !== undefined ? [off.declarationOrder] : [])));
  return [
    ...bodies,
    ...(layout.graph !== undefined ? [barDistribution<Context>(layout.graph)] : []),
    ...titles,
    ...layout.trophies.map((trophy): BarElement<Context> =>
      barPicture(trophy, `bar-trophy[${trophy.index}]`, (facts) => facts.trophy === trophy.index),
    ),
    ...lamps,
    ...levels,
    ...LABEL_ORDER.flatMap((index) => layout.labels.filter((label) => label.index === index)).map(
      (label): BarElement<Context> =>
        barPicture(label, `bar-label[${label.index}]`, ({ labels }) => labels.includes(label.index)),
    ),
  ].map((element) => ({ ...element, order }));
}

function listBodies<Context extends LR2SelectBarsContext>(layout: LR2BarLayout): BarElement<Context>[] {
  return layout.slots.flatMap((slot): BarElement<Context>[] => {
    const placement = slot.index === layout.center ? slot.on : slot.off;
    if (placement === undefined) return [];
    return [
      {
        order: placement.declarationOrder,
        draw: (ctx, layer) => {
          const bar = ctx.bars.find((candidate) => candidate.slot === slot.index);
          if (bar !== undefined) drawBarBody(ctx, layer, layout, bar);
        },
      },
    ];
  });
}

/** The title of the bars that take their look from `#SRC_BAR_TITLE,index`. */
function barTitle<Context extends LR2SelectBarsContext>(title: LR2BarTitleElement, index: number): BarElement<Context> {
  const text = { ...title, st: 0, edit: 0, panel: 0 };
  return barPart(title, (ctx, layer, bar, dst) => {
    const { facts } = bar;
    if (facts === undefined || facts.titleIndex !== index || facts.title === '') return;
    const node = makeLR2TextSprite(facts.title, text, dst, {
      bitmapFonts: ctx.bitmapFonts,
      systemFonts: ctx.skin.systemFonts,
    });
    node.label = `bar-title[${facts.entry.kind}=${facts.title}]`;
    node.alpha *= barAlphaOf(facts.entry);
    layer.addChild(node);
  });
}

/** A picture drawn on the bars `shows` picks. */
function barPicture<Context extends LR2SelectBarsContext>(
  part: Pick<LR2BarIndexedPart, 'source' | 'destination' | 'keyframes' | 'declarationOrder'>,
  label: string,
  shows: (facts: LR2BarFacts) => boolean,
): BarElement<Context> {
  return barPart(part, (ctx, layer, { facts }, dst) => {
    if (facts === undefined || !shows(facts)) return;
    const sprite = makeLR2StaticImageSprite(part, dst, ctx);
    if (sprite === undefined) return;
    sprite.label = label;
    layer.addChild(sprite);
  });
}

/** beatoraja's `#SRC_BAR_GRAPH`: a folder's charts by lamp or rank, the best from the left. */
function barDistribution<Context extends LR2SelectBarsContext>(graph: LR2BarGraphPart): BarElement<Context> {
  const { source } = graph;
  return barPart(graph, (ctx, layer, { facts }, dst) => {
    const texture = ctx.textures.get(source.imagePath);
    if (texture === undefined || facts?.distribution === undefined) return;
    const elapsed = ctx.elapsedSinceTimer(source.timer);
    for (const { cell, rect } of layoutLR2BarDistribution(source, facts.distribution, dst, elapsed)) {
      const cropped = resolveLR2CellTexture(source.imagePath, texture, resolveSourceCell(source, cell, texture));
      const sprite = createLR2CellSprite(cropped, rect, dst, `bar-graph[${graph.distribution},cell=${cell}]`);
      if (sprite !== undefined) layer.addChild(sprite);
    }
  });
}

/**
 * The bands of a folder's distribution on `dst` (`SkinDistributionGraph.draw`): the best lamp or rank from the left,
 * each as wide as its share of the charts, with the cell of `source` it shows. The cells are dealt out over the bands,
 * so a second set of them is a second frame, and fewer cells than bands draw nothing.
 */
export function layoutLR2BarDistribution(
  source: Pick<LR2ImageRect, 'divx' | 'divy' | 'cycle'>,
  counts: readonly number[],
  dst: LR2DestinationRect,
  elapsedMs: number,
): { readonly cell: number; readonly rect: LR2DestinationRect }[] {
  const bands = counts.length;
  const total = counts.reduce((sum, count) => sum + count, 0);
  const frames = Math.floor((source.divx * source.divy) / bands);
  if (total === 0 || frames < 1) return [];
  const elapsed = Math.trunc(elapsedMs);
  const frame = source.cycle > 0 && elapsed > 0 ? Math.trunc(((elapsed % source.cycle) * frames) / source.cycle) : 0;
  const out: { cell: number; rect: LR2DestinationRect }[] = [];
  let before = 0;
  for (let band = bands - 1; band >= 0; band -= 1) {
    const count = counts[band]!;
    if (count === 0) continue;
    const rect = { ...dst, x: dst.x + (before * dst.w) / total, w: (count * dst.w) / total };
    out.push({ cell: frame * bands + band, rect });
    before += count;
  }
  return out;
}

/** LR2's flash on the focused slot. */
function listFlash<Context extends LR2SelectBarsContext>({ flash }: LR2BarLayout): BarElement<Context>[] {
  if (flash === undefined) return [];
  return [
    {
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
    },
  ];
}

/** A part drawn on every bar that has one. Its destination is relative to the bar's top left. */
function barPart<Context extends LR2SelectBarsContext>(
  part: LR2DestinationElement & { readonly declarationOrder: number },
  draw: (ctx: Context, layer: Container, bar: LR2ShownBar, dst: LR2DestinationRect) => void,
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

function drawBarBody(ctx: LR2SelectBarsContext, layer: Container, layout: LR2BarLayout, bar: LR2ShownBar): void {
  const { facts } = bar;
  const body = facts !== undefined ? facts.body : pickLR2BarBody(layout.bodies, undefined);
  if (body === undefined) return;
  const element = { source: body.source, destination: bar.rect, keyframes: [], declarationOrder: 0 };
  const sprite = makeLR2StaticImageSprite(element, bar.rect, ctx);
  if (sprite === undefined) return;
  sprite.label = `bar-body[slot=${bar.slot},kind=${body.kind}${bar.focused ? ',center' : ''}]`;
  if (facts !== undefined) sprite.alpha *= barAlphaOf(facts.entry);
  layer.addChild(sprite);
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
