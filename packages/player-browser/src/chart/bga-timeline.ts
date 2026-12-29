import type { BmsonBGAFrame } from '@be-music/player-engine/display';
import type { BGAOverflow } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import { collectBGASubRegions } from './bga-subregions.ts';
import {
  pickBGAOpacity,
  pickBGATint,
  type BGAOpacityTimelines,
  type BGATimelines,
  type ChartVideoFile,
  type TimingResolver,
  type VideoFilePlayback,
  buildBGATimelines,
  chartVideoFileKey,
  resolveChartVideoFile,
} from '@be-music/chart-model';
import { pickActiveBGACue as pickActiveCoreBGACue } from '@be-music/player-engine/display';

export interface BGACue {
  seconds: number;
  bmpKey: string | undefined;
}

export interface BGATextureLoadKeys {
  base: Set<string>;
  layer: Set<string>;
}

export function buildBGATimeline(
  chart: BeMusicJSON,
  resolver: TimingResolver,
): { base: BGACue[]; layer: BGACue[]; layer2: BGACue[]; poor: BGACue[] } {
  return toBrowserBGATimeline(buildBGATimelines(chart, resolver));
}

/**
 * The browser scenes' BGA cue lists from a chart's BGA timelines (`ResolvedChart.bga`): the base and POOR cues as is,
 * with independent layer channels (`07` / `0A`).
 */
export function toBrowserBGATimeline(timelines: BGATimelines): {
  base: BGACue[];
  layer: BGACue[];
  layer2: BGACue[];
  poor: BGACue[];
} {
  return {
    base: timelines.base.map(toBrowserBGACue),
    layer: timelines.layer.map(toBrowserBGACue),
    layer2: timelines.layer2.map(toBrowserBGACue),
    poor: timelines.poor.map(toBrowserBGACue),
  };
}

/** The cue that starts the video `chart` plays by itself (`#VIDEOFILE` or `#MOVIE`) at the head of the chart. */
export function chartVideoFileCue(chart: BeMusicJSON): BGACue | undefined {
  return resolveChartVideoFile(chart) === undefined ? undefined : { seconds: 0, bmpKey: chartVideoFileKey() };
}

export function collectBGATextureLoadKeys(
  chart: BeMusicJSON,
  timeline: { base: readonly BGACue[]; layer: readonly BGACue[]; layer2?: readonly BGACue[]; poor: readonly BGACue[] },
  poorBGAFallbackKey: string | undefined,
): BGATextureLoadKeys {
  const base = new Set<string>();
  const layer = new Set<string>();
  for (const cue of [...timeline.base, ...timeline.poor]) {
    if (cue.bmpKey) base.add(cue.bmpKey);
  }
  for (const cue of [...timeline.layer, ...(timeline.layer2 ?? [])]) {
    if (cue.bmpKey) layer.add(cue.bmpKey);
  }
  if (poorBGAFallbackKey) {
    base.add(poorBGAFallbackKey);
  }
  addReferencedSubRegionSources(chart, base);
  addReferencedSubRegionSources(chart, layer);
  return { base, layer };
}

/**
 * The cues of `cues` (sorted by time) a play of `[startSeconds, endSeconds]` shows: the one in force at its start and
 * those in it. A PRACTICE play of picked bars loads only their images (`prepareBGA`).
 */
export function clipBGACuesToWindow(
  cues: readonly BGACue[],
  window: { readonly startSeconds: number; readonly endSeconds: number },
): BGACue[] {
  let first = 0;
  for (let index = 0; index < cues.length; index += 1) if (cues[index]!.seconds <= window.startSeconds) first = index;
  return cues.slice(first).filter((cue, index) => index === 0 || cue.seconds <= window.endSeconds);
}

export function pickActiveBGAKey(cues: ReadonlyArray<BGACue>, seconds: number): string | undefined {
  return pickActiveBGACue(cues, seconds)?.bmpKey;
}

export function pickActiveBGACue(cues: ReadonlyArray<BGACue>, seconds: number): BGACue | undefined {
  return pickActiveCoreBGACue(cues, seconds);
}

function toBrowserBGACue(cue: { seconds: number; key?: string }): BGACue {
  return { seconds: cue.seconds, bmpKey: cue.key };
}

function addReferencedSubRegionSources(chart: BeMusicJSON, keys: Set<string>): void {
  const regions = collectBGASubRegions(chart);
  // Set iteration visits newly discovered dependencies too, and visits each key only once (including cycles).
  for (const key of keys) {
    const region = regions.get(key);
    if (region) keys.add(region.sourceBMP);
  }
}

export function isVideoExtension(path: string): boolean {
  const lower = path.toLowerCase();
  return /\.(mpg|mpeg|m1v|m2v|mp4|m4v|avi|mov|wmv|webm|mkv)$/u.test(lower);
}

/** Edge length of the BMS BGA canvas: every BGA rect on screen stands for this 256x256 image space. */
export const BMS_BGA_CANVAS_SIZE = 256;

export interface BGARect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where a still BGA image of `imageWidth` x `imageHeight` px lands inside the BGA `rect`, which stands for the 256x256
 * BMS canvas. An image whose long edge fits the canvas keeps its own pixel size on it, centered horizontally and
 * against the top edge — the BM98 convention LR2 and beatoraja (`BGImageProcessor`) follow — so a 256x161 frame leaves
 * an empty band at the bottom rather than being stretched. A larger image fills the whole rect, as in LR2 and
 * beatoraja. `origin` places a `#BGAxx` sub-region at its authored `dx dy` on the canvas instead of centering it.
 */
export function resolveBGAImageRect(
  imageWidth: number,
  imageHeight: number,
  rect: BGARect,
  origin?: { x: number; y: number },
  bgaMode?: 0 | 1 | 2,
): BGARect {
  if (bgaMode === 0) return { ...rect };
  if (bgaMode !== undefined && imageWidth > 0 && imageHeight > 0) {
    const scale = bgaMode === 2 ? 0.8 : 1;
    const w = (imageWidth * scale * rect.w) / BMS_BGA_CANVAS_SIZE;
    const h = (imageHeight * scale * rect.h) / BMS_BGA_CANVAS_SIZE;
    return { x: rect.x + (rect.w - w) / 2, y: rect.y, w, h };
  }
  if (!(imageWidth > 0) || !(imageHeight > 0) || Math.max(imageWidth, imageHeight) > BMS_BGA_CANVAS_SIZE) {
    return { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  }
  const scaleX = rect.w / BMS_BGA_CANVAS_SIZE;
  const scaleY = rect.h / BMS_BGA_CANVAS_SIZE;
  const canvasX = origin ? origin.x : Math.floor((BMS_BGA_CANVAS_SIZE - imageWidth) / 2);
  const canvasY = origin ? origin.y : 0;
  return {
    x: rect.x + canvasX * scaleX,
    y: rect.y + canvasY * scaleY,
    w: imageWidth * scaleX,
    h: imageHeight * scaleY,
  };
}

/**
 * Where a still BGA image larger than the overflow's base canvas lands when the chart lets the BGA overflow
 * (KaleidBeat's `#BGAOVERFLOW`): at its own scale against the base canvas the `rect` stands for, centred horizontally
 * and against the top edge, or centred both ways when it may spill upwards too. It may reach past `rect`, and nothing
 * clips it. `undefined` for an image that fits the base canvas, which is placed as usual.
 */
export function resolveOverflowBGAImageRect(
  imageWidth: number,
  imageHeight: number,
  rect: BGARect,
  overflow: BGAOverflow,
): BGARect | undefined {
  if (!(imageWidth > overflow.baseWidth || imageHeight > overflow.baseHeight)) return undefined;
  const w = (imageWidth * rect.w) / overflow.baseWidth;
  const h = (imageHeight * rect.h) / overflow.baseHeight;
  return { x: rect.x + (rect.w - w) / 2, y: overflow.up ? rect.y + (rect.h - h) / 2 : rect.y, w, h };
}

/** The BGA keys showing this frame, as `renderBGA` resolved them (`#SWBGA` frames already picked). */
export interface ActiveBGAKeys {
  opacity?: Record<keyof BGAOpacityTimelines, number>;
  tint?: Record<keyof BGAOpacityTimelines, number>;
  /** The chart's `#VIDEOFILE`, under every other plane. */
  videoFile?: string | undefined;
  base: string | undefined;
  layer: string | undefined;
  layer2?: string | undefined;
  /** Set only while a POOR is being shown. */
  poor: string | undefined;
  poorOverlays?: boolean;
}

/**
 * The `frame.bga` a skin that sets `drawsBGA` receives: the image behind each active key (`resolve` reads the base or
 * layer texture map), with `poorActive` set when a POOR image is there to show in place of the base and layer.
 */
export function buildSkinBGAFrame<Image>(
  keys: ActiveBGAKeys,
  resolve: (key: string, track: 'base' | 'layer', tint?: number) => Image | undefined,
  subRegionOrigins?: ReadonlyMap<string, { x: number; y: number }>,
): {
  videoFile?: Image;
  base?: Image;
  layer?: Image;
  layer2?: Image;
  poor?: Image;
  poorActive: boolean;
  poorOverlays?: boolean;
  opacity?: Record<keyof BGAOpacityTimelines, number>;
  origins?: Partial<Record<keyof BGAOpacityTimelines, { x: number; y: number }>>;
} {
  const image = (key: string, map: 'base' | 'layer', plane: keyof BGAOpacityTimelines): Image | undefined =>
    keys.tint ? resolve(key, map, keys.tint[plane]) : resolve(key, map);
  const videoFile = keys.videoFile !== undefined ? resolve(keys.videoFile, 'base') : undefined;
  const base = keys.base !== undefined ? image(keys.base, 'base', 'base') : undefined;
  const layer = keys.layer !== undefined ? image(keys.layer, 'layer', 'layer') : undefined;
  const layer2 = keys.layer2 !== undefined ? image(keys.layer2, 'layer', 'layer2') : undefined;
  // POOR images decode like the base (no chroma key), so they live in the base map.
  const poor = keys.poor !== undefined ? image(keys.poor, 'base', 'poor') : undefined;
  const origins: Partial<Record<keyof BGAOpacityTimelines, { x: number; y: number }>> = {};
  for (const track of ['base', 'layer', 'layer2', 'poor'] as const) {
    const key = keys[track];
    const origin = key !== undefined ? subRegionOrigins?.get(key) : undefined;
    if (origin !== undefined) origins[track] = origin;
  }
  return {
    ...(videoFile !== undefined ? { videoFile } : {}),
    ...(base !== undefined ? { base } : {}),
    ...(layer !== undefined ? { layer } : {}),
    ...(layer2 !== undefined ? { layer2 } : {}),
    ...(poor !== undefined ? { poor } : {}),
    poorActive: poor !== undefined,
    ...(Object.keys(origins).length > 0 ? { origins } : {}),
    ...(keys.opacity !== undefined ? { opacity: keys.opacity } : {}),
    ...(keys.poorOverlays ? { poorOverlays: true } : {}),
  };
}

/** One stage of a stitched NONSTOP chart as its BGA needs it (`NonstopStitchStage` from `@be-music/player-engine/course`). */
export interface NonstopBGAStage {
  bgaOpacity?: BGAOpacityTimelines;
  poorBGAMode?: 0 | 1 | 2;
  windowStart: number;
  windowEnd: number;
  bmpKeys: readonly string[];
  bgaFadeIn?: { start: number; end: number };
  bgaFadeOut?: { start: number; end: number };
  /** The stage's `#VIDEOFILE` or `#MOVIE`, which starts at the stage's own time 0 and runs at its rate. */
  videoFile?: ChartVideoFile;
  placement?: { readonly offsetSeconds: number; readonly rate: number };
}

/**
 * A stage's own base, layer and POOR BGA cues, the stitched timeline's cues split by the stage that owns each BMP key.
 */
export interface NonstopStageBGATimeline {
  videoFile?: BGACue;
  base: BGACue[];
  layer: BGACue[];
  layer2?: BGACue[];
  poor: BGACue[];
}

/**
 * Splits a stitched NONSTOP chart's base, layer and POOR BGA cues by stage (its stitched BMP keys are per stage), as
 * LR2 keeps a base, layer and POOR image per stage (OpenLR2 `LR2f.cpp` L12726-L12780). A cue that clears a layer (no
 * key) goes to the stage whose window it falls in.
 *
 * LR2 draws one stage's three images each frame: `LR2body.exe` 0x4350df picks the stage by the crossfade weights
 * (`bgaMixer`) and copies its base, layer and POOR image into the ones it draws, so a miss shows the POOR image of the
 * stage on screen, never a `#BMP00` fallback. The scenes draw each stage's stack at its crossfade opacity instead of
 * picking one at random, and a stage's POOR image replaces that stage's base and layer.
 */
export function splitNonstopBGATimeline(
  timeline: { base: readonly BGACue[]; layer: readonly BGACue[]; layer2?: readonly BGACue[]; poor?: readonly BGACue[] },
  stages: readonly NonstopBGAStage[],
): NonstopStageBGATimeline[] {
  const stageOfKey = new Map<string, number>();
  stages.forEach((stage, index) => stage.bmpKeys.forEach((key) => stageOfKey.set(key, index)));
  const stageAt = (seconds: number): number => {
    const index = stages.findIndex((stage) => seconds < stage.windowEnd);
    return index < 0 ? stages.length - 1 : index;
  };
  const split = stages.map((stage, index): NonstopStageBGATimeline => ({
    ...(stage.videoFile !== undefined
      ? {
          videoFile: {
            seconds: stage.placement?.offsetSeconds ?? stage.windowStart,
            bmpKey: chartVideoFileKey(index),
          },
        }
      : {}),
    base: [],
    layer: [],
    layer2: [],
    poor: [],
  }));
  for (const track of ['base', 'layer', 'layer2', 'poor'] as const) {
    for (const cue of timeline[track] ?? []) {
      const stage = (cue.bmpKey !== undefined ? stageOfKey.get(cue.bmpKey) : undefined) ?? stageAt(cue.seconds);
      split[stage]?.[track]?.push(cue);
    }
  }
  return split;
}

/**
 * How opaque a NONSTOP stage's BGA is at `seconds`: fully inside its window, fading in over the 3 s before it and out
 * over the 3 s after it, linearly as LR2 mixes its stage BGA layers (OpenLR2 L27047-L27052).
 */
export function resolveNonstopBGAAlpha(stage: NonstopBGAStage, seconds: number): number {
  const ramp = (window: { start: number; end: number }): number =>
    window.end > window.start ? Math.min(1, Math.max(0, (seconds - window.start) / (window.end - window.start))) : 1;
  if (seconds < stage.windowStart) return stage.bgaFadeIn !== undefined ? ramp(stage.bgaFadeIn) : 0;
  if (seconds >= stage.windowEnd) return stage.bgaFadeOut !== undefined ? 1 - ramp(stage.bgaFadeOut) : 0;
  return 1;
}

/**
 * Whether a miss layer shows at `seconds`: from the last miss (`missSeconds`, on the same second clock) for
 * `durationSeconds`, whatever is judged in between, as `BGAProcessor.drawBGA` draws it for `misslayerDuration` ms from
 * `misslayertime`. The shared built-in/LR2 renderer supplies pause-aware elapsed seconds. A later miss restarts the window.
 */
export function isMissLayerShown(missSeconds: number | undefined, seconds: number, durationSeconds: number): boolean {
  return missSeconds !== undefined && seconds >= missSeconds && seconds - missSeconds < durationSeconds;
}

/** One BGA stack to draw: its base and layer cues (and a POOR image in place of them) at `alpha`. */
export interface BGAStack {
  bgaMode?: 0 | 1 | 2;
  tint?: Record<keyof BGAOpacityTimelines, number>;
  opacity?: Record<keyof BGAOpacityTimelines, number>;
  poorOverlays?: boolean;
  alpha: number;
  /** The chart's own video, once it has started ({@link placeChartVideo} decides where it goes). */
  videoFileCue?: BGACue;
  baseCue: BGACue | undefined;
  layerCue: BGACue | undefined;
  layer2Cue?: BGACue | undefined;
  /** Set only while a POOR is being shown and the stack has a POOR cue. */
  poorKey?: string | undefined;
  /** Explicit engine frame start for a conditional POOR movie. */
  poorCue?: BGACue;
}

/** What {@link resolveBGAStacks} reads: the chart's cues, a stitched NONSTOP chart's stages and the BGA rect's flags. */
export interface BGAStacksInput {
  bgaMode?: 0 | 1 | 2;
  stageBGAMode?: (windowStart: number) => 0 | 1 | 2 | undefined;
  bmsonBGA?: BmsonBGAFrame;
  noPoor?: boolean;
  poorBGAMode?: 0 | 1 | 2;
  /** The chart's cues; its POOR cues, when given, are picked during a POOR. */
  timeline: {
    videoFile?: BGACue;
    base: readonly BGACue[];
    layer: readonly BGACue[];
    layer2?: readonly BGACue[];
    poor?: readonly BGACue[];
    opacity?: BGAOpacityTimelines;
  };
  /** A stitched NONSTOP chart's stages and their own cues (`splitNonstopBGATimeline`), in stage order. */
  nonstop?: { stages: readonly NonstopBGAStage[]; timelines: readonly NonstopStageBGATimeline[] } | undefined;
  /** The cue clock in chart seconds. */
  seconds: number;
  noBase?: boolean;
  noLayer?: boolean;
  /** A POOR is being shown. */
  inPoorWindow: boolean;
}

/**
 * The BGA stacks to draw at `seconds`: the chart's base and layer cues at full opacity, or for a stitched NONSTOP chart
 * each stage's own cues (and, during a POOR, its own POOR image) at the opacity of its crossfade
 * ({@link resolveNonstopBGAAlpha}), earlier stages first. Every skin family draws a NONSTOP chart's BGA from these.
 */
export function resolveBGAStacks(input: BGAStacksInput): BGAStack[] {
  const { seconds } = input;
  const pick = (
    timeline: {
      videoFile?: BGACue;
      base: readonly BGACue[];
      layer: readonly BGACue[];
      layer2?: readonly BGACue[];
      poor?: readonly BGACue[];
    },
    alpha: number,
    mode: 0 | 1 | 2 = 0,
    opacity?: BGAOpacityTimelines,
    stage?: number,
    bgaMode?: 0 | 1 | 2,
  ): BGAStack => {
    const stack: BGAStack = {
      ...(bgaMode !== undefined ? { bgaMode } : {}),
      ...(opacity !== undefined
        ? {
            opacity: {
              base: pickBGAOpacity(opacity.base, seconds),
              layer: pickBGAOpacity(opacity.layer, seconds),
              layer2: pickBGAOpacity(opacity.layer2, seconds),
              poor: pickBGAOpacity(opacity.poor, seconds),
            },
          }
        : {}),
      ...(opacity !== undefined &&
      [opacity.base, opacity.layer, opacity.layer2, opacity.poor].some((cues) =>
        cues.some((cue) => cue.tint !== undefined),
      )
        ? {
            tint: {
              base: pickBGATint(opacity.base, seconds),
              layer: pickBGATint(opacity.layer, seconds),
              layer2: pickBGATint(opacity.layer2, seconds),
              poor: pickBGATint(opacity.poor, seconds),
            },
          }
        : {}),
      alpha,
      ...(timeline.videoFile !== undefined && timeline.videoFile.seconds <= seconds && !input.noBase
        ? { videoFileCue: timeline.videoFile }
        : {}),
      baseCue: input.noBase ? undefined : pickActiveBGACue(timeline.base, seconds),
      layerCue: input.noLayer ? undefined : pickActiveBGACue(timeline.layer, seconds),
      ...(timeline.layer2 !== undefined
        ? { layer2Cue: input.noLayer ? undefined : pickActiveBGACue(timeline.layer2, seconds) }
        : {}),
      ...(mode === 1 ? { poorOverlays: true } : {}),
      ...(input.inPoorWindow && !input.noPoor && mode !== 2 && timeline.poor !== undefined
        ? { poorKey: pickActiveBGAKey(timeline.poor, seconds) }
        : {}),
    };
    const frame = input.nonstop === undefined || input.bmsonBGA?.stage === stage ? input.bmsonBGA : undefined;
    if (frame?.plane === 'layer' && !input.noLayer) {
      stack.layerCue = { seconds: frame.frameStartSeconds, bmpKey: frame.key };
    } else if (frame?.plane === 'poor' && !input.noPoor && mode !== 2) {
      stack.poorKey = frame.key;
      stack.poorCue = { seconds: frame.frameStartSeconds, bmpKey: frame.key };
    }
    return stack;
  };
  const nonstop = input.nonstop;
  if (nonstop === undefined)
    return [pick(input.timeline, 1, input.poorBGAMode, input.timeline.opacity, undefined, input.bgaMode)];
  return nonstop.stages.flatMap((stage, index) => {
    const timeline = nonstop.timelines[index];
    const alpha = resolveNonstopBGAAlpha(stage, seconds);
    return timeline !== undefined && alpha > 0
      ? [pick(timeline, alpha, stage.poorBGAMode, stage.bgaOpacity, index, input.stageBGAMode?.(stage.windowStart))]
      : [];
  });
}

/**
 * Puts the chart's own video in its place in `stack`. A `#VIDEOFILE` stays under every image (`videoFileCue`). A `#MOVIE`
 * becomes the base image, unless the base shows a video of its own, which goes before it. A video that did not load is
 * left out, and the images show as in a chart without one.
 */
export function placeChartVideo(
  stack: BGAStack,
  videos: { playbackOf(key: string): VideoFilePlayback | undefined; has(key: string): boolean },
): BGAStack {
  const { videoFileCue, ...images } = stack;
  if (videoFileCue?.bmpKey === undefined) return stack;
  const playback = videos.playbackOf(videoFileCue.bmpKey);
  if (playback?.command === 'VIDEOFILE') return stack;
  const baseKey = stack.baseCue?.bmpKey;
  if (playback === undefined || (baseKey !== undefined && videos.has(baseKey))) return images;
  return { ...images, baseCue: videoFileCue };
}
