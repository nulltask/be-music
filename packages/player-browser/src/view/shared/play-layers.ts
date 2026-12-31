/**
 * The layers of the play screen a play view draws into: the scene graph under `root` and its per-frame pools, the
 * Be-Music Skin binding, and the shared playfield's per-frame caches, with the running play as `play`. The shared
 * playfield and frame passes (`view/shared/*`) take a view with these members as their context.
 */
import { Container, Graphics, Text, TextStyle, type Texture } from 'pixi.js';
import type { ChartPlayVariant } from '@be-music/chart-model';
import type { PlaySide } from '@be-music/player-scene-model';
import { resolveGameplayLaneGeometry, type GameplayLayoutMode } from '@be-music/player-skin-sdk';
import type { AudioFeatures } from '../../runtime/audio-analysis.ts';
import { CORE_TEXT_FONT } from './fonts.ts';
import { GoneDrawObjects } from '../../chart/note-draw-window.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import { PerfTracker } from './perf.ts';
import { ChildPool } from '../../stage/pixi-utils.ts';
import type { BeMusicGameplayBinding } from '../../skin/be-music/binding.ts';
import type { ChartImageCache } from '../../skin/be-music/chart-images.ts';
import type { BeMusicGameplayLayout, BeMusicStage } from '../../skin/be-music/types.ts';
import type { SideLaneRun } from './playfield/measure-line-runs.ts';
import type { PlayfieldBGATarget, PlayFrame } from '../types.ts';
import type { PlayfieldRuntime, RuntimeMineNote, RuntimeNote } from './playfield/context.ts';

export class PlayLayers {
  /** The host the layers draw on, from the first `attach`. */
  host: PixiSceneHost | undefined;
  /** The running play the layers draw: the frame's from the first one on, which has a ghost's lanes and notes in it. */
  play: PlayfieldRuntime;
  private drawnFrame: PlayFrame | undefined;
  /**
   * Top-level Container the scene host attaches to its `app.stage` while gameplay is active. All visible nodes
   * (`viewportBackground` + `designRoot`) live as children of this root, so the host can attach / detach the whole
   * gameplay subtree as one operation.
   */
  public readonly root: Container = new Container();
  readonly designRoot: Container = new Container();
  /**
   * Clip mask for the design rect — sits as a child of `designRoot` so the same `position` / `scale` transform applies
   * to it as the sprites it clips. Pixi uses the mask's world-space bounds to decide what's visible; with the mask
   * drawn at `(0, 0, DESIGN_WIDTH, DESIGN_HEIGHT)` in design space, the post-transform bounds match the on-screen
   * design rectangle exactly, and any sprite that animates in from off-canvas (LR2 default's `#DST_IMAGE,...,758,0,...`
   * slide-ins, etc.) gets clipped at the design edge instead of bleeding into the pillarbox / letterbox of a screen with
   * a different aspect ratio.
   */
  readonly designClipMask: Graphics = new Graphics();
  /** Layout last handed to the Be-Music chrome, keyed by the lane set it was built for. */
  beMusicLayout:
    | {
        twoPlayer: boolean;
        playSide: PlaySide | undefined;
        layoutMode: GameplayLayoutMode;
        channels: readonly string[];
        variant: ChartPlayVariant | undefined;
        footPedalChannel: string | undefined;
        stage: BeMusicStage;
        layout: BeMusicGameplayLayout;
      }
    | undefined;
  /** Design size the clip mask and design background were last drawn at (the stage can change with the screen). */
  stampedDesignWidth = -1;
  stampedDesignHeight = -1;
  /** BGA target for the Be-Music stage, rebuilt only when the rect moves (see {@link collectBGATargets}). */
  stageBGATarget: PlayfieldBGATarget | undefined;
  /**
   * Cached screen / design dimensions baked into the static graphics (`viewportBackground`, `background`,
   * `designClipMask`). Compared against the per-frame values so we only call `.clear().rect().fill()` when the size
   * actually changes — Pixi v8 rebuilds the GraphicsContext on every chain, and redrawing identical rects every rAF
   * tick was a noticeable contributor to gameplay frame time on dense charts.
   */
  cachedScreenWidth = -1;
  cachedScreenHeight = -1;
  readonly viewportBackground: Graphics = new Graphics();
  readonly background: Graphics = new Graphics();
  /**
   * BGA composite layer. Sits below `skinLayer` so the skin's "BGA frame" decoration draws on top, and above
   * `background` so the BGA is visible inside the play screen. Sprites per track (base / layer / layer2 / POOR override)
   * is reused frame-to-frame to avoid Pixi child churn.
   */
  readonly bgaLayer: Container = new Container();
  readonly skinLayer: Container = new Container();
  readonly laneLayer: Graphics = new Graphics();
  readonly noteLayer: Container = new Container();
  /**
   * Shutter mask layer. Sits above `noteLayer` so the dark rectangles drawn here cover the scrolling notes underneath
   * but stay below the judgement-line / HUD overlays. Cleared and redrawn every frame from `playOptions.hiddenSudden` +
   * `playOptions.shutter`.
   */
  readonly shutterLayer: Graphics = new Graphics();
  readonly overflowCoverMask = new Graphics();
  readonly bombLayer: Container = new Container();
  /**
   * Sits above `noteLayer` / `bombLayer` and below `textLayer`. Holds the chrome that should visually punch through the
   * note stream: the judgement plate, NOWCOMBO digits, and the AUTOPLAY indicator.
   */
  readonly overlayLayer: Container = new Container();
  readonly textLayer: Container = new Container();
  /**
   * Per-frame `Sprite` / `Graphics` / `Text` recyclers, one per layer that is drawn anew on every render tick. The
   * pool reuses parented children across frames (toggling `visible` and overwriting properties), eliminating the allocation churn that historically
   * dominated GC pauses during dense charts.
   *
   * Each render pass calls `pool.begin()`, `pool.acquireSprite|Graphics|Text()` for every child it draws, then
   * `pool.end()` to hide whatever the pass didn't use. `dispose()` calls `pool.destroy()` to free the underlying
   * children when the view tears down.
   */
  readonly noteLayerPool: ChildPool = new ChildPool(this.noteLayer);
  skinLayerPool: ChildPool = new ChildPool(this.skinLayer);
  overlayLayerPool: ChildPool = new ChildPool(this.overlayLayer);
  readonly textLayerPool: ChildPool = new ChildPool(this.textLayer);
  readonly bombLayerPool: ChildPool = new ChildPool(this.bombLayer);
  readonly bgaLayerPool: ChildPool = new ChildPool(this.bgaLayer);
  readonly overlay: Text = new Text({
    text: '',
    style: new TextStyle({
      fill: 0xf8fafc,
      fontSize: 22,
      fontWeight: '700',
      align: 'center',
      fontFamily: CORE_TEXT_FONT,
    }),
  });
  /**
   * LR2's `draw_count` for {@link notes} and {@link mineNotes} under LR2's drawing rules: the first of each not gone yet
   * ({@link advanceDrawCursor}), kept between frames. Rebuilt when the arrays change or the playhead's chart time moves
   * back (not when an LR2 negative-BPM reversal mirrors the scroll: LR2's `draw_count` never moves back).
   */
  drawCursor:
    | {
        notes: readonly RuntimeNote[];
        mines: readonly RuntimeMineNote[];
        seconds: number;
        note: number;
        mine: number;
      }
    | undefined;
  /** Notes and mines gone under LR2's rules, so the mirrored scroll past a negative-BPM reversal does not redraw them. */
  readonly goneDrawObjects: GoneDrawObjects = new GoneDrawObjects();
  /**
   * Reads this frame's audio features: set by each render, run only when something reads {@link audioFrame}, so a skin
   * that never looks at the audio costs no analysis (an FFT and the waveform) at all.
   */
  audioSource: (() => AudioFeatures) | undefined;
  private sampledAudio: { readonly source: () => AudioFeatures; readonly features: AudioFeatures } | undefined;
  /** This frame's audio features (sampled on the play clock, once per render, when first read). */
  get audioFrame(): AudioFeatures | undefined {
    const source = this.audioSource;
    if (source === undefined) return undefined;
    if (this.sampledAudio?.source !== source) this.sampledAudio = { source, features: source() };
    return this.sampledAudio.features;
  }
  /**
   * Lane runs measure lines cross for a skin that draws them (`drawsMeasureLines`), with the lane geometry they were
   * worked out from; rebuilt only when the lanes move.
   */
  measureLineRuns: { signature: number; runs: SideLaneRun[] } | undefined;
  readonly bgaTargetsScratch: PlayfieldBGATarget[] = [];
  /**
   * Per-frame section timing tracker. Logs a console summary every second when enabled (via `?perf` URL flag or
   * `globalThis.__BE_MUSIC_PERF__ = true`). When disabled the wrapper adds no measurable overhead.
   */
  readonly perf: PerfTracker = new PerfTracker('gameplay');
  /** `performance.now()` of the first rendered frame, for the Be-Music entrance fade. */
  enteredAt: number | undefined;
  laneGeometryCache:
    | {
        laneChannels: readonly string[];
        laneCount: number;
        twoPlayer: boolean;
        playSide: PlaySide | undefined;
        playVariant: unknown;
        footPedalChannel: string | undefined;
        layoutMode: unknown;
        stage: BeMusicStage | undefined;
        geometry: ReturnType<typeof resolveGameplayLaneGeometry>;
      }
    | undefined;
  skinBindingInstance: BeMusicGameplayBinding | undefined;
  /** Song images handed to the Be-Music Skin (`frame.chartImage`), from the playing song's asset source. */
  chartImages: ChartImageCache | undefined;
  /**
   * Cropped copies of the `#BGAxx` sub-region textures, for a skin that composites the BGA itself (a canvas image can't
   * carry the crop the way a Pixi sub-texture does). `null` while the crop is being made.
   */
  readonly skinBGACrops: Map<Texture, ImageBitmap | null> = new Map<Texture, ImageBitmap | null>();

  public constructor(play: PlayfieldRuntime) {
    this.play = play;
  }

  /** Moves on to `frame`, the one the view is about to draw. */
  protected showFrame(frame: PlayFrame): void {
    this.drawnFrame = frame;
    this.play = frame.playfield;
  }

  /**
   * The frame being drawn. What changes during the play (how it stands, the chart second, the options, AUTO) is read
   * from here and kept nowhere else, so there is none of it before the first draw.
   */
  get playFrame(): PlayFrame {
    if (this.drawnFrame === undefined) throw new Error('PlayLayers: the frame was read before the first draw');
    return this.drawnFrame;
  }
}
