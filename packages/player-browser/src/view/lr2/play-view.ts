import { chartDeclaredOptions } from '../../chart/chart-declared-options.ts';
import { isFreeZoneChannel } from '@be-music/chart-model';
import { ChartTextOverlay } from '../shared/chart-text.ts';
import { DisplayAreaInfoOverlay, resolveDisplayAreaLabels } from '../shared/display-area-info.ts';
import { BPMChangeWarningOverlay } from '../shared/bpm-change-warning.ts';
import { resolveLinearTargetPace } from '../shared/target-pace.ts';
import {
  resolveLR2Earthquake,
  resolveLR2ManiaVisual,
  LR2_SCREEN_HEIGHT,
} from '../shared/playfield/lr2-mania-visual.ts';
/**
 * The LR2 family's play screen: an LR2 play skin (`play_<variant>.lr2skin`) drawn around the shared playfield
 * (`view/shared/playfield`) in the skin's authored coordinate space, letterboxed into the window. It draws the play session's frames:
 *
 * - the skin's ops, numbers, texts, sliders and bar graphs through the frame's LR2 state (`resolveLR2PlayState` over the
 *   frame's `PlayState` and the play's score);
 * - its timers from the play's moments in the frame (`resolveLR2PlayTimers`, kept by {@link LR2PlayTimers});
 * - the shared playfield through a {@link PlayfieldSkin}: the skin's lane rects, note cells, measure lines, BGA rects,
 *   and the bomb and key-beam spans of its timers. The skin draws the lane backgrounds, key beams and bombs itself.
 *
 * The LR2 lane index and timer ids stay in this view and its modules: the playfield asks by channel. The session times
 * the play from the skin's timing ({@link resolveLR2PlayTiming}) and handles its input.
 */

import { OFFSET_ALL } from '@be-music/skin-beatoraja';
import type { LR2JudgeRegion, LR2Skin } from '@be-music/skin-lr2';
import { LR2_SPECIAL_GRAPHIC, isLR2SpecialGraphic, loadedLR2Skin } from '@be-music/skin-lr2';
import {
  resolveLR2NonstopStage,
  resolveLR2PlayState,
  type LR2PlaySetup,
  type LR2PlayState,
  type LR2PlayFrame,
} from '@be-music/skin-lr2/state';
import { gaugePickType, type GaugeType } from '@be-music/player-engine/ruleset';
import type { CourseView, PlaySide } from '@be-music/player-scene-model';
import type { GameplayLayoutMode } from '@be-music/player-skin-sdk';
import { Container, type Application, type Texture } from 'pixi.js';
import { loadAssetBytes, resolveChartImageAsset } from '../../collection/collection.ts';
import type { BrowserAssetSource } from '../../collection/types.ts';
import { resolvePedalSkinLane } from '../../chart/pedal-lane.ts';
import { resolveScratchSideSlot } from '../../chart/scratch-side.ts';
import type { LR2PlayKit } from '../../host/family-kit.ts';
import { logger } from '../../logger.ts';
import type { PlaySessionOptions } from '../../session/play/play-options.ts';
import { DESIGN_HEIGHT, PIXELS_PER_BEAT } from '../../stage/design.ts';
import { resolveLR2LaneIndex } from '@be-music/player-engine/lanes';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import { releaseTexturesOnHost } from '../../stage/pixi-utils.ts';
import { LR2TextureRetainer } from './texture-retainer.ts';
import { resolvePlayLaneSide } from '../../skin/be-music/play-lane.ts';
import { loadSkinBitmapFonts } from '../../skin/lr2/font-loader.ts';
import type { LR2LoadedFont } from '../../skin/lr2/bitmap-text.ts';
import {
  collectPlaySkinTexturePaths,
  listPlaySkinTextures,
  LR2_SOLID_TEXTURES,
} from '../../skin/lr2/scene-textures.ts';
import { loadSkinAssetTexture, loadTextureFromBytes } from '../../skin/lr2/textures.ts';
import { build, render, type PlayFrameContext } from '../shared/play-frame.ts';
import { PlayLayers } from '../shared/play-layers.ts';
import type { PlayChrome, PlayfieldRuntime } from '../shared/playfield/context.ts';
import { uploadTextures } from '../shared/texture-upload.ts';
import type {
  IntentSink,
  PlayFrame,
  PlayIntent,
  PlayView,
  PlayViewEvent,
  PlayViewTiming,
  PlayfieldBGATarget,
  PlayfieldSkin,
} from '../types.ts';
import {
  collectLR2BGAReadouts,
  collectLR2BGATargets,
  drawLR2FallbackJudge,
  drawLR2PlaySkin,
  resolveBeatorajaDialectNoteCell,
  resolveLR2LaneRect,
  resolveLR2MeasureLines,
  resolveLR2NoteCell,
  type LR2PlayElementsContext,
  LR2_LOADING_FILE_KEY,
  LR2_READY_FILE_KEY,
} from './play-elements.ts';
import { LR2DrawSlice } from './draw-slice.ts';
import type { LR2JudgeRegionState } from './judge-regions.ts';
import { LR2PlayText } from './play-text.ts';
import { LR2PlayTimers, type LR2PlayTimerPlayer } from './play-timers.ts';
import { LR2DialectCharts } from './dialect-charts.ts';
import { moveByAllOffset, resolveBeatorajaLaneHeight } from './dialect-geometry.ts';
import { listLR2OwnCovers, LR2DialectPlay } from './dialect-play.ts';
import { PlayIds, withBeatorajaIds } from './dialect-state.ts';
import { LR2FrameRate, lr2ChartFactsOf, lr2ClockNow } from './scene-inputs.ts';
import { playfieldTouchLanes, TouchLaneInput } from '../shared/touch-lane-input.ts';
import { LR2Turntable } from './play-turntable.ts';
import { readLoadScreenImagePaths } from '../../chart/load-screen-images.ts';

const log = logger('gameplay');

/** How long LR2's miss layer (ops 247 / 248, 267 / 268) stays after a BAD or a POOR. */
const LR2_MISS_LAYER_MS = 1000;

/** Design px above a lane's top through which notes keep drawing as they scroll in from off the stage. */
const NOTE_OVERSCAN = 48;

/**
 * The play skin's timing (`docs/LR2SkinHelp.md`): loading ends `#LOADSTART + #LOADEND` after the scene starts (READY,
 * timer 40), and the chart starts `#PLAYSTART` after that (timer 41), so `#PLAYSTART` is the gap between READY and the
 * chart, not the whole intro (the LR2 default 7-keys skin: about 3 s before the notes, as its title fades). `#FADEOUT`
 * and `#CLOSE` time the ending: the fade-out, then the hold before the next screen. A skin of beatoraja's dialect may
 * give a `#FINISHMARGIN`: the play then ends as beatoraja's does, 5 s after its last note and that long again.
 */
export function resolveLR2PlayTiming(skin: Pick<LR2Skin, 'timing' | 'dialectElements'>): PlayViewTiming {
  const timing = skin.timing;
  const finishMargin = skin.dialectElements?.finishMargin;
  const loadEndOffsetMs = Math.max(0, timing.loadStart ?? 0) + Math.max(0, timing.loadEnd ?? 0);
  return {
    loadEndOffsetMs,
    playStartOffsetMs: loadEndOffsetMs + Math.max(0, timing.playStart ?? 0),
    fadeOutMs: Math.max(0, timing.fadeOut ?? 0),
    closeMs: Math.max(0, timing.close ?? 0),
    ...(finishMargin !== undefined ? { musicEndDelayMs: 5000, finishMarginMs: Math.max(0, finishMargin) } : {}),
  };
}

/** What the LR2 play view draws with besides its kit: the options of the play that change what is drawn. */
export type LR2PlayViewOptions = Pick<
  PlaySessionOptions,
  | 'judgeTimingMs'
  | 'judgeTimingAutoAdjust'
  | 'bpmGuide'
  | 'bpmGuideKinds'
  | 'bga'
  | 'bgaSize'
  | 'autoPlay'
  | 'autoScratch1P'
  | 'autoScratch2P'
  | 'scoreGraph'
  | 'nonstop'
  | 'showInvisibleNotes'
  | 'battleMode'
  | 'lr2ExtraMode'
  | 'gauge2P'
> & {
  /** The gauge the play runs on (a replay's recorded one); GROOVE without one. */
  readonly gauge?: GaugeType;
  /** The play is a course stage, on the course's gauge. */
  readonly courseGauge?: boolean;
  /** The play is a replay played back (LR2 op 84). */
  readonly replay?: boolean;
  /** The course the play is a stage of (or the NONSTOP course it stitches), with the stage being played. */
  readonly course?: CourseView;
  /** Where the chart's files are, for its `#STAGEFILE`, `#BACKBMP` and `#BANNER`. */
  readonly source?: BrowserAssetSource;
};

/** The LR2 play view. See the module comment. */
export class LR2PlayView extends PlayLayers implements PlayView, PlayFrameContext, LR2PlayElementsContext {
  private readonly displayInfo = new DisplayAreaInfoOverlay();
  private readonly bpmChangeWarning = new BPMChangeWarningOverlay();
  private readonly chartText = new ChartTextOverlay();
  public readonly family = 'lr2' as const;
  public readonly timing: PlayViewTiming;
  /** The play options the view draws with; the setters change them during the play. */
  public readonly options: LR2PlayViewOptions;
  public readonly skin: LR2Skin;
  public readonly invisibleNoteSkin: LR2Skin | undefined;
  /** How the LR2 skin answers the shared playfield. */
  public readonly playfieldSkin: PlayfieldSkin;
  /** The LR2 skin's drawing around the shared playfield. */
  public readonly chrome: PlayChrome;
  public readonly timers: LR2PlayTimers;
  /** The fingers on the lanes, sent to the session as `lane` intents while attached. */
  private readonly touchLanes: TouchLaneInput = new TouchLaneInput(playfieldTouchLanes(this));
  public readonly turntable: LR2Turntable = new LR2Turntable();
  public readonly text: LR2PlayText;
  /** The skin's elements under the BGA; the ones over it draw on the skin and overlay layers. */
  public readonly backLayer: Container = new Container();
  public readonly backSlice: LR2DrawSlice = new LR2DrawSlice(this.backLayer);
  public readonly skinSlice: LR2DrawSlice = new LR2DrawSlice(this.skinLayer);
  public readonly overlaySlice: LR2DrawSlice = new LR2DrawSlice(this.overlayLayer);
  /** The skin's images by path, and the chart's images under LR2's special paths; destroyed with the view. */
  public readonly textures: Map<string, Texture> = new Map();
  private fontSheets: Texture[] = [];
  private fonts: ReadonlyMap<number, LR2LoadedFont> = new Map();
  /** Where this view's textures go when the play switches family, so the same bytes are not decoded again. */
  private textureRetainer: LR2TextureRetainer | undefined;
  /** The frame's LR2 state (`resolveLR2PlayState`). */
  public lr2State: LR2PlayState | undefined;
  /** beatoraja's ids, for a skin of its LR2 dialect. */
  private beatorajaIds: PlayIds | undefined;
  public dialectCharts: LR2DialectCharts | undefined;
  public dialect: LR2DialectPlay | undefined;
  /** What stays the same for the play: the LR2 state's setup. */
  private lr2Setup: LR2PlaySetup | undefined;
  /** The frame's facts the setup was made of; it is made again when one changes. */
  private setupSource: Pick<PlayFrame, 'playOptions' | 'chartFacts' | 'playerName' | 'volumes'> | undefined;
  /** Whether the chart has loaded (LR2 op 81; op 80 before): off from the scene start until READY. */
  private loaded = true;
  /** The stage a stitched NONSTOP play shows. */
  private nonstopStage = 0;
  /** Whether a stage of the stitched NONSTOP play has a `#BACKBMP`: the shown stage's then stands in for the chart's. */
  private readonly nonstopBackBMP: boolean;
  private readonly frameRate = new LR2FrameRate();
  /** When each player's last BAD or POOR came, on the play clock: LR2 shows its miss layer for a second after one. */
  private readonly lastMissAt = new Map<PlaySide, number>();
  /** The last judgment of each place on a skin that splits one player's judgments by lane. */
  private readonly regionJudgments = new Map<LR2JudgeRegion, LR2JudgeRegionState>();
  private disposed = false;

  public constructor(kit: LR2PlayKit, play: PlayfieldRuntime, options: LR2PlayViewOptions = {}) {
    super(play);
    this.skin = kit.skin;
    this.invisibleNoteSkin = kit.invisibleNoteSkin;
    this.options = { ...options };
    this.nonstopBackBMP = options.nonstop?.stages.some((stage) => stage.backBMP !== undefined) === true;
    this.timing = resolveLR2PlayTiming(kit.skin);
    this.timers = new LR2PlayTimers(play);
    this.text = new LR2PlayText(kit.skin.systemFonts);
    this.backLayer.label = 'gameplay/skin-back';
    this.backLayer.eventMode = 'none';
    const skin = kit.skin;
    const isDialect = skin.dialect === 'beatoraja';
    this.overlay.scale.set(skin.height / DESIGN_HEIGHT);
    this.playfieldSkin = {
      stage: { width: skin.width, height: skin.height },
      pixelsPerBeat: PIXELS_PER_BEAT * (skin.height / DESIGN_HEIGHT),
      ownsLanes: true,
      laneRect: (channel, stage) => resolveLR2LaneRect(skin, this.laneIndex(channel), stage),
      noteCell: isDialect
        ? (kind, channel, look) => resolveBeatorajaDialectNoteCell(this, kind, this.laneIndex(channel), look)
        : (kind, channel, look) => resolveLR2NoteCell(this, kind, this.laneIndex(channel), look),
      measureLines: () => resolveLR2MeasureLines(this),
      bgaTargets: (out) => collectLR2BGATargets(this, out),
      bombCell: () => undefined,
      bombDurationMs: (channel) => this.timers.bombDurationMs(channel),
      keyOnFadeMs: (channel) => this.timers.keyOnFadeMs(channel),
      ...(isDialect ? this.dialectPlayfield(skin) : {}),
    };
    this.chrome = {
      draw: (width, height) => drawLR2PlaySkin(this, width, height),
      // The judge as text if the skin has none.
      drawText: (seconds) => drawLR2FallbackJudge(this, seconds),
      bombRetired: (channel) => this.timers.bombRetired(channel),
    };
  }

  /** How a skin of beatoraja's dialect answers the playfield besides. */
  private dialectPlayfield(skin: LR2Skin): Pick<PlayfieldSkin, 'guideLines' | 'ownCovers' | 'missedNotes'> {
    const ids = (): PlayIds | undefined => this.beatorajaIds;
    this.dialect = new LR2DialectPlay(skin, this.play, {
      coverOffset: (id) => ids()?.coverOffset(id),
      get frame() {
        return ids()?.frame;
      },
    });
    const missedNotes = this.dialect.missedNotes((channel) =>
      resolveBeatorajaDialectNoteCell(this, 'note', this.laneIndex(channel), undefined, true),
    );
    return {
      guideLines: (kind) => this.dialect?.guideLines(this, kind),
      ownCovers: listLR2OwnCovers(skin),
      ...(missedNotes !== undefined ? { missedNotes } : {}),
    };
  }

  /** The host's `Application`; the view draws only once attached (or built for a host ahead of its first frame). */
  get app(): Application {
    if (!this.host) throw new Error('LR2PlayView: app accessed before attach');
    return this.host.app;
  }

  /** The course's kind, for the combo an expert or grade course shows. */
  get courseKind(): CourseView['kind'] | undefined {
    return this.options.course?.kind;
  }

  /** An LR2 skin paints its own chrome: no Be-Music entrance fade. */
  get paintsThroughBeMusicSkin(): boolean {
    return false;
  }

  /** No Be-Music stage: the lanes the skin does not place fall back to the built-in layout on LR2's canvas. */
  get beMusicStage(): undefined {
    return undefined;
  }

  get layoutMode(): GameplayLayoutMode {
    return 'standard';
  }

  /** beatoraja's dialect has LIFT; LR2 has none. */
  get drawsLift(): boolean {
    return this.skin.dialect === 'beatoraja';
  }

  /**
   * The lanes start at the stage's top edge, so notes scroll in from off the stage. On a skin of beatoraja's dialect a
   * note comes in as its bottom edge reaches the lane.
   */
  get noteOverscan(): number {
    if (this.skin.dialect === 'beatoraja') return 0;
    return NOTE_OVERSCAN * (this.skin.height / DESIGN_HEIGHT);
  }

  /** No Be-Music Skin: the playfield draws nothing of its own as data. */
  get skinBinding(): undefined {
    return undefined;
  }

  /** Parks textures with `retainer` instead of destroying them when this view is replaced mid-play. */
  public useTextureRetainer(retainer: LR2TextureRetainer): void {
    this.textureRetainer = retainer;
  }

  /**
   * Starts the skin's scene, ready and play timers from the clock when this view joins a play already running.
   * Those moments were delivered to the view it replaces.
   */
  public joinRunningPlay(): void {
    if (this.play.hasSceneStarted?.() !== true) return;
    const now = this.play.playClock();
    const startInput = this.skin.timing.startInput;
    if (this.play.isIntroPlaying()) {
      this.loaded = false;
      this.beatorajaIds?.joinRunning(now, false);
      this.timers.handle({ kind: 'scene-start', atMs: now }, startInput);
      return;
    }
    const at = now - Math.max(0, this.play.currentSeconds()) * 1000;
    this.loaded = true;
    this.beatorajaIds?.joinRunning(at, true);
    this.timers.handle({ kind: 'scene-start', atMs: at }, startInput);
    this.timers.handle({ kind: 'load-end', atMs: at }, startInput);
    this.timers.handle({ kind: 'play-start', atMs: at }, startInput);
  }

  /** Builds the layers on `host` ahead of the first frame (a play loading off stage), so its textures can upload. */
  public prepareOn(host: PixiSceneHost): void {
    this.buildLayers(host);
  }

  /** Builds the shared play layers with the skin's own under the BGA. */
  private buildLayers(host: PixiSceneHost): void {
    build(this, host);
    if (this.backLayer.parent === null) {
      this.designRoot.addChildAt(this.backLayer, this.designRoot.getChildIndex(this.bgaLayer));
    }
  }

  /**
   * Loads the skin for the play once its chart is prepared and before its samples decode (the play session's
   * `prepareView`): the LR2 state's setup, the skin's images and the chart's `#STAGEFILE` / `#BACKBMP` / `#BANNER`,
   * its bitmap fonts and its timer spans, then uploads the images to the GPU so the intro's first
   * frames do not stall on them.
   */
  public async prepare(): Promise<void> {
    // Each chart starts the disc at angle 0, spinning at the baseline (an F5 mid-spin would otherwise carry it over).
    this.turntable.reset();
    this.initializeSetup();
    await Promise.all([
      this.loadSkin(),
      this.loadFonts(),
      this.dialect?.load(
        () => this.isGone(),
        (durationsMs) => this.beatorajaIds?.setCharacterMotions(durationsMs),
      ),
    ]);
    if (this.isGone()) return;
    const textures = listPlaySkinTextures(this.skin, this.textures, this.fonts);
    for (const texture of this.dialect?.textures() ?? []) textures.add(texture);
    await this.uploadTextures(textures, () => this.isGone());
  }

  public attach(host: PixiSceneHost, emit: IntentSink<PlayIntent>): void {
    this.buildLayers(host);
    this.touchLanes.attach(host, emit);
    this.displayInfo.attachCanvas(this.designRoot);
    this.bpmChangeWarning.attachCanvas(this.designRoot);
    this.chartText.attachCanvas(this.designRoot);
  }

  public draw(frame: PlayFrame): void {
    this.play = frame.playfield;
    this.playOptions = frame.playOptions;
    this.options.judgeTimingMs = frame.playOptions.judgeTimingMs;
    this.options.judgeTimingAutoAdjust = frame.playOptions.judgeTimingAutoAdjust;
    for (const event of frame.events) this.handleEvent(event);
    this.root.visible = frame.shown;
    if (!frame.shown) this.displayInfo.hide();
    if (!frame.shown) this.bpmChangeWarning.hide();
    if (!frame.shown) this.chartText.hide();
    if (!frame.shown || this.disposed) return;
    this.perf.beginTick();
    this.frameRate.tick(performance.now());
    this.perf.time('updateScores', () => {
      this.updateNonstopStage();
      this.showNonstopBackBMP();
      this.timers.follow(this.timerPlayers(), this.play.playClock());
      this.refreshSetup(frame);
      this.refreshState(frame);
      this.dialect?.follow(this.play, frame.seconds);
      // The disc's angle this frame, before it draws.
      this.turntable.update(this.play.playClock(), {
        introPlaying: this.play.isIntroPlaying(),
        paused: this.play.paused,
      });
    });
    this.perf.time('render', () =>
      // Nothing an LR2 skin draws reacts to the audio: the frame's analysis is left unread (and unrun).
      render(this, frame.seconds, undefined),
    );
    this.applyAllOffset();
    const overlayLanes = Array.from(this.play.laneX, ([channel, lane]) => ({
      ...lane,
      side: resolvePlayLaneSide(this.play, channel),
    }));
    this.displayInfo.update(
      resolveDisplayAreaLabels({
        mode: frame.playOptions.displayAreaInfo,
        lanes: overlayLanes,
        covers: this.play.resolveLaneCovers(),
        settled: this.play.resolveSettledLaneCovers(),
        visibleMs: (cover) =>
          this.play.resolveVisibleMs(
            cover,
            frame.bpm,
            this.play.scrollMapper?.rateAt?.(this.play.currentBeat(frame.seconds)) ?? 1,
          ),
      }),
      this.playfieldSkin.stage,
      this.app.screen,
      this.designRoot.alpha,
      undefined,
      this.app.renderer.resolution,
    );
    this.chartText.show({
      text: frame.chartText ?? '',
      stage: this.playfieldSkin.stage,
      screen: this.app.screen,
      opacity: this.designRoot.alpha,
      resolution: this.app.renderer.resolution,
      lanes: overlayLanes,
      frames: () => {
        const frames: PlayfieldBGATarget[] = [];
        this.playfieldSkin.bgaTargets(frames);
        return frames;
      },
      obstacles: () => collectLR2BGAReadouts(this),
    });
    // LR2's EARTHQUAKE sways the whole play screen.
    const quake = resolveLR2Earthquake(
      resolveLR2ManiaVisual(frame.playOptions),
      this.play.playClock(),
      this.app.screen.height / LR2_SCREEN_HEIGHT,
    );
    this.root.position.set(quake.x, quake.y);
    this.bpmChangeWarning.show({
      enabled: frame.playOptions.bpmChangeWarning || chartDeclaredOptions(this.play.resolvedChart).forecast,
      timing: this.play.timingResolver,
      seconds: frame.seconds,
      lanes: overlayLanes,
      stage: this.playfieldSkin.stage,
      screen: this.app.screen,
      opacity: this.designRoot.alpha,
    });
    const report = this.perf.endFrame(() => ({
      stage: this.app.stage.children.length,
      skin: this.skinLayer.children.length,
      overlay: this.overlayLayer.children.length,
      bga: this.bgaLayer.children.length,
      note: this.noteLayer.children.length,
      bomb: this.bombLayer.children.length,
      text: this.textLayer.children.length,
      notesTotal: this.play.notes.length,
    }));
    if (report) log.debug('perf', report);
  }

  /** Moves and scales the whole skin by the player's All offset, on a skin of beatoraja's dialect. */
  private applyAllOffset(): void {
    const offset = this.dialect?.offsetOf(OFFSET_ALL);
    if (offset === undefined) return;
    const { position, scale } = this.designRoot;
    const place = moveByAllOffset(
      { x: position.x, y: position.y, scaleX: scale.x, scaleY: scale.y },
      this.playfieldSkin.stage,
      offset,
    );
    position.set(place.x, place.y);
    scale.set(place.scaleX, place.scaleY);
  }

  public detach(): void {
    this.displayInfo.detach();
    this.bpmChangeWarning.detach();
    this.chartText.detach();
    this.touchLanes.detach();
  }

  /** Uploads `textures` to the GPU through the host's renderer, when the view has a host. */
  public uploadTextures(textures: Iterable<Texture | undefined>, isCancelled: () => boolean): Promise<void> {
    return uploadTextures(this.host?.app.renderer, textures, isCancelled);
  }

  /** Whether the view draws `skin`, whatever state it was read for. */
  public drawsSkin(skin: LR2Skin): boolean {
    return loadedLR2Skin(skin) === loadedLR2Skin(this.skin);
  }

  /** An LR2 kit carries nothing but its skins, which the view keeps: another skin needs another play. */
  public updateKit(kit: LR2PlayKit): void {
    if (!this.drawsSkin(kit.skin)) log.warn('a play view keeps its skin; ignoring a kit of another skin');
  }

  public dispose(): void {
    this.displayInfo.dispose();
    this.bpmChangeWarning.dispose();
    this.chartText.dispose();
    if (this.disposed) return;
    this.disposed = true;
    this.timers.dispose();
    this.lr2Setup = undefined;
    this.lr2State = undefined;
    // Drop every per-frame child pool before the scene graph so each pooled child is freed through its own `destroy()`.
    try {
      for (const slice of [this.backSlice, this.skinSlice, this.overlaySlice]) slice.destroy();
      this.dialectCharts?.destroy();
      this.dialect?.destroy();
      this.noteLayerPool.destroy();
      this.skinLayerPool.destroy();
      this.overlayLayerPool.destroy();
      this.textLayerPool.destroy();
      this.bombLayerPool.destroy();
      this.bgaLayerPool.destroy();
    } catch (error) {
      log.warn('child pool teardown threw', error);
    }
    this.text.clear();
    if (this.root.parent) this.root.parent.removeChild(this.root);
    try {
      this.root.destroy({ children: true, context: true });
    } catch (error) {
      log.warn('root.destroy threw', error);
    }
    // A play that may show this skin again keeps the textures. Destroying them and decoding the same bytes crashes
    // PixiJS v8. The play destroys the retainer when it ends.
    this.dropNonstopBackBMPAlias();
    this.handTexturesBack();
    try {
      releaseTexturesOnHost(this.host, [...this.textures.values(), ...this.fontSheets]);
      this.fontSheets = [];
    } catch (error) {
      log.warn('texture cleanup threw', error);
    }
    this.textures.clear();
    this.bgaTargetsScratch.length = 0;
  }

  /** The LR2 lane index of `channel` (`#SRC_NOTE` / `#DST_NOTE` index: 1P 0-9, 2P 10-19). */
  private laneIndex(channel: string): number {
    // Asked for every lane and note each frame: read the play's own field, not the resolved chart's, which looks the
    // whole chart over.
    const pedal = this.play.footPedalChannel;
    if (pedal !== undefined) {
      const lane = resolvePedalSkinLane(channel, pedal, this.skin.informationType);
      if (lane === undefined) return -1;
      return lane.side === 2 ? 10 + lane.slot : lane.slot;
    }
    const playVariant = this.play.chartPlayVariant;
    const lane = resolveLR2LaneIndex(channel, playVariant);
    return lane >= 10
      ? 10 + resolveScratchSideSlot(lane - 10, 2, playVariant, this.skin)
      : resolveScratchSideSlot(lane, 1, playVariant, this.skin);
  }

  /** The view or its play is gone: loading stops. */
  private isGone(): boolean {
    return this.disposed || this.play.disposed;
  }

  /** Starts and stops what a moment of the play changes: the skin's timers, the load ops and the turntable. */
  private handleEvent(event: PlayViewEvent): void {
    this.timers.handle(event, this.skin.timing.startInput);
    switch (event.kind) {
      case 'scene-start':
        // LR2 ops 80 / 81 (loading / loaded) gate the stock skin's centred title, genre and artist; 81 lights with
        // READY (timer 40).
        this.loaded = false;
        return;
      case 'load-end':
        this.loaded = true;
        return;
      case 'judge':
        this.keepRegionJudgment(event);
        // The miss layer is a player's, not a side's: one player on both sides has 1P's alone.
        if (event.judge === 'BAD' || event.judge === 'POOR') {
          this.lastMissAt.set(this.play.secondPlayer === undefined ? '1P' : event.side, event.atMs);
        }
        return;
      case 'seek':
        this.lastMissAt.clear();
        this.regionJudgments.clear();
        return;
      case 'lane':
        // A scratch press (a key, AUTO, or the auto scratch) kicks the turntable.
        if (event.action !== 'release' && event.channel !== this.play.footPedalChannel) {
          this.turntable.impulse(event.channel, this.play.playClock());
        }
        return;
      default:
        return;
    }
  }

  /** Keeps a judgment for its place on a skin that splits one player's judgments by lane. */
  private keepRegionJudgment(event: Extract<PlayViewEvent, { kind: 'judge' }>): void {
    if (this.timers.judgeRegions === 1) return;
    const { courseCombo } = this.play.judgeSideState[event.side];
    this.regionJudgments.set(this.timers.judgeRegion(event), {
      judge: event.judge,
      ...(event.emptyPoor ? { emptyPoor: true } : {}),
      combo: event.combo ?? 0,
      ...(courseCombo !== undefined ? { courseCombo } : {}),
    });
  }

  /** The last judgment of a place: a player's own, or that of its share of the lanes on a skin that splits them. */
  public judgeStateOf(region: LR2JudgeRegion): LR2JudgeRegionState | undefined {
    if (this.timers.judgeRegions > 1) return this.regionJudgments.get(region);
    return region === '3P' ? undefined : this.play.judgeSideState[region];
  }

  /**
   * The LR2 state's setup for the play: the skin's `#CUSTOMOPTION` defaults, the options, the gauge, the course, the
   * key mode of the lanes in use (a 5-key chart gets the stock skin's DISABLE LANE overlay on keys 6 and 7) and the
   * chart's long notes, BPM changes and BGA.
   */
  private initializeSetup(): void {
    this.loaded = true;
    this.nonstopStage = 0;
    this.lastMissAt.clear();
    this.regionJudgments.clear();
    this.lr2Setup = this.createSetup(undefined);
    if (this.skin.dialect === 'beatoraja') {
      const judgeTimer = this.skin.dialectElements?.judgeTimer;
      this.beatorajaIds = new PlayIds(this.skin, this.play, {
        autoPlay: this.options.autoPlay === true,
        judgePlates: this.timers.judgeRegions,
        laneHeight: resolveBeatorajaLaneHeight(this.skin),
        ...(judgeTimer !== undefined ? { bombJudge: judgeTimer } : {}),
      });
      this.dialectCharts?.destroy();
      this.dialectCharts = new LR2DialectCharts(this.beatorajaIds.charts);
    }
    this.refreshState();
  }

  /** Makes the setup again when the frame's options, facts on the chart, player or volumes are other ones. */
  private refreshSetup(frame: PlayFrame): void {
    const { playOptions, chartFacts, playerName, volumes } = frame;
    const source = this.setupSource;
    if (
      source !== undefined &&
      source.chartFacts === chartFacts &&
      source.playerName === playerName &&
      hasSameValues(source.playOptions, playOptions) &&
      hasSameValues(source.volumes ?? {}, volumes ?? {})
    ) {
      return;
    }
    this.setupSource = {
      playOptions,
      ...(chartFacts !== undefined ? { chartFacts } : {}),
      ...(playerName !== undefined ? { playerName } : {}),
      ...(volumes !== undefined ? { volumes: { ...volumes } } : {}),
    };
    this.lr2Setup = this.createSetup(this.setupSource);
  }

  private createSetup(source: LR2PlayView['setupSource']): LR2PlaySetup {
    const options = this.options;
    const play = this.play;
    const bpmRange = play.chartBPMRange;
    const total = play.gaugeState.effectiveTotal;
    return {
      ...(source?.chartFacts !== undefined ? lr2ChartFactsOf(source.chartFacts) : {}),
      ...(bpmRange !== undefined ? { bpmRange: { min: bpmRange.minBPM, max: bpmRange.maxBPM } } : {}),
      ...(source?.playerName !== undefined ? { playerName: source.playerName } : {}),
      // A play whose host says nothing of the whole mix's volume plays it in full.
      ...(source?.volumes !== undefined ? { volumes: { ...source.volumes, master: source.volumes.master ?? 1 } } : {}),
      ...(total > 0 ? { gaugeTotal: total } : {}),
      ...(play.chart !== undefined ? { chart: play.chart } : {}),
      lanes: {
        playVariant: play.chartPlayVariant,
        channels: play.laneChannels,
        ...(play.battleSourceVariant !== undefined ? { battleSourceVariant: play.battleSourceVariant } : {}),
      },
      features: {
        // A FREE ZONE note's fixed tail is not a long note.
        longNote: play.notes.some(
          (note) => note.endBeat !== undefined && !isFreeZoneChannel(note.channel, play.chartPlayVariant),
        ),
        bpmChange: (play.timingResolver?.tempoPoints.length ?? 0) > 1,
        bga: play.hasBGA,
      },
      options: {
        ...source?.playOptions,
        autoPlay: options.autoPlay === true,
        autoScratch1P: options.autoScratch1P === true,
        autoScratch2P: options.autoScratch2P === true,
        scoreGraph: options.scoreGraph === true,
        bga: options.bga ?? 'ON',
        bgaSize: options.bgaSize ?? 'NORMAL',
        ...(options.battleMode !== undefined ? { battleMode: options.battleMode } : {}),
        ...(options.lr2ExtraMode !== undefined ? { lr2ExtraMode: options.lr2ExtraMode } : {}),
      },
      gauge: options.gauge ?? 'GROOVE',
      ...(play.secondPlayer !== undefined && options.gauge2P !== undefined
        ? { gauge2P: gaugePickType(options.gauge2P) }
        : {}),
      courseGauge: options.courseGauge === true,
      ...(options.replay === true ? { replay: true } : {}),
      ...(options.course !== undefined ? { course: options.course } : {}),
      customOps: this.skin.customOps,
      flipResult: this.skin.scratchFlip?.flipResult === true,
    };
  }

  /** Both players as the timers follow them; see {@link LR2PlayTimers.follow}. */
  private timerPlayers(): Parameters<LR2PlayTimers['follow']>[0] {
    const { score, playState, secondPlayer } = this.play;
    return {
      '1P': timerPlayerOf(score, playState, this.judgedPoorOf('1P')),
      ...(secondPlayer !== undefined
        ? {
            '2P': timerPlayerOf(
              secondPlayer.score,
              secondPlayer.playState,
              this.judgedPoorOf('2P'),
              secondPlayer.gauge !== undefined,
            ),
          }
        : {}),
    };
  }

  /** A side's POOR judgments without the empty POORs, which its score may count in (LR2's does). */
  private judgedPoorOf(side: PlaySide): number | undefined {
    const frame = this.play.engineFrame;
    return (side === '2P' ? frame?.summary2P : frame?.summary)?.poor;
  }

  /**
   * The frame's LR2 state: the setup's ops and values with the running play (the frame's `PlayState`), the score, the
   * time and the frame rate. NOWBPM freezes at an LR2 negative-BPM reversal and shows a stitched NONSTOP play's stage
   * BPM (`displayBPM`).
   */
  private refreshState(frame?: PlayFrame): void {
    const setup = this.lr2Setup;
    if (setup === undefined) return;
    const play = this.play;
    const seconds = play.currentSeconds();
    const bpm = play.displayBPM(seconds);
    const second = play.secondPlayer;
    // The target (its EX score now and over the chart): numbers 151 / 153, bar graphs 14 / 15. A replay ghost paces as
    // it was played; a fixed target (a rank border, a score rate, a ranking place) advances with the notes judged.
    const targets = frame?.scoreTargets;
    const targetName = targets?.targetLabel !== undefined ? { name: targets.targetLabel } : {};
    const target =
      targets?.targetPaceEXScore !== undefined
        ? {
            exScore: targets.targetPaceEXScore,
            finalEXScore: targets.targetEXScore ?? targets.targetPaceEXScore,
            ...targetName,
          }
        : targets?.targetEXScore !== undefined
          ? {
              exScore: resolveLinearTargetPace(targets.targetEXScore, play.score),
              finalEXScore: targets.targetEXScore,
              ...targetName,
            }
          : undefined;
    const best = targets?.bestEXScore;
    const judgedPoor = this.judgedPoorOf('1P');
    const judgedPoor2P = this.judgedPoorOf('2P');
    const now = play.playClock();
    const { score } = play;
    this.timers.followScore(
      {
        exScore: score.exScore,
        totalNotes: score.total,
        hasJudgment: score.perfect + score.great + score.good + score.bad + score.poor > 0,
        ...(best !== undefined ? { bestEXScore: best } : {}),
        ...(target !== undefined ? { targetEXScore: target.finalEXScore } : {}),
      },
      now,
    );
    this.lr2State = resolveLR2PlayState(setup, {
      play: frame?.state ?? play.playState,
      score: play.score,
      seconds,
      ...(judgedPoor !== undefined ? { judgedPoor } : {}),
      loaded: this.loaded,
      ...(frame?.progress !== undefined ? { loadProgress: frame.progress } : {}),
      ...(this.options.nonstop !== undefined ? { nonstopStage: this.nonstopStage } : {}),
      displayedScore: play.displayedScore,
      ...(bpm !== undefined ? { bpm } : {}),
      // LR2 draws a number of its own dice while the BPM is 0 or negative.
      rolledBPM: 1 + Math.floor(Math.random() * 998),
      fps: this.frameRate.value,
      clock: lr2ClockNow(),
      ...(second !== undefined
        ? {
            secondPlayer: {
              play: frame?.state2P ?? second.playState,
              score: second.score,
              ...(judgedPoor2P !== undefined ? { judgedPoor: judgedPoor2P } : {}),
            },
          }
        : {}),
      judgeTimingMs: this.options.judgeTimingMs ?? 0,
      judgments: {
        '1P': lr2JudgmentOf(this.judgeStateOf('1P')),
        '2P': lr2JudgmentOf(this.judgeStateOf('2P')),
      },
      lastHitMs: {
        ...lastHitOf('1P', play.judgeSideState['1P']),
        ...lastHitOf('2P', play.judgeSideState['2P']),
      },
      missShown: { '1P': this.missShownAt('1P', now), '2P': this.missShownAt('2P', now) },
      ...(frame?.coverKeysHeld !== undefined ? { coverKeysHeld: frame.coverKeysHeld } : {}),
      ...(best !== undefined
        ? {
            best: {
              exScore: targets?.bestPaceEXScore ?? resolveLinearTargetPace(best, play.score),
              finalEXScore: best,
            },
          }
        : {}),
      ...(target !== undefined ? { target } : {}),
    });
    if (frame !== undefined && this.beatorajaIds !== undefined) {
      this.lr2State = withBeatorajaIds(this.lr2State, this.beatorajaIds.read(play, frame, this.loaded));
    }
  }

  /**
   * The stage a stitched NONSTOP play shows: the one LR2 last announced, after a BLANK connection
   * (`resolveLR2NonstopStage`). It moves the stage ops (280-289) and the title; the skin stays as parsed for the first
   * stage, as LR2 reads it once for the whole play.
   */
  private updateNonstopStage(): void {
    const nonstop = this.options.nonstop;
    if (nonstop === undefined || this.options.course === undefined) return;
    this.nonstopStage = resolveLR2NonstopStage(nonstop.stages, this.play.currentSeconds());
  }

  /**
   * Shows the `#BACKBMP` of the stage the play shows (`gr=101`), as the skin reads it under LR2's special path: a stage
   * without one draws nothing there. The skin's present / absent ops (195 / 194) stay the first stage's, as the skin is
   * set up once for the whole play.
   */
  private showNonstopBackBMP(): void {
    if (!this.nonstopBackBMP) return;
    const texture = this.textures.get(nonstopBackBMPKey(this.nonstopStage));
    if (texture !== undefined) this.textures.set(LR2_SPECIAL_GRAPHIC.BACKBMP, texture);
    else this.textures.delete(LR2_SPECIAL_GRAPHIC.BACKBMP);
  }

  /** Drops the shown stage's `#BACKBMP` from its alias key, so the texture is handed back or released once. */
  private dropNonstopBackBMPAlias(): void {
    if (this.nonstopBackBMP) this.textures.delete(LR2_SPECIAL_GRAPHIC.BACKBMP);
  }

  private missShownAt(side: PlaySide, now: number): boolean {
    const at = this.lastMissAt.get(side);
    return at !== undefined && now - at < LR2_MISS_LAYER_MS;
  }

  /** Gives this view's textures back to the play's retainer. Destroying them is the retainer's, when the play ends. */
  private handTexturesBack(): void {
    const retainer = this.textureRetainer;
    if (retainer === undefined || this.textures.size === 0) return;
    const dropped = retainer.keep(this.skin, this.textures);
    this.textures.clear();
    for (const texture of dropped.values()) texture.destroy(true);
  }

  /** A texture loaded after this view was replaced stays with the retainer. Otherwise it is destroyed. */
  private releaseUnownedTexture(path: string, texture: Texture): void {
    const retainer = this.textureRetainer;
    if (retainer === undefined) {
      texture.destroy(true);
      return;
    }
    for (const dropped of retainer.keep(this.skin, new Map([[path, texture]])).values()) dropped.destroy(true);
  }

  private async loadFonts(): Promise<void> {
    const { texts, lr2FontPaths, files } = this.skin;
    const used = new Set(texts.map((text) => text.font));
    try {
      const fonts = await loadSkinBitmapFonts(lr2FontPaths, files, used);
      const sheets = [...fonts.values()].flatMap((font) => [...font.textures.values()]);
      if (this.isGone()) {
        releaseTexturesOnHost(this.host, sheets);
        return;
      }
      this.fontSheets = sheets;
      this.fonts = fonts;
      this.text.setFonts(fonts);
    } catch (error) {
      log.warn('Bitmap font loading failed; using system fonts', error);
    }
  }

  private async loadSkin(): Promise<void> {
    const skin = this.skin;
    const adopted = this.textureRetainer?.adopt(skin);
    if (adopted !== undefined) {
      for (const [path, texture] of adopted) this.textures.set(path, texture);
    }
    // After the retained textures: LR2's black and white images need no file.
    for (const [path, texture] of LR2_SOLID_TEXTURES) this.textures.set(path, texture);
    this.timers.setSpans(skin);
    const imagePaths = collectPlaySkinTexturePaths(skin);
    await Promise.all(
      [...imagePaths].map(async (path) => {
        if (this.isGone() || isLR2SpecialGraphic(path) || this.textures.has(path)) return;
        const texture = await loadSkinAssetTexture(skin, path);
        if (!texture) return;
        if (this.isGone()) {
          this.releaseUnownedTexture(path, texture);
          return;
        }
        this.textures.set(path, texture);
      }),
    );
    if (this.isGone()) return;
    // The invisible-note overlay: `notes.note[3]` of the 9-keys play skin, from that skin's files (the stock theme's
    // shared `frame.tga`, so usually already loaded under the same path).
    const invisibleNoteSkin = this.invisibleNoteSkin;
    const invisibleNoteSrc = invisibleNoteSkin?.notes.note?.[3];
    if (
      invisibleNoteSkin !== undefined &&
      invisibleNoteSrc?.imagePath &&
      !this.textures.has(invisibleNoteSrc.imagePath)
    ) {
      const texture = await loadSkinAssetTexture(invisibleNoteSkin, invisibleNoteSrc.imagePath);
      if (this.isGone()) {
        if (texture) this.releaseUnownedTexture(invisibleNoteSrc.imagePath, texture);
        return;
      }
      if (texture) this.textures.set(invisibleNoteSrc.imagePath, texture);
    }
    if (this.isGone()) return;
    await this.loadChartGraphics();
  }

  /**
   * The chart's `#STAGEFILE` / `#BACKBMP` / `#BANNER` under LR2's special paths, for skin elements on `gr=100/101/102`.
   * A chart without one (or one that fails to decode) leaves the skin's "absent" branch (ops 190 / 192 / 194) to draw.
   */
  private async loadChartGraphics(): Promise<void> {
    const chartEntry = this.play.chart;
    const source = this.options.source;
    if (!chartEntry || !source) return;
    const meta = chartEntry.chart.metadata;
    const candidates: Array<{ key: string; assetPath: string }> = [];
    if (meta.stageFile) candidates.push({ key: LR2_SPECIAL_GRAPHIC.STAGEFILE, assetPath: meta.stageFile });
    // KaleidBeat's load-screen images, drawn in the stage file's place while the play loads and from READY on.
    const loadScreens = readLoadScreenImagePaths(chartEntry.chart.bms);
    if (loadScreens.loadingFile) candidates.push({ key: LR2_LOADING_FILE_KEY, assetPath: loadScreens.loadingFile });
    if (loadScreens.readyFile) candidates.push({ key: LR2_READY_FILE_KEY, assetPath: loadScreens.readyFile });
    if (this.nonstopBackBMP) {
      // Each stage's own, under a key of its own; `showNonstopBackBMP` shows the shown stage's.
      this.options.nonstop?.stages.forEach((stage, index) => {
        if (stage.backBMP !== undefined) candidates.push({ key: nonstopBackBMPKey(index), assetPath: stage.backBMP });
      });
    } else if (meta.backBMP) candidates.push({ key: LR2_SPECIAL_GRAPHIC.BACKBMP, assetPath: meta.backBMP });
    if (meta.banner) candidates.push({ key: LR2_SPECIAL_GRAPHIC.BANNER, assetPath: meta.banner });
    await Promise.all(
      candidates.map(async ({ key, assetPath }) => {
        // The chart's files are read on demand; the image-aware lookup finds a `.bmp` declared but bundled as `.png`.
        const bytes = await loadAssetBytes(resolveChartImageAsset(source, chartEntry.chartPath, assetPath));
        if (!bytes) return;
        try {
          const texture = await loadTextureFromBytes(assetPath, bytes);
          if (!texture) return;
          if (this.isGone()) {
            this.releaseUnownedTexture(key, texture);
            return;
          }
          this.textures.set(key, texture);
        } catch {
          // A decode failure leaves the skin's "asset absent" branch to draw.
        }
      }),
    );
  }
}

/** How far off the last hit of `side` was, for one that has a timing. */
function lastHitOf(
  side: PlaySide,
  state: PlayfieldRuntime['judgeSideState']['1P'],
): NonNullable<LR2PlayFrame['lastHitMs']> {
  const deltaMs = state.timings?.last?.deltaMs;
  return deltaMs !== undefined ? { [side]: deltaMs } : {};
}

/**
 * A player as the timers follow them; `judgedPoor` is the POOR judgments alone where the score counts more in, and
 * `hasGauge` whether the engine has given the gauge.
 */
function timerPlayerOf(
  score: PlayfieldRuntime['score'],
  state: PlayfieldRuntime['playState'],
  judgedPoor: number | undefined,
  hasGauge = true,
): LR2PlayTimerPlayer {
  const judged = score.perfect + score.great + score.good + score.bad + (judgedPoor ?? score.poor);
  const notesDone = score.total > 0 && judged >= score.total;
  return {
    notesDone,
    fullCombo: notesDone && (score.fullCombo ?? state.maxCombo >= score.total),
    ...(hasGauge ? { gauge: state.gauge } : {}),
  };
}

/** Whether two option sets hold the same values: a running play hands its options over anew every frame. */
function hasSameValues<T extends object>(left: T, right: T): boolean {
  if (left === right) return true;
  const keys = Object.keys(right) as (keyof T)[];
  return keys.length === Object.keys(left).length && keys.every((key) => left[key] === right[key]);
}

/** The judgment a side's judge ops (241-246 / 261-266) hold for: LR2 starts a play on the empty POOR. */
function lr2JudgmentOf(
  state: LR2JudgeRegionState | undefined,
): NonNullable<NonNullable<LR2PlayFrame['judgments']>['1P']> {
  return state === undefined || state.judge === '' || state.emptyPoor === true ? 'EMPTY_POOR' : state.judge;
}

/** The texture key of a stitched NONSTOP stage's `#BACKBMP`. */
function nonstopBackBMPKey(stage: number): string {
  return `${LR2_SPECIAL_GRAPHIC.BACKBMP}:stage${stage}`;
}
