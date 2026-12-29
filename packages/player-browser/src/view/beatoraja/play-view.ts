import { skinPropertyOps } from './bmz-buttons.ts';
import { followConditionalTimeline, type ConditionalTimeline } from './play/conditional-layout.ts';
import { resolveConstantDurationMs, type ChartConstantLatch } from '../../chart/chart-constant.ts';
import { chartDeclaredOptions } from '../../chart/chart-declared-options.ts';
import { ChartTextOverlay } from '../shared/chart-text.ts';
import type { BGAFeed } from '../../media/bga-camera.ts';
import type { BGAOpacityTimelines, BGAOverflow, VideoFilePlayback } from '@be-music/chart-model';
import { collectBPMGuideEvents, type BPMGuideKinds } from '../../chart/bpm-guide.ts';
import { DisplayAreaInfoOverlay, resolveDisplayAreaLabels } from '../shared/display-area-info.ts';
import { BPMChangeWarningOverlay } from '../shared/bpm-change-warning.ts';
import {
  resolveLR2Earthquake,
  resolveLR2ManiaVisual,
  LR2_SCREEN_HEIGHT,
} from '../shared/playfield/lr2-mania-visual.ts';
import { resolveHiddenNoteChannels } from '../shared/playfield/hidden-note-channels.ts';
import { resolveLaneDim } from '../shared/playfield/lane-brightness.ts';
import { chartToPlaySeconds, type PlayedTempo } from '@be-music/player-engine/replay';
import { resolveConstantVisibility, resolveWhiteNumber, resolveLaneCover } from '@be-music/player-scene-model';
import { resolveBeatorajaAssignedLane, type BeatorajaLaneMove } from '@be-music/skin-beatoraja/scene';
import { resolvePreparedLaneMoves, type PreparedLaneNotes } from './play/lane-moves.ts';
/**
 * The beatoraja family's play screen: a beatoraja play skin (`play_<variant>`) drawn by `BeatorajaPlaySkinView` with the
 * play's notes, lane markers and BGA spliced in where the skin authors them (`BeatorajaPlayStage`), its canvas fitted
 * into the window. It draws the play session's frames:
 *
 * - the skin's ops, timers, numbers, texts, graphs and offsets through the bridge ({@link BeatorajaPlayBridge}): the
 *   frame's `PlayState` and events, the engine's latest frame, resolved by `@be-music/skin-beatoraja/scene`;
 * - the notes and markers on the engine's clock at the play state's hi-speed, the BGA from the session's textures;
 * - the chart's own images in the skin's synthetic slots (-100 to -102), and the skin's Lua sounds through the audio
 *   service.
 *
 * The skin's cover buttons and the mouse wheel come back as cover intents; the cover keys and the hi-speed keys are the
 * session's (`PlaySessionOptions.coverKeys`), and the view shows what they set for a moment. The session times the
 * play from the view's timing ({@link resolveBeatorajaPlayTiming}): READY follows loading, the chart starts
 * after the skin's `playstart` interval, and the play ends over the skin's `fadeout`, or, failed, after its `close`.
 */

import {
  buildBaseOpSet,
  compilePomyuChara,
  normalizeBeatorajaNote,
  normalizeBeatorajaSliders,
  OFFSET_ALL,
  type BeatorajaSkin,
  type BeatorajaSkinConfig,
} from '@be-music/skin-beatoraja';
import { resolveBMZBPMLeadMs, withBeatorajaCourseStageOps } from '@be-music/skin-beatoraja/scene';
import type { BeMusicEvent, BeMusicJSON } from '@be-music/chart-source';
import {
  createBeatAtSecondsResolverFromTimingResolver,
  type ChartPlayVariant,
  type ResolvedChart,
} from '@be-music/chart-model';
import type { PlayerGaugeSummary, PlayerUIFrameNote, PlayerUIFramePayload } from '@be-music/player-engine/signals';
import type { RulesetId, ScoreSummary } from '@be-music/player-engine/ruleset';
import type { CourseView, HiSpeedTransition, LibraryChart, PlayState } from '@be-music/player-scene-model';
import type { BeMusicJudgeWindows } from '@be-music/player-skin-sdk';
import { BEATORAJA_HI_SPEED_SCALE } from '@be-music/player-scene-model';
import { Container, Text, type Texture } from 'pixi.js';
import { computeBeatorajaBPMGraph, type BeatorajaBPMGraph } from '../../chart/beatoraja/bpm-graph.ts';
import { changedModeGauges } from '../../chart/beatoraja/changed-mode-gauges.ts';
import { computeBeatorajaChartMarkers } from '../../chart/beatoraja/markers.ts';
import {
  computeBeatorajaChartNoteDistribution,
  type BeatorajaChartNoteDistribution,
} from '../../chart/beatoraja/note-distribution.ts';
import type { BrowserAssetSource } from '../../collection/types.ts';
import type { BeatorajaKit } from '../../host/family-kit.ts';
import { logger } from '../../logger.ts';
import type { BGACue, NonstopBGAStage, NonstopStageBGATimeline } from '../../chart/bga-timeline.ts';
import { DESIGN_HEIGHT, DESIGN_WIDTH, KEY_ON_FADE_OUT_MS } from '../../stage/design.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import type { BeatorajaSkinAudio } from '../../skin/beatoraja/audio.ts';
import type { PlayReplayViewScale } from '../../session/play/play-session-theme.ts';
import { playEndingFadeAlpha } from '../shared/play-frame.ts';
import { uploadTextures } from '../shared/texture-upload.ts';
import { TouchLaneInput } from '../shared/touch-lane-input.ts';
import type {
  IntentSink,
  PlayFrame,
  PlayIntent,
  PlayView,
  PlayViewSetting,
  PlayViewTiming,
  PlayfieldSkin,
} from '../types.ts';
import { isGaugeRef, resolveBeatorajaOptionRef } from './option-refs.ts';
import { BeatorajaPlayBridge } from './play-bridge.ts';
import { beatorajaPlayBridgeFrame, beatorajaPlayBridgeStart, type RecordedPlay } from './play-bridge-frame.ts';
import { resolveBGASizeStretch } from './play/bga-surface.ts';
import { BeatorajaPlayStage, type BeatorajaPlayBGA, type BeatorajaPlayChartLayout } from './play-stage.ts';
import {
  resolveBeatorajaPlayedChart,
  resolveBeatorajaPlayScroll,
  type BeatorajaPlayScroll,
  type BeatorajaPreparedScroll,
} from './play/scroll-placement.ts';
import { countJudgePlates, readJudgeComboMetrics } from './play/skin-metrics.ts';
import { BeatorajaViewChartImages, resolveBeatorajaFadeOutMs, resolveSkinCustomOffsets } from './scene-frame.ts';
import { beatorajaVolumeIntent } from './volumes.ts';

const log = logger('beatoraja-gameplay');

/** @deprecated The legacy fixed lead-in. Play timing now uses the skin's `playstart` (zero when omitted). */
export const BEATORAJA_PLAY_LEAD_IN_MS = 1500;

/** How far the skin's cover buttons move a cover: 5 % of the lane per click (Shift reverses). */
const COVER_BUTTON_STEP = 0.05;

/** The wheel moves SUDDEN+ by 0.5 % of the lane per tick, 2.5 % with Shift. */
const WHEEL_COVER_STEP = 0.005;
const WHEEL_COVER_STEP_SHIFT = 0.025;

/** The view-setting feedback shows fully for 800 ms, then fades over 600 ms. */
const INDICATOR_HOLD_MS = 800;
const INDICATOR_FADE_MS = 600;

/** The skin's buttons that move the covers: `LANECOVER` (330), `LIFT` (331), `HIDDEN` (332). */
const BUTTON_LANECOVER = 330;
const BUTTON_LIFT = 331;
const BUTTON_HIDDEN = 332;

/** The beatoraja scale the replay reads the hi-speed on: a lane is four beats at hi-speed 1. */
const BEATORAJA_REPLAY_VIEW: PlayReplayViewScale = { scale: BEATORAJA_HI_SPEED_SCALE, laneBeats: 4 };

/** The skin's input/loading offsets and its READY interval; omitted beatoraja timings default to zero. */
export function resolveBeatorajaPlayTiming(
  skin: Pick<BeatorajaSkin, 'fadeout' | 'close' | 'input' | 'loadstart' | 'loadend' | 'playstart' | 'finishmargin'>,
): PlayViewTiming {
  const duration = (value: number | undefined) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  const loadEndOffsetMs = duration(skin.loadstart) + duration(skin.loadend);
  const playStartAfterLoadEndMs = duration(skin.playstart);
  return {
    inputStartOffsetMs: duration(skin.input),
    loadEndOffsetMs,
    playStartOffsetMs: loadEndOffsetMs + playStartAfterLoadEndMs,
    playStartAfterLoadEndMs,
    musicEndDelayMs: 5000,
    finishMarginMs: duration(skin.finishmargin),
    fadeOutMs: resolveBeatorajaFadeOutMs(skin.fadeout),
    closeMs: duration(skin.close),
  };
}

/**
 * The skin's options as ops (`buildBaseOpSet`), with a course stage's: they pick a destination's `if[]` alternatives
 * (beatoraja's per-layout BGA and lane presets) for the whole play.
 */
function resolveSkinConfigOps(
  skinConfig: BeatorajaSkinConfig | undefined,
  course: CourseView | undefined,
): ReadonlySet<number> {
  return withBeatorajaCourseStageOps(buildBaseOpSet(skinConfig?.option), course);
}

/** What a skin tells bmz-player's ids: the ops its own options take, and when it announces a BPM change. */
function readBMZSkin(skin: BeatorajaSkin): { readonly skinOps: ReadonlySet<number>; readonly bpmLeadMs?: number } {
  const bpmLeadMs = resolveBMZBPMLeadMs((skin as { bmzBpmChangePreview?: unknown }).bmzBpmChangePreview);
  return { skinOps: skinPropertyOps(skin), ...(bpmLeadMs !== undefined ? { bpmLeadMs } : {}) };
}

/** What the beatoraja play view reads of the running play: the play session's members of these names. */
export interface BeatorajaPlayRuntime extends ConditionalTimeline, BeatorajaPreparedScroll {
  readonly conditionalChart?: BeMusicJSON;
  /** In a two-player play, the chart's events with the 2P player's branches, once the engine reports a path. */
  readonly secondPlayerEvents?: readonly BeMusicEvent[] | undefined;
  /** The scratch lanes AUTO SCRATCH plays; empty when it is off. */
  readonly autoScratchChannels: ReadonlySet<string>;
  readonly chart: LibraryChart | undefined;
  /** The chart as the play plays it (its `#RANDOM` branches drawn), before DP FLIP. */
  readonly resolvedChart: BeMusicJSON | undefined;
  readonly chartPlayVariant: ChartPlayVariant;
  /** The foot pedal's channel when the play is a nanasi pedal chart's (FOOTPEDAL). */
  readonly footPedalChannel?: string;
  /** The visible time the chart's `#OPTION CONSTANT` is fixed at. */
  readonly chartConstant: ChartConstantLatch;
  /** The camera the BGA frame shows in place of the chart's BGA (`PlayScene.setBGACamera`). */
  readonly bgaCamera?: BGAFeed | undefined;
  /** An LRX chart's composited BGA, shown when no camera is. */
  readonly lrxBGA?: BGAFeed | undefined;
  /** The play's Visual CONSTANT switch and the course's NO_SPEED lock, which decide whether `#SPEED` scrolls. */
  readonly options?: {
    readonly visualConstant?: boolean;
    readonly hiSpeedLocked?: boolean;
    /** The ruleset that judges the play, LR2's by default. */
    readonly judgeRuleset?: RulesetId;
    /** Which plays show the BGA; every play by default. */
    readonly bga?: PlayFrame['playOptions']['bga'];
    /** How the BGA fills a destination without a `stretch`. */
    readonly bgaSize?: 'NORMAL' | 'EXTEND';
    /** The replay played back, when the play is one's. */
    readonly replay?: RecordedPlay;
    /** The BATTLE option. */
    readonly battleMode?: PlayFrame['playOptions']['battleMode'];
  };
  /** The prepared play: what a lane option did to the notes, for the skin's assigned lanes. */
  readonly preparedChart?:
    | (NonNullable<BeatorajaPreparedScroll['preparedChart']> & PreparedLaneNotes & { readonly battleMode?: string })
    | undefined;
  readonly notes: readonly PlayerUIFrameNote[];
  /** The notes the lanes draw before the engine's first frame: `notes`, and a seamless PRACTICE loop's next round. */
  readonly drawNotes: readonly PlayerUIFrameNote[];
  readonly mineNotes: readonly PlayerUIFrameNote[];
  readonly invisibleNotes: readonly PlayerUIFrameNote[];
  /** The engine's latest frame; `undefined` before its first. */
  readonly engineFrame: Readonly<PlayerUIFramePayload> | undefined;
  /** The engine's counts as the play started (all 0 but the total), for the intro before its first frame. */
  readonly score: ScoreSummary;
  readonly gaugeState: PlayerGaugeSummary;
  readonly scrollHiSpeed: HiSpeedTransition;
  readonly bgaTextures: ReadonlyMap<string, Texture>;
  readonly bgaSubRegionOrigins?: ReadonlyMap<string, { x: number; y: number }>;
  readonly bgaLayerTextures: ReadonlyMap<string, Texture>;
  readonly bgaVideos: ReadonlyMap<string, { video: HTMLVideoElement; file?: VideoFilePlayback }>;
  readonly poorBGAMode?: 0 | 1 | 2;
  /** KaleidBeat's BGA overflow, set once the BGA has loaded. */
  readonly bgaOverflow?: BGAOverflow;
  readonly bgaTimeline: {
    videoFile?: BGACue;
    base: BGACue[];
    layer: BGACue[];
    layer2?: BGACue[];
    poor: BGACue[];
    opacity?: BGAOpacityTimelines;
  };
  /** A stitched NONSTOP chart's cues split by stage (`splitNonstopBGATimeline`), for the BGA's crossfade at a seam. */
  readonly nonstopBGATimelines: readonly NonstopStageBGATimeline[] | undefined;
  readonly assetsLoading: boolean;
  readonly exiting: boolean;
  readonly exitFadeStartedAt: number | undefined;
  readonly exitFadeOutMs: number;
  readonly playMoments: { readonly failedAtMs?: number };
  /**
   * The windows the engine judges the play by (its judge ruleset's, after the debug override), once it has started;
   * the timing visualizer's bands show the key lanes' ones.
   */
  readonly judgeWindows: BeMusicJudgeWindows | undefined;
  readonly disposed: boolean;
  playClock(): number;
  /** The chart second the play starts at: 0, or below 0 when it starts before its chart. */
  readonly chartStartSeconds: number;
  /** The tempo the play has run at so far, which turns chart time into the time played (`chartToPlaySeconds`). */
  readonly playedTempo: PlayedTempo;
  currentSeconds(): number;
  currentBeat(seconds: number): number;
  /** True once the play's intro timeline has started. Absent on a stand-in that never starts. */
  hasSceneStarted?(): boolean;
  isIntroPlaying(): boolean;
  resolveChartDurationSeconds(): number;
}

/** What the beatoraja play view draws with besides its kit. */
export interface BeatorajaPlayViewOptions {
  /** Show hidden keysound objects as green inspection markers. Off by default. */
  readonly showInvisibleNotes?: boolean;
  /** Which labels BPM GUIDE shows; beatoraja's BPM and STOP by default. */
  readonly bpmGuideKinds?: BPMGuideKinds;
  /** The play is AUTO PLAY. */
  readonly autoPlay?: boolean;
  /** DP FLIP: the chart's sides swap, for the skin's per-side readouts (the notes come flipped from the session). */
  readonly dpFlip?: boolean;
  /** The course the play is a stage of, with the stage being played. */
  readonly course?: CourseView;
  /** The stages of a stitched NONSTOP chart (`PlaySessionOptions.nonstop`), whose BGA cross-fades at each seam. */
  readonly chartOptionProgram?: import('@be-music/chart-model').ChartOptionProgram;
  readonly nonstop?: { readonly stages: readonly (NonstopBGAStage & { readonly backBMP?: string })[] };
  /** Where the chart's files are, for its `#STAGEFILE`, `#BACKBMP` and `#BANNER`. */
  readonly source?: BrowserAssetSource;
  /** Where the skin's Lua sounds play (`main_state.audio_*`); they are silent without it. */
  readonly skinSounds?: BeatorajaSkinAudio;
}

/** What the view works out of the chart once it is prepared. */
interface PreparedChart {
  readonly chart: BeMusicJSON;
  readonly analysis: BeatorajaChartNoteDistribution;
  readonly bpmGraph: BeatorajaBPMGraph | undefined;
  readonly layout: BeatorajaPlayChartLayout;
}

/** The beatoraja play view. See the module comment. */
export class BeatorajaPlayView implements PlayView {
  private readonly displayInfo = new DisplayAreaInfoOverlay();
  private readonly bpmChangeWarning = new BPMChangeWarningOverlay();
  private readonly chartText = new ChartTextOverlay();
  public readonly family = 'beatoraja' as const;
  public readonly root: Container = new Container();
  public readonly timing: PlayViewTiming;
  /** How the view answers the session: the skin's canvas and the beam fade. */
  public readonly playfieldSkin: PlayfieldSkin;
  /**
   * The canvas under the fingers: no touch lanes (the skin owns its lanes and lays none out for the playfield), but a
   * finger still keeps the page from scrolling or zooming, as on every play screen.
   */
  private readonly touchLanes: TouchLaneInput = new TouchLaneInput({
    stage: () => this.playfieldSkin.stage,
    lanes: () => [],
    liftCount: () => 0,
  });
  private kit: BeatorajaKit;
  private readonly play: BeatorajaPlayRuntime;
  private readonly options: BeatorajaPlayViewOptions;
  private showInvisibleNotes: boolean;
  private bpmGuideKinds: BPMGuideKinds | undefined;
  private readonly chartImages: BeatorajaViewChartImages;
  private prepared: PreparedChart | undefined;
  private bridge: BeatorajaPlayBridge | undefined;
  private playOptions: PlayFrame['playOptions'] | undefined;
  private laneMoves: readonly BeatorajaLaneMove[] | undefined;
  private stage: BeatorajaPlayStage | undefined;
  private host: PixiSceneHost | undefined;
  /** The host the play loads on, for the GPU upload of its BGA before the view is attached. */
  private uploadHost: PixiSceneHost | undefined;
  private emit: IntentSink<PlayIntent> | undefined;
  /** READY has been reached: the notes stand at the chart's start until the engine's first frame. */
  private loaded = false;
  private wasPaused = false;
  private state: PlayState | undefined;
  private indicator: Text | undefined;
  private indicatorShownAt = 0;
  private disposed = false;

  public constructor(kit: BeatorajaKit, play: BeatorajaPlayRuntime, options: BeatorajaPlayViewOptions = {}) {
    this.kit = kit;
    this.play = play;
    this.options = options;
    this.showInvisibleNotes = options.showInvisibleNotes === true;
    this.bpmGuideKinds = options.bpmGuideKinds;
    this.timing = resolveBeatorajaPlayTiming(kit.kit.skin);
    this.chartImages = new BeatorajaViewChartImages(
      play.chart,
      options.source,
      options.nonstop !== undefined
        ? { stages: options.nonstop.stages, currentSeconds: () => play.currentSeconds() }
        : undefined,
      { pomyuChara: true, loadScreenPhase: () => (play.assetsLoading ? 'loading' : 'ready') },
    );
    const skin = kit.kit.skin;
    this.playfieldSkin = {
      stage: {
        width: typeof skin.w === 'number' && skin.w > 0 ? skin.w : DESIGN_WIDTH,
        height: typeof skin.h === 'number' && skin.h > 0 ? skin.h : DESIGN_HEIGHT,
      },
      ownsLanes: true,
      laneRect: () => undefined,
      noteCell: () => undefined,
      measureLines: () => undefined,
      bgaTargets: () => {},
      bombCell: () => undefined,
      bombDurationMs: () => 0,
      keyOnFadeMs: () => KEY_ON_FADE_OUT_MS,
    };
  }

  /** Keeps `host` for the GPU upload of what the play loads before the view is attached. */
  public prepareOn(host: PixiSceneHost): void {
    this.uploadHost = host;
  }

  /**
   * Starts the skin's scene timers from the clock when this view joins a play already running. Those moments were
   * delivered to the view it replaces; without them a beatoraja skin stays on its loading frame.
   */
  public joinRunningPlay(): void {
    const bridge = this.bridge;
    if (bridge === undefined || this.play.hasSceneStarted?.() !== true) return;
    const now = this.play.playClock();
    const chartStarted = !this.play.isIntroPlaying();
    const { chartStartSeconds, playedTempo } = this.play;
    const playedSeconds = chartToPlaySeconds(this.play.currentSeconds(), playedTempo, chartStartSeconds);
    const at = chartStarted ? now - playedSeconds * 1000 : now;
    bridge.joinRunning(at, chartStarted);
  }

  /** Toggles the inspection overlay without restarting the play. */
  public setShowInvisibleNotes(enabled: boolean): void {
    this.showInvisibleNotes = enabled;
  }

  /** Changes which labels BPM GUIDE shows, from the next frame. */
  public setBPMGuideKinds(kinds: BPMGuideKinds): void {
    this.bpmGuideKinds = kinds;
  }

  /**
   * Gets the skin ready for the play once its chart is prepared (the session's `prepareView`): the chart as the play
   * plays it (DP FLIP applied for the skin's per-side readouts), its BPM graph, note distribution, markers and scroll,
   * the bridge, the skin with the notes and markers, and the chart's own images.
   */
  public async prepare(): Promise<void> {
    if (this.disposed || this.prepared !== undefined) return;
    const play = this.play;
    const resolved = play.resolvedChart ?? play.chart?.chart;
    if (resolved === undefined) return;
    const dpFlip = this.options.dpFlip === true;
    const played = resolveBeatorajaPlayedChart(resolved, play, dpFlip);
    const chart = played.source;
    const skin = this.kit.kit.skin;
    // Visual CONSTANT ignores `#SPEED` (`LaneRenderer`'s `speed` is 1), unless a NO_SPEED course turns it off.
    const constant = resolveConstantVisibility({
      enabled: play.options?.visualConstant === true || chartDeclaredOptions(play.resolvedChart).constant,
      noSpeed: play.options?.hiSpeedLocked,
    });
    const scrollOptions = { ignoreSpeed: constant.enabled };
    const scroll = resolveBeatorajaPlayScroll(chart, play, scrollOptions);
    const timeMarkers = normalizeBeatorajaNote(skin.note).time.length > 0;
    const resolvedPlay = play.resolvedPlayChart;
    const guideEvents = resolvedPlay?.timing
      ? collectBPMGuideEvents(resolvedPlay.timing, resolvedPlay.scroll, resolvedPlay.speed)
      : [];
    this.prepared = {
      chart,
      analysis: computeBeatorajaChartNoteDistribution(played),
      // The chart the engine plays has its scroll modifier applied.
      bpmGraph: computeBeatorajaBPMGraph(resolvedPlay ?? played),
      layout: {
        variant: play.chartPlayVariant,
        footPedalChannel: play.footPedalChannel,
        scrollMapper: scroll.scrollMapper,
        timelineBeats: scroll.timelineBeats,
        beatToSeconds: scroll.beatToSeconds,
        beatAtSeconds: play.resolvedPlayChart?.timing
          ? createBeatAtSecondsResolverFromTimingResolver(play.resolvedPlayChart.timing, play.chartStartSeconds)
          : undefined,
        // One-second time ticks when the skin authors `time[]` markers.
        markers: {
          ...computeBeatorajaChartMarkers(chart, {
            timeIntervalSec: timeMarkers ? 1 : undefined,
            totalSeconds: undefined,
          }),
          group: scroll.barLines,
          bpm: guideEvents.filter((event) => event.kind === 'bpm').map((event) => event.beat),
          stop: guideEvents.filter((event) => event.kind === 'stop').map((event) => event.beat),
        },
        guideEvents,
        autoPlay: this.options.autoPlay === true,
      },
    };
    const bridge = this.createBridge(played, scroll);
    this.bridge = bridge;
    if (play.conditionalChart) {
      const { layout } = this.prepared;
      const activeLayout = followConditionalTimeline(layout, play, (active) => {
        const path = resolveBeatorajaPlayedChart(active.source, play, dpFlip);
        const pathPlay = { resolvedPlayChart: active, preparedChart: play.preparedChart };
        const pathScroll = resolveBeatorajaPlayScroll(path.source, pathPlay, scrollOptions);
        const { secondPlayerEvents } = play;
        bridge.followPath(
          path,
          pathScroll,
          secondPlayerEvents !== undefined
            ? resolveBeatorajaPlayedChart({ ...active.source, events: [...secondPlayerEvents] }, play, dpFlip)
            : path,
        );
        return pathScroll;
      });
      this.prepared = { ...this.prepared, layout: { ...layout, activeLayout } };
    }
    this.buildStage();
    log.info('beatoraja play prepared', {
      variant: play.chartPlayVariant,
      skin: { w: this.stage?.width, h: this.stage?.height, name: skin.name },
      autoPlay: this.options.autoPlay === true,
    });
    await this.chartImages.load();
    const cancelled = () => this.disposed || play.disposed;
    if (cancelled()) return;
    await this.uploadTextures([...this.kit.kit.textures.values(), ...this.chartImages.textures()], cancelled);
    if (cancelled()) return;
    // The character's motions set how long the play timers 900-907 run before they return to neutral.
    const chara = this.chartImages.pomyuChara();
    const motions =
      chara === undefined
        ? undefined
        : compilePomyuChara(chara.file, { color: 1, available: new Set(chara.textures.keys()) });
    if (motions !== undefined) this.bridge.setPmCharaMotionDurationsMs(motions.motionDurationsMs.map((ms) => ms ?? 1));
  }

  private createBridge(chart: ResolvedChart, scroll: BeatorajaPlayScroll): BeatorajaPlayBridge {
    const { skin, skinConfig } = this.kit.kit;
    // The LIFT and HIDDEN+ move across the lane's height: the skin's lane cover slider range.
    const laneHeight = normalizeBeatorajaSliders((skin as { slider?: unknown }).slider).find(
      (s) => s.type === 4,
    )?.range;
    const { play } = this;
    const judgePlates = countJudgePlates(skin);
    const bombJudge = Number((skin as { judgetimer?: unknown }).judgetimer ?? Number.NaN);
    const start = beatorajaPlayBridgeStart(play, this.options.autoPlay === true);
    const bridge = new BeatorajaPlayBridge({
      ...start,
      bmz: { ...start.bmz, ...readBMZSkin(skin) },
      ...(this.play.footPedalChannel !== undefined
        ? {
            footPedal: {
              channel: this.play.footPedalChannel,
              skinType: Number(skin.type),
              judgePlates,
            },
          }
        : {}),
      baseOps: resolveSkinConfigOps(skinConfig, this.options.course),
      judgePlates,
      ...(Number.isFinite(bombJudge) ? { bombJudge } : {}),
      chart,
      scroll,
      skinHeaderName: skin.name,
      skinHeaderAuthor: skin.author,
      ...(this.options.course !== undefined ? { courseInfo: this.options.course } : {}),
      ...(laneHeight !== undefined ? { laneHeight } : {}),
      judgeComboMetrics: readJudgeComboMetrics(skin),
      ...(this.options.skinSounds !== undefined ? { skinSounds: this.options.skinSounds } : {}),
    });
    for (const [id, value] of resolveSkinCustomOffsets({ skin, skinConfig })) bridge.setOffset(id, value);
    return bridge;
  }

  /** Builds the stage for the kit's skin (again, after the player changed its options) and puts it in the root. */
  private buildStage(): void {
    const prepared = this.prepared;
    const bridge = this.bridge;
    if (prepared === undefined || bridge === undefined) return;
    const previous = this.stage;
    const kit = this.kit.kit;
    const analysis = prepared.analysis;
    const stage = new BeatorajaPlayStage(
      kit,
      resolveSkinConfigOps(kit.skinConfig, this.options.course),
      prepared.layout,
      {
        resolveRefValue: (ref) => {
          // The chart as played, its undefined long notes given the player's LN MODE.
          const playedChart = this.play.resolvedChart ?? this.play.chart?.chart;
          return (
            // Both gauge images show the gauge the play runs on, not the option picked.
            (isGaugeRef(ref, 2) ? bridge.resolveGaugeState()?.mode : undefined) ??
            resolveBeatorajaOptionRef(ref, {
              ...(playedChart !== undefined ? { chart: playedChart } : {}),
              ...(this.playOptions !== undefined ? { playOptions: this.playOptions } : {}),
            }) ??
            resolveBeatorajaAssignedLane(ref, {
              playVariant: this.play.chartPlayVariant,
              ...(this.playOptions !== undefined ? { playOptions: this.playOptions } : {}),
              moves: () => this.resolveLaneMoves(),
            }) ??
            bridge.resolveRefValue(ref)
          );
        },
        resolveTextContent: (ref) => bridge.resolveTextContent(ref),
        resolveNumberValue: (ref) => bridge.resolveNumberValue(ref),
        resolveFontFamily: kit.fonts !== undefined ? (id) => kit.fonts!.family(id) : undefined,
        resolveFontKind: kit.fonts !== undefined ? (id) => kit.fonts!.kind(id) : undefined,
        resolveGraphValue: (type) => bridge.resolveGraphValue(type),
        resolveFloatValue: (id) => bridge.resolveFloatValue(id),
        resolveBestRecord: () => bridge.resolveBestRecord(),
        resolveHeldButtons: () => bridge.resolveHeldButtons(),
        resolveInputHeld: (index) => bridge.isInputHeld(index),
        screenSize: () =>
          this.host !== undefined
            ? { width: this.host.app.screen.width, height: this.host.app.screen.height }
            : undefined,
        resolveSliderValue: (type) => bridge.resolveSliderValue(type),
        resolveGaugePercent: () => bridge.resolveGaugePercent(),
        resolveChangedModeGauges: () =>
          changedModeGauges(
            this.play.preparedChart ?? {},
            this.play.gaugeState.source ?? this.play.options?.judgeRuleset ?? 'lr2',
            this.play.chartPlayVariant,
          ),
        resolveBPMGraphData: () => prepared.bpmGraph,
        resolveJudgeStateBuckets: (type) => bridge.resolveJudgeStateBuckets(type),
        resolveNoteDistribution: () => analysis,
        resolveTimingSamples: () => bridge.resolveTimingSamples(),
        resolveTimingJudgeWindows: () => bridge.resolveTimingJudgeWindows(),
        // The playhead on `bpmgraph` / `notes-graph`, from the engine's frame; hidden before its first.
        resolveCurrentTimeMs: () => {
          const seconds = this.play.engineFrame?.currentSeconds;
          return seconds !== undefined && Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : undefined;
        },
        chartImageProvider: (id) => this.chartImages.resolve(id),
        pomyuCharaProvider: () => this.chartImages.pomyuChara(),
        onButtonAction: (act, modifiers) => this.handleSkinButton(act, modifiers),
        onSetRate: (id, value) => {
          const intent = beatorajaVolumeIntent(id, value);
          if (intent !== undefined) this.emit?.(intent);
        },
      },
      bridge.resolveOffset(OFFSET_ALL),
    );
    if (previous !== undefined) {
      previous.dispose();
      if (!this.play.assetsLoading) stage.addBGA(this.bgaOf());
    }
    this.stage = stage;
    this.root.addChildAt(stage.root, 0);
  }

  /** What the lane options did to the notes; a 7 to 9 conversion moves them to lanes the chart has not. */
  private resolveLaneMoves(): readonly BeatorajaLaneMove[] {
    const prepared = this.play.preparedChart;
    if (prepared?.notes === undefined) return [];
    this.laneMoves ??= resolvePreparedLaneMoves(prepared, this.play.chartPlayVariant, this.options.dpFlip === true);
    return this.laneMoves;
  }

  /** The session's BGA as the BGA layer draws it: the base track over the base textures, the layer over its own. */
  private bgaOf(): BeatorajaPlayBGA {
    const play = this.play;
    const nonstop = this.options.nonstop;
    return {
      textures: play.bgaTextures,
      subRegionOrigins: play.bgaSubRegionOrigins,
      layerTextures: play.bgaLayerTextures,
      videos: new Map([...play.bgaVideos].map(([key, { video }]) => [key, video] as const)),
      videoFiles: new Map(
        [...play.bgaVideos].flatMap(([key, { file }]) => (file === undefined ? [] : [[key, file] as const])),
      ),
      cues: play.bgaTimeline,
      poorBGAMode: play.poorBGAMode,
      defaultStretch: resolveBGASizeStretch(play.options?.bgaSize),
      ...(play.bgaOverflow !== undefined ? { overflow: play.bgaOverflow } : {}),
      chartOptionProgram: this.options.chartOptionProgram,
      ...(nonstop !== undefined && play.nonstopBGATimelines !== undefined
        ? { nonstop: { stages: nonstop.stages, timelines: play.nonstopBGATimelines } }
        : {}),
    };
  }

  public attach(host: PixiSceneHost, emit: IntentSink<PlayIntent>): void {
    if (this.disposed) return;
    this.host = host;
    this.emit = emit;
    if (typeof window !== 'undefined') window.addEventListener('wheel', this.handleWheel, { passive: false });
    this.touchLanes.attach(host, emit);
    if (this.stage) this.displayInfo.attachCanvas(this.stage.canvas);
    if (this.stage) this.bpmChangeWarning.attachCanvas(this.stage.canvas);
  }

  public detach(): void {
    this.displayInfo.detach();
    this.bpmChangeWarning.detach();
    this.chartText.detach();
    this.touchLanes.detach();
    if (typeof window !== 'undefined') window.removeEventListener('wheel', this.handleWheel);
    this.host = undefined;
    this.emit = undefined;
  }

  public draw(frame: PlayFrame): void {
    const stage = this.stage;
    const bridge = this.bridge;
    const host = this.host;
    this.root.visible = frame.shown;
    if (!frame.shown) this.displayInfo.hide();
    if (!frame.shown) this.bpmChangeWarning.hide();
    if (!frame.shown) this.chartText.hide();
    if (stage === undefined || bridge === undefined || host === undefined || !frame.shown || this.disposed) return;
    stage.fitTo(host);
    const play = this.play;
    this.state = frame.state;
    this.playOptions = frame.playOptions;
    for (const event of frame.events) {
      if (event.kind === 'load-end') this.loaded = true;
      else if (event.kind === 'view-setting') this.showViewSetting(event.setting, frame.state);
    }
    // The BGA goes in once it has loaded (before READY), and its video plays on after a pause.
    if (!stage.hasBGA && !play.assetsLoading) stage.addBGA(this.bgaOf());
    const paused = frame.stage === 'paused';
    if (this.wasPaused && !paused) stage.resumeBGA();
    this.wasPaused = paused;
    const context = bridge.update(beatorajaPlayBridgeFrame(play, frame, this.loaded));
    // The notes stand where the play starts from READY until the engine's first frame, as the engine's lead-in held them.
    const engineFrame = play.engineFrame;
    const clock =
      engineFrame ??
      (this.loaded
        ? {
            notes: play.drawNotes,
            landmineNotes: play.mineNotes,
            invisibleNotes: play.invisibleNotes,
            currentSeconds: play.chartStartSeconds,
            currentBeat: play.currentBeat(play.chartStartSeconds),
          }
        : undefined);
    stage.draw(context, clock, play.scrollHiSpeed.valueAt(performance.now()), bridge, {
      tempo: engineFrame?.clock?.tempo ?? 1,
      paused,
      started: !play.isIntroPlaying(),
      showInvisibleNotes: this.showInvisibleNotes || chartDeclaredOptions(play.resolvedChart).displayInvisible,
      ...((play.bgaCamera ?? play.lrxBGA) !== undefined ? { camera: (play.bgaCamera ?? play.lrxBGA)! } : {}),
      bpmGuide: frame.playOptions.bpmGuide,
      ...(this.bpmGuideKinds !== undefined ? { bpmGuideKinds: this.bpmGuideKinds } : {}),
      judgeTimingMs: frame.playOptions.judgeTimingMs,
      hiddenNoteChannels: resolveHiddenNoteChannels(frame.playOptions.autoScratchNotes, play.autoScratchChannels),
      ...(frame.playOptions.showJudgeArea && play.judgeWindows !== undefined ? { judgeArea: play.judgeWindows } : {}),
      markProcessedNotes: frame.playOptions.markProcessedNotes,
      judgments: frame.state.judgments,
      ...(play.judgeWindows !== undefined ? { judgeWindows: play.judgeWindows } : {}),
      laneDim: resolveLaneDim(frame.playOptions.laneBrightness),
      constant: resolveConstantVisibility({
        enabled: frame.playOptions.visualConstant || chartDeclaredOptions(play.resolvedChart).constant,
        durationMs: resolveConstantDurationMs({
          playerConstant: frame.playOptions.visualConstant,
          playerDurationMs: frame.playOptions.noteDurationMs,
          latchedMs: chartDeclaredOptions(play.resolvedChart).constant
            ? play.chartConstant.latch(engineFrame !== undefined && !play.isIntroPlaying(), () => {
                const cover = (this.bridge?.laneCovers ?? frame.state.view.covers).map(resolveLaneCover)[0];
                return cover !== undefined ? visibleMsBelow(frame, cover) : undefined;
              })
            : undefined,
        }),
        fadeMs: frame.playOptions.constantFadeMs,
        noSpeed: frame.state.view.hiSpeed.locked,
      }),
    });
    // A failed play's picture fades with its sound; on a normal end the skin draws its own fade-out.
    if (play.exiting && play.playMoments.failedAtMs !== undefined && play.exitFadeStartedAt !== undefined) {
      stage.canvas.alpha = playEndingFadeAlpha(play.playClock() - play.exitFadeStartedAt, play.exitFadeOutMs);
    }
    const overlayLanes = stage.getDisplayAreaLanes(context.activeOps, frame.playfield.laneChannels);
    this.displayInfo.attachCanvas(stage.canvas);
    this.displayInfo.update(
      resolveDisplayAreaLabels({
        mode: frame.playOptions.displayAreaInfo,
        lanes: overlayLanes,
        covers: (this.bridge?.laneCovers ?? frame.state.view.covers).map(resolveLaneCover),
        settled: (this.bridge?.settledLaneCovers ?? frame.state.view.covers).map(resolveLaneCover),
        visibleMs: (cover) => visibleMsBelow(frame, cover),
      }),
      { width: stage.width, height: stage.height },
      host.app.screen,
      stage.canvas.alpha,
      undefined,
      host.app.renderer.resolution,
    );
    this.chartText.attachCanvas(stage.canvas);
    this.chartText.show({
      text: bridge.drawsChartText ? '' : (frame.chartText ?? ''),
      stage: { width: stage.width, height: stage.height },
      screen: host.app.screen,
      opacity: stage.canvas.alpha,
      resolution: host.app.renderer.resolution,
      lanes: overlayLanes,
      frames: () => stage.getBGAFrames(),
      obstacles: () => stage.getBGAReadouts(),
    });
    // LR2's EARTHQUAKE sways the whole play screen.
    const quake = resolveLR2Earthquake(
      resolveLR2ManiaVisual(frame.playOptions),
      play.playClock(),
      host.app.screen.height / LR2_SCREEN_HEIGHT,
    );
    this.root.position.set(quake.x, quake.y);
    this.bpmChangeWarning.attachCanvas(stage.canvas);
    this.bpmChangeWarning.show({
      enabled: frame.playOptions.bpmChangeWarning || chartDeclaredOptions(play.resolvedChart).forecast,
      timing: (play.activePlayChart ?? play.resolvedPlayChart)?.timing,
      seconds: frame.seconds,
      lanes: overlayLanes,
      stage: { width: stage.width, height: stage.height },
      screen: host.app.screen,
      opacity: stage.canvas.alpha,
      resolution: host.app.renderer.resolution,
    });
    this.fadeIndicator();
  }

  /** Uploads `textures` to the GPU through the host's renderer, when the view has a host. */
  public uploadTextures(textures: Iterable<Texture | undefined>, isCancelled: () => boolean): Promise<void> {
    return uploadTextures((this.host ?? this.uploadHost)?.app.renderer, textures, isCancelled);
  }

  /**
   * The beatoraja scale the replay reads the hi-speed on: a lane of four beats. The session takes the visible time at
   * the play's main BPM, as on every family's play screen.
   */
  public replayView(): PlayReplayViewScale {
    return BEATORAJA_REPLAY_VIEW;
  }

  /**
   * Takes the player's new options for the skin: the skin is built again with them (its textures and fonts from the new
   * kit) while the play and its bridge carry on, the option ops and the custom offsets replaced. A kit of another skin
   * entry is taken the same way.
   */
  public updateKit(kit: BeatorajaKit): void {
    if (this.disposed) return;
    this.kit = kit;
    const bridge = this.bridge;
    if (bridge === undefined) return;
    bridge.setBaseOps(resolveSkinConfigOps(kit.kit.skinConfig, this.options.course));
    const { skinOps, bpmLeadMs } = readBMZSkin(kit.kit.skin);
    bridge.setBMZSkin(skinOps, bpmLeadMs);
    for (const [id, value] of resolveSkinCustomOffsets(kit.kit)) bridge.setOffset(id, value);
    this.buildStage();
    log.info('beatoraja play skin replaced', {
      canvas: { w: this.stage?.width, h: this.stage?.height },
      name: kit.kit.skin.name,
    });
  }

  public getStageInfo(): { container: Container; width: number; height: number } {
    return this.stage?.getStageInfo() ?? { container: this.root, ...this.playfieldSkin.stage };
  }

  public dispose(): void {
    this.displayInfo.dispose();
    this.bpmChangeWarning.dispose();
    this.chartText.dispose();
    if (this.disposed) return;
    this.detach();
    this.disposed = true;
    this.stage?.dispose();
    this.stage = undefined;
    this.chartImages.dispose();
    this.indicator?.destroy();
    this.indicator = undefined;
    if (!this.root.destroyed) this.root.destroy({ children: false });
  }

  /** A skin's cover button (`LANECOVER` / `LIFT` / `HIDDEN`): a step of the cover, back with Shift. */
  private handleSkinButton(act: number, modifiers?: { shift: boolean; ctrl: boolean; alt: boolean }): void {
    const emit = this.emit;
    if (emit === undefined) return;
    const delta = (modifiers?.shift === true ? -1 : 1) * COVER_BUTTON_STEP;
    switch (act) {
      case BUTTON_LANECOVER:
        emit({ type: 'cover', command: { type: 'cover-adjust', part: 'sudden', delta } });
        return;
      case BUTTON_LIFT:
        emit({ type: 'cover', command: { type: 'cover-adjust', part: 'lift', delta } });
        return;
      case BUTTON_HIDDEN: {
        // HIDDEN+ off comes on at one step; on, it steps, going off at nothing. A course's lock holds it.
        const state = this.state;
        const covers = state?.view.covers ?? [];
        if (state?.view.hiSpeed.locked === true) return;
        if (covers.some((cover) => cover.hiddenOn)) {
          emit({ type: 'cover', command: { type: 'cover-adjust', part: 'hidden', delta } });
        } else {
          emit({
            type: 'cover',
            command: {
              type: 'cover-set',
              covers: covers.map((cover) => ({ side: cover.side, hidden: COVER_BUTTON_STEP, hiddenOn: true })),
            },
          });
        }
        return;
      }
    }
  }

  /** The mouse wheel moves SUDDEN+: down covers more of the lane, up less; faster with Shift. */
  private readonly handleWheel = (event: WheelEvent): void => {
    if (event.deltaY === 0) return;
    event.preventDefault();
    const step = event.shiftKey ? WHEEL_COVER_STEP_SHIFT : WHEEL_COVER_STEP;
    this.emit?.({
      type: 'cover',
      command: { type: 'cover-adjust', part: 'sudden', delta: (event.deltaY > 0 ? 1 : -1) * step },
    });
  };

  /** Shows what a key set, for a moment: the lane cover, the LIFT, HIDDEN+ or the hi-speed. */
  private showViewSetting(setting: PlayViewSetting, state: PlayState): void {
    const cover = state.view.covers.find((entry) => entry.side === '1P') ?? state.view.covers[0];
    const percent = (fraction: number | undefined): number => Math.round((fraction ?? 0) * 100);
    let text: string;
    switch (setting) {
      case 'sudden':
        text = `Lanecover ${percent(cover?.sudden)}%`;
        break;
      case 'lift':
        text = `Lift ${percent(cover?.lift)}%`;
        break;
      case 'hidden-toggle':
        text = cover?.hiddenOn === true ? `Hidden cover ON (${percent(cover.hidden)}%)` : 'Hidden cover OFF';
        break;
      case 'hidden':
        text = cover?.hiddenOn === true ? `Hidden cover ${percent(cover.hidden)}%` : 'Hidden cover OFF';
        break;
      case 'hi-speed':
        text = `Hi-Speed ×${state.view.hiSpeed.player.toFixed(2)}`;
        break;
    }
    const indicator = this.indicatorNode();
    indicator.text = text;
    // Placed again each time: the skin's canvas size, in the root's (unscaled) space.
    indicator.x = (this.stage?.width ?? 0) / 2;
    indicator.y = (this.stage?.height ?? 0) * 0.2;
    indicator.alpha = 1;
    indicator.visible = true;
    this.indicatorShownAt = performance.now();
  }

  private indicatorNode(): Text {
    if (this.indicator === undefined) {
      const node = new Text({
        text: '',
        style: {
          fontFamily: 'sans-serif',
          fontSize: 28,
          fill: 0xffe066,
          fontWeight: '700',
          stroke: { color: 0x000000, width: 4 },
        },
      });
      node.anchor.set(0.5, 0.5);
      node.eventMode = 'none';
      this.root.addChild(node);
      this.indicator = node;
    }
    return this.indicator;
  }

  private fadeIndicator(): void {
    const indicator = this.indicator;
    if (indicator === undefined || !indicator.visible) return;
    const elapsed = performance.now() - this.indicatorShownAt;
    if (elapsed < INDICATOR_HOLD_MS) indicator.alpha = 1;
    else if (elapsed < INDICATOR_HOLD_MS + INDICATOR_FADE_MS) {
      indicator.alpha = 1 - (elapsed - INDICATOR_HOLD_MS) / INDICATOR_FADE_MS;
    } else indicator.visible = false;
  }
}

/**
 * How long a note takes from the SUDDEN+ edge of `cover` to the judgement line on the beatoraja lane of four beats:
 * AC's geometry scrolls the whole lane, so the LIFT shortens it; otherwise the part above the LIFT is the lane, and
 * SUDDEN+ covers its share of it.
 */
function visibleMsBelow(frame: PlayFrame, cover: { readonly sudden: number; readonly lift: number }): number {
  return resolveWhiteNumber({
    laneBeats: 4,
    hiSpeed: frame.state.view.hiSpeed.drawn,
    sudden: frame.state.view.covers[0]?.absolute
      ? cover.sudden + cover.lift
      : cover.lift < 1
        ? Math.min(1, cover.sudden / (1 - cover.lift))
        : 1,
    bpm: frame.bpm ?? 0,
    scrollRate: frame.playfield.scrollMapper?.rateAt?.(frame.playfield.currentBeat(frame.seconds)) ?? 1,
  });
}
