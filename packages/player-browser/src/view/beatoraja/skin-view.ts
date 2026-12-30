// Static-paint view for a beatoraja skin: each `image[]` / `value[]` / `text[]` declaration referenced by a
// `destination[]` becomes a Pixi `Sprite` or `Text` on a single `Container`, and `update(context)` resamples
// every destination keyframe per frame. Engine-driven dynamics (notes, judge flashes, key-on, BGA, lamps) are
// owned by the gameplay scene that drives this view from outside.

import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import {
  evaluateBeatorajaCustomEvents,
  evaluateBeatorajaCustomTimers,
  normalizeBeatorajaCustomEvents,
  normalizeBeatorajaCustomTimers,
  imageFrameRect,
  normalizeBeatorajaBPMGraphs,
  normalizeBeatorajaDestinations,
  normalizeBeatorajaGaugeGraphs,
  normalizeBeatorajaHitErrorVisualizers,
  normalizeBeatorajaJudgeGraphs,
  normalizeBeatorajaTimingDistributionGraphs,
  normalizeBeatorajaTimingVisualizers,
  normalizeBeatorajaGauge,
  normalizeBeatorajaGraphs,
  normalizeBeatorajaImages,
  normalizeBeatorajaImagesets,
  normalizeBeatorajaPmCharas,
  placeBeatorajaJudgeDestinations,
  resolvePomyuCharaChartSources,
  normalizeBeatorajaNote,
  normalizeBeatorajaJudges,
  normalizeBeatorajaSliders,
  normalizeBeatorajaTexts,
  normalizeBeatorajaFloatValues,
  normalizeBeatorajaValues,
  runBeatorajaCustomEvent,
  OFFSET_HIDDEN_COVER,
  OFFSET_LIFT,
  OFFSET_LANECOVER,
  type BeatorajaBPMGraphElement,
  type BeatorajaCustomEvent,
  type BeatorajaCustomEventState,
  type BeatorajaCustomTimer,
  type BeatorajaDestinationGroup,
  type BeatorajaGaugeGraphElement,
  type BeatorajaHitErrorVisualizerElement,
  type BeatorajaJudgeGraphElement,
  type BeatorajaTimingDistributionGraphElement,
  type BeatorajaTimingVisualizerElement,
  type BeatorajaGaugeElement,
  type BeatorajaGraphElement,
  type BeatorajaFloatValueElement,
  type BeatorajaImageElement,
  type BeatorajaImageId,
  type BeatorajaImagesetElement,
  type BeatorajaLuaRuntimeContext,
  type BeatorajaPmCharaElement,
  type BeatorajaSliderElement,
  type BeatorajaTextElement,
  type BeatorajaValueElement,
} from '@be-music/skin-beatoraja';
import {
  createCroppedBeatorajaTexture,
  destinationToSpriteProps,
  type BeatorajaRenderContext,
} from '../../skin/beatoraja/render.ts';
import { playBeatorajaMovies, withMoviePicture } from '../../skin/beatoraja/movies.ts';
import { setTextureSmoothing } from '../../stage/smooth-texture.ts';
import { BeatorajaChartGraphRenderer, type BPMGraphEntry, type JudgeGraphEntry } from './skin-view/chart-graphs.ts';
import { bindBeatorajaButton, type BeatorajaButtonPress } from './skin-view/buttons.ts';
import { BeatorajaClipMask, hasBeatorajaClip } from './skin-view/clip.ts';
import { applyTextureFilterMode, destroyTextureView, withNaturalSourceSize } from './skin-view/common.ts';
import { BeatorajaGaugeRenderer, type GaugeEntry } from './skin-view/gauge.ts';
import {
  BeatorajaGraphRenderer,
  type DistributionGraphEntry,
  type GaugeGraphEntry,
  type GraphEntry,
  type SliderEntry,
} from './skin-view/graphs.ts';
import {
  BeatorajaImageRenderer,
  ensureBlackTexture,
  makeSyntheticChartImage,
  SYNTHETIC_BLACK_IMAGE,
  SYNTHETIC_IMAGE_BACKBMP_ID,
  SYNTHETIC_IMAGE_BANNER_ID,
  SYNTHETIC_IMAGE_BLACK_ID,
  SYNTHETIC_IMAGE_STAGEFILE_ID,
  SYNTHETIC_IMAGE_WHITE_ID,
  syntheticImageId,
  type ImagesetEntry,
  type PmCharaEntry,
  type SpriteEntry,
} from './skin-view/images.ts';
import { BeatorajaSkinLuaContext } from './skin-view/lua-context.ts';
import { BeatorajaNumberRenderer, type FloatValueEntry, type ValueEntry } from './skin-view/numbers.ts';
import type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';
import type { BeatorajaSliderWrite } from './skin-view/slider-drag.ts';
import { BeatorajaTextRenderer, type TextEntry } from './skin-view/text.ts';
import {
  BeatorajaTimingGraphRenderer,
  type HitErrorVisualizerEntry,
  type TimingDistributionEntry,
  type TimingVisualizerEntry,
} from './skin-view/timing-graphs.ts';

export type { BeatorajaPlaySkinViewOptions } from './skin-view/options.ts';

/** A rect on the skin's canvas, in skin pixels from its top-left corner. */
export interface BeatorajaViewRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

type ViewEntry =
  | SpriteEntry
  | ValueEntry
  | FloatValueEntry
  | TextEntry
  | GraphEntry
  | DistributionGraphEntry
  | BPMGraphEntry
  | JudgeGraphEntry
  | GaugeGraphEntry
  | TimingVisualizerEntry
  | HitErrorVisualizerEntry
  | TimingDistributionEntry
  | SliderEntry
  | ImagesetEntry
  | GaugeEntry
  | PmCharaEntry;

// Songlist anchor — `{id = "songlist"}` in select-scene destination[]. Same z-anchor pattern
// as the notes anchor: the host's per-row label layer splices in at this index. Only the
// select scene's skins author it, so most other scenes' destinations carry no `songlist`
// entry and the anchor is a no-op there.
const SONG_LIST_ANCHOR_ID: BeatorajaImageId = 'songlist';

/** The first id of a skin's own events (`SkinProperty.EVENT_CUSTOM_BEGIN`); the ones below are built in. */
const CUSTOM_EVENT_MIN = 1000;

/** Every element table a destination id can resolve to, deduplicated by beatoraja's resolution priority. */
interface SkinElementTables {
  imageById: Map<BeatorajaImageId, BeatorajaImageElement>;
  hiddenCoverIds: Set<BeatorajaImageId>;
  liftCoverIds: Set<BeatorajaImageId>;
  imagesetById: Map<BeatorajaImageId, BeatorajaImagesetElement>;
  valueById: Map<BeatorajaImageId, BeatorajaValueElement>;
  floatValueById: Map<BeatorajaImageId, BeatorajaFloatValueElement>;
  textById: Map<BeatorajaImageId, BeatorajaTextElement>;
  sliderById: Map<BeatorajaImageId, BeatorajaSliderElement>;
  graphById: Map<BeatorajaImageId, BeatorajaGraphElement>;
  bpmGraphById: Map<BeatorajaImageId, BeatorajaBPMGraphElement>;
  judgeGraphById: Map<BeatorajaImageId, BeatorajaJudgeGraphElement>;
  gaugeGraphById: Map<BeatorajaImageId, BeatorajaGaugeGraphElement>;
  timingVisualizerById: Map<BeatorajaImageId, BeatorajaTimingVisualizerElement>;
  hitErrorVisualizerById: Map<BeatorajaImageId, BeatorajaHitErrorVisualizerElement>;
  timingDistributionById: Map<BeatorajaImageId, BeatorajaTimingDistributionGraphElement>;
  gaugeElement: BeatorajaGaugeElement | undefined;
  pmcharaById: Map<BeatorajaImageId, BeatorajaPmCharaElement>;
  chartCharaSources: ReturnType<typeof resolvePomyuCharaChartSources>;
}

/** Normalizes the skin's element arrays into id-keyed tables, each id claimed by its highest-priority kind. */
function collectSkinElementTables(skin: BeatorajaPlaySkinViewOptions['skin']): SkinElementTables {
  const imageById = new Map<BeatorajaImageId, BeatorajaImageElement>();
  for (const image of normalizeBeatorajaImages(skin.image)) {
    imageById.set(image.id, image);
  }
  // `hiddenCover[]` / `liftCover[]` share the (id, src, x, y, w, h) shape with `image[]` plus
  // extra `disapearLine` / `isDisapearLineLinkLift` fields tied to the lift / lanecover
  // slider. Until those are surfaced through the resolver, each cover renders as a regular
  // image at its authored dst rect — fold both arrays into `imageById` so destinations
  // referencing `"hidden-cover"` / `"lift-cover"` etc. resolve and paint.
  //
  // Track which ids belong to each cover kind so we can later auto-append the implicit
  // offset ids (mirrors `JsonPlaySkinObjectLoader`):
  //
  //   - hiddenCover dsts get OFFSET_LIFT + OFFSET_HIDDEN_COVER appended
  //   - liftCover dsts get OFFSET_LIFT appended
  //
  // Without this auto-append, lift-cover and hidden-cover sprites stay frozen at their
  // authored y when the user drags the lift / hidden-cover sliders — the matching offset
  // ids never reach the destination's offset application path.
  const hiddenCoverIds = new Set<BeatorajaImageId>();
  const liftCoverIds = new Set<BeatorajaImageId>();
  for (const cover of normalizeBeatorajaImages(skin.hiddenCover, true)) {
    if (!imageById.has(cover.id)) imageById.set(cover.id, cover);
    hiddenCoverIds.add(cover.id);
  }
  for (const cover of normalizeBeatorajaImages(skin.liftCover)) {
    if (!imageById.has(cover.id)) imageById.set(cover.id, cover);
    liftCoverIds.add(cover.id);
  }
  // A destination's id names the first match of `JsonSkinObjectLoader.loadSkinObject`, which walks the kinds in this
  // order, so an id the skin gives to two kinds belongs to the earlier one.
  const claimed = new Set<BeatorajaImageId>(imageById.keys());
  const claim = <T extends { readonly id: BeatorajaImageId }>(elements: Iterable<T>): Map<BeatorajaImageId, T> => {
    const byId = new Map<BeatorajaImageId, T>();
    for (const element of elements) {
      if (!claimed.has(element.id)) byId.set(element.id, element);
    }
    for (const id of byId.keys()) claimed.add(id);
    return byId;
  };
  const imagesetById = claim(normalizeBeatorajaImagesets(skin.imageset));
  const valueById = claim(normalizeBeatorajaValues(skin.value));
  const floatValueById = claim(normalizeBeatorajaFloatValues(skin.floatvalue));
  const textById = claim(normalizeBeatorajaTexts(skin.text));
  const sliderById = claim(normalizeBeatorajaSliders(skin.slider));
  const graphById = claim(normalizeBeatorajaGraphs(skin.graph));
  const gaugeGraphById = claim(normalizeBeatorajaGaugeGraphs(skin.gaugegraph));
  const judgeGraphById = claim(normalizeBeatorajaJudgeGraphs(skin.judgegraph));
  const bpmGraphById = claim(normalizeBeatorajaBPMGraphs(skin.bpmgraph));
  const hitErrorVisualizerById = claim(normalizeBeatorajaHitErrorVisualizers(skin.hiterrorvisualizer));
  const timingVisualizerById = claim(normalizeBeatorajaTimingVisualizers(skin.timingvisualizer));
  const timingDistributionById = claim(normalizeBeatorajaTimingDistributionGraphs(skin.timingdistributiongraph));
  const gauge = normalizeBeatorajaGauge(skin.gauge);
  const gaugeElement = gauge === undefined ? undefined : [...claim([gauge]).values()][0];
  // `pmchara[]`: the 9 KEY skins' characters.
  const pmcharas = normalizeBeatorajaPmCharas(skin.pmchara);
  const chartCharaSources = resolvePomyuCharaChartSources(pmcharas);
  const pmcharaById = claim(pmcharas);
  return {
    imageById,
    hiddenCoverIds,
    liftCoverIds,
    imagesetById,
    valueById,
    floatValueById,
    textById,
    sliderById,
    graphById,
    bpmGraphById,
    judgeGraphById,
    gaugeGraphById,
    timingVisualizerById,
    hitErrorVisualizerById,
    timingDistributionById,
    gaugeElement,
    pmcharaById,
    chartCharaSources,
  };
}

/**
 * Builds the sorted destination groups: the authored destinations (with layer anchors kept), each judge anchor replaced
 * by its expanded words and numbers, with the implicit cover offsets appended.
 */
function buildDestinationGroups(
  options: BeatorajaPlaySkinViewOptions,
  tables: SkinElementTables,
): {
  groups: BeatorajaDestinationGroup[];
  noteAnchorId: BeatorajaImageId | undefined;
  bgaAnchorId: BeatorajaImageId | undefined;
} {
  const { valueById, hiddenCoverIds, liftCoverIds } = tables;
  const judges = normalizeBeatorajaJudges(options.skin.judge);
  // Beatoraja themes mark the playfield's z-order with a `{id = noteSection.id, offset = N}`
  // destination — the "notes anchor". Skin authors typically write it WITHOUT a `dst[]` field
  // since it carries no visual content (`table.insert(skin.destination, {id = "notes", offset =
  // 30})`), but our destination normalizer drops anything missing `dst[]`. Inject a sentinel
  // keyframe so the anchor survives normalization + sorting and we can find its index later.
  const noteSection = normalizeBeatorajaNote(options.skin.note);
  const noteAnchorId: BeatorajaImageId | undefined =
    typeof noteSection.id === 'string' && noteSection.id.length > 0 ? noteSection.id : undefined;
  // BGA anchor — `{id = skin.bga.id}` in play-scene destination[]. The play skin's
  // `bga = {id = "bga"}` block (`play7main.lua:606`) names the destination whose
  // keyframes describe where the BGA should be drawn; matching the SAME id again in
  // `destination[]` (line 748) authors the actual rect + z-order anchor. Without
  // capturing this index, the host's separately-mounted BGA layer ends up at the
  // bottom of the stack (behind every authored backdrop) instead of at the
  // skin-authored position.
  const bgaAnchorRaw = (options.skin as { bga?: { id?: unknown } }).bga?.id;
  const bgaAnchorId: BeatorajaImageId | undefined =
    typeof bgaAnchorRaw === 'string' && bgaAnchorRaw.length > 0
      ? bgaAnchorRaw
      : typeof bgaAnchorRaw === 'number' && Number.isFinite(bgaAnchorRaw)
        ? bgaAnchorRaw
        : undefined;
  const layerAnchorIds = new Set<BeatorajaImageId>();
  if (noteAnchorId !== undefined) layerAnchorIds.add(noteAnchorId);
  layerAnchorIds.add(SONG_LIST_ANCHOR_ID);
  const rawDestinations: ReadonlyArray<unknown> = Array.isArray(options.skin.destination)
    ? options.skin.destination.map((entry) => ensureLayerAnchorDst(entry, layerAnchorIds))
    : [];
  // Each judge word and combo number becomes a destination of its own, gated on its judgment (`P1_JUDGE_PERFECT = 241`
  // etc.), at the place of the destination that names the judge. The number entries join `valueById` on the way.
  const allDestinations = placeBeatorajaJudgeDestinations(rawDestinations, judges, valueById);
  const groups = normalizeBeatorajaDestinations(allDestinations, options.skinConfigOps);

  // Render order: PURELY by author declaration order. Beatoraja's `JSONSkinLoader.loadJSONSkin`
  // walks `sk.destination` in source order and `Skin.drawAllObjects` iterates without sorting,
  // so the JSON's array index IS the z-order. Earlier drafts of this code sorted by `offset`
  // first, mistaking it for a z-layer — but the singular `offset` field is just a convenience
  // alias for `offsets[]` (a user-adjustable position offset id like `OFFSET_LIFT = 3`). Sorting
  // by it bunched all lane-chrome elements together regardless of where they were authored,
  // putting (e.g.) `disapearLine` and key-bombs at the same depth as their neighbors and
  // breaking the carefully ordered "lane bg → keybeams → notes anchor → bombs → cover"
  // sequence the reference themes rely on.
  //
  // `normalizeBeatorajaDestinations` assigns `declarationOrder = i` walking the input array, so
  // the groups are already in the right order; the sort only makes the rule explicit.
  groups.sort((a, b) => a.declarationOrder - b.declarationOrder);

  // Auto-append the implicit offset ids that beatoraja's `JsonPlaySkinObjectLoader` adds
  // post-construction onto hidden-cover / lift-cover destinations:
  //
  //   - hiddenCover dsts → OFFSET_LIFT (3) + OFFSET_HIDDEN_COVER (5)
  //   - liftCover dsts   → OFFSET_LIFT (3)
  //
  // Without this, dragging the lift / hidden-cover sliders does nothing visible — the
  // sliders update the offset table fine, but the matching destinations have no link to
  // those ids in their `offsets[]`. Skips ids already authored on the destination so we
  // don't double-apply when an author manually listed the same id.
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i]!;
    const isHidden = hiddenCoverIds.has(group.id);
    const isLift = liftCoverIds.has(group.id);
    if (!isHidden && !isLift) continue;
    const next: number[] = group.offsets.slice();
    if (!next.includes(OFFSET_LIFT)) next.push(OFFSET_LIFT);
    if (isHidden && !next.includes(OFFSET_HIDDEN_COVER)) next.push(OFFSET_HIDDEN_COVER);
    groups[i] = { ...group, offsets: next };
  }
  return { groups, noteAnchorId, bgaAnchorId };
}

/** A `bga` destination, and how many of the view's entries the skin draws before it. */
interface BGAAnchor {
  readonly group: BeatorajaDestinationGroup;
  readonly entryIndex: number;
}

export class BeatorajaPlaySkinView {
  readonly container: Container = new Container();
  readonly width: number;
  readonly height: number;
  /**
   * Clip mask that bounds every descendant of `container` to the skin's authored canvas
   * `(0, 0, width, height)`. Mirrors the play frame's `designClipMask` in
   * `view/shared/play-frame.ts`: an off-stage skin destination (slide-ins authored from
   * negative coordinates, scroll-from-top effects, lane chrome that extends past the
   * skin's authored stage edge, etc.) gets clipped at the canvas edge instead of
   * bleeding into the host's letterbox / pillarbox bars.
   *
   * Drawn as a child of `container` so the same `fitToStage` transform applied to the
   * canvas also applies to the mask — Pixi clips against the mask's WORLD-space bounds,
   * which therefore line up with the on-screen rect of the authored canvas regardless of
   * window aspect ratio.
   */
  private readonly clipMask = new Graphics();

  /**
   * `container.children` filtered to exclude the {@link clipMask} — i.e. the actual sprite /
   * graphics children produced by the skin. Test utilities and host-side z-order callers prefer
   * this so the clip-mask Graphics doesn't pollute their counts / indexing logic.
   */
  get renderableChildren(): ReadonlyArray<Container['children'][number]> {
    return this.container.children.filter((child) => child !== this.clipMask);
  }
  /**
   * Index inside `container.children` where note / marker layers should be inserted by the host
   * to place them at the correct z-order. Beatoraja themes author a `{id = noteSection.id, offset
   * = N}` destination — the "notes" anchor — that marks WHERE in the destination z-stack the
   * playfield notes belong. Skin destinations sorted before the anchor render BEHIND notes; ones
   * sorted after render IN FRONT (the reference theme uses this so `lanecover` / `hidden-cover`
   * paint over notes). The view skips the anchor destination's sprite (it has no image content)
   * and records the resulting child count here. Hosts that don't insert at this index get the
   * legacy "notes always on top" behavior.
   *
   * Defaults to `container.children.length` (== "append at the end") when the skin omits the
   * anchor entirely.
   */
  readonly noteLayerInsertIndex: number;
  /** The `OFFSET_*` ids of the notes destination, which move and size every note the host draws there. */
  readonly noteOffsetIds: readonly number[] = [];
  /** The `offsetcenter` (1-9) of the notes destination, when it names one. */
  readonly noteOffsetCenter: number | undefined;
  readonly laneCoverLayers: Container[] = [];
  /**
   * One empty container per `{id = skin.bga.id}` destination, at its place in the skin's order, for the host to put its
   * BGA layer's surfaces in (the play scene's chart-time-driven background animation): chrome declared earlier
   * (background, lane bg) paints behind, chrome declared after (judgegraph / bpmgraph / HUD readouts) paints on top.
   * Mirrors upstream `JSONSkinLoader`'s `for (Destination dst : sk.destination)` loop, which adds each constructed
   * `SkinObject` — one `SkinBGA` per matching destination — to the render list in array order. Empty when the
   * skin places no BGA.
   */
  readonly bgaSlots: readonly Container[];
  /**
   * Index inside `container.children` where the host should splice in its song-list overlay (the
   * select-scene's per-row labels). Beatoraja's select skins author a `{id = "songlist"}`
   * destination as the z-anchor for the song-bar grid — chrome declared earlier paints behind
   * the bars (background, frame), chrome declared after paints on top (cursor highlight, info
   * panels). Same anchor convention as {@link noteLayerInsertIndex}, just for a different layer.
   *
   * Defaults to `container.children.length` (= top-of-stack) when the skin doesn't author the
   * songlist anchor (most LR2 / play / decide / result themes).
   */
  readonly songListLayerInsertIndex: number;
  private readonly entries: ViewEntry[] = [];
  /** The entries whose destination has a clip, each in a container of its own. */
  private readonly clips = new Map<ViewEntry, { readonly slot: Container; readonly mask: BeatorajaClipMask }>();
  /** The BGA's destinations, and how many of `entries` the skin draws before each. */
  private readonly bgaAnchors: readonly BGAAnchor[];
  /** The context the last {@link update} drew with. */
  private renderContext: BeatorajaRenderContext | undefined;
  private readonly onButtonAction: BeatorajaPlaySkinViewOptions['onButtonAction'];
  private readonly onSetRate: BeatorajaPlaySkinViewOptions['onSetRate'];
  private readonly chartImageProvider: ((syntheticId: number) => Texture | undefined) | undefined;
  private readonly customEvents: ReadonlyArray<BeatorajaCustomEvent>;
  private readonly customEventState: BeatorajaCustomEventState[] = [];
  private readonly customTimers: ReadonlyArray<BeatorajaCustomTimer>;
  private readonly customTimerState: number[] = [];
  private readonly lua: BeatorajaSkinLuaContext;
  private readonly images: BeatorajaImageRenderer;
  private readonly numbers: BeatorajaNumberRenderer;
  private readonly texts: BeatorajaTextRenderer;
  private readonly graphs: BeatorajaGraphRenderer;
  private readonly chartGraphs: BeatorajaChartGraphRenderer;
  private readonly timingGraphs: BeatorajaTimingGraphRenderer;
  private readonly gauges: BeatorajaGaugeRenderer;
  private disposed = false;
  /** Stops the skin's movies, unless another view of it still shows them. */
  private readonly releaseMovies: () => void;

  constructor(options: BeatorajaPlaySkinViewOptions) {
    this.releaseMovies = playBeatorajaMovies(options.textures);
    // Skin canvas size is authored per-skin in the top-level `w` / `h` (= `skin.w` / `skin.h` in Lua,
    // or top-level `"w"` / `"h"` in JSON). LR2 default is 640×480; beatoraja default is typically
    // 1280×720 — and skin authors freely pick other values. We MUST track each skin's authored size,
    // not a hardcoded constant, so `fitToStage`'s scale math produces the right design → screen ratio.
    //
    // Defaults to 1280×720 only when the skin emits a non-positive value (a corrupt header — refuse to
    // crash, but log it). This is a safety net, NOT a normalization step: a well-formed skin always
    // wins.
    const rawW = (options.skin as { w?: unknown }).w;
    const rawH = (options.skin as { h?: unknown }).h;
    this.width = typeof rawW === 'number' && Number.isFinite(rawW) && rawW > 0 ? rawW : 1280;
    this.height = typeof rawH === 'number' && Number.isFinite(rawH) && rawH > 0 ? rawH : 720;
    this.onButtonAction = options.onButtonAction;
    this.onSetRate = options.onSetRate;
    this.chartImageProvider = options.chartImageProvider;
    this.lua = new BeatorajaSkinLuaContext(options, (id, args) => this.runCustomEvent(id, args));
    this.images = new BeatorajaImageRenderer(
      this.container,
      this.height,
      options,
      (property, luaContext) => this.lua.resolveIntegerProperty(property, luaContext),
      this.pressButton,
    );
    this.numbers = new BeatorajaNumberRenderer(this.container, options, this.lua);
    this.texts = new BeatorajaTextRenderer(this.container, options, (property, luaContext) =>
      this.lua.resolveStringProperty(property, luaContext),
    );
    this.graphs = new BeatorajaGraphRenderer(
      this.container,
      options,
      (property, luaContext) => this.lua.resolveFloatProperty(property, luaContext),
      this.writeSlider,
    );
    this.chartGraphs = new BeatorajaChartGraphRenderer(this.container, options);
    this.timingGraphs = new BeatorajaTimingGraphRenderer(this.container, options);
    this.gauges = new BeatorajaGaugeRenderer(this.container, options);
    // `customEvents` / `customTimers`, which run each frame ({@link update}): panel-toggle sounds, fullcombo voices.
    this.customEvents = normalizeBeatorajaCustomEvents((options.skin as { customEvents?: unknown }).customEvents);
    this.customTimers = normalizeBeatorajaCustomTimers((options.skin as { customTimers?: unknown }).customTimers);

    const tables = collectSkinElementTables(options.skin);
    const { groups, noteAnchorId, bgaAnchorId } = buildDestinationGroups(options, tables);

    // Walk the sorted destinations; capture each anchor's position so the host can splice in its
    // note / marker / song-list layers at exactly that z-order. Skin destinations sorted BEFORE
    // an anchor paint behind that layer; ones AFTER paint in front (lanecover / hidden-cover /
    // chrome over the song bars).
    let noteAnchorIndex: number | undefined;
    let songListAnchorIndex: number | undefined;
    // The destinations below smooth what they filter (`applyTextureFilterMode`).
    for (const texture of options.textures.values()) setTextureSmoothing(texture, false);
    const bgaAnchors: BGAAnchor[] = [];
    const bgaSlots: Container[] = [];

    for (const group of groups) {
      // Notes anchor: skip the sprite, record where in `container.children` the host should insert
      // its note + marker layers. Only the FIRST anchor matching the section id wins — duplicates
      // (uncommon in well-formed themes) are ignored.
      if (noteAnchorId !== undefined && group.id === noteAnchorId && noteAnchorIndex === undefined) {
        noteAnchorIndex = this.container.children.length;
        this.noteOffsetIds = [...group.offsets, group.offset].filter((id) => id !== 0);
        this.noteOffsetCenter = group.offsetCenter;
        continue;
      }
      // BGA anchors: the skin authors `bga = {id = "bga"}` and the `destination[]` entries whose dst rect / `if[]`
      // keyframes describe where the BGA should sit. Each is a BGA object of its own in upstream's array-order render
      // priority (a dimmed backdrop and the BGA window, or one per layout), so each gets a slot there.
      if (bgaAnchorId !== undefined && group.id === bgaAnchorId) {
        bgaAnchors.push({ group, entryIndex: this.entries.length });
        bgaSlots.push(this.container.addChild(new Container({ label: 'bga-slot', eventMode: 'none' })));
        continue;
      }
      // Songlist anchor — same idea, different layer. Tells the select scene where to splice its
      // per-row labels overlay so it sits between the background chrome and the cursor / info
      // panels in the skin's authored z-stack.
      if (group.id === SONG_LIST_ANCHOR_ID && songListAnchorIndex === undefined) {
        songListAnchorIndex = this.container.children.length;
        continue;
      }
      const firstChild = this.container.children.length;
      const entryCount = this.entries.length;
      this.mountDestination(group, tables, options.textures);
      if (this.entries.length > entryCount && hasBeatorajaClip(group)) this.mountClip(firstChild);
    }

    // Resolve each layer-anchor's insert position. Anchors were captured during the destination
    // loop; skins that omit one (e.g. select / decide / result themes don't have notes; play
    // skins don't have songlist) get the legacy "append at the end" behavior for the missing
    // anchor, which matches the previous layering.
    this.noteLayerInsertIndex = noteAnchorIndex ?? this.container.children.length;
    this.songListLayerInsertIndex = songListAnchorIndex ?? this.container.children.length;
    this.bgaSlots = bgaSlots;
    this.bgaAnchors = bgaAnchors;

    // Install the canvas-edge clip mask LAST so the mask sits at top of the child stack and
    // its bounds inherit the full `(0, 0, width, height)` rect of the container's local space.
    // Anything authored outside this rect (notes that haven't scrolled into view, slide-in
    // chrome animated from negative coords, etc.) is clipped at the canvas edge — matching the
    // LR2 path's `designClipMask` behaviour. The mask is invisible by design (it's a mask, not
    // a paint), so its z-position relative to siblings doesn't affect what's rendered; we just
    // need it to live under the same transform so its world-space bounds line up with the
    // visible canvas after `fitToStage`'s scale + translate cascades down from the host.
    this.clipMask.label = 'beatoraja-skin-view/clip-mask';
    this.clipMask.rect(0, 0, this.width, this.height).fill(0xffffff);
    this.container.addChild(this.clipMask);
    this.container.mask = this.clipMask;

    this.logBuildSummary(groups, tables, {
      noteAnchorId,
      bgaAnchorId,
      noteAnchorFound: noteAnchorIndex !== undefined,
      songListAnchorFound: songListAnchorIndex !== undefined,
      bgaAnchorCount: bgaAnchors.length,
    });
  }

  /** Puts what the last destination mounted, from child `firstChild` on, into a container cut to its clip. */
  private mountClip(firstChild: number): void {
    const slot = new Container({ label: 'clip-slot' });
    for (const child of this.container.children.slice(firstChild)) {
      slot.addChild(child);
      // A host reorders the lane covers among the skin's own children.
      const cover = this.laneCoverLayers.indexOf(child);
      if (cover >= 0) this.laneCoverLayers[cover] = slot;
    }
    this.container.addChild(slot);
    this.clips.set(this.entries.at(-1)!, { slot, mask: new BeatorajaClipMask(slot) });
  }

  /** Mounts one destination group as a synthetic image, a non-image element, or a regular image sprite. */
  private mountDestination(
    group: BeatorajaDestinationGroup,
    tables: SkinElementTables,
    textures: BeatorajaPlaySkinViewOptions['textures'],
  ): void {
    // Synthetic image ids — beatoraja's renderer treats these as virtual images that don't
    // need a `source[]` declaration. Skin authors reference them directly:
    //   -110 BLACK — solid black panel (transitions / overlays / "letterbox-style" frames); -111 WHITE.
    //   -100 STAGEFILE / -101 BACKBMP / -102 BANNER — chart-bitmap virtual sources keyed off
    //     the host's `chartImageProvider` callback. Resolves to `undefined` (hidden) when no
    //     chart imagery is available.
    // Without virtual handling, these destinations get filtered as "no matching image" and
    // never render. ModernChic's decide pane authors a -110 panel that fades to fullscreen
    // on FADEOUT and a -100 stagefile preview that scales out from the centre.
    const syntheticId = syntheticImageId(group.id);
    if (syntheticId === SYNTHETIC_IMAGE_BLACK_ID || syntheticId === SYNTHETIC_IMAGE_WHITE_ID) {
      const texture = syntheticId === SYNTHETIC_IMAGE_BLACK_ID ? ensureBlackTexture() : Texture.WHITE;
      const sprite = new Sprite({ texture, alpha: 0 });
      this.container.addChild(sprite);
      this.entries.push({
        kind: 'image',
        group,
        image: { ...SYNTHETIC_BLACK_IMAGE, id: syntheticId },
        baseTexture: texture,
        sprite,
        currentFrame: 0,
        lastDisapearRatio: 1,
        dynamicCropTexture: undefined,
      });
      return;
    }
    if (
      syntheticId === SYNTHETIC_IMAGE_STAGEFILE_ID ||
      syntheticId === SYNTHETIC_IMAGE_BACKBMP_ID ||
      syntheticId === SYNTHETIC_IMAGE_BANNER_ID
    ) {
      const provided = this.chartImageProvider?.(syntheticId);
      const present = provided !== undefined && provided !== Texture.EMPTY;
      // The slot is asked again every frame, and its entry is hidden while it has no image: the select screen's chart
      // changes under the cursor, and a play shows KaleidBeat's `#LOADINGFILE` / `#READYFILE` by phase.
      if (this.chartImageProvider !== undefined) {
        const sprite = new Sprite({ texture: present ? provided : Texture.EMPTY, alpha: 0 });
        this.container.addChild(sprite);
        this.entries.push({
          kind: 'image',
          group,
          // Synthesised image: source rect spans the texture's natural pixel bounds so the
          // dst-rect scaling math works the same as for any normal image source.
          image: makeSyntheticChartImage(syntheticId, present ? provided.width : 1, present ? provided.height : 1),
          baseTexture: present ? provided : undefined,
          sprite,
          currentFrame: 0,
          lastDisapearRatio: 1,
          dynamicCropTexture: undefined,
          chartImageId: syntheticId,
        });
      }
      return;
    }
    const image = tables.imageById.get(group.id);
    if (image === undefined) {
      this.mountElementEntry(group, tables, textures);
      return;
    }
    this.mountImageEntry(group, image, tables, textures);
  }

  /** Mounts a destination whose id names a non-image element (imageset, value, text, graph, gauge, …). */
  private mountElementEntry(
    group: BeatorajaDestinationGroup,
    tables: SkinElementTables,
    textures: BeatorajaPlaySkinViewOptions['textures'],
  ): void {
    const {
      imageById,
      imagesetById,
      valueById,
      floatValueById,
      textById,
      sliderById,
      graphById,
      bpmGraphById,
      judgeGraphById,
      gaugeGraphById,
      timingVisualizerById,
      hitErrorVisualizerById,
      timingDistributionById,
      pmcharaById,
      chartCharaSources,
      gaugeElement,
    } = tables;
    // Resolution priority mirrors `JSONSkinObjectLoader.loadSkinObject`:
    //   image -> imageset -> value -> floatvalue -> text -> slider -> graph
    // The registration phase above already deduped ids by this priority, so each
    // `*ById.get(id)` here only returns truthy for the WINNING kind. The order is still
    // worth preserving for predictability: a future de-dedup change shouldn't accidentally
    // re-introduce the imageset-dead-last bug.
    const imagesetElement = imagesetById.get(group.id);
    if (imagesetElement !== undefined) {
      const imagesetEntry = this.images.buildImagesetEntry(group, imagesetElement, imageById, textures);
      if (imagesetEntry !== undefined) this.entries.push(imagesetEntry);
      return;
    }
    const valueElement = valueById.get(group.id);
    if (valueElement !== undefined) {
      const valueEntry = this.numbers.buildValueEntry(group, valueElement, textures);
      if (valueEntry !== undefined) this.entries.push(valueEntry);
      return;
    }
    const floatValueElement = floatValueById.get(group.id);
    if (floatValueElement !== undefined) {
      const floatValueEntry = this.numbers.buildFloatValueEntry(group, floatValueElement, textures);
      if (floatValueEntry !== undefined) this.entries.push(floatValueEntry);
      return;
    }
    const textElement = textById.get(group.id);
    if (textElement !== undefined) {
      this.entries.push(this.texts.buildTextEntry(group, textElement));
      return;
    }
    const sliderElement = sliderById.get(group.id);
    if (sliderElement !== undefined) {
      const sliderEntry = this.graphs.buildSliderEntry(group, sliderElement, textures);
      if (sliderEntry !== undefined) {
        this.entries.push(sliderEntry);
        if (sliderElement.type === 4 || sliderElement.type === 5) this.laneCoverLayers.push(sliderEntry.sprite);
      }
      return;
    }
    const graphElement = graphById.get(group.id);
    if (graphElement !== undefined) {
      const graphEntry = this.graphs.buildGraphEntry(group, graphElement, textures);
      if (graphEntry !== undefined) this.entries.push(graphEntry);
      return;
    }
    const bpmGraphElement = bpmGraphById.get(group.id);
    if (bpmGraphElement !== undefined) {
      this.entries.push(this.chartGraphs.buildBPMGraphEntry(group, bpmGraphElement));
      return;
    }
    const judgeGraphElement = judgeGraphById.get(group.id);
    if (judgeGraphElement !== undefined) {
      this.entries.push(this.chartGraphs.buildJudgeGraphEntry(group, judgeGraphElement));
      return;
    }
    const gaugeGraphElement = gaugeGraphById.get(group.id);
    if (gaugeGraphElement !== undefined) {
      this.entries.push(this.graphs.buildGaugeGraphEntry(group, gaugeGraphElement));
      return;
    }
    const timingElement = timingVisualizerById.get(group.id);
    if (timingElement !== undefined) {
      this.entries.push(this.timingGraphs.buildTimingVisualizerEntry(group, timingElement));
      return;
    }
    const hitErrorElement = hitErrorVisualizerById.get(group.id);
    if (hitErrorElement !== undefined) {
      this.entries.push(this.timingGraphs.buildHitErrorVisualizerEntry(group, hitErrorElement));
      return;
    }
    const tdgElement = timingDistributionById.get(group.id);
    if (tdgElement !== undefined) {
      this.entries.push(this.timingGraphs.buildTimingDistributionEntry(group, tdgElement));
      return;
    }
    const pmcharaElement = pmcharaById.get(group.id);
    if (pmcharaElement !== undefined) {
      this.entries.push(
        this.images.buildPmCharaEntry(group, pmcharaElement, textures, chartCharaSources.has(pmcharaElement.src)),
      );
      return;
    }
    // Gauge id matching uses string-coerced equality. Upstream's `JSONSkin.Gauge.id` is
    // declared as `String` (`JSONSkin.java:217`), so when the JSON authoring uses a numeric
    // literal (`"id": 2001`) the JSON deserializer coerces it to the string "2001" — and
    // `dst.id.equals(sk.gauge.id)` then matches against destinations whose id was authored
    // either as `2001` or `"2001"`. Our Lua-table parser preserves both numeric and string
    // forms verbatim (BeatorajaImageId = number | string), so ModernChic's split authoring
    // (`parts.gauge.id = 2001` numeric vs `destination.id = "2001"` string) only matches
    // here when we string-coerce both sides — without this the gauge entry was never
    // built, leaving the gauge canvas pure black.
    if (gaugeElement !== undefined && String(group.id) === String(gaugeElement.id)) {
      const gaugeEntry = this.gauges.buildGaugeEntry(group, gaugeElement, imageById, textures);
      if (gaugeEntry !== undefined) this.entries.push(gaugeEntry);
    }
  }

  /** Mounts a regular `image[]` destination as a sprite, wiring its button action when it has one. */
  private mountImageEntry(
    group: BeatorajaDestinationGroup,
    declared: BeatorajaImageElement,
    { hiddenCoverIds, liftCoverIds }: SkinElementTables,
    textures: BeatorajaPlaySkinViewOptions['textures'],
  ): void {
    const baseTexture = textures.get(declared.src);
    const image = withMoviePicture(withNaturalSourceSize(declared, baseTexture), baseTexture);
    // Mount with `visible = true` (Pixi default) + `alpha = 0` instead of `visible = false`. PixiJS v8 batchers
    // skip texture-binding setup for invisible sprites on the first render pass, and the second-pass flip-on
    // crashes the bind-group cache (`textureSource1` null on WebGPU, `addressModeU` null on WebGL2). Painting
    // alpha-0 from frame 0 warms up every bind group; `update()` writes the real alpha next tick.
    //
    // The cell-0 cropped sub-texture is also pre-built here so the first render pass has a fully-resolved
    // texture for every sprite — same bind-group reasoning.
    const baseIsBindable = baseTexture !== undefined && baseTexture !== Texture.EMPTY;
    let initialTexture: Texture | undefined;
    let currentFrame = -1;
    if (baseIsBindable) {
      // Same `w <= 0 / h <= 0` "full texture" sentinel as the per-frame update path —
      // bypass the cropper when the author meant "use the entire source as-is" (audit 3.17).
      const useFullTexture = image.w <= 0 || image.h <= 0;
      if (useFullTexture) {
        initialTexture = baseTexture;
        currentFrame = 0;
      } else {
        const cell = imageFrameRect(image, 0);
        const cropped = createCroppedBeatorajaTexture(baseTexture, cell);
        if (cropped !== undefined) {
          initialTexture = cropped;
          currentFrame = 0;
        }
      }
    }
    const sprite = new Sprite({ texture: initialTexture, alpha: 0 });
    this.container.addChild(sprite);
    if (hiddenCoverIds.has(group.id) || liftCoverIds.has(group.id) || group.offsets.includes(OFFSET_LANECOVER))
      this.laneCoverLayers.push(sprite);
    applyTextureFilterMode(baseTexture, group.filter);
    bindBeatorajaButton(sprite, image, this.pressButton);
    this.entries.push({
      kind: 'image',
      group,
      image,
      baseTexture,
      sprite,
      currentFrame,
      lastDisapearRatio: 1,
      dynamicCropTexture: undefined,
    });
  }

  /** Logs the per-skin construction summary and, when any destination matched nothing, the skipped ids. */
  private logBuildSummary(
    groups: ReadonlyArray<BeatorajaDestinationGroup>,
    tables: SkinElementTables,
    anchors: {
      noteAnchorId: BeatorajaImageId | undefined;
      bgaAnchorId: BeatorajaImageId | undefined;
      noteAnchorFound: boolean;
      songListAnchorFound: boolean;
      bgaAnchorCount: number;
    },
  ): void {
    const { imageById, imagesetById, valueById, textById } = tables;
    const { noteAnchorId, bgaAnchorId } = anchors;
    // Per-skin construction summary. `JSON.stringify` so devtools shows the full payload as a
    // selectable string (vs the collapsible tree `console.log(obj)` produces) — easier to copy
    // out and paste into a JSON formatter / a bug report.
    const counts = this.entries.reduce(
      (acc, entry) => {
        acc[entry.kind] += 1;
        return acc;
      },
      { image: 0, value: 0, text: 0 } as Record<ViewEntry['kind'], number>,
    );
    const noteAnchorConsumed = anchors.noteAnchorFound ? 1 : 0;
    const songListAnchorConsumed = anchors.songListAnchorFound ? 1 : 0;
    const bgaAnchorConsumed = anchors.bgaAnchorCount;
    const skipped =
      groups.length - this.entries.length - noteAnchorConsumed - songListAnchorConsumed - bgaAnchorConsumed;
    // eslint-disable-next-line no-console
    console.log(
      '[beatoraja-view] skin view built',
      JSON.stringify({
        canvas: { w: this.width, h: this.height },
        destinations: groups.length,
        image: { declared: imageById.size, mounted: counts.image },
        value: { declared: valueById.size, mounted: counts.value },
        text: { declared: textById.size, mounted: counts.text },
        skipped,
        noteAnchor: { id: noteAnchorId, index: this.noteLayerInsertIndex, found: anchors.noteAnchorFound },
        songListAnchor: {
          id: SONG_LIST_ANCHOR_ID,
          index: this.songListLayerInsertIndex,
          found: anchors.songListAnchorFound,
        },
        bgaAnchor: { id: bgaAnchorId, count: anchors.bgaAnchorCount },
      }),
    );
    if (skipped > 0) {
      const unmatchedIds = groups
        .filter(
          (group) =>
            group.id !== noteAnchorId &&
            group.id !== SONG_LIST_ANCHOR_ID &&
            group.id !== bgaAnchorId &&
            !imageById.has(group.id) &&
            !imagesetById.has(group.id) &&
            !valueById.has(group.id) &&
            !textById.has(group.id),
        )
        .map((group) => group.id);
      // eslint-disable-next-line no-console
      console.log(
        '[beatoraja-view] skipped destinations (no matching image/value/text)',
        JSON.stringify({
          count: skipped,
          ids: unmatchedIds.slice(0, 32),
          truncated: unmatchedIds.length > 32,
        }),
      );
    }
  }

  /** Runs one of the skin's custom events by id, whatever its condition says; nothing when it has none. */
  private runCustomEvent(id: number, args: readonly number[]): void {
    const context = this.renderContext;
    if (context === undefined) return;
    const { customEvents, customEventState } = this;
    runBeatorajaCustomEvent(customEvents, customEventState, id, args, context.lua, context.nowMs, this.runEvent);
  }

  /** An event a custom event runs by id that is none of the skin's own: a built-in button, stepped back below 0. */
  private readonly runEvent = (id: number, args: readonly number[]): void => {
    this.onButtonAction?.(id, { shift: (args[0] ?? 0) < 0, ctrl: false, alt: false });
  };

  /**
   * A click on a skin's button (`EventFactory.getEvent`): a Lua function and the skin's own events run here with the
   * step, 1 or -1, and any other id is the host's.
   */
  private readonly pressButton: BeatorajaButtonPress = (act, modifiers) => {
    const step = modifiers.shift ? -1 : 1;
    if (typeof act !== 'number') act.evaluate(this.renderContext?.lua, [step]);
    else if (act >= CUSTOM_EVENT_MIN) this.runCustomEvent(act, [step]);
    else this.onButtonAction?.(act, modifiers);
  };

  /** A drag on a slider: a Lua function takes the value here, and a rate is the host's to set. */
  private readonly writeSlider: BeatorajaSliderWrite = (writer, value) => {
    if (typeof writer === 'number') this.onSetRate?.(writer, value);
    else writer.evaluate(this.renderContext?.lua, [value]);
  };

  /**
   * Takes the chart image slot's texture as the host gives it this frame: a new one replaces the entry's base texture,
   * with a source rect of its own size, and none hides the entry.
   */
  private refreshChartImage(entry: SpriteEntry, syntheticId: number): void {
    const provided = this.chartImageProvider?.(syntheticId);
    const texture = provided === Texture.EMPTY ? undefined : provided;
    if (texture === entry.baseTexture) return;
    entry.baseTexture = texture;
    entry.currentFrame = -1;
    if (texture !== undefined) entry.image = makeSyntheticChartImage(syntheticId, texture.width, texture.height);
  }

  /** What the last {@link update} drew with, for what a scene draws into the skin itself (the song list). */
  get frameContext(): BeatorajaRenderContext | undefined {
    return this.renderContext;
  }

  /**
   * Re-sample every destination at `context.nowMs` and update the matching `Sprite` / `Text`. Call once per frame.
   */
  update(context: BeatorajaRenderContext): void {
    if (this.disposed) return;
    const luaContext = this.lua.buildLuaRuntimeContext(context);
    const renderContext: BeatorajaRenderContext = {
      ...context,
      lua: luaContext,
      getTimerStart: this.lua.getTimerStart,
    };
    this.renderContext = renderContext;
    // The skin's own timers, then its events (`Skin.updateCustomObjects`), before the destinations: those see this
    // frame's timers and what the events did. The timers live in the skin's Lua overlay.
    if (this.customTimers.length > 0) {
      evaluateBeatorajaCustomTimers(this.customTimers, this.customTimerState, luaContext, (id, value) => {
        luaContext.setTimer?.(id, value);
      });
    }
    if (this.customEvents.length > 0) {
      const { customEvents, customEventState } = this;
      evaluateBeatorajaCustomEvents(customEvents, customEventState, luaContext, context.nowMs, this.runEvent);
    }
    // Pass the skin's authored canvas height into the renderer so it can flip Y-UP dst rects
    // (libGDX origin at canvas bottom-left) into Pixi Y-DOWN screen coords. The view owns this
    // value (`skin.h`) — callers don't need to thread it through.
    const canvasHeight = this.height;
    // Entry renderers consume props synchronously. Keep the hidden sentinel separate from writable storage.
    let scratch: ReturnType<typeof destinationToSpriteProps> | undefined;
    for (const entry of this.entries) {
      const isText = entry.kind === 'text';
      const props = destinationToSpriteProps(entry.group, renderContext, canvasHeight, scratch, isText);
      if (props.visible) scratch = props;
      else this.runHiddenValue(entry, luaContext);
      this.clips.get(entry)?.mask.set(props.clip);
      switch (entry.kind) {
        case 'image':
          if (entry.chartImageId !== undefined) this.refreshChartImage(entry, entry.chartImageId);
          this.images.updateImageEntry(entry, renderContext, props);
          break;
        case 'value':
          this.numbers.updateValueEntry(entry, props, luaContext, context.resolveOffset, context.nowMs);
          break;
        case 'floatvalue':
          this.numbers.updateFloatValueEntry(entry, props, luaContext, context.resolveOffset, context.nowMs);
          break;
        case 'text':
          this.texts.updateTextEntry(entry, props, luaContext);
          break;
        case 'graph':
          this.graphs.updateGraphEntry(entry, props, luaContext, renderContext);
          break;
        case 'distribution-graph':
          this.graphs.updateDistributionGraphEntry(entry, props, renderContext);
          break;
        case 'bpmgraph':
          this.chartGraphs.updateBPMGraphEntry(entry, props, renderContext);
          break;
        case 'judgegraph':
          this.chartGraphs.updateJudgeGraphEntry(entry, props, renderContext);
          break;
        case 'gaugegraph':
          this.graphs.updateGaugeGraphEntry(entry, props, renderContext);
          break;
        case 'timingvisualizer':
          this.timingGraphs.updateTimingVisualizerEntry(entry, props);
          break;
        case 'hiterrorvisualizer':
          this.timingGraphs.updateHitErrorVisualizerEntry(entry, props);
          break;
        case 'timingdistribution':
          this.timingGraphs.updateTimingDistributionEntry(entry, props);
          break;
        case 'slider':
          this.graphs.updateSliderEntry(entry, props, luaContext, renderContext);
          break;
        case 'imageset':
          this.images.updateImagesetEntry(entry, renderContext, props, luaContext);
          break;
        case 'gauge':
          this.gauges.updateGaugeEntry(entry, props, renderContext);
          break;
        case 'pmchara':
          this.images.updatePmCharaEntry(entry, props, renderContext);
          break;
      }
    }
  }

  /**
   * Runs the Lua function behind a number, an image set or a text that is hidden this frame, by an op, its `draw`, its
   * timer or its alpha. beatoraja calls it before it looks at any of those (`SkinNumber.prepare`, `SkinFloat`,
   * `SkinImage`, `SkinText`), and a skin may follow the player's keys in the function of an unseen number (BniTHM's
   * result). It reads a graph's and a slider's only when they show.
   */
  private runHiddenValue(entry: ViewEntry, luaContext: BeatorajaLuaRuntimeContext): void {
    switch (entry.kind) {
      case 'value':
      case 'floatvalue':
        // beatoraja leaves out an object without an image altogether.
        if (entry.baseTexture !== undefined) this.lua.runFunction(entry.value.valueProperty, luaContext);
        break;
      case 'imageset':
        this.lua.runFunction(entry.element.valueProperty, luaContext);
        break;
      case 'text':
        if (entry.element.constantText === undefined) {
          this.lua.runFunction(entry.element.valueProperty, luaContext);
        }
        break;
      case 'image':
      case 'graph':
      case 'slider':
      case 'gauge':
      case 'bpmgraph':
      case 'judgegraph':
      case 'gaugegraph':
      case 'distribution-graph':
      case 'timingvisualizer':
      case 'timingdistribution':
      case 'hiterrorvisualizer':
      case 'pmchara':
        break;
    }
  }

  /**
   * The BGA's rect as of the last {@link update}, or none while the skin hides it. Of several, the one the skin draws
   * last: a dimmed full-screen BGA goes behind the BGA window.
   */
  bgaFrames(): readonly BeatorajaViewRect[] {
    const shown = this.shownBGA();
    return shown === undefined ? [] : [shown.rect];
  }

  private shownBGA(): { readonly anchor: BGAAnchor; readonly rect: BeatorajaViewRect } | undefined {
    if (this.renderContext === undefined) return undefined;
    for (const anchor of [...this.bgaAnchors].reverse()) {
      const props = destinationToSpriteProps(anchor.group, this.renderContext, this.height);
      if (props.visible) return { anchor, rect: { x: props.x, y: props.y, w: props.width, h: props.height } };
    }
    return undefined;
  }

  /**
   * The rects of the texts, numbers and graphs drawn over the BGA as of the last {@link update}. A text takes its
   * drawn width, a number its whole field and a graph its destination.
   */
  bgaReadouts(): readonly BeatorajaViewRect[] {
    const context = this.renderContext;
    const anchor = this.shownBGA()?.anchor ?? this.bgaAnchors.at(-1);
    if (anchor === undefined || context === undefined) return [];
    const rects: BeatorajaViewRect[] = [];
    for (const entry of this.entries.slice(anchor.entryIndex)) {
      // Images are the skin's frames and backdrops, most of them as large as the BGA itself.
      if (entry.kind === 'image' || entry.kind === 'imageset' || entry.kind === 'slider' || entry.kind === 'pmchara') {
        continue;
      }
      const props = destinationToSpriteProps(entry.group, context, this.height, undefined, entry.kind === 'text');
      if (!props.visible) continue;
      const { x, y, height: h } = props;
      let { width: w } = props;
      let left = x;
      if (entry.kind === 'text') {
        if (entry.text.text === '') continue;
        w = entry.text.width;
        left = x - entry.text.anchor.x * w;
      } else if (entry.kind === 'value' || entry.kind === 'floatvalue') {
        w *= entry.kind === 'value' ? entry.digitSprites.length : entry.slotSprites.length;
      }
      rects.push({ x: left, y, w, h });
    }
    return rects;
  }

  /** Tear down sprites and the container. Textures live on the cache (no `dispose()` by design). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseMovies();
    for (const entry of this.entries) {
      switch (entry.kind) {
        case 'image':
          entry.sprite.destroy({ children: false, texture: false, textureSource: false });
          entry.dynamicCropTexture = destroyTextureView(entry.dynamicCropTexture);
          break;
        case 'value':
          for (const sprite of entry.digitSprites) {
            sprite.destroy({ children: false, texture: false, textureSource: false });
          }
          break;
        case 'floatvalue':
          for (const sprite of entry.slotSprites) {
            sprite.destroy({ children: false, texture: false, textureSource: false });
          }
          break;
        case 'text':
          // Pixi `Text` owns an internal canvas-rendered texture not tracked by our texture cache —
          // destroy along with the node.
          entry.text.destroy({ children: false, texture: true, textureSource: true });
          entry.shadow?.destroy({ children: false, texture: true, textureSource: true });
          break;
        case 'graph':
          entry.sprite.destroy({ children: false, texture: false, textureSource: false });
          entry.dynamicCropTexture = destroyTextureView(entry.dynamicCropTexture);
          break;
        case 'distribution-graph':
          for (const sprite of entry.sprites) {
            sprite.destroy({ children: false, texture: false, textureSource: false });
          }
          break;
        case 'judgegraph':
        case 'gaugegraph':
        case 'timingvisualizer':
          entry.root.destroy({ children: true, texture: false, textureSource: false, context: true });
          break;
        case 'bpmgraph':
        case 'hiterrorvisualizer':
        case 'timingdistribution':
          entry.graphics.destroy({ children: false, texture: false, textureSource: false, context: true });
          break;
        case 'slider':
          entry.sprite.destroy({ children: false, texture: false, textureSource: false });
          break;
        case 'imageset':
          entry.sprite.destroy({ children: false, texture: false, textureSource: false });
          entry.dynamicCropTexture = destroyTextureView(entry.dynamicCropTexture);
          break;
        case 'gauge':
          for (const cell of entry.cells) {
            cell.destroy({ children: false, texture: false, textureSource: false });
          }
          break;
        case 'pmchara':
          this.images.disposePmCharaEntry(entry);
          entry.sprite.destroy({ children: false, texture: false, textureSource: false });
          break;
      }
    }
    this.entries.length = 0;
    for (const { slot, mask } of this.clips.values()) {
      mask.dispose();
      slot.destroy();
    }
    this.clips.clear();
    for (const slot of this.bgaSlots) slot.destroy();
    // Detach the clip mask reference before destroy so Pixi doesn't keep the (already-pending-
    // destruction) Graphics alive through the container's `mask` slot. Destroy the mask
    // explicitly — it doesn't appear in `entries[]` and would otherwise leak its
    // GraphicsContext / GPU buffer.
    this.container.mask = null;
    this.clipMask.destroy({ children: false, texture: false, textureSource: false, context: true });
    this.container.destroy({ children: false });
  }
}

/**
 * Inject a sentinel `dst[]` keyframe into the named anchor destination(s) so they survive
 * `normalizeBeatorajaDestinations` (which drops anything missing `dst[]`). Skin authors typically
 * write anchors as `{id = "notes", offset = N}` or `{id = "songlist"}` with no `dst` field — the
 * entry exists purely to mark a z-order slot, not to render anything. Inflating with a 0-sized
 * keyframe lets the normalizer keep it; the view consumes the anchor and never builds a sprite
 * for it.
 */
function ensureLayerAnchorDst(entry: unknown, anchorIds: ReadonlySet<BeatorajaImageId>): unknown {
  if (anchorIds.size === 0) return entry;
  if (entry === null || typeof entry !== 'object') return entry;
  const obj = entry as Record<string, unknown>;
  const id = obj.id;
  if (typeof id !== 'string' && typeof id !== 'number') return entry;
  if (!anchorIds.has(id)) return entry;
  if (Array.isArray(obj.dst) && obj.dst.length > 0) return entry;
  return { ...obj, dst: [{ time: 0, x: 0, y: 0, w: 0, h: 0 }] };
}
