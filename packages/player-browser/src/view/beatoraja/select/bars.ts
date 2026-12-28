/**
 * Paints the bars of a beatoraja skin's `songlist` for the select view (`BarRenderer.prepare` and `render`): each
 * slot's bar image, and on it the title, level, lamp, trophy, labels and folder graph the skin places relative to the
 * bar's bottom-left corner. As in beatoraja, each of these is a pass over all the bars, so a bar's lamp draws over the
 * bar beside it.
 *
 * What each bar shows comes from `@be-music/skin-beatoraja/scene` (`select-bars.ts`) and `bar-facts.ts`; which entry is
 * in which slot from `list-position.ts`.
 */

import {
  imageFrameAt,
  imageFrameRect,
  normalizeBeatorajaGraphs,
  normalizeBeatorajaImages,
  normalizeBeatorajaTexts,
  normalizeBeatorajaValues,
  type BeatorajaDestinationGroup,
  type BeatorajaGraphElement,
  type BeatorajaImageElement,
  type BeatorajaImageId,
  type BeatorajaSongListLayout,
  type BeatorajaSongListPlaces,
  type BeatorajaTextElement,
  type BeatorajaValueElement,
} from '@be-music/skin-beatoraja';
import {
  BEATORAJA_BAR_VALUE,
  BEATORAJA_CLEAR_INDICES,
  beatorajaBarLevel,
  beatorajaBarLevelIndex,
  beatorajaBarTrophyIndex,
  beatorajaFolderLampIndex,
  resolveBeatorajaBarLabels,
  resolveBeatorajaBarTextIndex,
  resolveBeatorajaBarValue,
  resolveBeatorajaFolderDistribution,
} from '@be-music/skin-beatoraja/scene';
import type { ClearLamp } from '@be-music/player-engine/ruleset';
import {
  resolveLibraryChartDifficultyValue,
  type LibraryChart,
  type LibraryEntry,
  type LibraryFolder,
} from '@be-music/player-scene-model';
import { Container, Sprite, Texture } from 'pixi.js';
import type { BeatorajaFontCache } from '../../../skin/beatoraja/fonts.ts';
import {
  createCroppedBeatorajaTexture,
  destinationToSpriteProps,
  resolveBeatorajaStretch,
  type BeatorajaRenderContext,
  type BeatorajaSpriteProps,
} from '../../../skin/beatoraja/render.ts';
import type { BeatorajaSceneKit } from '../../../skin/beatoraja/scene-kit.ts';
import {
  applyTextureFilterMode,
  placeBeatorajaSprite,
  sourceAnimationElapsed,
  withNaturalSourceSize,
} from '../skin-view/common.ts';
import { BeatorajaGraphRenderer, type DistributionGraphEntry } from '../skin-view/graphs.ts';
import { BeatorajaNumberRenderer, type ValueEntry } from '../skin-view/numbers.ts';
import type { BeatorajaPlaySkinViewOptions } from '../skin-view/options.ts';
import { BeatorajaTextRenderer, type TextEntry } from '../skin-view/text.ts';
import { beatorajaBarFeatures, beatorajaBarTitle, isNewBar } from './bar-facts.ts';
import type { BeatorajaBarPointer } from './bar-pointer.ts';
import type { FolderStatus } from './folder-status.ts';
import { wrapListIndex, type BeatorajaListPosition } from './list-position.ts';

/** What the bars read of the select view. */
export interface BeatorajaSongListBarsContext {
  /** The skin's canvas height, which its upward `y` counts from. */
  readonly height: number;
  readonly kit: Pick<BeatorajaSceneKit, 'skin' | 'textures'>;
  readonly fonts: Pick<BeatorajaFontCache, 'family' | 'kind'> | undefined;
  readonly entries: readonly LibraryEntry[];
  /** The player's LN mode: 0 LN, 1 CN, 2 HCN. */
  readonly lnMode: 0 | 1 | 2;
  recordOf(
    entry: Extract<LibraryEntry, { readonly kind: 'chart' | 'course' }>,
  ): { readonly lamp: ClearLamp; readonly trophy?: string } | undefined;
  /** The rival's lamp on a chart, when a rival has a score on it. */
  rivalLampOf(chart: LibraryChart): ClearLamp | undefined;
  /** The counts of a folder on the list, once they are made. */
  listedFolderStatusOf(folder: LibraryFolder): FolderStatus | undefined;
  /** The wall clock, in ms since the epoch: what the library took in within a day has a look of its own. */
  readonly wallClockMs: number;
  onBarPointerTap(slot: number, pointer: BeatorajaBarPointer): void;
}

/** The opacity of a folder that cannot be opened, which beatoraja does not have. */
const DISABLED_OPACITY = 0.45;

/** The passes over the bars, in the order `BarRenderer.render` makes them; the click areas lie over them all. */
const PASSES = ['bars', 'graphs', 'titles', 'trophies', 'lamps', 'levels', 'labels', 'hits'] as const;

/** An element of the skin placed by a destination of the song list, sampled once a frame. */
interface Placed<Element> {
  readonly group: BeatorajaDestinationGroup;
  readonly element: Element;
  /** Where it is this frame; relative to a bar at the canvas's bottom-left corner for all but the bars themselves. */
  props: BeatorajaSpriteProps;
  readonly scratch: BeatorajaSpriteProps;
}

interface LoadedImage {
  readonly image: BeatorajaImageElement;
  readonly texture: Texture;
}

/** A slot's nodes. Only what its entry shows is visible. */
interface Bar {
  /** By the bar's value; a hole draws no image, though the rest of the bar still shows. */
  readonly images: readonly (LoadedImage | undefined)[];
  readonly on: Placed<undefined>;
  readonly off: Placed<undefined>;
  readonly sprite: Sprite;
  readonly lamp: Sprite;
  readonly rivalLamp: Sprite;
  readonly trophy: Sprite;
  /** The long notes', the mines' and `#RANDOM`'s. */
  readonly labels: readonly Sprite[];
  /** By the `text[]` and `value[]` drawn, made the first time the slot shows one. */
  readonly texts: Map<BeatorajaTextElement, TextEntry>;
  readonly levels: Map<BeatorajaValueElement, ValueEntry>;
  readonly graph: DistributionGraphEntry | undefined;
  readonly hit: Sprite | undefined;
}

/** The bars of a skin's song list. See the module comment. */
export class BeatorajaSongListBars {
  private readonly layout: BeatorajaSongListLayout;
  private readonly ctx: BeatorajaSongListBarsContext;
  private readonly root: Container = new Container();
  private readonly passes: Readonly<Record<(typeof PASSES)[number], Container>>;
  private readonly texts: readonly (Placed<BeatorajaTextElement> | undefined)[];
  private readonly levels: readonly (Placed<BeatorajaValueElement> | undefined)[];
  private readonly lamps: readonly (Placed<LoadedImage> | undefined)[];
  private readonly playerLamps: readonly (Placed<LoadedImage> | undefined)[];
  private readonly rivalLamps: readonly (Placed<LoadedImage> | undefined)[];
  private readonly trophies: readonly (Placed<LoadedImage> | undefined)[];
  private readonly labels: readonly (Placed<LoadedImage> | undefined)[];
  private readonly graph: Placed<BeatorajaGraphElement> | undefined;
  private readonly bars: readonly (Bar | undefined)[];
  /** Every destination to sample, the texts' apart: those show without a width too. */
  private readonly placed: Placed<unknown>[] = [];
  private readonly textRenderer: BeatorajaTextRenderer;
  private readonly numberRenderer: BeatorajaNumberRenderer;
  private readonly graphRenderer: BeatorajaGraphRenderer;
  /** What the bar being painted shows, for the renderers. */
  private painted: {
    title: string;
    level: number;
    folder?: { readonly entry: LibraryEntry; readonly status: FolderStatus };
  } = { title: '', level: 0 };

  /** Builds the slots of `layout` into `parent`. */
  public constructor(layout: BeatorajaSongListLayout, ctx: BeatorajaSongListBarsContext, parent: Container) {
    this.layout = layout;
    this.ctx = ctx;
    this.passes = Object.fromEntries(
      PASSES.map((pass) => [
        pass,
        this.root.addChild(new Container({ eventMode: pass === 'hits' ? 'passive' : 'none' })),
      ]),
    ) as Record<(typeof PASSES)[number], Container>;
    this.root.eventMode = 'passive';
    parent.addChild(this.root);

    const { skin, textures } = ctx.kit;
    const options: BeatorajaPlaySkinViewOptions = {
      skin,
      textures,
      resolveFontFamily: (id) => ctx.fonts?.family(id),
      resolveFontKind: (id) => ctx.fonts?.kind(id),
      resolveTextContent: () => this.painted.title,
      resolveNumberValue: () => this.painted.level,
      resolveFolderDistribution: (kind) => {
        const { folder } = this.painted;
        return folder === undefined
          ? undefined
          : resolveBeatorajaFolderDistribution(kind, {
              focused: folder.entry,
              folderLamps: folder.status.lamps,
              folderRanks: folder.status.ranks,
            });
      },
    };
    this.textRenderer = new BeatorajaTextRenderer(this.passes.titles, options, () => '');
    this.numberRenderer = new BeatorajaNumberRenderer(this.passes.levels, options, {
      resolveFloat: () => undefined,
      resolveFloatProperty: () => undefined,
      resolveIntegerProperty: () => undefined,
    });
    this.graphRenderer = new BeatorajaGraphRenderer(this.passes.graphs, options, () => undefined);

    const images = new Map<string, LoadedImage>();
    for (const image of normalizeBeatorajaImages(skin.image)) {
      const texture = textures.get(image.src);
      const id = String(image.id);
      if (images.has(id) || texture === undefined || texture === Texture.EMPTY) continue;
      images.set(id, { image: withNaturalSourceSize(image, texture), texture });
    }
    // The title and the level are the bar's, whatever the element says of its content.
    const texts = byId(
      normalizeBeatorajaTexts(skin.text),
      ({ constantText: _text, valueProperty: _value, ...text }) => ({
        ...text,
        ref: 1,
      }),
    );
    const values = byId(normalizeBeatorajaValues(skin.value), ({ valueProperty: _value, ...value }) => ({
      ...value,
      ref: 1,
    }));
    const graphs = byId(
      normalizeBeatorajaGraphs(skin.graph).filter(({ distribution }) => distribution !== undefined),
      (graph) => graph,
    );
    this.texts = this.place(layout.text, texts);
    this.levels = this.place(layout.level, values);
    this.lamps = this.place(layout.lamp, images);
    this.playerLamps = this.place(layout.playerLamp, images);
    this.rivalLamps = this.place(layout.rivalLamp, images);
    this.trophies = this.place(layout.trophy, images);
    this.labels = this.place(layout.label, images);
    this.graph = this.place([layout.graph], graphs)[0];
    this.bars = layout.slots.map((slot, index) => {
      if (slot === undefined) return undefined;
      const loaded = barImages(slot.images, images);
      // A slot without any image has no bar, and nothing is drawn on it.
      if (loaded === undefined) return undefined;
      const on = this.sampled(slot.on, undefined);
      const off = slot.off === slot.on ? on : this.sampled(slot.off, undefined);
      for (const image of loaded) {
        for (const { group } of [on, off]) applyTextureFilterMode(image?.texture, group.filter);
      }
      const graph =
        this.graph === undefined
          ? undefined
          : this.graphRenderer.buildGraphEntry(this.graph.group, this.graph.element, textures);
      return {
        images: loaded,
        on,
        off,
        sprite: hiddenSprite(this.passes.bars),
        lamp: hiddenSprite(this.passes.lamps),
        rivalLamp: hiddenSprite(this.passes.lamps),
        trophy: hiddenSprite(this.passes.trophies),
        labels: [0, 1, 2].map(() => hiddenSprite(this.passes.labels)),
        texts: new Map(),
        levels: new Map(),
        graph: graph?.kind === 'distribution-graph' ? graph : undefined,
        hit: layout.clickable.includes(index) ? this.buildHit(index) : undefined,
      };
    });
  }

  public destroy(): void {
    this.root.destroy({ children: true });
  }

  /** Paints the bars around `position`. */
  public draw(context: BeatorajaRenderContext, position: BeatorajaListPosition): void {
    for (const placed of this.placed) {
      placed.props = destinationToSpriteProps(placed.group, context, this.ctx.height, placed.scratch);
    }
    for (const placed of this.texts) {
      if (placed === undefined) continue;
      placed.props = destinationToSpriteProps(placed.group, context, this.ctx.height, placed.scratch, true);
    }
    const { entries } = this.ctx;
    const { center } = this.layout;
    for (let slot = 0; slot < this.bars.length; slot += 1) {
      const bar = this.bars[slot];
      if (bar === undefined) continue;
      hide(bar);
      if (entries.length === 0) continue;
      const own = slot === center ? bar.on : bar.off;
      if (!own.props.visible) continue;
      const entry = entries[wrapListIndex(position.base + slot - center, entries.length)]!;
      const at = onWholePixels(this.glide(own.props, slot, position), this.ctx.height);
      this.paint(bar, entry, own, at, context);
    }
  }

  /** Where a bar at `props` is on its way from the slot beside it, which it only leaves when that one has a bar. */
  private glide(props: BeatorajaSpriteProps, slot: number, position: BeatorajaListPosition): BeatorajaSpriteProps {
    if (position.direction === 0) return props;
    const neighbour = this.bars[slot + position.direction];
    const from = (slot + position.direction === this.layout.center ? neighbour?.on : neighbour?.off)?.props;
    if (!from?.visible) return props;
    // The bottom edges: the slots' heights can differ.
    const rise = props.y + props.height - (from.y + from.height);
    return { ...props, x: props.x + (from.x - props.x) * position.shift, y: props.y - rise * position.shift };
  }

  private paint(
    bar: Bar,
    entry: LibraryEntry,
    { group, props }: Placed<undefined>,
    at: BeatorajaSpriteProps,
    context: BeatorajaRenderContext,
  ): void {
    const value = resolveBeatorajaBarValue(entry);
    const opacity = entry.kind === 'folder' && entry.folder.disabled === true ? DISABLED_OPACITY : 1;
    const status =
      entry.kind === 'folder' && (this.graph !== undefined || this.lamps.length + this.playerLamps.length > 0)
        ? this.ctx.listedFolderStatusOf(entry.folder)
        : undefined;
    this.painted = {
      title: beatorajaBarTitle(entry),
      level: entry.kind === 'chart' ? beatorajaBarLevel(entry.chart.playLevel) : 0,
      ...(status !== undefined ? { folder: { entry, status } } : {}),
    };
    /** The place of a part on this bar, whose bottom-left corner it counts from. */
    const onBar = (part: BeatorajaSpriteProps): BeatorajaSpriteProps => ({
      ...part,
      x: part.x + at.x,
      y: part.y - (this.ctx.height - at.y - at.height),
      alpha: part.alpha * opacity,
    });
    const drawImage = (sprite: Sprite, placed: Placed<LoadedImage> | undefined): void => {
      if (placed?.props.visible) paintImage(sprite, placed.element, placed.group, onBar(placed.props), context);
    };

    const image = value < bar.images.length ? bar.images[value] : bar.images[0];
    if (image !== undefined) paintImage(bar.sprite, image, group, { ...at, alpha: at.alpha * opacity }, context);
    if (bar.graph !== undefined && this.graph !== undefined && entry.kind === 'folder') {
      this.graphRenderer.updateDistributionGraphEntry(bar.graph, onBar(this.graph.props), context);
    }
    const lua = context.lua ?? {};
    const text = this.texts[resolveBeatorajaBarTextIndex(value, this.texts, isNewBar(entry, this.ctx.wallClockMs))];
    if (text !== undefined) {
      const title = entryOf(bar.texts, text.element, () => this.textRenderer.buildTextEntry(text.group, text.element));
      if (title !== undefined) this.textRenderer.updateTextEntry(title, onBar(text.props), lua);
    }
    const record = entry.kind === 'folder' || isDrawnCourse(entry) ? undefined : this.ctx.recordOf(entry);
    const trophy = entry.kind === 'course' ? beatorajaBarTrophyIndex(record?.trophy) : undefined;
    if (trophy !== undefined) drawImage(bar.trophy, this.trophies[trophy]);
    const lamp =
      entry.kind === 'folder'
        ? beatorajaFolderLampIndex(status?.lamps?.lamps)
        : record !== undefined
          ? BEATORAJA_CLEAR_INDICES[record.lamp]
          : 0;
    // Beside a rival the player's lamp has a place of its own. beatoraja's rival is one for the whole list; here it is
    // the one with a score on the chart, so the other bars show the lamp alone.
    const rivalLamp = entry.kind === 'chart' ? this.ctx.rivalLampOf(entry.chart) : undefined;
    const [own, other] = rivalLamp === undefined ? [this.lamps, this.playerLamps] : [this.playerLamps, this.lamps];
    drawImage(bar.lamp, own[lamp] ?? other[lamp]);
    if (rivalLamp !== undefined) drawImage(bar.rivalLamp, this.rivalLamps[BEATORAJA_CLEAR_INDICES[rivalLamp]]);
    const level =
      entry.kind === 'chart' && value === BEATORAJA_BAR_VALUE.SONG
        ? this.levels[beatorajaBarLevelIndex(resolveLibraryChartDifficultyValue(entry.chart))]
        : undefined;
    if (level !== undefined) {
      const number = entryOf(bar.levels, level.element, () =>
        this.numberRenderer.buildValueEntry(level.group, level.element, this.ctx.kit.textures),
      );
      if (number !== undefined) {
        const { resolveOffset, nowMs } = context;
        this.numberRenderer.updateValueEntry(number, onBar(level.props), lua, resolveOffset, nowMs);
      }
    }
    if (this.labels.length > 0) {
      const labels = resolveBeatorajaBarLabels(beatorajaBarFeatures(entry, this.ctx.lnMode), this.labels);
      labels.forEach((label, index) => drawImage(bar.labels[index]!, this.labels[label]));
    }
    if (bar.hit !== undefined) {
      const { hit } = bar;
      hit.visible = true;
      // The slot's own place, which the bar may still be gliding to.
      hit.position.set(props.x, props.y);
      hit.setSize(props.width, props.height);
    }
  }

  /** The destinations with the elements they name; a hole where the skin has none of that id. */
  private place<Element>(
    places: BeatorajaSongListPlaces,
    elements: ReadonlyMap<string, Element>,
  ): (Placed<Element> | undefined)[] {
    return places.map((group) => {
      const element = group === undefined ? undefined : elements.get(String(group.id));
      if (group === undefined || element === undefined) return undefined;
      if (isLoadedImage(element)) applyTextureFilterMode(element.texture, group.filter);
      return this.sampled(group, element);
    });
  }

  private sampled<Element>(group: BeatorajaDestinationGroup, element: Element): Placed<Element> {
    const placed = { group, element, props: { ...HIDDEN }, scratch: { ...HIDDEN } };
    this.placed.push(placed);
    return placed;
  }

  private buildHit(slot: number): Sprite {
    const hit = this.passes.hits.addChild(new Sprite({ texture: Texture.WHITE, alpha: 0, visible: false }));
    hit.eventMode = 'static';
    hit.cursor = 'pointer';
    hit.on('pointertap', (event) => this.ctx.onBarPointerTap(slot, event));
    return hit;
  }
}

/**
 * A bar with its bottom-left corner cut to whole pixels of the skin's canvas, y up (`BarRenderer.prepare`): `(int)` of a
 * 32-bit float, which also takes off the error of the way here.
 */
function onWholePixels(props: BeatorajaSpriteProps, canvasHeight: number): BeatorajaSpriteProps {
  const bottom = Math.trunc(Math.fround(canvasHeight - props.y - props.height));
  return { ...props, x: Math.trunc(Math.fround(props.x)), y: canvasHeight - bottom - props.height };
}

const HIDDEN: BeatorajaSpriteProps = {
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

/** The elements by the text of their id, each as `make` has it; the first of an id counts. */
function byId<Element extends { readonly id: BeatorajaImageId }, Made>(
  elements: readonly Element[],
  make: (element: Element) => Made,
): ReadonlyMap<string, Made> {
  const out = new Map<string, Made>();
  for (const element of elements) {
    const id = String(element.id);
    if (!out.has(id)) out.set(id, make(element));
  }
  return out;
}

/**
 * The images of a bar's image set, which step together: on the first one's cycle and the first timer any of them names.
 * `undefined` when the skin has none of them.
 */
function barImages(
  ids: readonly BeatorajaImageId[],
  images: ReadonlyMap<string, LoadedImage>,
): readonly (LoadedImage | undefined)[] | undefined {
  const found = ids.map((id) => images.get(String(id)));
  const first = found.find((loaded) => loaded !== undefined)?.image;
  if (first === undefined) return undefined;
  const timed = found.find((loaded) => loaded?.image.timer !== 0 || loaded.image.timerFunction !== undefined)?.image;
  const { cycle } = first;
  const { timer, timerFunction } = timed ?? first;
  return found.map(
    (loaded) =>
      loaded && {
        ...loaded,
        image: { ...loaded.image, cycle, timer, ...(timerFunction !== undefined ? { timerFunction } : {}) },
      },
  );
}

function isLoadedImage(element: unknown): element is LoadedImage {
  return typeof element === 'object' && element !== null && 'texture' in element;
}

/** A course drawn from a list of charts keeps no record. */
function isDrawnCourse(entry: LibraryEntry): boolean {
  return entry.kind === 'course' && entry.course.random !== undefined;
}

function hiddenSprite(parent: Container): Sprite {
  return parent.addChild(new Sprite({ visible: false }));
}

function hide(bar: Bar): void {
  for (const sprite of [
    bar.sprite,
    bar.lamp,
    bar.rivalLamp,
    bar.trophy,
    ...bar.labels,
    ...(bar.graph?.sprites ?? []),
  ]) {
    sprite.visible = false;
  }
  for (const { text, shadow } of bar.texts.values()) {
    text.visible = false;
    if (shadow !== undefined) shadow.visible = false;
  }
  for (const { digitSprites } of bar.levels.values()) for (const sprite of digitSprites) sprite.visible = false;
  if (bar.hit !== undefined) bar.hit.visible = false;
}

function entryOf<Key, Entry>(entries: Map<Key, Entry>, key: Key, build: () => Entry | undefined): Entry | undefined {
  const kept = entries.get(key);
  if (kept !== undefined) return kept;
  const built = build();
  if (built !== undefined) entries.set(key, built);
  return built;
}

/** What {@link paintImage} works in: a list draws some hundred images every frame. */
const CELL = { x: 0, y: 0, w: 0, h: 0 };
const STRETCHED = { rect: { x: 0, y: 0, width: 0, height: 0 }, source: { x: 0, y: 0, w: 0, h: 0 } };

function paintImage(
  sprite: Sprite,
  { image, texture }: LoadedImage,
  group: BeatorajaDestinationGroup,
  props: BeatorajaSpriteProps,
  context: BeatorajaRenderContext,
): void {
  const cell = imageFrameRect(image, imageFrameAt(image, sourceAnimationElapsed(image, context)), CELL);
  const { rect, source } = resolveBeatorajaStretch(props, cell, group.stretch, STRETCHED);
  const cropped = createCroppedBeatorajaTexture(texture, source);
  if (cropped === undefined) return;
  sprite.visible = true;
  if (sprite.texture !== cropped) sprite.texture = cropped;
  placeBeatorajaSprite(sprite, rect, group.center, props);
  sprite.alpha = props.alpha;
}
