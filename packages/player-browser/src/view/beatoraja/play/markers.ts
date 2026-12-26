// Lane markers rendered alongside notes on the gameplay scene.
//
// Beatoraja's `note.group` / `note.bpm` / `note.stop` / `note.time` arrays describe how to draw
// per-event chart-time markers — section lines at every measure boundary, BPM-change indicator
// bars, STOP markers, and timed grid lines. Each entry is a destination-shaped record (`id`,
// `dst[]`, optional `op` / `r` / `g` / `b`) referencing an `image[]` for the visual.
//
// The renderer paints one sprite per (marker kind × event) at the matching beat, scrolled to the
// judgement line by the same hispeed math the note layer uses. Markers outside the visible lane
// area are culled. A marker is a destination like any other: its conditions, timer, keyframes and
// offsets say whether, where and in which colour it shows this frame. Only its clock is the play's, not the scene's.

import { Container, Sprite, Texture } from 'pixi.js';
import { findFirstIndexNumberAtOrAfter } from '@be-music/shared-utils/core';
import {
  imageFrameAt,
  imageFrameRect,
  normalizeBeatorajaDestinations,
  TIMER_PLAY,
  TIMER_PREVIEW,
  type BeatorajaDestinationGroup,
  type BeatorajaImageElement,
  type BeatorajaImageId,
} from '@be-music/skin-beatoraja';
import {
  createCroppedBeatorajaTexture,
  destinationToSpriteProps,
  resolveBeatorajaStretch,
  type BeatorajaRenderContext,
  type BeatorajaSpriteProps,
} from '../../../skin/beatoraja/render.ts';
import type { BeatorajaTextureCache } from '../../../skin/beatoraja/textures.ts';
import {
  isDrawnAtTime,
  isPastDrawWindow,
  resolveDrawBottom,
  resolveDrawY,
  type NoteDrawWindow,
} from '../../../chart/note-draw-window.ts';
import type { BeatorajaMarkerBeats } from '../../../chart/beatoraja/markers.ts';
import {
  applyTextureFilterMode,
  placeBeatorajaSprite,
  sourceAnimationElapsed,
  withNaturalSourceSize,
} from '../skin-view/common.ts';

/** A marker the skin authored: its destination and the image it draws. */
interface MarkerPrototype {
  readonly group: BeatorajaDestinationGroup;
  readonly image: BeatorajaImageElement;
  readonly baseTexture: Texture;
}

/** How a marker draws this frame, before it moves to a beat. */
interface MarkerPose {
  readonly props: BeatorajaSpriteProps;
  readonly texture: Texture;
  readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

export interface BeatorajaMarkerLayerOptions {
  group: ReadonlyArray<Readonly<Record<string, unknown>>>;
  bpm: ReadonlyArray<Readonly<Record<string, unknown>>>;
  stop: ReadonlyArray<Readonly<Record<string, unknown>>>;
  time: ReadonlyArray<Readonly<Record<string, unknown>>>;
  /** `image[]` lookup for resolving destination ids → image elements. */
  images: ReadonlyMap<BeatorajaImageId, BeatorajaImageElement>;
  textures: BeatorajaTextureCache;
  /**
   * Skin canvas height in skin-pixel units. Used to flip the marker rect's Y from libGDX
   * Y-UP into Pixi Y-DOWN, matching the note layer's lane rects and the play view's chrome.
   */
  canvasHeight: number;
}

// `BEATORAJA_MARKER_PIXELS_PER_BEAT` (a fixed 72) used to live here for parity with the
// note layer's old constant. It was removed alongside the upstream-faithful scroll switch
// in `view/beatoraja/play/notes.ts` — the scroll distance per beat is now `laneHeight / 4 *
// hispeed` per upstream `LaneRenderer.java:271-276`. The gameplay caller computes the
// matching value via `beatorajaPixelsPerBeat()` and passes it through `update.args` so the
// marker layer stays in lock-step with the note layer.

export class BeatorajaMarkerLayer {
  readonly container: Container = new Container();
  /** The markers of each kind. `[]` means the skin didn't author markers of that kind, or their images are missing. */
  private readonly prototypes: Readonly<Record<'group' | 'bpm' | 'stop' | 'time', readonly MarkerPrototype[]>>;
  private readonly canvasHeight: number;
  /** Sprite pool — one entry per visible marker, reused across frames. */
  private readonly spritePool: Sprite[] = [];
  private firstFrameLogged = false;

  constructor(options: BeatorajaMarkerLayerOptions) {
    this.canvasHeight = options.canvasHeight;
    const { images, textures } = options;
    this.prototypes = {
      group: resolvePrototypes(options.group, images, textures),
      bpm: resolvePrototypes(options.bpm, images, textures),
      stop: resolvePrototypes(options.stop, images, textures),
      time: resolvePrototypes(options.time, images, textures),
    };
  }

  /**
   * Paint markers for the current frame. `judgementY` and `pixelsPerBeat` are passed in so the
   * marker layer stays in lockstep with the note layer's scroll math (avoids visual drift when
   * the host tweaks judgement line or hispeed mid-play).
   */
  update(args: {
    /** What the skin's elements draw with this frame, its Lua included. */
    context: BeatorajaRenderContext;
    /** The player's judge timing, which moves the markers' clock as it moves the notes; 0 by default. */
    judgeTimingMs?: number;
    currentBeat: number;
    /** The lanes' bottom as they stand, lifted by LIFT: where a marker of the current beat is at its authored place. */
    judgementY: number;
    laneTopY: number;
    pixelsPerBeat: number;
    markers: BeatorajaMarkerBeats;
    /** Source BPM GUIDE controls both BPM-change and STOP lines. */
    bpmGuide?: boolean;
    /** Which of BPM GUIDE's lines to show; both BPM-change and STOP lines by default. */
    bpmGuideKinds?: { readonly bpm: boolean; readonly stop: boolean };
    /**
     * Lane distance from the playhead to a beat, in beats at scroll rate 1 — the note layer's `#SCROLL` / `#SPEED`
     * integrator, so bar lines move with the notes. Defaults to the beat difference.
     */
    distance?: (beat: number) => number;
    /**
     * The note layer's draw window. On a chart that scrolls it is beatoraja's `LaneRenderer` window: markers stop after
     * the first timeline past the lane top, one whose time has come is gone, and one a negative rate puts below the line
     * while its time is ahead still draws, down to the stage bottom. Otherwise it is LR2's: a marker scrolls down to the
     * judgement line and goes once the playhead has passed it, so one under a STOP that began on it stays on the line.
     * Omitted: every marker in the lane draws.
     */
    window?: NoteDrawWindow;
    /** Chart time of a beat, in seconds; with `window`, hides a marker whose time has come. */
    secondsAt?: (beat: number) => number;
    /**
     * Visual CONSTANT's opacity of a timeline at its chart time (`resolveConstantAlpha`), read through `secondsAt`; a
     * marker it gives 0 is not drawn. Omitted: every marker keeps its authored alpha.
     */
    alphaAt?: (seconds: number) => number;
  }): void {
    const distance = args.distance ?? ((beat: number): number => beat - args.currentBeat);
    const { window, secondsAt } = args;
    const context = { ...args.context, nowMs: markerClockMs(args.context, args.judgeTimingMs) };
    const drawBottom = window ? resolveDrawBottom(window, args.judgementY) : args.judgementY;
    // Under LR2's rules a marker goes once the playhead has passed it; a pixel of slack keeps the one just crossed for a
    // frame, on the line.
    // Past an LR2 negative-BPM reversal one the playhead passed before it stays gone as the scroll runs back.
    const passedBeat = (window?.reachedBeat ?? args.currentBeat) - 1 / Math.max(1, args.pixelsPerBeat);
    let used = 0;
    const ranges: ReadonlyArray<{ kind: readonly MarkerPrototype[]; beats: ReadonlyArray<number>; timed?: boolean }> = [
      { kind: this.prototypes.group, beats: args.markers.group },
      {
        kind: this.prototypes.bpm,
        beats: args.bpmGuide && args.bpmGuideKinds?.bpm !== false ? args.markers.bpm : [],
        timed: true,
      },
      {
        kind: this.prototypes.stop,
        beats: args.bpmGuide && args.bpmGuideKinds?.stop !== false ? args.markers.stop : [],
        timed: true,
      },
      { kind: this.prototypes.time, beats: args.markers.time },
    ];
    for (const { kind, beats, timed } of ranges) {
      if (kind.length === 0 || beats.length === 0) continue;
      // Iterate EVERY prototype with a resolved texture per marker kind. DP skins author one
      // destination per side (1P-side x, 2P-side x) for `group` / `bpm` / `stop` / `time` —
      // upstream `LaneRenderer.java:412-416` mirrors this with a `for (SkinImage line :
      // skin.getLine())` loop that draws each registered image. A previous `kind.find(...)`
      // short-circuit picked only the FIRST prototype and painted it at every beat, so DP
      // 2P-side measure lines / BPM-change / STOP / time markers never rendered. The user-
      // reported symptom: "2P 側に小節線や BPM 変更線が表示されない" on DP charts.
      // Under LR2's rules the beats (each list ascending) before `passedBeat` are gone, and once one draws above the lane
      // top every later one does too: the walk starts past the first and stops at the second, instead of visiting every
      // marker of the chart each frame.
      const lr2 = window !== undefined && window.rules !== 'beatoraja';
      const firstIndex = lr2 ? findFirstIndexNumberAtOrAfter(beats, passedBeat) : 0;
      const stopsAtTop = lr2 && args.pixelsPerBeat > 0;
      for (const prototype of kind) {
        const pose = this.poseAt(prototype, context);
        if (pose === undefined) continue;
        // beatoraja moves the marker by how far the beat is from the lanes' bottom (`line.draw(sprite, time, main, 0,
        // (int) (y - hl))`, `LaneRenderer.java`), so one authored above it (ModernChic's bar lines, 12 px up, cross the
        // note heads through their middle) stays above it. LIFT moves the marker only by an `offset` of its own, and the
        // beat alone tells whether it is in the lane, wherever its marker draws.
        const authoredBottom = pose.rect.y + pose.rect.height;
        for (let beatIndex = firstIndex; beatIndex < beats.length; beatIndex += 1) {
          const beat = beats[beatIndex]!;
          if (timed && window && secondsAt && secondsAt(beat) < window.nowSeconds) continue;
          if (window?.rules === 'beatoraja') {
            if (isPastDrawWindow(window, beat)) break;
            if (secondsAt && !isDrawnAtTime(window, secondsAt(beat))) continue;
          } else if (window && beat < passedBeat) {
            continue;
          }
          const scrollY = window
            ? resolveDrawY(window, args.judgementY - distance(beat) * args.pixelsPerBeat, args.judgementY)
            : args.judgementY - distance(beat) * args.pixelsPerBeat;
          // The 24-pixel slack matches the note layer's culling so markers don't pop in/out at the edge.
          if (stopsAtTop && scrollY < args.laneTopY - 24) break;
          if (scrollY < args.laneTopY - 24 || scrollY > drawBottom + 24) continue;
          const y = authoredBottom + scrollY - args.judgementY;
          const alpha = args.alphaAt && secondsAt ? args.alphaAt(secondsAt(beat)) : 1;
          if (alpha <= 0) continue;
          const sprite = this.acquireSprite(used);
          sprite.texture = pose.texture;
          const height = Math.max(1, pose.rect.height);
          const rect = { x: pose.rect.x, y: y - height, width: pose.rect.width, height };
          placeBeatorajaSprite(sprite, rect, prototype.group.center, pose.props);
          sprite.alpha = pose.props.alpha * alpha;
          used += 1;
        }
      }
    }
    this.shrinkPoolTo(used);
    if (!this.firstFrameLogged && used > 0) {
      this.firstFrameLogged = true;
      // eslint-disable-next-line no-console
      console.log(
        '[beatoraja-markers] first frame painted',
        JSON.stringify({
          group: args.markers.group.length,
          bpm: args.markers.bpm.length,
          stop: args.markers.stop.length,
          time: args.markers.time.length,
          painted: used,
        }),
      );
    }
  }

  dispose(): void {
    if (!this.container.destroyed) this.container.destroy({ children: true });
    this.spritePool.length = 0;
  }

  // ─── Internals ────────────────────────────────────────────────────────────────────────────────

  /** How `prototype` draws this frame, or `undefined` while its destination hides it. */
  private poseAt(prototype: MarkerPrototype, context: BeatorajaRenderContext): MarkerPose | undefined {
    const { group, image, baseTexture } = prototype;
    const props = destinationToSpriteProps(group, context, this.canvasHeight);
    if (!props.visible) return undefined;
    const cell = imageFrameRect(image, imageFrameAt(image, sourceAnimationElapsed(image, context)));
    const { x, y, width, height } = props;
    const { rect, source } = resolveBeatorajaStretch({ x, y, width, height }, cell, group.stretch);
    const texture = createCroppedBeatorajaTexture(baseTexture, source);
    return texture === undefined ? undefined : { props, texture, rect };
  }

  private acquireSprite(index: number): Sprite {
    let s = this.spritePool[index];
    if (s === undefined) {
      s = new Sprite();
      this.spritePool.push(s);
      this.container.addChild(s);
    } else {
      s.visible = true;
    }
    return s;
  }

  private shrinkPoolTo(used: number): void {
    for (let i = used; i < this.spritePool.length; i += 1) {
      this.spritePool[i]!.visible = false;
    }
  }
}

/**
 * The time the markers' keyframes run on: `LaneRenderer.drawLane` counts it from the start of the play, before that from
 * the start of the preview (0 without one), and adds the judge timing. A marker that fades in does so as the play starts.
 */
function markerClockMs(context: BeatorajaRenderContext, judgeTimingMs = 0): number {
  const startedAt = context.getTimerStart(TIMER_PLAY) ?? context.getTimerStart(TIMER_PREVIEW);
  return (startedAt === undefined ? 0 : context.nowMs - startedAt) + judgeTimingMs;
}

/** The markers of a kind whose image the skin has. */
function resolvePrototypes(
  inputs: ReadonlyArray<Readonly<Record<string, unknown>>>,
  images: ReadonlyMap<BeatorajaImageId, BeatorajaImageElement>,
  textures: BeatorajaTextureCache,
): MarkerPrototype[] {
  if (inputs.length === 0) return [];
  return normalizeBeatorajaDestinations(inputs).flatMap((group) => {
    const image = images.get(group.id);
    const baseTexture = image !== undefined ? textures.get(image.src) : undefined;
    if (image === undefined || baseTexture === undefined || baseTexture === Texture.EMPTY) return [];
    applyTextureFilterMode(baseTexture, group.filter);
    return [{ group, image: withNaturalSourceSize(image, baseTexture), baseTexture }];
  });
}
