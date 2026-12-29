import { mountOverflow } from './play/overflow.ts';
import { renderJudgeArea } from '../shared/judge-area.ts';
import type { KeyBoundBGAFrame, BmsonBGAFrame } from '@be-music/player-engine/display';
import type { BGAFeed } from '../../media/bga-camera.ts';
import type { BGAOpacityTimelines, BGAOverflow, ChartOptionProgram, VideoFilePlayback } from '@be-music/chart-model';
import {
  resolveConstantAlpha,
  resolveNoteDisplaySeconds,
  type ConstantVisibility,
  resolveLaneCover,
  type LaneCoverState,
  type PlayHistory,
  type PlayJudgment,
} from '@be-music/player-scene-model';
import type { BeMusicJudgeWindows } from '@be-music/player-skin-sdk';
/**
 * One beatoraja play skin on the stage: the skin's elements (`BeatorajaPlaySkinView`) with the play's layers spliced in
 * where the skin authored them — the lane markers under the notes at the skin's note anchor, and the BGA at its `bga`
 * destination — on a black backdrop, the skin's canvas fitted into the window. The play view keeps one per skin and
 * builds another when the player's skin options change mid-play; the play and its bridge carry over.
 */

import {
  normalizeBeatorajaImages,
  normalizeBeatorajaNote,
  type BeatorajaImageElement,
  type BeatorajaImageId,
} from '@be-music/skin-beatoraja';
import type { ChartPlayVariant } from '@be-music/chart-model';
import type { ScrollDistanceMapperLike } from '@be-music/player-engine/display';
import { Container, type Texture } from 'pixi.js';
import { ChildPool } from '../../skins/pixi-kit/pools.ts';
import { renderBPMGuide } from '../shared/bpm-guide.ts';
import {
  resolveShownGuideKinds,
  showsAnyGuide,
  type BPMGuideEvent,
  type BPMGuideKind,
  type BPMGuideKinds,
} from '../../chart/bpm-guide.ts';

import type { BeatorajaSceneKit } from '../../skin/beatoraja/scene-kit.ts';
import type { BGACue, NonstopBGAStage, NonstopStageBGATimeline } from '../../chart/bga-timeline.ts';
import { BeatorajaPlaySkinView, type BeatorajaPlaySkinViewOptions, type BeatorajaViewRect } from './skin-view.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import { resolvePlayLaneKind } from '../../skin/be-music/play-lane.ts';
import { BeatorajaBGALayer } from './play/bga.ts';
import { resolveChartPlayfieldVisual } from '@be-music/chart-model';
import { applyChartReverse } from '../shared/playfield/chart-note-visual.ts';
import type { BeatorajaMarkerBeats } from '../../chart/beatoraja/markers.ts';
import { BeatorajaMarkerLayer } from './play/markers.ts';
import {
  BeatorajaNoteLayer,
  beatorajaDisplayScrollBeat,
  beatorajaPixelsPerBeat,
  type BeatorajaNoteClock,
} from './play/notes.ts';
import { beatorajaNoteFallDelayMs } from './play/note-geometry.ts';
import { resolveBeatorajaScrollPlacement } from './play/scroll-placement.ts';
import { BeatorajaSkinStage, type BeatorajaOverallOffset } from './scene-frame.ts';

/** The guide kinds whose lines the guide draws itself on a beatoraja skin: the ones its marker images do not cover. */
const GUIDE_LINE_KINDS: ReadonlySet<BPMGuideKind> = new Set(['scroll', 'speed']);

/** What the chart gives every skin the play is drawn with: its lanes, scroll, markers. */
export interface BeatorajaPlayChartLayout {
  readonly activeLayout?: () => BeatorajaPlayChartLayout;
  readonly variant: ChartPlayVariant;
  readonly footPedalChannel?: string;
  readonly scrollMapper: ScrollDistanceMapperLike | undefined;
  readonly timelineBeats: ArrayLike<number> | undefined;
  readonly beatToSeconds: ((beat: number) => number) | undefined;
  readonly markers: BeatorajaMarkerBeats;
  readonly guideEvents?: readonly BPMGuideEvent[];
  readonly beatAtSeconds?: ((seconds: number) => number) | undefined;
  readonly autoPlay: boolean;
}

/**
 * The chart's BGA as the BGA layer draws it: its textures and videos by `#BMPxx` key and its cues, and a stitched NONSTOP
 * chart's stages with each stage's own cues.
 */
export interface BeatorajaPlayBGA {
  readonly subRegionOrigins?: ReadonlyMap<string, { x: number; y: number }>;
  /** Base and POOR track textures (black kept). */
  readonly textures: ReadonlyMap<string, Texture>;
  /** Layer track textures (black keyed out for a BMS chart). */
  readonly layerTextures: ReadonlyMap<string, Texture>;
  readonly videos: ReadonlyMap<string, HTMLVideoElement>;
  /** How the chart's own videos (`#VIDEOFILE`, `#MOVIE`) among `videos` run. */
  readonly videoFiles?: ReadonlyMap<string, VideoFilePlayback>;
  readonly poorBGAMode?: 0 | 1 | 2;
  /** The stretch of a `bga` destination that sets none, by the player's BGA size. */
  readonly defaultStretch: number;
  /** KaleidBeat's BGA overflow: the BGA draws over the skin, under the notes, and spills out of its frame. */
  readonly overflow?: BGAOverflow;
  readonly chartOptionProgram?: ChartOptionProgram;
  readonly cues: {
    videoFile?: BGACue;
    base: readonly BGACue[];
    layer: readonly BGACue[];
    layer2?: readonly BGACue[];
    poor: readonly BGACue[];
    opacity?: BGAOpacityTimelines;
  };
  readonly nonstop?: {
    readonly stages: readonly NonstopBGAStage[];
    readonly timelines: readonly NonstopStageBGATimeline[];
  };
}

/** Where the engine is, as the layers scroll: its notes, chart time and beat. */
export type BeatorajaPlayLayerClock = BeatorajaNoteClock & {
  readonly reversalSeconds?: number;
  readonly keyBoundBGA?: KeyBoundBGAFrame;
  readonly bmsonBGA?: BmsonBGAFrame;
};

/** One beatoraja play skin on the stage. See the module comment. */
export class BeatorajaPlayStage {
  private readonly stage: BeatorajaSkinStage;
  private readonly noteLayer: BeatorajaNoteLayer;
  private overflow?: ReturnType<typeof mountOverflow>;
  private readonly markerLayer: BeatorajaMarkerLayer;
  private readonly guideLayer = new Container({ label: 'bpm-guide', eventMode: 'none' });
  private readonly guidePool = new ChildPool(this.guideLayer);
  private bgaLayer: BeatorajaBGALayer | undefined;
  private readonly kit: BeatorajaSceneKit;
  private readonly skinConfigOps: ReadonlySet<number>;
  private readonly layout: BeatorajaPlayChartLayout;

  public constructor(
    kit: BeatorajaSceneKit,
    skinConfigOps: ReadonlySet<number>,
    layout: BeatorajaPlayChartLayout,
    resolvers: Omit<BeatorajaPlaySkinViewOptions, 'skin' | 'textures' | 'skinConfigOps'>,
    overallOffset?: BeatorajaOverallOffset,
  ) {
    this.kit = kit;
    this.skinConfigOps = skinConfigOps;
    this.layout = layout;
    const view = new BeatorajaPlaySkinView({ skin: kit.skin, textures: kit.textures, skinConfigOps, ...resolvers });
    this.stage = new BeatorajaSkinStage(view, overallOffset);
    // The note layer crops each lane's note images out of the skin's `image[]` entries.
    const images = new Map<BeatorajaImageId, BeatorajaImageElement>();
    for (const image of normalizeBeatorajaImages(kit.skin.image)) images.set(image.id, image);
    const noteSection = normalizeBeatorajaNote(kit.skin.note);
    this.noteLayer = new BeatorajaNoteLayer({
      noteSection,
      variant: layout.variant,
      footPedal: layout.footPedalChannel
        ? { channel: layout.footPedalChannel, type: Number(kit.skin.type) }
        : undefined,
      images,
      textures: kit.textures,
      canvasHeight: view.height,
      scrollMapper: layout.scrollMapper,
      timelineBeats: layout.timelineBeats,
      autoplay: layout.autoPlay,
      offsetIds: view.noteOffsetIds,
      ...(view.noteOffsetCenter !== undefined ? { offsetCenter: view.noteOffsetCenter } : {}),
    });
    this.markerLayer = new BeatorajaMarkerLayer({
      group: noteSection.group,
      bpm: noteSection.bpm,
      stop: noteSection.stop,
      time: noteSection.time,
      images,
      textures: kit.textures,
      canvasHeight: view.height,
    });
    // At the skin's note anchor, markers under the notes: elements authored after the anchor (the lane cover, the
    // HIDDEN cover, readouts) draw over the falling notes, as beatoraja's z-order has it. `addChildAt` twice at the same
    // index puts the markers first and the notes after them.
    const index = view.noteLayerInsertIndex;
    view.container.addChildAt(this.markerLayer.container, index);
    view.container.addChildAt(this.guideLayer, index + 1);
    view.container.addChildAt(this.noteLayer.container, index + 2);
  }

  getDisplayAreaLanes(activeOps: ReadonlySet<number>, channels: readonly string[]) {
    return this.noteLayer.getDisplayAreaLanes(activeOps, channels);
  }

  /** The rects the skin shows its BGA in this frame, whether or not the chart has one. */
  getBGAFrames(): readonly BeatorajaViewRect[] {
    return this.stage.view.bgaFrames();
  }

  /** The rects of the texts, numbers and graphs the skin draws over its BGA this frame. */
  getBGAReadouts(): readonly BeatorajaViewRect[] {
    return this.stage.view.bgaReadouts();
  }

  /** The stage's root: the backdrop and the skin's canvas. */
  public get root(): Container {
    return this.stage.root;
  }

  /** The skin's canvas size in skin pixels. */
  public get width(): number {
    return this.stage.view.width;
  }

  public get height(): number {
    return this.stage.view.height;
  }

  /** Whether the BGA layer is in. */
  public get hasBGA(): boolean {
    return this.bgaLayer !== undefined;
  }

  /**
   * Puts the BGA layer in, a surface at each `bga` destination of the skin (`bgaSlots`): later elements draw over it,
   * so the default skin's full-canvas background does not cover it.
   */
  public addBGA(bga: BeatorajaPlayBGA): void {
    if (this.bgaLayer !== undefined) return;
    const view = this.stage.view;
    this.bgaLayer = new BeatorajaBGALayer({
      skin: this.kit.skin,
      subRegionOrigins: bga.subRegionOrigins,
      textures: bga.textures,
      layerTextures: bga.layerTextures,
      videoElements: bga.videos,
      videoFiles: bga.videoFiles,
      cues: bga.cues,
      poorBGAMode: bga.poorBGAMode,
      defaultStretch: bga.defaultStretch,
      nonstop: bga.nonstop,
      overflow: bga.overflow,
      chartOptionProgram: bga.chartOptionProgram,
      skinConfigOps: this.skinConfigOps,
    });
    if (bga.overflow !== undefined) {
      this.overflow = mountOverflow(
        view.container,
        this.markerLayer.container,
        this.noteLayer.container,
        this.bgaLayer.containers,
        view.laneCoverLayers,
      );
    } else this.bgaLayer.containers.forEach((surface, index) => view.bgaSlots[index]?.addChild(surface));
  }

  /** Plays the BGA's current video again after a pause (the play paused every video). */
  public resumeBGA(): void {
    this.bgaLayer?.resume();
  }

  public fitTo(host: PixiSceneHost): void {
    this.stage.fitTo(host);
  }

  public getStageInfo(): { container: Container; width: number; height: number } {
    return this.stage.getStageInfo();
  }

  /** The skin's canvas, which a failed play's fade dims. */
  public get canvas(): Container {
    return this.stage.view.container;
  }

  /**
   * Draws one frame: the skin's elements at `context`, then — with the engine's `clock` — the notes and markers at
   * `hiSpeed` and the BGA.
   */
  public draw(
    context: BeatorajaRenderContext,
    clock: BeatorajaPlayLayerClock | undefined,
    hiSpeed: number,
    lanes: {
      isLaneLNHeld(channel: string): boolean;
      hellChargeState?(channel: string, beat: number): 'gaining' | 'draining' | undefined;
      isPoorBGAActive(seconds: number): boolean;
      readonly laneCover?: LaneCoverState;
      setLaneHeight?(height: number): void;
    },
    playback: {
      tempo?: number;
      paused?: boolean;
      started?: boolean;
      showInvisibleNotes?: boolean;
      bpmGuide?: boolean;
      /** Which labels BPM GUIDE shows; beatoraja's BPM and STOP by default. */
      bpmGuideKinds?: BPMGuideKinds;
      judgeTimingMs?: number;
      /** Visual CONSTANT: notes, mines, bar lines and BPM guide lines show only near their time. */
      constant?: ConstantVisibility;
      /** Lanes whose notes are not drawn (AUTO SCRATCH with its notes hidden). */
      hiddenNoteChannels?: ReadonlySet<string>;
      /** beatoraja's mark processed note. */
      markProcessedNotes?: boolean;
      /** The play's judgments so far, oldest first, which tell the notes that fall in a 9 KEY skin. */
      judgments?: PlayHistory<PlayJudgment>;
      /** The windows the play is judged by, which time that fall. */
      judgeWindows?: Pick<BeMusicJudgeWindows, 'note'>;
      /** AC 34's lane brightness as the opacity of the black layer over the lanes. */
      laneDim?: number;
      /** beatoraja's judge area: the windows to draw as bands above the judge line, while the option is on. */
      judgeArea?: Pick<BeMusicJudgeWindows, 'note' | 'scratch'>;
      /** The camera to show in the BGA frame in place of the chart's BGA. */
      camera?: BGAFeed;
    } = {},
  ): void {
    const view = this.stage.view;
    const guideKinds = resolveShownGuideKinds(playback.bpmGuide, playback.bpmGuideKinds);
    const authored = this.noteLayer.getLaneBounds(context.activeOps, false);
    if (authored) lanes.setLaneHeight?.(authored.bottomY - authored.topY);
    const cover = lanes.laneCover ? resolveLaneCover(lanes.laneCover) : undefined;
    this.noteLayer.setLift(cover?.lift ?? 0);
    this.overflow?.update(view.width, authored, cover);
    context.mousePosition = this.stage.pointer;
    context.input = this.stage.input;
    view.update(context);
    // The notes, bar lines and BGA draw with what the skin's elements drew with: its Lua and its own timers.
    const drawn = view.frameContext ?? context;
    this.guideLayer.visible =
      clock !== undefined &&
      (showsAnyGuide(guideKinds) || playback.judgeArea !== undefined || (playback.laneDim ?? 0) > 0) &&
      playback.started !== false;
    if (clock === undefined) return;
    const activeOps = context.activeOps;
    const displaySeconds = resolveNoteDisplaySeconds(clock.currentSeconds, playback.judgeTimingMs ?? 0);
    const layout = this.layout.activeLayout?.() ?? this.layout;
    const noteClock = {
      ...clock,
      currentSeconds: displaySeconds,
      currentBeat: layout.beatAtSeconds?.(displaySeconds) ?? clock.currentBeat,
    };
    this.noteLayer.update(
      noteClock,
      hiSpeed,
      activeOps,
      (channel) => lanes.isLaneLNHeld(channel),
      playback.showInvisibleNotes,
      playback.constant,
      playback.hiddenNoteChannels,
      playback.markProcessedNotes === true,
      layout,
      {
        context: drawn,
        hellCharge: (channel, beat) => lanes.hellChargeState?.(channel, beat),
        barLines: layout.markers.group,
        judgments: playback.judgments,
        fallAfterMs: beatorajaNoteFallDelayMs(playback.judgeWindows?.note),
        beatAtSeconds: layout.beatAtSeconds,
      },
    );
    // The markers scroll with the notes' per-beat distance (`rxhs / 4 * hispeed`, `LaneRenderer.java:271-276`) on the
    // lane the active dst block resolves; skin-canvas defaults when no lane matched.
    const laneBounds = this.noteLayer.getLaneBounds(activeOps) ?? { topY: 0, bottomY: view.height };
    // Chart-authored playfield options (#931): REVERSE mirrors the notes and bar lines in the lane area, DARK hides the
    // BGA. The skin's own judgement line, covers and bombs stay where the skin draws them.
    const chartPlayfield = resolveChartPlayfieldVisual(clock.chartOptions, displaySeconds);
    applyChartReverse(this.noteLayer.container, chartPlayfield.reverse, laneBounds.topY, laneBounds.bottomY);
    applyChartReverse(this.markerLayer.container, chartPlayfield.reverse, laneBounds.topY, laneBounds.bottomY);
    const laneHeight = Math.max(0, laneBounds.bottomY - laneBounds.topY);
    // Past an LR2 negative-BPM reversal both layers scroll from the mirrored display beat.
    const currentBeat = beatorajaDisplayScrollBeat(noteClock);
    const pixelsPerBeat = beatorajaPixelsPerBeat(laneHeight, hiSpeed);

    // On a chart that scrolls, bar lines follow the notes' `LaneRenderer` window as well as their distance.
    const placement = resolveBeatorajaScrollPlacement({
      currentBeat,
      nowSeconds: noteClock.currentSeconds,
      reversal: clock.reversalActivation,
      mapper: layout.scrollMapper,
      laneBeats: pixelsPerBeat > 0 ? laneHeight / pixelsPerBeat : 0,
      timelineBeats: layout.timelineBeats,
      stageBottomY: view.height,
    });
    const constant = playback.constant;
    const alphaAt =
      constant?.enabled === true
        ? (seconds: number): number => resolveConstantAlpha(seconds, noteClock.currentSeconds, constant)
        : undefined;
    this.markerLayer.update({
      context: drawn,
      judgeTimingMs: playback.judgeTimingMs,
      currentBeat,
      distance: layout.scrollMapper ? placement.distance : undefined,
      judgementY: laneBounds.bottomY,
      laneTopY: laneBounds.topY,
      pixelsPerBeat,
      markers: layout.markers,
      bpmGuide: guideKinds.bpm || guideKinds.stop,
      bpmGuideKinds: guideKinds,
      window: placement.window,
      secondsAt: layout.beatToSeconds,
      ...(alphaAt !== undefined ? { alphaAt } : {}),
    });
    this.guidePool.begin();
    if (this.guideLayer.visible) {
      const laneRects = this.noteLayer.getDisplayAreaLanes(activeOps, [
        ...new Set(clock.notes.map((note) => note.channel)),
      ]);
      const lanes = ['1P', '2P'].flatMap((side) => {
        const group = laneRects.filter((lane) => lane.side === side);
        if (!group.length) return [];
        const x = Math.min(...group.map((lane) => lane.x));
        return [
          {
            x,
            w: Math.max(...group.map((lane) => lane.x + lane.w)) - x,
            top: laneBounds.topY,
            bottom: laneBounds.bottomY,
          },
        ];
      });
      // The guide layer sits under the notes: the lane dim and the judge area draw there, behind what scrolls.
      const laneDim = playback.laneDim ?? 0;
      const lanePlay = { chartPlayVariant: layout.variant, footPedalChannel: layout.footPedalChannel };
      const laneAreas =
        playback.judgeArea !== undefined || laneDim > 0
          ? [...new Set(clock.notes.map((note) => note.channel))].flatMap((channel) =>
              this.noteLayer.getDisplayAreaLanes(activeOps, [channel]).map((lane) => ({
                x: lane.x,
                w: lane.w,
                top: lane.top,
                bottom: lane.bottom,
                scratch: resolvePlayLaneKind(lanePlay, channel) === 'scratch',
              })),
            )
          : [];
      // AC 34's lane brightness: a black layer over each lane.
      if (laneDim > 0) {
        for (const lane of laneAreas) {
          this.guidePool
            .acquireGraphics()
            .rect(lane.x, lane.top, lane.w, lane.bottom - lane.top)
            .fill({ color: 0x000000, alpha: laneDim });
        }
      }
      if (playback.judgeArea !== undefined) {
        const beatAt = layout.beatAtSeconds;
        renderJudgeArea({
          lanes: laneAreas,
          note: playback.judgeArea.note,
          scratch: playback.judgeArea.scratch,
          distanceAt: (ms) =>
            beatAt === undefined ? 0 : placement.distance(beatAt(noteClock.currentSeconds + ms / 1000)) * pixelsPerBeat,
          pool: this.guidePool,
        });
      }
      renderBPMGuide({
        enabled: showsAnyGuide(guideKinds),
        events: layout.guideEvents ?? [],
        window: placement.window,
        distance: placement.distance,
        pixelsPerBeat,
        lanes,
        pool: this.guidePool,
        kinds: guideKinds,
        // The skin's own BPM and STOP lines draw in the marker layer; `#SCROLL` and `#SPEED` have none, so they get the
        // guide's line.
        drawLines: GUIDE_LINE_KINDS,
        ...(alphaAt !== undefined ? { alphaAt } : {}),
      });
    }
    this.guidePool.end();
    for (const surface of this.bgaLayer?.containers ?? []) surface.visible = !chartPlayfield.hideBGA;
    if (chartPlayfield.hideBGA) return;
    // The BGA freezes on what showed at a reversal (clamped, not mirrored), as LR2 stops its cues there.
    this.bgaLayer?.update(
      Math.min(clock.currentSeconds, clock.reversalSeconds ?? Number.POSITIVE_INFINITY),
      drawn,
      lanes.isPoorBGAActive(clock.currentSeconds),
      {
        ...playback,
        seconds: clock.currentSeconds,
        keyBoundBGA: clock.keyBoundBGA,
        bmsonBGA: clock.bmsonBGA,
        bgaMode: clock.chartOptions?.bgaMode,
      },
    );
  }

  public dispose(): void {
    this.overflow?.dispose();
    this.overflow = undefined;
    this.bgaLayer?.dispose();
    this.bgaLayer = undefined;
    this.noteLayer.dispose();
    this.markerLayer.dispose();
    this.guidePool.destroy();
    this.stage.dispose();
  }
}
