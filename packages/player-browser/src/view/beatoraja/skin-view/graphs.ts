import { clamp } from '@be-music/shared-utils/core';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import {
  beatorajaNumberRate,
  imageFrameAt,
  imageFrameRect,
  resolveBeatorajaGaugeGraphColors,
  type BeatorajaDestinationGroup,
  type BeatorajaDistributionKind,
  type BeatorajaFloatPropertyRef,
  type BeatorajaGaugeGraphElement,
  type BeatorajaGraphElement,
  type BeatorajaLuaRuntimeContext,
  type BeatorajaSliderElement,
} from '@be-music/skin-beatoraja';
import type { BeatorajaGaugeGraph } from '@be-music/skin-beatoraja/scene';
import {
  createCroppedBeatorajaTexture,
  type BeatorajaRenderContext,
  type BeatorajaSpriteProps,
  type destinationToSpriteProps,
} from '../../../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../../../skin/beatoraja/textures.ts';
import {
  applyTextureFilterMode,
  placeBeatorajaSprite,
  sourceAnimationElapsed,
  updateDynamicCropTexture,
  withNaturalSourceSize,
} from './common.ts';
import { paintGraphRects, placeGraph } from './graph-canvas.ts';
import {
  clipGraphRects,
  GAUGE_LINE_WIDTH,
  visibleLineWidth,
  graphOpening,
  layoutGaugeGraphBackdrop,
  layoutGaugeGraphLine,
  layoutGraphBar,
} from './graph-layout.ts';
import type { BeatorajaPlaySkinViewOptions } from './options.ts';
import { BEATORAJA_SETTABLE_RATES, BeatorajaSliderTrack, type BeatorajaSliderWrite } from './slider-drag.ts';

/** The bands of a folder's distribution: beatoraja's clear lamps, and its 27ths of the maximum score with the maximum. */
const LAMP_BANDS = 11;
const RANK_BANDS = 28;
/** How long a gauge graph takes to open (`SkinGaugeGraphObject.delay`), where the skin sets nothing. */
const GAUGE_GRAPH_DELAY_MS = 1500;

/** What a skin in LR2's CSV format sets on a gauge graph; a JSON skin has no say in it. */
export interface GaugeGraphLook {
  readonly lineWidth: number;
  readonly delayMs: number;
}

export interface GraphEntry {
  kind: 'graph';
  group: BeatorajaDestinationGroup;
  element: BeatorajaGraphElement;
  /** Base texture (whole source). The sprite's texture is a cropped sub-rect of this. */
  baseTexture: ReturnType<BeatorajaTextureCache['get']>;
  /**
   * Sprite painting the graph's source crop. Width / height are scaled per-frame by the resolver's
   * 0..1 ratio along `element.angle`. The full crop is `(element.x, element.y, element.w,
   * element.h)`; the live render samples a sub-rect that grows from one edge based on the angle.
   */
  sprite: Sprite;
  /** Reused for runtime-dependent crop rects so graph ratios do not allocate one cached Texture per frame. */
  dynamicCropTexture: Texture | undefined;
}

/**
 * A `graph[]` that shows how the focused folder's charts spread over the clear lamps or the ranks: a sprite per band,
 * side by side across the destination, the best on the left.
 */
export interface DistributionGraphEntry {
  kind: 'distribution-graph';
  group: BeatorajaDestinationGroup;
  element: BeatorajaGraphElement;
  baseTexture: ReturnType<BeatorajaTextureCache['get']>;
  /** By band, the worst first. */
  sprites: Sprite[];
}

export interface GaugeGraphEntry {
  kind: 'gaugegraph';
  group: BeatorajaDestinationGroup;
  element: BeatorajaGaugeGraphElement;
  look: GaugeGraphLook;
  root: Container;
  backdrop: Graphics;
  /** The gauge's line, painted again while the graph opens. */
  line: Graphics;
  painted: { graph: BeatorajaGaugeGraph; width: number; height: number; limit: number; lineWidth: number } | undefined;
}

export interface SliderEntry {
  kind: 'slider';
  group: BeatorajaDestinationGroup;
  element: BeatorajaSliderElement;
  /** Base texture (whole source). Slider sprite uses a fixed-rect crop of this. */
  baseTexture: ReturnType<BeatorajaTextureCache['get']>;
  /**
   * Sprite painting the source crop. Position is `dst.x/y + value * range` along the slider's
   * angle axis — the dst rect anchors the home position (value = 0) and the range translates
   * the sprite by up to `range` skin-pixels.
   */
  sprite: Sprite;
  /** Where the pointer drags it, on a slider that sets what Be-Music has. */
  track: BeatorajaSliderTrack | undefined;
}

/** Resolves a `graph[]` / `slider[]` float property (a ref id or a Lua function). */
type ResolveFloatProperty = (
  property: BeatorajaFloatPropertyRef,
  luaContext: BeatorajaLuaRuntimeContext,
) => number | undefined;

/**
 * Builds and updates the `graph[]` (bar fill and distribution), `slider[]` and `gaugegraph[]` entries of a
 * {@link BeatorajaPlaySkinView}.
 */
export class BeatorajaGraphRenderer {
  private readonly container: Container;
  private readonly resolveGraphValue: (type: number) => number | undefined;
  private readonly resolveNumberValue: (id: number) => number | undefined;
  private readonly resolveFolderDistribution: (kind: BeatorajaDistributionKind) => readonly number[] | undefined;
  private readonly resolveSliderValue: (type: number) => number | undefined;
  private readonly resolveGaugeGraph: () => BeatorajaGaugeGraph | undefined;
  private readonly resolveFloatProperty: ResolveFloatProperty;
  private readonly writeSlider: BeatorajaSliderWrite | undefined;

  /** Without `writeSlider` the sliders only show their values. */
  constructor(
    container: Container,
    options: Partial<BeatorajaPlaySkinViewOptions>,
    resolveFloatProperty: ResolveFloatProperty,
    writeSlider?: BeatorajaSliderWrite,
  ) {
    this.container = container;
    this.writeSlider = writeSlider;
    this.resolveGraphValue = options.resolveGraphValue ?? (() => undefined);
    this.resolveNumberValue = options.resolveNumberValue ?? (() => undefined);
    this.resolveFolderDistribution = options.resolveFolderDistribution ?? (() => undefined);
    this.resolveSliderValue = options.resolveSliderValue ?? (() => undefined);
    this.resolveGaugeGraph = options.resolveGaugeGraph ?? (() => undefined);
    this.resolveFloatProperty = resolveFloatProperty;
  }

  /** Builds a graph entry: a folder's distribution for a negative `type`, a bar that fills for any other. */
  buildGraphEntry(
    group: BeatorajaDestinationGroup,
    declared: BeatorajaGraphElement,
    textures: BeatorajaTextureCache,
  ): GraphEntry | DistributionGraphEntry | undefined {
    const baseTexture = textures.get(declared.src);
    const element = withNaturalSourceSize(declared, baseTexture);
    if (element.distribution !== undefined) return this.buildDistributionGraphEntry(group, element, baseTexture);
    const baseIsBindable = baseTexture !== undefined && baseTexture !== Texture.EMPTY;
    // Pre-build the cell-0 cropped sub-texture for the same WebGPU-bind-group warm-up reasoning
    // used by `image` entries. The first render pass needs a fully-resolved texture; the per-frame
    // sampling re-crops along the angle axis.
    let initialTexture: Texture | undefined;
    if (baseIsBindable) {
      const cropped = createCroppedBeatorajaTexture(baseTexture, imageFrameRect(element, 0));
      if (cropped !== undefined) initialTexture = cropped;
    }
    const sprite = new Sprite({ texture: initialTexture, alpha: 0 });
    this.container.addChild(sprite);
    applyTextureFilterMode(baseTexture, group.filter);
    return { kind: 'graph', group, element, baseTexture, sprite, dynamicCropTexture: undefined };
  }

  private buildDistributionGraphEntry(
    group: BeatorajaDestinationGroup,
    element: BeatorajaGraphElement,
    baseTexture: GraphEntry['baseTexture'],
  ): DistributionGraphEntry | undefined {
    if (baseTexture === undefined || baseTexture === Texture.EMPTY) return undefined;
    const bands = element.distribution === 'lamp' ? LAMP_BANDS : RANK_BANDS;
    // The cells are dealt out over the bands, so fewer cells than bands draw nothing.
    if (element.divx * element.divy < bands) return undefined;
    const sprites = Array.from({ length: bands }, (_, band) => {
      const texture = createCroppedBeatorajaTexture(baseTexture, imageFrameRect(element, band));
      return this.container.addChild(new Sprite({ texture, alpha: 0 }));
    });
    applyTextureFilterMode(baseTexture, group.filter);
    return { kind: 'distribution-graph', group, element, baseTexture, sprites };
  }

  /**
   * Build a slider entry — a `Sprite` that translates within its destination box per frame. The base texture is
   * captured once at build time; its cells step on the element's own timer and cycle.
   */
  buildSliderEntry(
    group: BeatorajaDestinationGroup,
    declared: BeatorajaSliderElement,
    textures: BeatorajaTextureCache,
  ): SliderEntry | undefined {
    const baseTexture = textures.get(declared.src);
    const element = withNaturalSourceSize(declared, baseTexture);
    const baseIsBindable = baseTexture !== undefined && baseTexture !== Texture.EMPTY;
    let initialTexture: Texture | undefined;
    if (baseIsBindable) {
      const cropped = createCroppedBeatorajaTexture(baseTexture, imageFrameRect(element, 0));
      if (cropped !== undefined) initialTexture = cropped;
    }
    const sprite = new Sprite({ texture: initialTexture, alpha: 0 });
    this.container.addChild(sprite);
    applyTextureFilterMode(baseTexture, group.filter);
    return { kind: 'slider', group, element, baseTexture, sprite, track: this.buildSliderTrack(element) };
  }

  private buildSliderTrack(element: BeatorajaSliderElement): BeatorajaSliderTrack | undefined {
    const { writer } = element;
    const write = this.writeSlider;
    if (write === undefined || writer === undefined) return undefined;
    if (typeof writer === 'number' && !BEATORAJA_SETTABLE_RATES.has(writer)) return undefined;
    return this.container.addChild(new BeatorajaSliderTrack(element, (value) => write(writer, value)));
  }

  buildGaugeGraphEntry(
    group: BeatorajaDestinationGroup,
    element: BeatorajaGaugeGraphElement,
    look: GaugeGraphLook = { lineWidth: GAUGE_LINE_WIDTH, delayMs: GAUGE_GRAPH_DELAY_MS },
  ): GaugeGraphEntry {
    const root = this.container.addChild(new Container());
    root.alpha = 0;
    const backdrop = root.addChild(new Graphics());
    const line = root.addChild(new Graphics());
    return { kind: 'gaugegraph', group, element, look, root, backdrop, line, painted: undefined };
  }

  /**
   * Fills a bar as far as its rate says ({@link layoutGraphBar}). Hidden while the destination is, at a rate of 0, and
   * for a `type` the screen has no value for.
   */
  updateGraphEntry(
    entry: GraphEntry,
    props: ReturnType<typeof destinationToSpriteProps>,
    luaContext: BeatorajaLuaRuntimeContext,
    context: BeatorajaRenderContext,
  ): void {
    const sprite = entry.sprite;
    sprite.visible = props.visible;
    if (!props.visible) return;
    const baseTexture = entry.baseTexture;
    if (baseTexture === undefined || baseTexture === Texture.EMPTY) {
      sprite.visible = false;
      return;
    }
    const rawRatio = this.resolveRate(entry.element, luaContext, 'graph');
    if (rawRatio === undefined || Number.isNaN(rawRatio)) {
      sprite.visible = false;
      return;
    }
    const ratio = clampUnit01(rawRatio);
    if (ratio === 0) {
      sprite.visible = false;
      return;
    }
    const el = entry.element;
    const cell = imageFrameRect(el, imageFrameAt(el, sourceAnimationElapsed(el, context)));
    const { crop, rect } = layoutGraphBar(cell, props, el.angle, ratio);
    entry.dynamicCropTexture = updateDynamicCropTexture(entry.dynamicCropTexture, baseTexture, crop);
    const cropped = entry.dynamicCropTexture;
    if (cropped === undefined) {
      sprite.visible = false;
      return;
    }
    if (sprite.texture !== cropped) sprite.texture = cropped;
    placeBeatorajaSprite(sprite, rect, entry.group.center, props);
    sprite.alpha = props.alpha;
  }

  /** The rate a bar or a slider follows: its `value`, the number its `type` names between two bounds, or its `type`. */
  private resolveRate(
    element: BeatorajaGraphElement | BeatorajaSliderElement,
    luaContext: BeatorajaLuaRuntimeContext,
    kind: 'graph' | 'slider',
  ): number | undefined {
    if (element.valueProperty !== undefined) return this.resolveFloatProperty(element.valueProperty, luaContext);
    if (element.numberBounds !== undefined) {
      return beatorajaNumberRate(this.resolveNumberValue(element.type), element.numberBounds);
    }
    return kind === 'graph' ? this.resolveGraphValue(element.type) : this.resolveSliderValue(element.type);
  }

  /**
   * Lays a distribution graph's bands across its destination (`SkinDistributionGraph.draw`): the best lamp or rank from
   * the left, each as wide as its share of the charts. Hidden off a folder bar and for a folder without charts.
   */
  updateDistributionGraphEntry(
    entry: DistributionGraphEntry,
    props: ReturnType<typeof destinationToSpriteProps>,
    context: BeatorajaRenderContext,
  ): void {
    const { element, sprites } = entry;
    const counts = props.visible ? this.resolveFolderDistribution(element.distribution!) : undefined;
    const total = counts?.reduce((sum, count) => sum + count, 0) ?? 0;
    const steps = Math.floor((element.divx * element.divy) / sprites.length);
    const step = imageFrameAt(
      { cycle: element.cycle, divx: steps, divy: 1 },
      total > 0 ? sourceAnimationElapsed(element, context) : 0,
    );
    let drawn = 0;
    for (let band = sprites.length - 1; band >= 0; band -= 1) {
      const sprite = sprites[band]!;
      const count = counts?.[band] ?? 0;
      const texture =
        total > 0 && count > 0
          ? createCroppedBeatorajaTexture(entry.baseTexture, imageFrameRect(element, step * sprites.length + band))
          : undefined;
      sprite.visible = texture !== undefined;
      if (texture === undefined) {
        drawn += count;
        continue;
      }
      sprite.texture = texture;
      const width = (count * props.width) / total;
      const start = (drawn * props.width) / total;
      const x = props.x + (props.mirrorX ? props.width - start - width : start);
      placeBeatorajaSprite(sprite, { x, y: props.y, width, height: props.height }, entry.group.center, props);
      sprite.alpha = props.alpha;
      drawn += count;
    }
  }

  /**
   * Draws the gauge over the play (`SkinGaugeGraphObject`): the backdrop at once, the line from the left over the first
   * `delayMs` of the scene. Hidden without a gauge history.
   */
  updateGaugeGraphEntry(entry: GaugeGraphEntry, props: BeatorajaSpriteProps, context: BeatorajaRenderContext): void {
    const { root, element, look, painted } = entry;
    const graph = props.visible ? this.resolveGaugeGraph() : undefined;
    const width = Math.trunc(props.width);
    const height = Math.trunc(props.height);
    root.visible = graph !== undefined && width > 0 && height > 0;
    if (graph === undefined || !root.visible) return;
    const limit = Math.trunc(width * graphOpening(context.nowMs, look.delayMs));
    const lineWidth = visibleLineWidth(look.lineWidth, Math.abs(root.worldTransform.a));
    const isSameSize = painted?.graph === graph && painted.width === width && painted.height === height;
    if (!isSameSize || painted.limit !== limit || painted.lineWidth !== lineWidth) {
      const colors = resolveBeatorajaGaugeGraphColors(element, graph.mode);
      if (!isSameSize) paintGraphRects(entry.backdrop, layoutGaugeGraphBackdrop(graph.border, colors, width, height));
      const line = layoutGaugeGraphLine(graph, colors, width, height, lineWidth);
      paintGraphRects(entry.line, clipGraphRects(line, limit));
      entry.painted = { graph, width, height, limit, lineWidth };
    }
    placeGraph(root, { width, height }, entry.group.center, props);
  }

  /**
   * Update a slider entry. Translates the sprite within the destination box by
   * `value * range` skin-pixels along its angle axis, leaving width / height at the destination's
   * size (sliders don't scale — they translate). A value from a Lua function is taken as it is, past 0 and 1 too.
   *
   * Hidden when the resolver returns `undefined` (the runtime doesn't have data for this slider's
   * `type`) or `props.visible` says so. Defaulting to `value = 0` (slider at home position) when
   * the resolver returns 0 is intentional — that's the "neutral" pose for sliders that map to
   * disabled-by-default user-config knobs (lanecover off → slider at the bottom of its track).
   */
  updateSliderEntry(
    entry: SliderEntry,
    props: ReturnType<typeof destinationToSpriteProps>,
    luaContext: BeatorajaLuaRuntimeContext,
    context: BeatorajaRenderContext,
  ): void {
    const sprite = entry.sprite;
    sprite.visible = props.visible;
    entry.track?.place(undefined);
    if (!props.visible) return;
    if (entry.baseTexture === undefined || entry.baseTexture === Texture.EMPTY) {
      sprite.visible = false;
      return;
    }
    const rawValue = this.resolveRate(entry.element, luaContext, 'slider');
    if (rawValue === undefined || !Number.isFinite(rawValue)) {
      sprite.visible = false;
      return;
    }
    const { element } = entry;
    if (element.cycle > 0 && element.divx * element.divy > 1) {
      const cell = imageFrameRect(element, imageFrameAt(element, sourceAnimationElapsed(element, context)));
      const texture = createCroppedBeatorajaTexture(entry.baseTexture, cell);
      if (texture !== undefined) sprite.texture = texture;
    }
    const value = element.valueProperty !== undefined ? rawValue : clampUnit01(rawValue);
    const offset = value * element.range;
    let dx = 0;
    let dy = 0;
    switch (entry.element.angle) {
      case 'right':
        dx = offset;
        break;
      case 'left':
        dx = -offset;
        break;
      case 'up':
        dy = -offset;
        break;
      case 'down':
        dy = offset;
        break;
    }
    entry.track?.place(props);
    const { width, height } = props;
    placeBeatorajaSprite(sprite, { x: props.x + dx, y: props.y + dy, width, height }, entry.group.center, props);
    sprite.alpha = props.alpha;
  }
}

/** Clamp a number to `[0, 1]`. NaN / negative / overshoot all collapse to a safe in-range value. */
function clampUnit01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return clamp(v, 0, 1);
}
