import { resolveChartOptionsAt, resolveVideoFilePosition } from '@be-music/chart-model';
import { keyBoundBGAResourceKey } from '../../chart/key-bound-bga.ts';
import { canDrawBGAPixelsOnGPU, drawBGAPixelsOnGPU } from '../../media/bga-gpu-pixels.ts';
import { isColorKeyVideoCanvas } from '../../media/color-key-video.ts';
import type { BGAFeed } from '../../media/bga-camera.ts';
import { fitBGACameraRect } from '../../media/bga-camera-fit.ts';
/**
 * The chart's BGA on the built-in and LR2 play screens: composites the base, layer and POOR
 * images (or a stitched NONSTOP chart's per-stage stacks) into the skin's BGA rects, or hands them to a Be-Music Skin
 * that composites the BGA itself, and keeps the BGA videos playing in step with their cues.
 *
 * The functions read and write the scene's state through {@link BGARendererContext}; the play view passes itself.
 */

import { DEFAULT_POOR_BGA_DISPLAY_SECONDS, type KeyBoundBGAFrame } from '@be-music/player-engine/display';
import { Texture, type Sprite } from 'pixi.js';
import {
  buildSkinBGAFrame,
  pickActiveBGACue,
  isMissLayerShown,
  placeChartVideo,
  resolveBGAImageRect,
  resolveOverflowBGAImageRect,
  resolveBGAStacks as resolveBGAStacksOf,
  type BGACue,
  type BGAStack,
} from '../../chart/bga-timeline.ts';
import type { PlaySessionOptions } from '../../session/play/play-options.ts';
import type { ChildPool } from '../../stage/pixi-utils.ts';
import { setTextureSmoothing } from '../../stage/smooth-texture.ts';
import type { BeMusicGameplayBinding } from '../../skin/be-music/binding.ts';
import type { BeMusicImage } from '../../skin/be-music/types.ts';
import type { PlayfieldBGATarget, PlayfieldSkin, PlayFrame } from '../types.ts';
import type { PlayfieldRuntime } from './playfield/context.ts';

/** A plane of the BGA; `videoFile` is the chart's `#VIDEOFILE`, under the rest. */
type BGATrack = 'videoFile' | 'base' | 'layer' | 'layer2' | 'poor';

/** The view's members the BGA passes use: a play view's members of these names. */
export interface BGARendererContext {
  readonly play: PlayfieldRuntime;
  readonly options: Readonly<Pick<PlaySessionOptions, 'bga' | 'nonstop' | 'replay'>>;
  /** The frame being drawn: AUTO may be switched, and the play paused, while it runs. */
  readonly playFrame: Pick<PlayFrame, 'autoPlay' | 'stage'>;
  readonly playfieldSkin: PlayfieldSkin;
  readonly bgaLayerPool: ChildPool;
  readonly bgaTargetsScratch: PlayfieldBGATarget[];
  readonly skinBinding: BeMusicGameplayBinding | undefined;
  readonly skinBGACrops: Map<Texture, ImageBitmap | null>;
}

/**
 * Composites the chart's BGA into the skin's BGA rectangles (`PlayfieldSkin.bgaTargets`; the default-family BGA
 * rectangle unless a skin supplies its own). The tracks stack from back to front: the chart's `#VIDEOFILE`, base (channel
 * 04 / bmson `bga.events`, or the chart's `#MOVIE`), layer
 * (channel 07 / bmson `layerEvents`), second overlay (channel 0A), and a POOR override (channel 06 / `poorEvents`) that briefly replaces the
 * base while the player is inside the POOR-judgement window (`DEFAULT_POOR_BGA_DISPLAY_SECONDS`).
 *
 * The renderer is idempotent per frame — it tears down any existing sprites and rebuilds from the active cues, so cue
 * switches show up the next frame without explicit dirty tracking.
 */
/**
 * `cueSeconds` picks which BGA cue is active; `seconds` is the true clock that plays the cue (movie offsets, SWBGA
 * frames). They differ only past an LR2 negative-BPM reversal, where the event pump stops firing new BGA cues but a
 * movie that is already playing keeps running.
 */
const maskedBGASprites = new WeakMap<ChildPool, Sprite[]>();

export function renderBGA(ctx: BGARendererContext, seconds: number, cueSeconds: number = seconds): void {
  const masked = maskedBGASprites.get(ctx.bgaLayerPool);
  if (masked) {
    for (const sprite of masked) sprite.mask = null;
    masked.length = 0;
  }
  ctx.bgaLayerPool.begin();
  ctx.bgaTargetsScratch.length = 0;
  // The camera, else an LRX chart's composited BGA (plugout's transforms and layers 203 / 204).
  const camera = ctx.play.bgaCamera ?? (ctx.options.bga !== 'OFF' ? ctx.play.lrxBGA : undefined);
  if (camera !== undefined) {
    renderCameraBGA(ctx, camera);
    return;
  }
  // Honor the LR2 panel-1 BGA toggle (`#SRC_BUTTON,type=72`). - `'OFF'` → never render - `'AUTOPLAY_ONLY'` → render
  // only when autoplay is on - `'ON'` (default) → render whenever the chart has BGA
  const bgaMode = ctx.options.bga ?? 'ON';
  if (bgaMode === 'OFF') {
    ctx.bgaLayerPool.end();
    return;
  }
  if (bgaMode === 'AUTOPLAY_ONLY' && ctx.playFrame.autoPlay !== true) {
    ctx.bgaLayerPool.end();
    return;
  }
  if (!ctx.play.hasBGA) {
    ctx.bgaLayerPool.end();
    return;
  }
  // Render into EVERY rectangle the skin reports this frame (a DP LR2 skin can show several at once).
  const visibleBGAs = ctx.bgaTargetsScratch;
  ctx.playfieldSkin.bgaTargets(visibleBGAs);
  if (visibleBGAs.length === 0) {
    ctx.bgaLayerPool.end();
    return;
  }
  // Drive video BGA playback once per frame (not per-rect) — base / layer cues are global to the chart, every rect
  // shows the same source video. Picking the first visible entry's `noBase` / `noLayer` flags as the controlling ones
  // is fine in practice: the LR2 default skin uses identical flags on every rect, and a future skin that mixes them
  // per-rect would still get a consistent global playback state from this single sync point.
  const controllingBGA = visibleBGAs[0]!;
  const inPoorWindow =
    (ctx.options.nonstop !== undefined || ctx.play.poorBGAMode !== 2) &&
    !controllingBGA.noPoor &&
    (ctx.play.engineFrame?.bmsonBGA?.plane === 'poor' ||
      isMissLayerShown(ctx.play.lastPoorAt / 1000, ctx.play.playClock() / 1000, DEFAULT_POOR_BGA_DISPLAY_SECONDS));
  // A stitched NONSTOP chart shows one BGA stack per stage, crossfading at the seams; any other chart one stack.
  const stacks = resolveBGAStacks(
    ctx,
    cueSeconds,
    controllingBGA.noBase === true,
    controllingBGA.noLayer === true,
    inPoorWindow,
  );
  const leading = stacks.reduce<(typeof stacks)[number] | undefined>(
    (best, stack) => (best === undefined || stack.alpha >= best.alpha ? stack : best),
    undefined,
  );
  let poorKey = ctx.play.nonstopBGATimelines !== undefined ? leading?.poorKey : undefined;
  if (inPoorWindow && ctx.play.nonstopBGATimelines === undefined) {
    poorKey = leading?.poorKey;
  }
  // BMP00 fallback: when no explicit POOR cue is active but the chart has a `#BMP00` (and no `#POORBGA 2`),
  // paint BMP00 during the miss window. Capped at the first authored POOR cue's chart-time so a chart that does
  // eventually author POOR isn't permanently stuck on the placeholder.
  if (
    inPoorWindow &&
    poorKey === undefined &&
    ctx.play.engineFrame?.bmsonBGA?.plane !== 'poor' &&
    ctx.play.poorBGAFallbackKey !== undefined &&
    cueSeconds < ctx.play.poorBGAFallbackUntilSeconds
  ) {
    poorKey = ctx.play.poorBGAFallbackKey;
  }
  if (ctx.play.nonstopBGATimelines === undefined && stacks[0] !== undefined) stacks[0].poorKey = poorKey;
  const keyBound = ctx.play.engineFrame?.keyBoundBGA;
  const keyBoundKey = keyBound ? keyBoundBGAResourceKey(keyBound.definitionId, keyBound.bmpKey) : undefined;
  if (ctx.play.audioContextStartTime !== 0) {
    syncBGAVideos(ctx, stacks, keyBound, keyBoundKey, controllingBGA, seconds, cueSeconds);
  }

  const binding = ctx.skinBinding;
  if (binding?.drawsBGA) {
    handBGAToSkin(ctx, binding, stacks, leading, keyBoundKey, controllingBGA);
    return;
  }

  for (const bga of visibleBGAs) {
    drawBGATarget(ctx, bga, stacks, keyBoundKey, leading);
  }
  ctx.bgaLayerPool.end();
}

/** Starts, steers and retires the BGA videos so the active cues of every stack (and a key-bound BGA) play. */
function syncBGAVideos(
  ctx: BGARendererContext,
  stacks: ReadonlyArray<BGAStack>,
  keyBound: KeyBoundBGAFrame | undefined,
  keyBoundKey: string | undefined,
  controllingBGA: PlayfieldBGATarget,
  seconds: number,
  cueSeconds: number,
): void {
  const requests = new Map<string, { track: BGATrack; cue: BGACue; playbackRate?: number }>();
  const add = (track: BGATrack, cue: BGACue | undefined) => {
    if (cue?.bmpKey === undefined) return;
    // Stitched stages own disjoint BMP namespaces. The cue key keeps a stage's slot stable while its
    // crossfade weight passes the leading stage or earlier stacks disappear from the visible list.
    const slot = ctx.play.nonstopBGATimelines === undefined ? track : `${track}:${cue.bmpKey}`;
    const frame = ctx.play.engineFrame?.bmsonBGA;
    requests.set(slot, {
      track,
      cue,
      ...(frame?.key === cue.bmpKey && (frame.plane === 'poor' ? track === 'poor' : track === 'layer')
        ? { playbackRate: frame.playbackRate }
        : {}),
    });
  };
  for (const stack of stacks) {
    add('videoFile', stack.videoFileCue);
    add('base', stack.baseCue);
    add('layer', stack.layerCue);
    add('layer2', stack.layer2Cue);
    if (stack.poorKey !== undefined) {
      const timelines = ctx.play.nonstopBGATimelines ?? [ctx.play.bgaTimeline];
      const poorCue = timelines
        .map((timeline) => pickActiveBGACue(timeline.poor, cueSeconds))
        .find((cue) => cue?.bmpKey === stack.poorKey);
      add('poor', {
        bmpKey: stack.poorKey,
        seconds: stack.poorCue?.seconds ?? poorCue?.seconds ?? resolvePoorFallbackStart(ctx, seconds),
      });
    }
  }
  if (keyBound && keyBoundKey && !controllingBGA.noLayer)
    requests.set('key-bound', {
      track: 'layer2',
      cue: { bmpKey: keyBoundKey, seconds: keyBound.frameStartSeconds },
      playbackRate: keyBound.playbackRate,
    });
  // Retire departed cues before starting their replacements, including aliases that share a video handle.
  for (const [slot, previous] of Object.entries(ctx.play.bgaActiveVideos)) {
    if (requests.has(slot)) continue;
    if (previous) {
      const video = ctx.play.bgaVideos.get(previous.key)?.video;
      if (video && !video.paused) video.pause();
    }
    delete ctx.play.bgaActiveVideos[slot];
  }
  for (const [slot, { track, cue, playbackRate }] of requests)
    syncBGAVideo(ctx, track, cue, seconds, slot, playbackRate);
}

/** Hands the BGA images to a skin that composites the BGA itself, leaving the BGA layer empty. */
function handBGAToSkin(
  ctx: BGARendererContext,
  binding: BeMusicGameplayBinding,
  stacks: ReadonlyArray<BGAStack>,
  leading: BGAStack | undefined,
  keyBoundKey: string | undefined,
  controllingBGA: PlayfieldBGATarget,
): void {
  // The skin composites the BGA itself: hand it the images and leave the BGA layer empty.
  const skinFrame = (stack: BGAStack) => ({
    ...(stack.bgaMode !== undefined ? { bgaMode: stack.bgaMode } : {}),
    ...buildSkinBGAFrame(
      {
        videoFile: stack.videoFileCue?.bmpKey,
        base: stack.baseCue?.bmpKey !== undefined ? resolveBGAFrameKey(ctx, stack.baseCue.bmpKey) : undefined,
        layer:
          stack.layerCue?.bmpKey !== undefined ? resolveBGAFrameKey(ctx, stack.layerCue.bmpKey, 'layer') : undefined,
        layer2:
          stack.layer2Cue?.bmpKey !== undefined ? resolveBGAFrameKey(ctx, stack.layer2Cue.bmpKey, 'layer2') : undefined,
        poor: stack.poorKey !== undefined ? resolveBGAFrameKey(ctx, stack.poorKey, 'poor') : undefined,
        poorOverlays: stack.poorOverlays,
        opacity: stack.opacity,
        tint: stack.tint,
      },
      (key, track, tint) =>
        tintSkinBGAImage(
          resolveSkinBGAImage(
            ctx,
            (track === 'layer' ? ctx.play.bgaLayerTextures : ctx.play.bgaTextures).get(key),
            ctx.play.bgaSubRegionOrigins?.has(key),
            stack.bgaMode !== undefined,
          ),
          tint,
        ),
      ctx.play.bgaSubRegionOrigins,
    ),
  });
  const frame = leading !== undefined ? skinFrame(leading) : { poorActive: false };
  binding.setBGA({
    ...frame,
    ...(ctx.play.nonstopBGATimelines !== undefined || (keyBoundKey !== undefined && !controllingBGA.noLayer)
      ? {
          stacks: [
            ...stacks.map((stack) => ({ ...skinFrame(stack), alpha: stack.alpha })),
            ...(keyBoundKey !== undefined && !controllingBGA.noLayer
              ? [
                  {
                    layer: resolveSkinBGAImage(
                      ctx,
                      ctx.play.bgaLayerTextures.get(keyBoundKey),
                      ctx.play.bgaSubRegionOrigins.has(keyBoundKey),
                    ),
                    origins: { layer: ctx.play.bgaSubRegionOrigins.get(keyBoundKey) ?? { x: 0, y: 0 } },
                    bgaMode: leading?.bgaMode,
                    poorActive: false,
                    alpha: 1,
                  },
                ]
              : []),
          ],
        }
      : {}),
  });
  ctx.bgaLayerPool.end();
}

/** Draws every stack (and a key-bound BGA) into one of the skin's BGA rects over a black backdrop. */
function drawBGATarget(
  ctx: BGARendererContext,
  bga: PlayfieldBGATarget,
  stacks: ReadonlyArray<BGAStack>,
  keyBoundKey: string | undefined,
  leading: BGAStack | undefined,
): void {
  if (bga.w <= 0 || bga.h <= 0) return;
  const imageCanvas = bga.preserveVideoAspect && bga.w !== bga.h ? fitBGACameraRect(1, 1, bga) : bga;
  const backdrop = ctx.bgaLayerPool.acquireSprite();
  backdrop.texture = Texture.WHITE;
  backdrop.label = 'bga/background';
  backdrop.position.set(bga.x, bga.y);
  backdrop.width = bga.w;
  backdrop.height = bga.h;
  bga.applyToSprite(backdrop);
  backdrop.tint = 0x000000;
  const drawLayer = (
    key: string | undefined,
    textures: ReadonlyMap<string, Texture>,
    layerName: BGATrack,
    alpha = 1,
    overlay = false,
    tint = 0xffffff,
    placementMode?: 0 | 1 | 2,
  ): void =>
    drawBGALayer(ctx, bga, imageCanvas, backdrop, key, textures, layerName, alpha, overlay, tint, placementMode);
  for (const stack of stacks) {
    // The images over a `#VIDEOFILE` have their black keyed out, so they leave out the black canvas around them too.
    const overVideo = stack.videoFileCue !== undefined;
    drawLayer(
      stack.videoFileCue?.bmpKey,
      ctx.play.bgaTextures,
      'videoFile',
      stack.alpha,
      false,
      undefined,
      stack.bgaMode,
    );
    if (stack.poorKey && !stack.poorOverlays) {
      // POOR uses base-mode decoding (no chroma key) since it replaces the stack's base+layer composite during its
      // window. Conditional bmson frames supply their exact source-frame origin; ordinary POOR keeps its
      // existing static fallback when it has no explicit frame clock.
      drawLayer(
        stack.poorKey,
        ctx.play.bgaTextures,
        'poor',
        stack.alpha * (stack.opacity?.poor ?? 1),
        overVideo,
        stack.tint?.poor,
        stack.bgaMode,
      );
      continue;
    }
    drawLayer(
      stack.baseCue?.bmpKey,
      ctx.play.bgaTextures,
      'base',
      stack.alpha * (stack.opacity?.base ?? 1),
      overVideo,
      stack.tint?.base,
      stack.bgaMode,
    );
    // Layer track is composited on top with black→transparent so the base track shows through where the
    // foreground BMP is empty.
    drawLayer(
      stack.layerCue?.bmpKey,
      ctx.play.bgaLayerTextures,
      'layer',
      stack.alpha * (stack.opacity?.layer ?? 1),
      false,
      stack.tint?.layer,
      stack.bgaMode,
    );
    drawLayer(
      stack.layer2Cue?.bmpKey,
      ctx.play.bgaLayerTextures,
      'layer2',
      stack.alpha * (stack.opacity?.layer2 ?? 1),
      false,
      stack.tint?.layer2,
      stack.bgaMode,
    );
    if (stack.poorKey && stack.poorOverlays)
      drawLayer(
        stack.poorKey,
        ctx.play.bgaTextures,
        'poor',
        stack.alpha * (stack.opacity?.poor ?? 1),
        true,
        stack.tint?.poor,
        stack.bgaMode,
      );
  }
  if (keyBoundKey && !bga.noLayer)
    drawLayer(keyBoundKey, ctx.play.bgaLayerTextures, 'layer2', 1, true, undefined, leading?.bgaMode);
}

/** Draws one BGA track's image into a BGA rect, placed as the chart's mode and the image's size call for. */
function drawBGALayer(
  ctx: BGARendererContext,
  bga: PlayfieldBGATarget,
  imageCanvas: PlayfieldBGATarget | { x: number; y: number; w: number; h: number },
  backdrop: Sprite,
  key: string | undefined,
  textures: ReadonlyMap<string, Texture>,
  layerName: BGATrack,
  alpha: number,
  overlay: boolean,
  tint: number,
  placementMode: 0 | 1 | 2 | undefined,
): void {
  if (!key) return;
  const resolvedKey = resolveBGAFrameKey(ctx, key, layerName);
  const texture = textures.get(resolvedKey);
  if (!texture) return;
  setTextureSmoothing(texture, bga.smooth === true);
  // The rect stands for the 256x256 BMS canvas: an image that fits it keeps its pixel size there, centered
  // horizontally and top-aligned (a 256x161 frame leaves a band at the bottom), while a larger image or a
  // video fills the rect, as LR2 and beatoraja do.
  const placed =
    placementMode !== undefined
      ? resolveBGAImageRect(texture.frame.width, texture.frame.height, bga, undefined, placementMode)
      : ctx.play.bgaVideos.has(resolvedKey) && !ctx.play.bgaSubRegionOrigins.has(resolvedKey)
        ? bga.preserveVideoAspect
          ? (() => {
              const scale = Math.min(bga.w / texture.width, bga.h / texture.height);
              const w = texture.width * scale;
              const h = texture.height * scale;
              return { x: bga.x + (bga.w - w) / 2, y: bga.y + (bga.h - h) / 2, w, h };
            })()
          : bga
        : ((ctx.play.bgaOverflow !== undefined && !ctx.play.bgaSubRegionOrigins.has(resolvedKey)
            ? resolveOverflowBGAImageRect(texture.frame.width, texture.frame.height, imageCanvas, ctx.play.bgaOverflow)
            : undefined) ??
          resolveBGAImageRect(
            texture.frame.width,
            texture.frame.height,
            imageCanvas,
            ctx.play.bgaSubRegionOrigins.get(resolvedKey),
          ));
  if (layerName !== 'layer' && layerName !== 'layer2' && !overlay && (placed.w < bga.w || placed.h < bga.h)) {
    // The base canvas around a small image is black (a 1x1 black BMP blanks the BGA in LR2 and beatoraja), so
    // fill the rect before drawing the image; the layer track's canvas stays transparent.
    const backdrop = ctx.bgaLayerPool.acquireSprite();
    backdrop.texture = Texture.WHITE;
    backdrop.label = `bga/${layerName}/canvas`;
    backdrop.position.set(bga.x, bga.y);
    backdrop.width = bga.w;
    backdrop.height = bga.h;
    bga.applyToSprite(backdrop);
    backdrop.tint = 0x000000;
    backdrop.alpha *= alpha;
  }
  const sprite = ctx.bgaLayerPool.acquireSprite();
  sprite.texture = texture;
  sprite.label = `bga/${layerName}[key=${resolvedKey}]`;
  sprite.position.set(placed.x, placed.y);
  sprite.width = placed.w;
  sprite.height = placed.h;
  bga.applyToSprite(sprite);
  if (
    placementMode !== undefined &&
    (placed.x < bga.x || placed.x + placed.w > bga.x + bga.w || placed.y + placed.h > bga.y + bga.h)
  ) {
    const mask = ctx.bgaLayerPool.acquireGraphics().rect(0, 0, bga.w, bga.h).fill(0xffffff);
    mask.position.set(bga.x, bga.y);
    mask.rotation = backdrop.rotation;
    sprite.mask = mask;
    let masked = maskedBGASprites.get(ctx.bgaLayerPool);
    if (!masked) {
      masked = [];
      maskedBGASprites.set(ctx.bgaLayerPool, masked);
    }
    masked.push(sprite);
  }
  sprite.alpha *= alpha;
  const skinTint = sprite.tint;
  sprite.tint = [16, 8, 0].reduce(
    (value, shift) => value | (Math.round((((skinTint >>> shift) & 255) * ((tint >>> shift) & 255)) / 255) << shift),
    0,
  );
}

/**
 * Draws the camera in every BGA rect the skin reports, in place of the chart's BGA: fitted whole on a black canvas
 * (`fitBGACameraRect`). It shows whatever the BGA setting and whether the chart has a BGA, since the player turned it
 * on. The chart's videos pause; when the camera goes, the next frame starts the active cues' videos again at chart time.
 */
function renderCameraBGA(ctx: BGARendererContext, camera: BGAFeed): void {
  for (const [slot, active] of Object.entries(ctx.play.bgaActiveVideos)) {
    const video = active === undefined ? undefined : ctx.play.bgaVideos.get(active.key)?.video;
    if (video !== undefined && !video.paused) video.pause();
    delete ctx.play.bgaActiveVideos[slot];
  }
  const binding = ctx.skinBinding;
  if (binding?.drawsBGA) {
    const image = camera.image();
    binding.setBGA(image !== undefined ? { base: image, poorActive: false } : { poorActive: false });
    ctx.bgaLayerPool.end();
    return;
  }
  const targets = ctx.bgaTargetsScratch;
  ctx.playfieldSkin.bgaTargets(targets);
  const texture = camera.texture();
  for (const bga of targets) {
    if (bga.w <= 0 || bga.h <= 0) continue;
    const backdrop = ctx.bgaLayerPool.acquireSprite();
    backdrop.texture = Texture.WHITE;
    backdrop.label = 'bga/background';
    backdrop.position.set(bga.x, bga.y);
    backdrop.width = bga.w;
    backdrop.height = bga.h;
    bga.applyToSprite(backdrop);
    backdrop.tint = 0x000000;
    if (texture === undefined) continue;
    const placed = fitBGACameraRect(texture.width, texture.height, bga);
    const sprite = ctx.bgaLayerPool.acquireSprite();
    sprite.texture = texture;
    sprite.label = 'bga/camera';
    sprite.position.set(placed.x, placed.y);
    sprite.width = placed.w;
    sprite.height = placed.h;
    bga.applyToSprite(sprite);
  }
  ctx.bgaLayerPool.end();
}

/**
 * The BGA stacks to draw at `cueSeconds` ({@link resolveBGAStacksOf}). The chart's own POOR cue (with its `#BMP00`
 * fallback) is resolved by the caller, so a chart that is not stitched passes no POOR cues.
 */
function resolveBGAStacks(
  ctx: BGARendererContext,
  cueSeconds: number,
  noBase: boolean,
  noLayer: boolean,
  inPoorWindow: boolean,
): BGAStack[] {
  const stages = ctx.options.nonstop?.stages;
  const timelines = ctx.play.nonstopBGATimelines;
  const program = ctx.options.replay ? ctx.options.replay.chart.chartOptions : ctx.options.nonstop?.chartOptions;
  return resolveBGAStacksOf({
    bgaMode: ctx.play.engineFrame?.chartOptions?.bgaMode,
    stageBGAMode:
      program && ((windowStart) => resolveChartOptionsAt(program, Math.round(windowStart * 1_000_000)).bgaMode),
    timeline: ctx.play.bgaTimeline,
    poorBGAMode: ctx.play.poorBGAMode,
    nonstop: stages !== undefined && timelines !== undefined ? { stages, timelines } : undefined,
    seconds: cueSeconds,
    noBase,
    noLayer,
    inPoorWindow,
    noPoor: ctx.bgaTargetsScratch[0]?.noPoor === true,
    bmsonBGA: ctx.play.engineFrame?.bmsonBGA,
  }).map((stack) =>
    placeChartVideo(stack, {
      playbackOf: (key) => ctx.play.bgaVideos.get(key)?.file,
      has: (key) => ctx.play.bgaVideos.has(key),
    }),
  );
}

/** Chart-second start of each play's miss window, fixed when the window opens. */
const poorFallbackStarts = new WeakMap<object, { lastPoorAt: number; seconds: number }>();

/**
 * Where a POOR image with no authored cue started on the chart clock. The miss time is on the wall clock, so convert it
 * once per miss: recomputing every frame drifts with the audio clock and tempo, and the video sync would treat each
 * frame as a new cue and seek again.
 */
function resolvePoorFallbackStart(ctx: BGARendererContext, seconds: number): number {
  const cached = poorFallbackStarts.get(ctx.play);
  if (cached?.lastPoorAt === ctx.play.lastPoorAt) return cached.seconds;
  const start = seconds - Math.max(0, (ctx.play.playClock() - ctx.play.lastPoorAt) / 1000);
  poorFallbackStarts.set(ctx.play, { lastPoorAt: ctx.play.lastPoorAt, seconds: start });
  return start;
}

/** The texture key for the BGA slot `key` on `track`: its per-track video instance when one exists, else `key`. */
function resolveBGAFrameKey(ctx: BGARendererContext, key: string, track: BGATrack = 'base'): string {
  const videoKey = String.fromCharCode(0) + track + ':' + key;
  return ctx.play.bgaVideos?.has(videoKey) ? videoKey : key;
}

/** Video crops remain live canvases; their Texture keys disappear with the play session. */
const videoCrops = new WeakMap<Texture, HTMLCanvasElement>();

/**
 * The image behind a loaded BGA texture, for `frame.bga`: the decoded bitmap or the `<video>` element itself, or a
 * cropped copy for a `#BGAxx` sub-region (made on first use, so `undefined` for a frame or two).
 */
function resolveSkinBGAImage(
  ctx: BGARendererContext,
  texture: Texture | undefined,
  subRegion = false,
  authoredPlacement = false,
): BeMusicImage | undefined {
  if (!texture) return undefined;
  const source = texture.source;
  const resource = source.resource as BeMusicImage | undefined;
  if (!resource) return undefined;
  const { frame } = texture;
  // A keyed video is a canvas rather than a <video>; present a full-source movie at the BMS canvas size
  // so Canvas skins retain the same fill behavior as Pixi. Aliases keep their native crop dimensions.
  const fullKeyedVideo = !authoredPlacement && !subRegion && isColorKeyVideoCanvas(resource);
  if (
    !fullKeyedVideo &&
    !subRegion &&
    frame.x === 0 &&
    frame.y === 0 &&
    frame.width === source.width &&
    frame.height === source.height
  ) {
    return resource;
  }
  if ('videoWidth' in resource || isColorKeyVideoCanvas(resource)) {
    let canvas = videoCrops.get(texture);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = fullKeyedVideo ? 256 : frame.width;
      canvas.height = fullKeyedVideo ? 256 : frame.height;
      videoCrops.set(texture, canvas);
    }
    const context = canvas.getContext('2d')!;
    try {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(resource, frame.x, frame.y, frame.width, frame.height, 0, 0, canvas.width, canvas.height);
    } catch {
      // A seeking/not-yet-buffered video gets another opportunity next frame.
    }
    return canvas;
  }
  const crop = ctx.skinBGACrops.get(texture);
  if (crop !== undefined) return crop ?? undefined;
  ctx.skinBGACrops.set(texture, null);
  createImageBitmap(resource, frame.x, frame.y, frame.width, frame.height).then(
    (bitmap) => {
      if (ctx.play.disposed || !ctx.skinBGACrops.has(texture)) bitmap.close();
      else ctx.skinBGACrops.set(texture, bitmap);
    },
    () => {
      // Leave the `null` marker: the crop isn't retried, the sub-region just doesn't show.
    },
  );
  return undefined;
}

/** How far (seconds) a BGA video may drift from the chart's time since its cue before it is set back in step. */
export const BGA_VIDEO_DRIFT_SECONDS = 0.25;

/**
 * Where a BGA video playing its cue should be set to keep in step with the chart: `expectedSeconds` (the chart time
 * since the cue, which the video runs at the play tempo) when it has drifted more than {@link BGA_VIDEO_DRIFT_SECONDS}
 * from it — a seek, a stall, a throttled tab — and the video has not played out; `undefined` while it is in step. The end
 * of a video that `loops` is next to its start.
 */
export function resolveBGAVideoResync(
  currentSeconds: number,
  expectedSeconds: number,
  durationSeconds: number,
  loops = false,
): number | undefined {
  if (!Number.isFinite(expectedSeconds) || expectedSeconds < 0) return undefined;
  if (Number.isFinite(durationSeconds) && expectedSeconds >= durationSeconds) return undefined;
  const drift = Math.abs(currentSeconds - expectedSeconds);
  const gap = loops && Number.isFinite(durationSeconds) ? Math.min(drift, durationSeconds - drift) : drift;
  return gap > BGA_VIDEO_DRIFT_SECONDS ? expectedSeconds : undefined;
}

/**
 * Drives playback of a video BGA on one of the planes. When the cue's key matches a known video: -
 * first time it fires, `play()` from the cue's start offset - re-firing the same cue is a no-op (video keeps playing)
 * - switching keys pauses the previous video, then plays the new
 *
 * Static (non-video) cues just clear the active-video record so the next video transition starts fresh. The seek
 * offset uses `seconds - cue.seconds` directly because BMS BGA semantics are "start playing this video from t=0 the
 * moment the cue fires"; the chart's own video has a start frame, a rate and a loop of its own (`PlayBGAVideo.file`).
 */
function syncBGAVideo(
  ctx: BGARendererContext,
  track: BGATrack,
  cue: BGACue | undefined,
  seconds: number,
  slot: string = track,
  playbackRate = 1,
): void {
  // Hold off on every video state mutation until the chart-start gate has fired and `audioContextStartTime` is
  // anchored to the audio clock. Without this guard `renderBGA` (which runs every tick from the moment `start()`
  // reveals the scene) picks up the t=0 BGA cue while we're still in the LR2 LOADING phase and `play()`s the video —
  // the user sees the BGA running behind the LOADING / DONE chrome. By short-circuiting we also avoid populating
  // `bgaActiveVideos[slot]`, so when PLAY START fires the next sync call still sees `previous = undefined` and
  // re-enters the "first cue" branch with the correct seek offset.
  if (ctx.play.audioContextStartTime === 0) {
    return;
  }
  const previous = ctx.play.bgaActiveVideos[slot];
  const cueKey = cue?.bmpKey;
  const independentKey = String.fromCharCode(0) + track + ':' + cueKey;
  const key = ctx.play.bgaVideos?.has(independentKey) ? independentKey : cueKey;
  const handle = key ? ctx.play.bgaVideos.get(key) : undefined;
  if (!handle) {
    // Cue points at a still image (or nothing). If we were playing a video, pause it.
    if (previous) {
      const prevHandle = ctx.play.bgaVideos.get(previous.key);
      if (prevHandle && !prevHandle.video.paused) {
        prevHandle.video.pause();
      }
      ctx.play.bgaActiveVideos[slot] = undefined;
    }
    return;
  }
  const { file } = handle;
  const positionAt = (elapsed: number): number =>
    file !== undefined ? resolveVideoFilePosition(file, elapsed, handle.video.duration) : elapsed * playbackRate;
  handle.video.playbackRate = ctx.play.playbackTempo * (file?.rate ?? playbackRate);
  if (previous !== undefined && previous.key === key && previous.cueSeconds === (cue?.seconds ?? 0)) {
    // Same cue still active: the video plays forward on its own and the Pixi VideoSource pulls fresh frames each tick;
    // one that drifted from the chart is set back in step.
    const video = handle.video;
    // A seek, or a buffer that is not ready yet, aborts play() and leaves the element paused. Stopping there keeps
    // the black canvas behind the texture: the chart has a BGA, so the skin does not fall back to SOUND ONLY.
    // Retry until it plays. A seek still in progress, an ended video, and a paused play stay as they are.
    if (video.seeking) return;
    if (video.paused) {
      if (ctx.playFrame.stage !== 'paused' && !video.ended) {
        void video.play().catch(() => {
          // The next frame tries again.
        });
      }
      return;
    }
    const resync = resolveBGAVideoResync(
      video.currentTime,
      positionAt(seconds - previous.cueSeconds),
      video.duration,
      video.loop,
    );
    if (resync === undefined) return;
    try {
      video.currentTime = resync;
    } catch {
      // Not seekable yet: the next frame tries again.
    }
    return;
  }
  if (previous) {
    const prevHandle = ctx.play.bgaVideos.get(previous.key);
    if (prevHandle && !prevHandle.video.paused) {
      prevHandle.video.pause();
    }
  }
  const cueSeconds = cue?.seconds ?? 0;
  ctx.play.bgaActiveVideos[slot] = { key: key!, cueSeconds };
  const offset = Math.max(0, positionAt(seconds - cueSeconds));
  try {
    handle.video.currentTime = Math.min(offset, Math.max(0, handle.video.duration - 0.05) || offset);
  } catch {
    // Some browsers throw on currentTime assignment before the video has its initial buffer. The play() below, and
    // the same-cue path on the following frames, retry once the buffer arrives.
  }
  // A paused play (one sought while paused) shows the cue's frame; resuming plays the active videos.
  if (ctx.playFrame.stage === 'paused') return;
  void handle.video.play().catch(() => {
    // A rejection leaves the element paused. The same-cue path retries on the following frames.
  });
}

const tintedSkinImages = new WeakMap<BeMusicImage, Map<number, HTMLCanvasElement>>();
/**
 * Canvas skins receive already-tinted pixels, so existing skins honor the same plane controls as Pixi scenes. A still
 * image is tinted once per colour; a live source (video, keyed or cropped canvas) each frame, on the shared GPU context
 * where it can (`bga-gpu-pixels.ts`), so the frame is not read back.
 */
function tintSkinBGAImage(image: BeMusicImage | undefined, tint = 0xffffff): BeMusicImage | undefined {
  if (!image || tint === 0xffffff) return image;
  let colors = tintedSkinImages.get(image);
  if (!colors) {
    colors = new Map();
    tintedSkinImages.set(image, colors);
  }
  const existing = colors.get(tint);
  if (existing && ('naturalWidth' in image || (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap)))
    return existing;
  const canvas = existing ?? document.createElement('canvas');
  if (!existing) {
    if (colors.size >= 4) colors.delete(colors.keys().next().value!);
    colors.set(tint, canvas);
  }
  const source = image as {
    videoWidth?: number;
    videoHeight?: number;
    naturalWidth?: number;
    naturalHeight?: number;
    width?: number;
    height?: number;
  };
  const width = source.videoWidth ?? source.naturalWidth ?? source.width ?? 0;
  const height = source.videoHeight ?? source.naturalHeight ?? source.height ?? 0;
  if (!width || !height) return undefined;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const onGPU = canDrawBGAPixelsOnGPU();
  // Only the CPU path reads the pixels back; on the GPU path the canvas stays on the GPU.
  const context = canvas.getContext('2d', { willReadFrequently: !onGPU });
  if (!context) return undefined;
  try {
    if (onGPU && drawBGAPixelsOnGPU(image as TexImageSource, width, height, { tint }, context)) return canvas;
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height);
    for (let offset = 0; offset < pixels.data.length; offset += 4) {
      pixels.data[offset] = Math.round((pixels.data[offset]! * ((tint >>> 16) & 255)) / 255);
      pixels.data[offset + 1] = Math.round((pixels.data[offset + 1]! * ((tint >>> 8) & 255)) / 255);
      pixels.data[offset + 2] = Math.round((pixels.data[offset + 2]! * (tint & 255)) / 255);
    }
    context.putImageData(pixels, 0, 0);
    return canvas;
  } catch {
    return undefined;
  }
}
