import type { BGAOpacityTimelines, BGAOverflow, VideoFilePlayback } from '@be-music/chart-model';
/**
 * What the shared playfield's passes (`view/shared/playfield/*`) read and write: the layers and pools they draw into,
 * the skin's answers ({@link PlayfieldSkin}), the view's own drawing around them ({@link PlayChrome}) and its caches,
 * and the running play as `play` ({@link PlayfieldRuntime}: the lanes, the notes and their scroll, the lane effects and
 * bombs). A play view passes itself.
 */

import type { BGAFeed } from '../../../media/bga-camera.ts';
import type { ChartConstantLatch } from '../../../chart/chart-constant.ts';
import type { ResolvedChart, TimingResolver, ChartPlayVariant } from '@be-music/chart-model';
import type { BeMusicJSON } from '@be-music/chart-source';
import type { MineInPlay, NoteInPlay, ScrollDistanceMapperLike } from '@be-music/player-engine/display';
import type { PlayedTempo } from '@be-music/player-engine/replay';
import type { PlayerGaugeSummary, PlayerUIFramePayload } from '@be-music/player-engine/signals';
import type { JudgmentKind } from '@be-music/player-engine/ruleset';
import type {
  DisplayedScore,
  HiSpeedTransition,
  LibraryChart,
  PlaySide,
  PlayState,
} from '@be-music/player-scene-model';
import type { BeMusicJudgeWindows, BeMusicLaneKind, BeMusicLongNote } from '@be-music/player-skin-sdk';
import type { Graphics, Text, Texture } from 'pixi.js';
import type { AudioAnalyzer, AudioFeatures } from '../../../runtime/audio-analysis.ts';
import type { BGACue, NonstopStageBGATimeline } from '../../../chart/bga-timeline.ts';
import type { PlayTempoRange, ShownBPMRange } from '../../../session/play/tempo-range.ts';
import type { PlaySessionOptions } from '../../../session/play/play-options.ts';
import type { LongNoteTracker } from '../../../session/play/long-note-tracker.ts';
import type { GoneDrawObjects } from '../../../chart/note-draw-window.ts';
import type { ChildPool } from '../../../stage/pixi-utils.ts';
import type { BeMusicGameplayBinding } from '../../../skin/be-music/binding.ts';
import type { BeMusicJudgmentKind, BeMusicLaneCover } from '../../../skin/be-music/types.ts';
import type { LaneGeometryContext } from '../../built-in/play-chrome.ts';
import type { PlayfieldLaneRect, PlayfieldLongNoteLook, PlayfieldSkin } from '../../types.ts';
import type { SideLaneRun } from './measure-line-runs.ts';
import type { GhostLaneOverlay } from './ghost-lanes.ts';

/**
 * View-side runtime note alias. The view adds no state to the engine's note: judge status is tracked through the same
 * `judged` flag the engine mutates on the **shared** instance handed in via `engineOptions.preparedChart`. See
 * `PlayerOptions.preparedChart` for the design rationale. A view is only given notes in play, never those of a
 * `#CONDITIONAL` branch the play is not taking.
 */
export type RuntimeNote = NoteInPlay;

/**
 * Mine / landmine note (BMS channels D1-D9 / E1-E9 for the 1P / 2P sides). Same shared-instance treatment as
 * `RuntimeNote`: the engine mutates `judged` on the same mine object the renderer's
 * `this.mineNotes` array already references, so there is no separate `hit` flag for the view to keep in sync.
 *
 * The engine decides when a mine detonates (by the judge ruleset, see docs/player-spec.md#landmines): it plays the
 * explosion sample (`#WAV00`) and drains the gauge by the mine's damage, without a verdict or a combo change. The
 * playable notes are untouched, so a regular note near the mine is judged as usual.
 */
export type RuntimeMineNote = MineInPlay;

/**
 * What the shared playfield and the built-in chrome read of the running play (`ctx.play`): the chart and its notes and
 * scroll, the lanes laid out (`laneX`, which the lanes pass fills), the play state and the engine's scores, the lane
 * effects and bombs, the BGA's timelines and textures, the clocks, the pause and the exit fade. The play session
 * (`PlaySession`) is one; the view reads it and writes only the lanes it lays out and the BGA videos it plays.
 */
/** A judgment's timing on a side's plate: the signed offset (ms, > 0 late) and until when it shows (chart seconds). */
export interface JudgeSideTiming {
  judge: JudgmentKind;
  deltaMs: number;
  until: number;
}

export interface PlayfieldRuntime {
  /** A seek (or a sought earlier course stage) made the play practice. */
  readonly practice?: boolean;
  /** Where the play skin is moved and how far it is scaled (LR2's 1 / 2 + the arrows); where it is drawn without one. */
  readonly skinAdjust?: { readonly x: number; readonly y: number; readonly scale: number };
  readonly chart: LibraryChart | undefined;
  readonly resolvedChart: BeMusicJSON | undefined;
  readonly resolvedPlayChart: ResolvedChart | undefined;
  /**
   * The chart on the path its `#CONDITIONAL` blocks have picked so far, once the engine reports one: where the bar
   * lines and tempo differ from {@link resolvedPlayChart}, the play follows this.
   */
  readonly activePlayChart?: ResolvedChart;
  /** The chart with every `#CONDITIONAL` branch still in it, when it has blocks. */
  readonly conditionalChart?: BeMusicJSON | undefined;
  /** The visible time the chart's `#OPTION CONSTANT` is fixed at. */
  readonly chartConstant: ChartConstantLatch;
  readonly laneChannels: string[];
  readonly chartPlayVariant: ChartPlayVariant;
  /**
   * The foot pedal's channel when the play is a nanasi pedal chart's (FOOTPEDAL): `laneChannels` are then seven keys, the
   * pedal and the scratch, whatever {@link chartPlayVariant} the chart's channels alone suggest.
   */
  readonly footPedalChannel?: string;
  /** The play variant of the chart a battle mode converted (`chartPlayVariant` is the converted one's). */
  readonly battleSourceVariant?: ChartPlayVariant;
  readonly laneX: Map<string, PlayfieldLaneRect>;
  /**
   * The notes in play, by time. This and the three lists after it are the engine's `listNotesInPlay`: a `#CONDITIONAL`
   * branch or a seek that changes what is in play replaces the arrays, and nothing changes an array otherwise.
   */
  readonly notes: RuntimeNote[];
  /**
   * The notes the lanes draw, by beat: `notes`, the dummy notes, and past a seamless PRACTICE loop's end the next
   * round's, which nobody judges.
   */
  readonly drawNotes: RuntimeNote[];
  readonly mineNotes: RuntimeMineNote[];
  readonly invisibleNotes: RuntimeNote[];
  readonly maxLongNoteBeatSpan: number;
  readonly timingResolver: TimingResolver | undefined;
  /** The chart's BPM GUIDE labels, BPM changes to `#SPEED` changes. */
  readonly bpmGuideEvents: readonly import('../../../chart/bpm-guide.ts').BPMGuideEvent[];
  readonly scrollMapper: ScrollDistanceMapperLike | undefined;
  readonly laneTimelineBeats: Float64Array;
  readonly scrollHiSpeed: HiSpeedTransition;
  readonly tempo: number;
  /** Chart seconds per second of play: {@link tempo} times the speed the chart itself sets (`#OPTION`). */
  readonly playbackTempo: number;
  /** The tempo the play has run at so far, which turns chart time into the time played (`chartToPlaySeconds`). */
  readonly playedTempo: PlayedTempo;
  readonly playState: PlayState;
  readonly score: DisplayedScore;
  /**
   * The side the player plays a single-play chart on (`PlaySessionOptions.playSide`). The built-in skins draw a 5 / 7
   * KEY chart's lanes on the 2P side for `'2P'`; LR2 and beatoraja skins place lanes by their own options.
   */
  readonly playSide?: PlaySide;
  /**
   * The 2P player of a two-player play (LR2 BATTLE, or a replay ghost on the 2P side): its scores, play state, the
   * engine's gauge for it, and its name where it has one (a ghost's, such as the rival who set its run).
   */
  readonly secondPlayer:
    | {
        readonly score: DisplayedScore;
        readonly playState: PlayState;
        readonly gauge?: PlayerGaugeSummary;
        readonly name?: string;
      }
    | undefined;
  /** The score readout, easing toward the score after each judgment. */
  readonly displayedScore: number;
  readonly gaugeState: PlayerGaugeSummary;
  readonly fastCount: number;
  readonly slowCount: number;
  readonly lastJudge: string;
  readonly lastJudgeUntil: number;
  readonly lastJudgeAt: number | undefined;
  readonly judgeSideState: Record<
    '1P' | '2P',
    {
      judge: JudgmentKind | '';
      /** The POOR is an empty one, for a press no note was near. */
      emptyPoor?: true;
      until: number;
      combo: number;
      courseCombo?: number;
      /** The timings the judge detail reads: the plate's own judgment's, and the last of the keys and of the scratch. */
      timings?: { last?: JudgeSideTiming; keys?: JudgeSideTiming; scratch?: JudgeSideTiming };
    }
  >;
  readonly judgeWindows: BeMusicJudgeWindows | undefined;
  readonly lastImpulseAt: number | undefined;
  readonly lastImpulseKind: BeMusicLaneKind | undefined;
  /** The BPM the play scrolls at. What the HUD shows as the lowest and highest one is {@link shownBPMRange}. */
  readonly chartBPMRange: Pick<PlayTempoRange, 'mainBPM'> | undefined;
  /** The lowest and highest BPM {@link displayBPM} shows over the play. */
  readonly shownBPMRange: ShownBPMRange | undefined;
  readonly playMoments: {
    failedAtMs?: number;
    allNotesDoneAtMs?: number;
    outroAtMs?: number;
    gaugeRiseAtMs?: number;
    gaugeMaxAtMs?: number;
  };
  readonly assetsLoading: boolean;
  readonly longNotes: LongNoteTracker;
  readonly scratchInputs?: ReadonlyMap<string, { angle: number; direction: 1 | -1; atMs: number }>;
  readonly lanePressedAt: Map<string, number>;
  readonly laneReleasedAt: Map<string, number>;
  readonly pressedChannels: Set<string>;
  /**
   * The key beams by channel: when each came on, and when each began fading out after its key went up. The view
   * retires a beam whose fade has played out; a family maps the channels onto its own timers (the LR2 view onto LR2's
   * key-on bank).
   */
  readonly keyBeamStartedAt: Map<string, number>;
  readonly keyBeamFadeStartedAt: Map<string, number>;
  /**
   * How many times the play has lifted every finger off the touch lanes (each pause, releasing the lanes they held): a
   * view following the fingers forgets the ones down before the latest lift.
   */
  readonly touchLiftCount: number;
  readonly bombStartedAt: Map<string, number>;
  readonly bombJudge: Map<string, BeMusicJudgmentKind>;
  /**
   * A ghost's recorded presses and judgments to draw over the lanes (`ghost-lanes.ts`): present only on a playfield a
   * lane-overlay ghost presents over the play, never on the play itself.
   */
  readonly ghostLanes?: GhostLaneOverlay;
  /** The replay ghost’s lane bank, when presented beside the live play. */
  readonly ghostSide?: '2P';
  readonly hasBGA: boolean;
  /** The chart names a BGA, but none of its files loaded: the built-in skins' monitor shows SOUND ONLY. */
  readonly bgaMissing?: boolean;
  /** The camera shown in the BGA frame in place of the chart's BGA (`PlayScene.setBGACamera`), when one is. */
  readonly bgaCamera?: BGAFeed | undefined;
  /** An LRX chart's composited BGA (`media/lrx-bga-compositor.ts`), shown when no camera is. */
  readonly lrxBGA?: BGAFeed | undefined;
  readonly bgaTimeline: {
    videoFile?: BGACue;
    base: BGACue[];
    layer: BGACue[];
    layer2?: BGACue[];
    poor: BGACue[];
    opacity?: BGAOpacityTimelines;
  };
  readonly nonstopBGATimelines: NonstopStageBGATimeline[] | undefined;
  readonly poorBGAMode?: 0 | 1 | 2;
  readonly poorBGAFallbackKey: string | undefined;
  readonly poorBGAFallbackUntilSeconds: number;
  readonly lastPoorAt: number;
  readonly engineFrame?: Pick<
    PlayerUIFramePayload,
    | 'keyBoundBGA'
    | 'bmsonBGA'
    | 'reversalActivation'
    | 'reversalSeconds'
    | 'currentSeconds'
    | 'currentBeat'
    | 'chartOptions'
    | 'summary'
    | 'summary2P'
    | 'hcnLanes'
    | 'judgedNoteCount'
  >;
  readonly bgaTextures: Map<string, Texture>;
  readonly bgaLayerTextures: Map<string, Texture>;
  readonly bgaVideos: Map<string, { video: HTMLVideoElement; objectURL: string; file?: VideoFilePlayback }>;
  readonly bgaSubRegionOrigins: Map<string, { x: number; y: number }>;
  /** KaleidBeat's BGA overflow: a large still image spills out of the BGA rect, over the skin. */
  readonly bgaOverflow?: BGAOverflow;
  bgaActiveVideos: Record<string, { key: string; cueSeconds: number } | undefined>;
  readonly audioAnalyzer: AudioAnalyzer | undefined;
  readonly audioContextStartTime: number;
  readonly paused: boolean;
  readonly disposed: boolean;
  readonly exiting: boolean;
  readonly exitFadeOutMs: number;
  readonly exitFadeStartedAt: number | undefined;
  playClock(): number;
  /** True once the play's intro timeline has started. A view attached later seeds its skin timers from the clock. */
  hasSceneStarted?(): boolean;
  /** The chart second the play starts at: 0, or below 0 when it starts before its chart. */
  readonly chartStartSeconds: number;
  currentSeconds(): number;
  currentBeat(seconds: number): number;
  nowBPM(seconds: number): number | undefined;
  displayBPM(seconds: number): number | undefined;
  isIntroPlaying(): boolean;
  isAutoplayedChannel(channel: string): boolean;
  /** The scratch lanes AUTO SCRATCH plays (empty when it is off, and under a full AUTO play's own switch). */
  readonly autoScratchChannels: ReadonlySet<string>;
  resolveLaneCovers(): readonly BeMusicLaneCover[];
  resolveSettledLaneCovers(): readonly BeMusicLaneCover[];
  resolveLongNoteMode(note: RuntimeNote): BeMusicLongNote['mode'];
  /** Which images the long note's parts take this frame, for a skin with images by mode and state. */
  resolveLongNoteLook(note: RuntimeNote): PlayfieldLongNoteLook;
  resolveChartDurationSeconds(): number;
  resolveVisibleMs(
    cover: BeMusicLaneCover | undefined,
    bpm: number | undefined,
    scrollRate: number,
  ): number | undefined;
  resolveJudgeRuleset(): string;
  resolveChartMs(): number | undefined;
}

/**
 * A play view's own drawing around the shared playfield, which the frame pass (`view/shared/play-frame.ts`) and the
 * playfield's passes call at their places in each frame. Each family view composes its own; nothing is overridden.
 */
export interface PlayChrome {
  /** Adds the view's own layers inside the skin layer, once, before the layer tree is put together. */
  attachLayers?(): void;
  /** Draws the view's chrome (the skin and overlay layers) for the frame, on a stage of `width` x `height`. */
  draw(width: number, height: number): void;
  /** Draws the view's late text into the text layer, after the bombs. */
  drawText?(seconds: number): void;
  /** `channel`'s bomb went out (its effect has played out): the view stops what it started for it. */
  bombRetired?(channel: string): void;
}

/** The view's members the playfield passes use (a play view's members of these names), with the running play as `play`. */
export interface PlayfieldContext extends LaneGeometryContext {
  /** The frame's play options, for the options that only change what the playfield draws. */
  playOptions?: import('@be-music/player-scene-model').PlayOptions;
  readonly drawsLift?: boolean;
  readonly options: Readonly<
    Pick<
      PlaySessionOptions,
      | 'beMusicEffects'
      | 'showInvisibleNotes'
      | 'bpmGuide'
      | 'bpmGuideKinds'
      | 'judgeTimingMs'
      | 'visualConstant'
      | 'noteDurationMs'
      | 'constantFadeMs'
    >
  >;
  /** How the family's skin answers the playfield: the stage, the lanes, the note and bomb cells, the effect lengths. */
  readonly playfieldSkin: PlayfieldSkin;
  readonly chrome: PlayChrome;
  readonly laneLayer: Graphics;
  readonly shutterLayer: Graphics;
  readonly overlay: Text;
  readonly noteLayerPool: ChildPool;
  /** The layer the notes and bar lines draw in; LR2's NABEATSU sways it. */
  readonly noteLayer: { readonly position: { set(x: number, y: number): void } };
  readonly bombLayerPool: ChildPool;
  readonly textLayerPool: ChildPool;
  readonly skinBinding: BeMusicGameplayBinding | undefined;
  readonly noteOverscan: number;
  drawCursor:
    | {
        notes: readonly RuntimeNote[];
        mines: readonly RuntimeMineNote[];
        seconds: number;
        note: number;
        mine: number;
      }
    | undefined;
  readonly goneDrawObjects: GoneDrawObjects;
  measureLineRuns: { signature: number; runs: SideLaneRun[] } | undefined;
  readonly audioFrame: AudioFeatures | undefined;
}
