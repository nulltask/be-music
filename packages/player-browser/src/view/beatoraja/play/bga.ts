import type { KeyBoundBGAFrame, BmsonBGAFrame } from '@be-music/player-engine/display';
import { keyBoundBGAResourceKey } from '../../../chart/key-bound-bga.ts';
import {
  resolveChartOptionsAt,
  resolveVideoFilePosition,
  type BGAOverflow,
  type ChartOptionProgram,
  type BGAOpacityTimelines,
  type VideoFilePlayback,
} from '@be-music/chart-model';
// BGA (background animation) rendering layer for a beatoraja play skin.
//
// The skin's `bga` block holds an `id` that destination[] groups reference; the keyframes of each such group
// describe where on the skin canvas the BGA should be drawn (gated by `if[]` / `op[]` so multi-layout skins like
// the play24 reference can place the BGA differently for the Half / Hybrid / Separate Lane layouts). Every group
// draws the same picture on a surface of its own (`bga-surface.ts`), at its own place in the skin's order.
//
// The BGA cue lists (`base` / `layer` / `poor`) come from the chart's BGA timeline — same `BGACue[]`
// shape the LR2 gameplay path consumes. The host loads those once when the chart is prepared and hands
// them to the layer alongside the decoded BMP textures keyed by `#BMPxx` slot.
//
// Layering rules, as beatoraja's `BGAProcessor.drawBGA` draws them:
//   - a chart's `#VIDEOFILE`, which beatoraja does not play, is under all of them.
//   - `base` (chart channel `04`) is the always-active BGA. A chart's `#MOVIE` takes the place of its still images.
//   - `layer` (channel `07`) and `layer2` (channel `0A`) independently draw above base, black keyed out.
//   - `poor` (channel `06`) replaces both while the miss layer shows (`misslayerDuration` from the last miss).
//
// A stitched NONSTOP chart draws one such stack per stage at the opacity of its crossfade
// (`resolveBGAStacks`, the stacks the built-in and LR2 scenes draw too), so the BGA cross-fades over
// 3 s at a stage seam as LR2 does.

import type { Container, Texture } from 'pixi.js';
import { resolveBGAVideoResync } from '../../shared/bga-renderer.ts';
import type { BGAFeed } from '../../../media/bga-camera.ts';
import { BEATORAJA_STRETCH, type BeatorajaRenderContext } from '../../../skin/beatoraja/render.ts';
import { BeatorajaBGASurface, type BGAImageSlot, type BGASurfaceImage, type BGASurfacePicture } from './bga-surface.ts';
import {
  normalizeBeatorajaDestinations,
  type BeatorajaDestinationGroup,
  type BeatorajaSkin,
} from '@be-music/skin-beatoraja';
import {
  placeChartVideo,
  resolveBGAStacks,
  type BGACue,
  type NonstopBGAStage,
  type NonstopStageBGATimeline,
} from '../../../chart/bga-timeline.ts';

export interface BeatorajaBGALayerOptions {
  skin: BeatorajaSkin;
  chartOptionProgram?: ChartOptionProgram;
  subRegionOrigins?: ReadonlyMap<string, { x: number; y: number }>;
  poorBGAMode?: 0 | 1 | 2;
  /** The stretch of a destination that sets none ({@link resolveBGASizeStretch}); the whole rect without one. */
  defaultStretch?: number;
  /** The chart's BGA overflow (KaleidBeat's `#BGAOVERFLOW`): a large still image spills out of the destination. */
  overflow?: BGAOverflow;
  /**
   * Decoded BGA textures keyed by `#BMPxx` slot label (`'00'`..`'ZZ'`). Same map the LR2 path's BGA
   * loader produces; the player can build it once and share it across the gameplay views.
   */
  textures: ReadonlyMap<string, Texture>;
  /**
   * The layer track's textures, black keyed out for a BMS chart. A layer key missing here is looked up in `textures`.
   */
  layerTextures?: ReadonlyMap<string, Texture>;
  /**
   * Chart-time BGA cue lists. Built via `buildBGATimeline(chart, resolver)` in `chart/bga-timeline.ts`.
   * Pass an empty `{ base: [], layer: [], poor: [] }` if the chart has no BGA — the layer hides itself.
   */
  cues: {
    opacity?: BGAOpacityTimelines;
    videoFile?: BGACue;
    base: ReadonlyArray<BGACue>;
    layer: ReadonlyArray<BGACue>;
    layer2?: ReadonlyArray<BGACue>;
    poor: ReadonlyArray<BGACue>;
  };
  /**
   * Optional video-element map for keys whose BMPxx resolves to a video file. The layer
   * pauses / plays / seeks these elements when their texture becomes the active cue.
   * Sparse (only video keys present); empty / undefined = no video BGAs in the chart.
   */
  videoElements?: ReadonlyMap<string, HTMLVideoElement>;
  /** How the chart's own videos (`#VIDEOFILE`, `#MOVIE`) among `videoElements` run against the chart. */
  videoFiles?: ReadonlyMap<string, VideoFilePlayback>;
  /**
   * Skin-config-level op set (selected layout / option ops). Used to resolve INNER if-gated
   * keyframe alternatives — beatoraja's BGA destinations stash variant rects per layout option
   * (compact vs. full BGA, etc.) and the loader picks one at skin-load time. Without this set
   * the resolver falls back to the catch-all (empty `if`) alternative — fine for the default
   * layout but mismatches the rect when the user has a non-default skin option active.
   */
  skinConfigOps?: ReadonlySet<number>;
  /**
   * A stitched NONSTOP chart's stages and each stage's own cues (`splitNonstopBGATimeline`): the layer draws each
   * stage's BGA at the opacity of its crossfade instead of `cues`.
   */
  nonstop?: { stages: readonly NonstopBGAStage[]; timelines: readonly NonstopStageBGATimeline[] } | undefined;
}

export class BeatorajaBGALayer {
  /** One container per `bga` destination of the skin, in the skin's order (one, empty, without any). */
  readonly containers: readonly Container[];
  private readonly surfaces: readonly BeatorajaBGASurface[];
  /** Whether the skin places the BGA at all; without a destination nothing draws and no video plays. */
  private readonly placed: boolean;
  private readonly chartOptionProgram?: ChartOptionProgram;
  private readonly textures: ReadonlyMap<string, Texture>;
  private readonly subRegionOrigins: ReadonlyMap<string, { x: number; y: number }>;
  private readonly layerTextures: ReadonlyMap<string, Texture>;
  private readonly videoElements: ReadonlyMap<string, HTMLVideoElement>;
  private readonly videoFiles: ReadonlyMap<string, VideoFilePlayback>;
  private readonly cues: BeatorajaBGALayerOptions['cues'];
  private readonly nonstop: BeatorajaBGALayerOptions['nonstop'];
  /** The keys the stacks show now, whose videos play. */
  private currentKeys = new Map<string, number>();
  private disposed = false;
  private readonly poorBGAMode: 0 | 1 | 2;

  constructor(options: BeatorajaBGALayerOptions) {
    this.chartOptionProgram = options.chartOptionProgram;
    this.poorBGAMode = options.poorBGAMode ?? 0;
    this.textures = options.textures;
    this.subRegionOrigins = options.subRegionOrigins ?? new Map();
    this.layerTextures = options.layerTextures ?? new Map();
    this.videoElements = options.videoElements ?? new Map();
    this.videoFiles = options.videoFiles ?? new Map();
    this.cues = options.cues;
    this.nonstop = options.nonstop;
    // The skin's canvas height (`skin.h`), against which the destinations' y-up rects flip.
    const rawH = (options.skin as { h?: unknown }).h;
    const canvasHeight = typeof rawH === 'number' && Number.isFinite(rawH) && rawH > 0 ? rawH : 720;
    const groups = resolveBGADestinationGroups(options.skin, options.skinConfigOps);
    this.surfaces = (groups.length > 0 ? groups : [undefined]).map(
      (group) =>
        new BeatorajaBGASurface(
          group,
          canvasHeight,
          options.overflow,
          options.defaultStretch ?? BEATORAJA_STRETCH.STRETCH,
        ),
    );
    this.containers = this.surfaces.map((surface) => surface.container);
    this.placed = groups.length > 0;
  }

  /** The first destination's container, which every skin has. */
  get container(): Container {
    return this.containers[0]!;
  }

  /**
   * Re-place + repaint the BGA for the current frame. Call once per Pixi tick from the gameplay view
   * after `view.update(context)` has run, so the BGA layer reads the same activeOps / nowMs the skin
   * view used.
   */
  update(
    seconds: number,
    context: BeatorajaRenderContext,
    poorBGAActive: boolean,
    playback: {
      seconds?: number;
      bgaMode?: 0 | 1 | 2;
      tempo?: number;
      paused?: boolean;
      started?: boolean;
      keyBoundBGA?: KeyBoundBGAFrame;
      bmsonBGA?: BmsonBGAFrame;
      /** The camera to show in place of the chart's BGA (`PlayScene.setBGACamera`). */
      camera?: BGAFeed;
    } = {},
  ): void {
    if (this.disposed || !this.placed) return;
    if (playback.camera !== undefined) {
      // The chart's videos pause behind the camera, and the next frame without it starts them again at chart time.
      for (const key of this.currentKeys.keys()) this.videoElements.get(key)?.pause();
      this.currentKeys.clear();
      for (const surface of this.surfaces) surface.draw(context, playback.camera);
      return;
    }
    const keys = new Map<string, number>();
    const picture = this.resolvePicture(seconds, poorBGAActive, playback, keys);
    for (const surface of this.surfaces) surface.draw(context, picture);
    this.syncVideos(keys, playback.seconds ?? seconds, playback);
  }

  /** The images this frame shows, and into `keys` the cue time of each. */
  private resolvePicture(
    seconds: number,
    poorBGAActive: boolean,
    playback: { bgaMode?: 0 | 1 | 2; keyBoundBGA?: KeyBoundBGAFrame; bmsonBGA?: BmsonBGAFrame },
    keys: Map<string, number>,
  ): BGASurfacePicture {
    // One stack, or a NONSTOP chart's stages at their crossfade opacity, earlier stages behind.
    const program = this.chartOptionProgram;
    const stacks = resolveBGAStacks({
      bgaMode: playback.bgaMode,
      stageBGAMode: program && ((start) => resolveChartOptionsAt(program, Math.round(start * 1_000_000)).bgaMode),
      timeline: this.cues,
      poorBGAMode: this.poorBGAMode,
      nonstop: this.nonstop,
      seconds,
      inPoorWindow: poorBGAActive,
      bmsonBGA: playback.bmsonBGA,
    }).map((stack) =>
      placeChartVideo(stack, {
        playbackOf: (key) => this.videoFiles.get(key),
        has: (key) => this.videoElements.has(key),
      }),
    );
    const image = (
      slot: BGAImageSlot,
      key: string,
      cueSeconds: number,
      look: Pick<BGASurfaceImage, 'alpha' | 'tint' | 'bgaMode'>,
    ): BGASurfaceImage => {
      keys.set(key, cueSeconds);
      const own = slot === 'layer' || slot === 'layer2' ? this.layerTextures.get(key) : undefined;
      return {
        slot,
        texture: own ?? this.textures.get(key),
        origin: this.subRegionOrigins.get(key),
        video: this.videoElements.has(key),
        ...look,
      };
    };
    const drawn = stacks.map((stack) => {
      const look = (plane: keyof BGAOpacityTimelines) => ({
        alpha: stack.alpha * (stack.opacity?.[plane] ?? 1),
        tint: stack.tint?.[plane],
        bgaMode: stack.bgaMode,
      });
      const poorKey = this.videoKey(stack.poorKey, 'poor');
      const images: BGASurfaceImage[] = [];
      const videoFile = stack.videoFileCue;
      if (videoFile?.bmpKey !== undefined) {
        const own = { alpha: stack.alpha, bgaMode: stack.bgaMode };
        images.push(image('videoFile', videoFile.bmpKey, videoFile.seconds, own));
      }
      // The miss layer replaces both the base and the layer; outside it the layer draws over the base.
      if (poorKey !== undefined && !stack.poorOverlays) {
        images.push(image('sprite', poorKey, this.poorCueSeconds(stack, seconds), look('poor')));
        return images;
      }
      const baseKey = stack.baseCue?.bmpKey;
      if (baseKey !== undefined) images.push(image('sprite', baseKey, stack.baseCue!.seconds, look('base')));
      const layerKey = this.videoKey(stack.layerCue?.bmpKey, 'layer');
      if (layerKey !== undefined) images.push(image('layer', layerKey, stack.layerCue!.seconds, look('layer')));
      const layer2Key = this.videoKey(stack.layer2Cue?.bmpKey, 'layer2');
      if (layer2Key !== undefined) images.push(image('layer2', layer2Key, stack.layer2Cue!.seconds, look('layer2')));
      if (poorKey !== undefined) {
        images.push(image('poor', poorKey, this.poorCueSeconds(stack, seconds), look('poor')));
      }
      return images;
    });
    const bound = playback.keyBoundBGA;
    const boundKey = bound && keyBoundBGAResourceKey(bound.definitionId, bound.bmpKey);
    return {
      stacks: drawn,
      clipped: stacks.some(({ bgaMode }) => bgaMode !== undefined),
      ...(bound !== undefined && boundKey !== undefined
        ? { keyBound: image('layer', boundKey, bound.frameStartSeconds, { alpha: 1, bgaMode: stacks.at(-1)?.bgaMode }) }
        : {}),
    };
  }

  /** When the POOR image of `stack` was set, which its video plays from. */
  private poorCueSeconds(stack: { poorKey?: string; poorCue?: BGACue }, seconds: number): number {
    if (stack.poorCue !== undefined) return stack.poorCue.seconds;
    let cueSeconds = seconds;
    for (const cue of this.cues.poor) {
      if (cue.seconds > seconds) break;
      if (cue.bmpKey === stack.poorKey) cueSeconds = cue.seconds;
    }
    return cueSeconds;
  }

  /**
   * Plays the current cues' videos again when they are paused: a paused play pauses every BGA video, and the layer only
   * starts one on a cue change.
   */
  resume(): void {
    if (this.disposed) return;
    for (const key of this.currentKeys.keys()) {
      const video = this.videoElements.get(key);
      if (video !== undefined && video.paused) playVideo(video);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // Pause the active videos before tearing down the containers — otherwise the
    // `requestVideoFrameCallback` poll keeps running on the compositor thread, fighting
    // for frame slots even though no Pixi sprite consumes the frames anymore. The prep
    // pipeline's `dispose()` clears `src` + revokes the URL on EVERY video; this layer
    // pause is just the "stop the in-flight cue" half so a rapid scene-swap (replaceSkin
    // mid-play) doesn't briefly drive two videos before the prep cleanup runs.
    for (const key of this.currentKeys.keys()) {
      try {
        this.videoElements.get(key)?.pause();
      } catch {
        // Already paused / disposed.
      }
    }
    for (const surface of this.surfaces) surface.dispose();
  }

  private videoKey(key: string | undefined, track: 'layer' | 'layer2' | 'poor'): string | undefined {
    if (key === undefined) return undefined;
    const videoKey = String.fromCharCode(0) + track + ':' + key;
    return this.videoElements.has(videoKey) ? videoKey : key;
  }

  /** Keeps every visible stack's video at chart time since its cue, including after seeks and stalls. */
  private syncVideos(
    keys: Map<string, number>,
    seconds: number,
    playback: {
      tempo?: number;
      paused?: boolean;
      started?: boolean;
      keyBoundBGA?: KeyBoundBGAFrame;
      bmsonBGA?: BmsonBGAFrame;
    },
  ): void {
    for (const key of this.currentKeys.keys()) {
      if (keys.has(key) && playback.started !== false) continue;
      this.videoElements.get(key)?.pause();
    }
    if (playback.started === false) {
      this.currentKeys.clear();
      return;
    }
    for (const [key, cueSeconds] of keys) {
      const video = this.videoElements.get(key);
      if (video === undefined) continue;
      const frame = playback.keyBoundBGA;
      const rate =
        frame && key === keyBoundBGAResourceKey(frame.definitionId, frame.bmpKey)
          ? (frame.playbackRate ?? 1)
          : playback.bmsonBGA !== undefined &&
              key === this.videoKey(playback.bmsonBGA.key, playback.bmsonBGA.plane === 'poor' ? 'poor' : 'layer')
            ? (playback.bmsonBGA.playbackRate ?? 1)
            : 1;
      const file = this.videoFiles.get(key);
      video.playbackRate = (playback.tempo ?? 1) * (file?.rate ?? rate);
      const expected =
        file !== undefined
          ? resolveVideoFilePosition(file, seconds - cueSeconds, video.duration)
          : Math.max(0, (seconds - cueSeconds) * rate);
      const changedCue = this.currentKeys.get(key) !== cueSeconds;
      const offset = changedCue
        ? Math.min(expected, Math.max(0, video.duration - 0.05) || expected)
        : resolveBGAVideoResync(video.currentTime, expected, video.duration, video.loop);
      if (offset !== undefined && !video.seeking) {
        try {
          video.currentTime = offset;
        } catch {
          // Not seekable yet: the next frame retries the drift correction.
        }
      }
      if (playback.paused) {
        if (!video.paused) video.pause();
      } else if (video.paused && !video.ended) playVideo(video);
    }
    this.currentKeys = keys;
  }
}

/**
 * Plays `video`. Browsers gate `.play()` behind the user-gesture autoplay policy — when the gameplay scene mounts as a
 * result of a click / keypress (the typical entry path), the gesture transfers and play() resolves. Otherwise the
 * promise rejects silently and the video stays on its frame until the next cue brings it into focus.
 */
function playVideo(video: HTMLVideoElement): void {
  try {
    const playPromise = video.play();
    if (playPromise !== undefined && typeof playPromise.catch === 'function') {
      playPromise.catch(() => undefined);
    }
  } catch {
    // Autoplay policy or a codec refused it: the video stays on its frame.
  }
}

/**
 * The destination groups the skin's `bga.id` points at, in the skin's order: beatoraja builds one BGA object per
 * destination of the id (`JSONSkinLoader`), so a dimmed full-screen BGA under the notes and the BGA window are two, and
 * a skin's layouts are alternatives by their ops. Empty when the skin has no `bga` block or no destination of its id.
 */
function resolveBGADestinationGroups(
  skin: BeatorajaSkin,
  skinConfigOps: ReadonlySet<number> | undefined,
): readonly BeatorajaDestinationGroup[] {
  const bgaId = skin.bga?.id;
  if (typeof bgaId !== 'number' && typeof bgaId !== 'string') return [];
  return normalizeBeatorajaDestinations(skin.destination, skinConfigOps).filter((group) => group.id === bgaId);
}
