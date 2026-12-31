/**
 * The beatoraja play skin's runtime on the view side: what the skin reads each frame (`BeatorajaRenderContext` and the
 * skin view's resolvers), kept from the play session's frames. The play itself — the combo, the max combo, the timed
 * judgments with their early / late counts, the graphs, the lane covers and the hi-speed — is the frame's `PlayState`;
 * the engine's latest frame gives the score, the gauge and the clock. What each beatoraja id reads of them is resolved
 * by `@be-music/skin-beatoraja/scene`. The bridge keeps only what is the skin's own between frames:
 *
 * - the ops lit now (`activeOps`): the skin options' ops, the play's start, score, cover, judgment and FAST / SLOW ops;
 * - the timers started (`timerStartedAt`, on the play clock), from the frame's events: the scene stages, the lanes, the
 *   judgments, the beat, the gauge and the end of the notes;
 * - the judge plates' combos, timings and latest judgments, each lane's judgment image, the long notes held, the POOR
 *   image;
 * - the judge-state graph (`judgegraph[]` type 1): beatoraja's note states per second of the chart, moved by each
 *   judgment the frame's events carry, timed or not;
 * - the offsets the host set, the frame rate and the wall clock.
 *
 * Time comes in with each frame (`nowMs`, the play clock), so the bridge reads no clock but the wall clock and keeps no
 * timer: a flash and a long note's tail bomb end when a later frame reaches their end.
 */

import {
  resolveBeatorajaScoreTimers,
  resolveBeatorajaHCNTimers,
  resolveBeatorajaCharacterTimers,
  type BeatorajaCharacterTimerState,
} from '@be-music/skin-beatoraja/scene';
import type { PlayerHCNLaneState } from '@be-music/player-engine/signals';
import type { PlayFrame } from '../types.ts';
import {
  BEATORAJA_NUM,
  BEATORAJA_OP,
  JUDGE_LANE_REF_RANGE,
  TIMER_FADEOUT,
  TIMER_FAILED,
  TIMER_FULLCOMBO_1P,
  TIMER_FULLCOMBO_2P,
  TIMER_PLAY,
  TIMER_MUSIC_END,
  TIMER_READY,
  TIMER_RHYTHM,
  TIMER_SCENE_START,
  TIMER_STARTINPUT,
  type BeatorajaSide,
  type BeatorajaSkinOffsetValue,
  isBMZNumberId,
} from '@be-music/skin-beatoraja';
import {
  advanceBeatorajaRhythm,
  BEATORAJA_CLEAR_INDICES,
  BEATORAJA_COVER_OPS,
  BEATORAJA_LANE_HOLD_VALUE,
  BEATORAJA_PLAY_STARTED_OPS,
  beatorajaBPMAt,
  beatorajaGaugePercent,
  beatorajaLaneJudgeRef,
  beatorajaNotesJudged,
  type BeatorajaJudgeStateTracker,
  initialBeatorajaLaneJudgeValues,
  resolveBeatorajaComparisonOps,
  resolveBeatorajaConstantOps,
  resolveBeatorajaJudgeDisplayOps,
  resolveBeatorajaCoverOps,
  resolveBeatorajaFrameTimers,
  resolveBeatorajaSeekTimers,
  resolveBeatorajaGaugeState,
  resolveBeatorajaJudgeEffect,
  resolveBeatorajaLanePlacement,
  resolveBeatorajaLaneTimers,
  resolveBeatorajaPlayFloat,
  resolveBeatorajaPlayGraphValue,
  resolveBeatorajaPlayNumber,
  resolveBeatorajaPlayScoreOps,
  resolveBeatorajaPlaySliderValue,
  resolveBeatorajaPlayStartOps,
  resolveBeatorajaPlayText,
  resolveBeatorajaPoorBGAOps,
  resolveBeatorajaScreenOps,
  resolveBeatorajaSplitJudge,
  writeBeatorajaPlayOffset,
  type BeatorajaChartTraits,
  type BeatorajaComboDigitMetric,
  type BeatorajaGaugeInput,
  type BeatorajaLaneAction,
  type BeatorajaLanePlacement,
  type BeatorajaNoteGraph,
  type BeatorajaPlayChartFacts,
  type BeatorajaPlayNumberInput,
  type BeatorajaPlayOffsetInput,
  type BeatorajaPlayStyle,
  type BeatorajaScreenOpInput,
  type BeatorajaPlayTextInput,
  type BeatorajaRhythm,
  type BeatorajaScoreInput,
  type BeatorajaTimerChanges,
} from '@be-music/skin-beatoraja/scene';
import {
  CHART_PLAYFIELD_IDENTITY,
  type ChartPlayfieldVisual,
  type ChartPlayVariant,
  type ResolvedChart,
} from '@be-music/chart-model';
import { DEFAULT_POOR_BGA_DISPLAY_SECONDS } from '@be-music/player-engine/display';
import { resolveSideKeySlot } from '@be-music/player-engine/lanes';
import type { PlayTime } from '@be-music/player-engine/replay';
import { resolvePedalSkinLane, resolvePedalSkinLayout } from '../../chart/pedal-lane.ts';
import {
  applyChartLaneCovers,
  LaneCoverTransition,
  type CourseView,
  type JudgmentTiming,
  type LaneCoverState,
  type PlayHistory,
  type PlayState,
} from '@be-music/player-scene-model';
import type { BeMusicJudgeWindows, BeMusicJudgeWindowSet } from '@be-music/player-skin-sdk';
import { isMissLayerShown } from '../../chart/bga-timeline.ts';
import { extractChartSubartist } from '../../chart/beatoraja/meta.ts';
import { resolveBMZLongNoteProfile } from '../../chart/beatoraja/bmz-chart.ts';
import { computeBeatorajaChartDensity } from '../../chart/beatoraja/density.ts';
import { computeBeatorajaNoteBreakdown } from '../../chart/beatoraja/note-counts.ts';
import {
  computeBeatorajaChartNoteDistribution,
  trackBeatorajaJudgeStates,
} from '../../chart/beatoraja/note-distribution.ts';
import {
  beatorajaPlayChartFacts,
  beatorajaPlayChartTraits,
  computeBeatorajaLastNoteBeats,
} from '../../chart/beatoraja/play-facts.ts';
import { computeBeatorajaMeasureBaseBeats } from '../../chart/beatoraja/timing.ts';
import type { BeatorajaSkinAudio } from '../../skin/beatoraja/audio.ts';
import type { BeatorajaRenderContext } from '../../skin/beatoraja/render.ts';
import type { PlayViewEvent } from '../types.ts';
import { laneInputs } from './play/lane-inputs.ts';
import type { BeatorajaPlayScroll } from './play/scroll-placement.ts';
import { resolveJudgePlate } from './play/skin-metrics.ts';
import { FrameRate, readScreenClock } from './screen-clock.ts';
import { beatorajaHostChartText, beatorajaHostInputs, type BeatorajaHostFacts } from './host-inputs.ts';
import { beatorajaVolumesOf } from './volumes.ts';
import { BMZPlayState, type BMZPlayFrame, type BMZPlayOptions } from './bmz-play-state.ts';

export interface BeatorajaPlayBridgeOptions {
  /** The chart's play variant (`ChartPlayVariant`): which lane each channel is on. */
  readonly chartPlayVariant: ChartPlayVariant;
  /** The foot pedal of a nanasi pedal chart, with what decides its lanes on the skin: its type and its judge plates. */
  readonly footPedal?: { readonly channel: string; readonly skinType: number; readonly judgePlates: number };
  /** The ops of the player's picks for the skin's options: lit for the whole play. */
  readonly baseOps: ReadonlySet<number>;
  /** The play is AUTO PLAY (`AUTOPLAY_ON`). */
  readonly autoPlay?: boolean;
  /** The play plays a replay back (`REPLAY_PLAYING`). */
  readonly replay?: boolean;
  /** The play shows the chart's BGA (`BGA_ON` / `BGA_OFF`); neither op is lit when absent. */
  readonly bga?: boolean;
  /** What the library knows of the chart that the played chart no longer tells: its ops for the play. */
  readonly chartFacts?: {
    readonly difficulty?: number;
    /** `#RANK`, or a rank in percent. */
    readonly judgeRank?: number;
    /** The chart has `#RANDOM` blocks. */
    readonly random?: boolean;
  };
  /** How the play is played (ops 10-13); SINGLE when absent. */
  readonly playStyle?: BeatorajaPlayStyle;
  /** The judge ruleset the play runs under (texts 1011-1013). */
  readonly judgeRuleset?: string;
  /** How many judge plates the skin has: of three or more, a judgment hides the other plates' combos. */
  readonly judgePlates?: number;
  /** The worst judgment that plays a bomb (the skin's `judgetimer`); a GREAT without one. */
  readonly bombJudge?: number;
  /** How long the drawn covers slide to a new setting (`LaneCoverTransition`); 0 moves them at once. */
  readonly coverTransitionMs?: number;
  /** Motion periods from a character pack; the upstream default is 1 ms for every motion. */
  readonly pmCharaMotionDurationsMs?: readonly number[];
  /**
   * The chart as the play plays it (its `#RANDOM` branches drawn, DP FLIP applied), in its own tempo: its texts, BPM,
   * last notes, note kinds and the judge-state graph's seconds. Without it every text renders empty.
   */
  readonly chart?: ResolvedChart;
  /**
   * The play's scroll, which gives the BPM scroll REMOVE holds and scales the white and green numbers. Omitted: the
   * chart's own tempo, at a scroll rate of 1.
   */
  readonly scroll?: Pick<BeatorajaPlayScroll, 'steadyBPM' | 'rateAtSeconds'> & Partial<BeatorajaPlayScroll>;
  /** What bmz-player's own ids need beside the chart and the scroll. */
  readonly bmz?: Omit<BMZPlayOptions, 'chart'>;
  /** The skin's name and author (texts 50 / 51). */
  readonly skinHeaderName?: string;
  readonly skinHeaderAuthor?: string;
  /** The running course, when the play is one of its stages: its stage titles show on texts 150-159. */
  readonly courseInfo?: CourseView;
  /**
   * The lane's height in skin pixels: the LIFT and HIDDEN+ offsets move across it. The skin's `lanecover` slider
   * `range`; {@link DEFAULT_LANE_HEIGHT} (the reference theme's 580) without one.
   */
  readonly laneHeight?: number;
  /**
   * Per side, the combo digits of the skin's `judge[].numbers[0]`: a judge word with `shift` moves left by half the
   * combo's width (`SkinJudge.java:108-109`). Defaults to the default skin's `width = 40, space = 0`.
   */
  readonly judgeComboMetrics?: { 1?: { width?: number; space?: number }; 2?: { width?: number; space?: number } };
  /** Where the skin's Lua sounds play (`main_state.audio_*`); they are silent without it. */
  readonly skinSounds?: BeatorajaSkinAudio;
}

/** The engine's summary as the skin reads it: the counts, the scores and the gauge. */
export interface BeatorajaPlaySummaryInput extends BeatorajaScoreInput {
  readonly gauge?: BeatorajaGaugeInput;
  /** The engine's own full-combo verdict, where it gives one (`PlayerSummary.fullCombo`). */
  readonly fullCombo?: boolean;
}

/** Where the engine is: its latest frame's chart time and beat, the chart's length, and its summary. */
export interface BeatorajaPlayEngineInput {
  /** Seconds of play since the play started, which may be before its chart: how long `TIMER_PLAY` has run. */
  readonly runSeconds: number;
  readonly currentSeconds: number;
  readonly currentBeat: number;
  readonly totalSeconds: number;
  /** The time played and the chart's length, in seconds of play. */
  readonly time: PlayTime;
  /** Chart time of an LR2 negative-BPM reversal, when the chart has one. */
  readonly reversalSeconds?: number;
  /** Seconds of play from the start to a chart second; one for one without it. */
  readonly playSecondsAt?: (chartSeconds: number) => number;
  /** How fast the chart runs; 1 without it. */
  readonly speed?: number;
  readonly summary: BeatorajaPlaySummaryInput;
  readonly hcnLanes?: readonly PlayerHCNLaneState[];
  readonly judgedNoteCount?: number;
}

/** Whether AUTO PLAY plays, and whether such a play shows its BGA. AUTO can be switched during a play. */
interface AutoState {
  readonly autoPlay: boolean;
  readonly bga: boolean | undefined;
}

/** What the bridge reads of one frame of the play. */
export interface BeatorajaPlayBridgeFrame {
  /** Whether AUTO PLAY plays now. Omitted: as the play started. */
  readonly autoState?: AutoState;
  /** The play clock, in ms: the skin's timers count on it. */
  readonly nowMs: number;
  readonly judgeTimingMs?: number;
  /** The player's Visual CONSTANT setting, which lights `OPTION_CONSTANT` (400) even where a course stops it drawing. */
  readonly visualConstant?: boolean;
  /** The play's automatic judge timing mode: LR2's SILENT (`'LR2-SILENT'`) hides the skin's judgment display. */
  readonly judgeTimingAutoAdjust?: string;
  /** The player's judgment display switch is OFF: the skin's judgment display goes, as under LR2's SILENT. */
  readonly hideJudgeDisplay?: boolean;
  readonly exiting?: boolean;
  readonly scoreTargets?: PlayFrame['scoreTargets'];
  /** The player's best record on the chart before the play. */
  readonly record?: NonNullable<PlayFrame['chartFacts']>['record'];
  /** What the host keeps of the chart and the player; a new object when any of it is another. */
  readonly hostFacts?: BeatorajaHostFacts;
  readonly playerName?: string;
  readonly heldButtons?: PlayFrame['heldButtons'];
  readonly volumes?: PlayFrame['volumes'];
  /** Whether the play may better the record's score (ops 60-62); yes when absent. */
  readonly savesScore?: PlayFrame['savesScore'];
  /** The player's options, whose names the skin's texts show. */
  readonly playOptions?: PlayFrame['playOptions'];
  /** The kinds the play's long notes are played in, which a replay brings with it. */
  readonly longNotes?: BMZPlayFrame['longNotes'];
  /** The chart's text shown now (`#TEXTxx`). */
  readonly chartText?: string;
  /** The host's clock, in ms, for the frame rate; the play clock without it. */
  readonly hostNowMs?: number;
  readonly state: PlayState;
  /** The engine's latest frame; absent before the play has one. */
  readonly engine?: BeatorajaPlayEngineInput;
  /** What happened since the last frame, oldest first. */
  readonly events: readonly PlayViewEvent[];
  /**
   * The windows the engine judges the play by (its judge ruleset's), as the session holds them once the engine has
   * started; absent before. The timing visualizer's bands show the key lanes' ones.
   */
  readonly judgeWindows?: BeMusicJudgeWindows;
  /**
   * The chart-authored playfield options in force (#931, `resolveChartPlayfieldVisual`): HIDJUDGE hides the judgment
   * display, DARK2 the bombs, and M-SUDDEN / LINEMOVE change the cover the skin draws.
   */
  readonly chartPlayfield?: ChartPlayfieldVisual;
}

/** A judge plate's latest judgment and FAST / SLOW ops, which the next judgment on the plate replaces. */
interface PlateOps {
  lastJudgeOp: number | undefined;
  lastFastSlowOp: number | undefined;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The play the resolvers read, kept in one object the bridge updates in place. */
type PlayInput = Mutable<
  Omit<BeatorajaPlayNumberInput & BeatorajaPlayOffsetInput, 'plateCombos' | 'plateDeltasMs' | 'splitDeltasMs'>
> & {
  plateCombos: [number, number, number];
  plateDeltasMs: [number, number, number];
  splitDeltasMs: (number | undefined)[];
};

/** A lane's flash that ends at `atMs`. */
interface PendingFlashEnd {
  readonly atMs: number;
  readonly channel: string;
}

/** Default lane height in skin pixels: `play7main.lua`'s `lanecover` slider `range`. */
export const DEFAULT_LANE_HEIGHT = 580;

/** How long `LANECOVER1_CHANGING` (270) stays lit after the player moves a cover; skins fade a percentage popup on it. */
const COVER_CHANGING_WINDOW_MS = 500;

/** Timed judgments the timing visualizer reads. */
const RECENT_TIMINGS_CAPACITY = 100;
const NO_TIMINGS: PlayHistory<JudgmentTiming> = [];
/** A target and a judged score, with which a play shows every number it covers. */
const EVERY_NUMBER_SHOWN = {
  targetEXScore: 0,
  score: { total: 1, perfect: 1, great: 0, good: 0, bad: 0, poor: 0, exScore: 2, score: 2 },
};

/**
 * How long an AUTO PLAY flash keeps the key beam on, as the play session's own key flash; skipped when the lane is
 * pressed or held meanwhile.
 */
const FLASH_LANE_HOLD_MS = 60;

/** The 1P covers before the play state has any: nothing drawn. */
const NO_COVER: LaneCoverState = { side: '1P', sudden: 0, suddenOn: false, hidden: 0, hiddenOn: false, lift: 0 };

/** The covers the skin's 1P readouts show: 1P's, else the first side's. */
function firstPlayerCover(covers: readonly LaneCoverState[]): LaneCoverState {
  return covers.find((cover) => cover.side === '1P') ?? covers[0] ?? NO_COVER;
}

function resolveJudgeComboMetric(preferred: { width?: number; space?: number } | undefined): BeatorajaComboDigitMetric {
  const width =
    typeof preferred?.width === 'number' && Number.isFinite(preferred.width) && preferred.width > 0
      ? preferred.width
      : 40;
  const space = typeof preferred?.space === 'number' && Number.isFinite(preferred.space) ? preferred.space : 0;
  return { width, space };
}

/** The beatoraja play skin's runtime on the view side. See the module comment. */
export class BeatorajaPlayBridge {
  /** Lit ops: the option ops and the play's. The same `Set` goes to the skin view every frame. */
  private readonly activeOps: Set<number>;
  private baseOps: ReadonlySet<number>;
  /** Timer id → when it started, on the play clock. */
  private readonly timerStartedAt = new Map<number, number>();
  /** Timers that start once per play (failure, end of notes, full combo, full gauge) and already did. */
  private readonly firedOnce = new Set<number>();
  private readonly bmz: BMZPlayState;
  private readonly renderContext: BeatorajaRenderContext;
  private readonly chartPlayVariant: ChartPlayVariant;
  private readonly footPedal: BeatorajaPlayBridgeOptions['footPedal'];
  private readonly chart: ResolvedChart | undefined;
  private readonly steadyBPM: number | undefined;
  private rateAtSeconds: BeatorajaPlayScroll['rateAtSeconds'];
  private readonly startTraits: BeatorajaChartTraits | undefined;
  private readonly texts: Mutable<BeatorajaPlayTextInput>;
  /** The host's facts and the player's name the texts, totals and ops were last made from. */
  private hostFacts: BeatorajaHostFacts | undefined;
  private hostPlayerName: string | undefined;
  private readonly judgePlates: number | undefined;
  private readonly bombJudge: number | undefined;
  private readonly play: PlayInput;
  private lastNoteBeats: { 1?: number; 2?: number };
  private pmCharaMotionDurationsMs: readonly number[] | undefined;
  private nowMs = 0;
  private hasJudgment = false;
  private characterJudge: string | undefined;
  /** The side of the latest judgment's lane. */
  private judgedSide: BeatorajaSide = 1;
  private characterState: BeatorajaCharacterTimerState = { lastNotes: [0, 0] };
  private engine: BeatorajaPlayEngineInput | undefined;
  private state: PlayState | undefined;
  private sceneStarted = false;
  private loaded = false;
  private fadeoutStamped = false;
  /** The ops the running score lit on the last frame ({@link resolveBeatorajaPlayScoreOps}). */
  private scoreOps: readonly number[] = [];
  /** Per judge plate (1P, 2P, POPN 9 KEY's third). */
  private readonly plates: Record<BeatorajaSide, PlateOps> = {
    1: { lastJudgeOp: undefined, lastFastSlowOp: undefined },
    2: { lastJudgeOp: undefined, lastFastSlowOp: undefined },
    3: { lastJudgeOp: undefined, lastFastSlowOp: undefined },
  };
  /** The FAST / SLOW op of each plate's keys and scratch ({@link resolveBeatorajaSplitJudge}), by their slot. */
  private readonly splitFastSlowOps: (number | undefined)[] = [];
  private screenOps: BeatorajaScreenOpInput = {};
  /** What the start ops in force say of AUTO. */
  private autoState: AutoState;
  /** The ops the play starts with, in a state of AUTO. */
  private readonly startOpsIn: (state: AutoState) => readonly number[];
  /** The POOR BGA ops lit on the last frame. */
  private poorBGAOps: readonly number[] = [];
  /** Two players play, so the 2P side has ops of its own. */
  private readonly twoPlayer: boolean;
  private readonly judgeRank: number | undefined;
  /** What a course's combo has over the stage's own: the combo carried in, until it breaks. */
  private carriedCombo = 0;
  private record: BeatorajaPlayBridgeFrame['record'];
  private heldButtons: { readonly start: boolean; readonly select: boolean } | undefined;
  /**
   * Per side and lane, the value of refs 500-519. It has no time limit: a judgment sets it
   * ({@link beatorajaLaneJudgeValue}), the head of an LN sets it to {@link BEATORAJA_LANE_HOLD_VALUE}, and a press that
   * judges nothing sets it back to 0.
   */
  private readonly laneJudgeValues: Record<BeatorajaSide, number[]>;
  private readonly placements = new Map<string, BeatorajaLanePlacement>();
  /** Chart seconds of the last miss (the engine's `trigger-poor-bga`), which starts the miss layer's window. */
  private lastMissSeconds: number | undefined;
  /**
   * Lanes whose long note the player holds now: the note layer draws the held body sprite. beatoraja's
   * `LaneState.processing`: from the head until the note is over, through a release within the ruleset's margin.
   */
  private readonly lnHoldHeldByChannel = new Set<string>();
  /** Lanes whose long-note hold timer runs ({@link syncHoldTimer}). */
  private readonly holdTimerChannels = new Set<string>();
  /** The hell charge note past its head on each lane, and whether it gains or drains the gauge. */
  private readonly hellCharges = new Map<string, { readonly beat: number; readonly state: 'gaining' | 'draining' }>();
  /** Lanes with a long note the engine has not ended yet. A key let go within the release margin keeps the lane here. */
  private readonly openLongNotes = new Set<string>();
  /** Lanes the player presses now, which a flash's end leaves alone. */
  private readonly pressedChannels = new Set<string>();
  /** Flashes still to end, by when. */
  private pending: PendingFlashEnd[] = [];
  /** The covers of the last frame, to tell when the player moved one. */
  private lastCovers: readonly LaneCoverState[] | undefined;
  /** The covers slide to each new setting as the skin draws them; the play state keeps the setting. */
  private readonly coverTransition: LaneCoverTransition;
  private drawnCovers: readonly LaneCoverState[] = [];
  private settledCovers: readonly LaneCoverState[] = [];
  /** The chart-authored playfield options of the frame being applied (#931). */
  private chartPlayfield: ChartPlayfieldVisual = CHART_PLAYFIELD_IDENTITY;
  /** When the player last moved a cover (play clock): `LANECOVER1_CHANGING` stays lit for a moment after. */
  private coverLastChangedAtMs: number | undefined;
  /** Offsets the host set by id (sliders); a live offset the play sets wins over them. */
  private readonly offsets = new Map<number, BeatorajaSkinOffsetValue>();
  /** One object per live offset id, refilled on every read: the renderer reads it at once and does not keep it. */
  private readonly liveOffsets = new Map<number, BeatorajaSkinOffsetValue>();
  /** The judge graphs (`judgegraph[]` types 1 and 2), which follow the play state's judgments. */
  private judgeState: BeatorajaJudgeStateTracker | undefined;
  /** The latest presses as the timing visualizers read them, and the last of them. */
  private timingSamples: {
    source: PlayHistory<JudgmentTiming>;
    latest: JudgmentTiming | undefined;
    samples: Array<{ deltaMs: number; kind: string }>;
  } = { source: [], latest: undefined, samples: [] };
  private readonly frameRate = new FrameRate();
  /** The gauge of the engine frame before, for the failure timer. */
  private lastFrameGauge: number | undefined;
  /** The beats of the chart's bar lines, where the rhythm timer (140) starts over. */
  private barBeats: readonly number[];
  /** Where the rhythm timer stands, from the start of the play or the last seek. */
  private rhythm: BeatorajaRhythm | undefined;
  private cachedNoteBreakdown: ReturnType<typeof computeBeatorajaNoteBreakdown> | undefined;
  private cachedDensity: ReturnType<typeof computeBeatorajaChartDensity> | undefined;
  /** The play's judge windows, as the latest frame carried them. */
  private judgeWindows: BeMusicJudgeWindows | undefined;
  /** Refs the resolvers do not cover, logged once per play each. */
  private readonly unresolvedNumberRefs = new Set<number>();
  private readonly unresolvedTextRefs = new Set<number>();

  public constructor(options: BeatorajaPlayBridgeOptions) {
    this.coverTransition = new LaneCoverTransition(options.coverTransitionMs);
    this.pmCharaMotionDurationsMs = options.pmCharaMotionDurationsMs;
    this.chartPlayVariant = options.chartPlayVariant;
    this.footPedal = options.footPedal;
    this.judgePlates = options.judgePlates;
    this.bombJudge = options.bombJudge;
    this.twoPlayer = options.playStyle === 'BATTLE';
    this.judgeRank = options.chartFacts?.judgeRank;
    this.laneJudgeValues = {
      1: this.initialLaneJudgeValues(1),
      2: this.initialLaneJudgeValues(2),
      3: this.initialLaneJudgeValues(3),
    };
    this.baseOps = options.baseOps;
    this.activeOps = new Set(options.baseOps);
    const skinSounds = options.skinSounds;
    this.renderContext = {
      activeOps: this.activeOps,
      getTimerStart: (id) => this.getTimerStart(id),
      nowMs: 0,
      resolveOffset: (id) => this.resolveOffset(id),
      resolveGaugeState: () => this.resolveGaugeState(),
      ...(skinSounds !== undefined
        ? {
            audioPlay: (path: string, volume: number) => skinSounds.play(path, volume),
            audioLoop: (path: string, volume: number) => skinSounds.loop(path, volume),
            audioStop: (path: string) => skinSounds.stop(path),
          }
        : {}),
    };
    const chart = options.chart;
    this.chart = chart;
    const timeline = options.scroll?.source ?? chart;
    this.bmz = new BMZPlayState({
      ...options.bmz,
      facts: {
        ...options.bmz?.facts,
        ...(chart !== undefined ? { longNoteProfile: resolveBMZLongNoteProfile(chart) } : {}),
        ...(options.judgeRuleset !== undefined ? { judgeRuleset: options.judgeRuleset } : {}),
      },
      ...(timeline !== undefined ? { chart: timeline } : {}),
    });
    this.steadyBPM = options.scroll?.steadyBPM;
    this.rateAtSeconds = options.scroll?.rateAtSeconds;
    this.startTraits = chart !== undefined ? beatorajaPlayChartTraits(chart, this.steadyBPM) : undefined;
    this.lastNoteBeats = chart !== undefined ? computeBeatorajaLastNoteBeats(chart, this.steadyBPM) : {};
    this.barBeats = chart !== undefined ? computeBeatorajaMeasureBaseBeats(chart.source) : [];
    const metadata = chart?.source.metadata;
    this.texts = {
      ...(metadata !== undefined
        ? {
            chart: {
              title: metadata.title,
              subtitle: metadata.subtitle,
              genre: metadata.genre,
              artist: metadata.artist,
              subartist: extractChartSubartist(chart?.source),
            },
          }
        : {}),
      skin: { name: options.skinHeaderName, author: options.skinHeaderAuthor },
      ...(options.courseInfo !== undefined ? { course: options.courseInfo } : {}),
      ...(options.judgeRuleset !== undefined ? { judgeRuleset: options.judgeRuleset } : {}),
    };
    const laneHeight =
      typeof options.laneHeight === 'number' && Number.isFinite(options.laneHeight) && options.laneHeight > 0
        ? options.laneHeight
        : DEFAULT_LANE_HEIGHT;
    this.play = {
      combo: 0,
      maxCombo: 0,
      ...(chart?.total.value !== undefined ? { chartTotal: chart.total.value } : {}),
      // The play state's from the first frame; `DEFAULT_PLAY_OPTIONS.hiSpeed` until then.
      hiSpeed: 2.0,
      cover: NO_COVER,
      chart: this.initChartFacts(),
      plateCombos: [0, 0, 0],
      plateDeltasMs: [0, 0, 0],
      splitDeltasMs: [],
      laneHeight,
      comboDigits: {
        1: resolveJudgeComboMetric(options.judgeComboMetrics?.[1]),
        2: resolveJudgeComboMetric(options.judgeComboMetrics?.[2]),
      },
    };
    this.refreshClock();
    this.screenOps = options.playStyle !== undefined ? { playStyle: options.playStyle } : {};
    this.autoState = { autoPlay: options.autoPlay === true, bga: options.bga };
    this.startOpsIn = (state) =>
      resolveBeatorajaPlayStartOps({
        // Generic keyboards borrow an SP theme frame; their note geometry and judging keep the generic variant.
        playVariant: this.chartPlayVariant.startsWith('generic-') ? '7' : this.chartPlayVariant,
        autoPlay: state.autoPlay,
        ...(options.replay !== undefined ? { replay: options.replay } : {}),
        ...(state.bga !== undefined ? { bga: state.bga } : {}),
        ...this.screenOps,
        ...(this.startTraits !== undefined
          ? { traits: { ...this.startTraits, random: options.chartFacts?.random } }
          : {}),
        ...(options.chartFacts?.difficulty !== undefined ? { difficulty: options.chartFacts.difficulty } : {}),
        ...(options.chartFacts?.judgeRank !== undefined ? { judgeRank: options.chartFacts.judgeRank } : {}),
      });
    for (const op of this.startOpsIn(this.autoState)) this.activeOps.add(op);
  }

  /**
   * Reads the tempo, the scroll rate and the end of the notes from the path a `#CONDITIONAL` play takes: `path` is the
   * chart with the branches picked so far, `scroll` its scroll. What stands for the chart as a whole, such as the main
   * BPM and the graphs, stays that of its `#DEFAULT` branches. In a two-player play `path` is the 1P player's, and the
   * 2P player's notes end as in `secondPlayerPath`, the chart with their own branches.
   */
  public followPath(
    path: ResolvedChart,
    scroll: Pick<BeatorajaPlayScroll, 'rateAtSeconds'> & Partial<BeatorajaPlayScroll>,
    secondPlayerPath: ResolvedChart = path,
  ): void {
    const { mainBPM = 0 } = this.play.chart;
    const { bpmSegments } = computeBeatorajaChartNoteDistribution(path);
    this.rateAtSeconds = scroll.rateAtSeconds;
    this.bmz.followChart(scroll.source ?? path);
    this.barBeats = computeBeatorajaMeasureBaseBeats(path.source);
    const { 1: first } = computeBeatorajaLastNoteBeats(path, this.steadyBPM);
    const { 2: second } = computeBeatorajaLastNoteBeats(secondPlayerPath, this.steadyBPM);
    this.lastNoteBeats = {
      ...(first !== undefined ? { 1: first } : {}),
      ...(second !== undefined ? { 2: second } : {}),
    };
    this.play.chart = this.withSongFacts(
      beatorajaPlayChartFacts(this.chart, { mainBPM, bpmSegments }, this.steadyBPM, this.rateAtSeconds),
    );
  }

  /**
   * `facts` with the chart's judge rank, and its note kinds and densities, which are counted when a skin first asks for
   * them.
   */
  private withSongFacts(facts: BeatorajaPlayChartFacts): BeatorajaPlayChartFacts {
    const chart = this.chart;
    if (chart === undefined) return facts;
    return Object.defineProperties(facts, {
      judgeRank: { value: this.judgeRank },
      noteBreakdown: { get: () => this.noteBreakdown(chart) },
      density: { get: () => (this.cachedDensity ??= computeBeatorajaChartDensity(chart)) },
    });
  }

  /** Sets up the judge graphs and returns the chart facts, from one walk of the chart's notes. */
  private initChartFacts(): BeatorajaPlayChartFacts {
    const chart = this.chart;
    if (chart === undefined) return beatorajaPlayChartFacts(undefined, undefined);
    const distribution = computeBeatorajaChartNoteDistribution(chart);
    this.judgeState = trackBeatorajaJudgeStates(distribution);
    return this.withSongFacts(beatorajaPlayChartFacts(chart, distribution, this.steadyBPM, this.rateAtSeconds));
  }

  /**
   * Takes one frame of the play — the lane ends now due, the engine's frame, the events since the last frame and the
   * play state, in that order — and returns the context the skin view reads (the same object and op set each time).
   */
  /** The lengths of the character's eight play motions (timers 900-907), once the chart's character has loaded. */
  public setPmCharaMotionDurationsMs(durations: readonly number[]): void {
    this.pmCharaMotionDurationsMs = durations;
  }

  public update(frame: BeatorajaPlayBridgeFrame): BeatorajaRenderContext {
    this.nowMs = frame.nowMs;
    // The scene starts with the play's scene start when this frame carries it, else with the frame.
    let sceneStartAt = frame.nowMs;
    for (const event of frame.events) {
      if (event.kind === 'scene-start') {
        sceneStartAt = event.atMs;
        break;
      }
    }
    this.startScene(sceneStartAt);
    this.chartPlayfield = frame.chartPlayfield ?? CHART_PLAYFIELD_IDENTITY;
    this.applyFrameFacts(frame);
    this.followAutoPlay(frame);
    if (frame.engine !== undefined) this.applyEngine(frame.engine, frame.hostNowMs ?? frame.nowMs);
    // Each event at its own time: the first frame of a view that takes over a running play has all of them so far.
    for (const event of frame.events) {
      this.endDueLanes(event.atMs);
      this.handle(event);
    }
    this.endDueLanes(frame.nowMs);
    // PLAY is the time played up to the engine's chart second, so it stands through a pause and moves with a seek; at
    // another tempo it runs as the play clock does, not as chart time does.
    if (this.timerStartedAt.has(TIMER_PLAY) && frame.engine !== undefined) {
      this.timerStartedAt.set(TIMER_PLAY, frame.nowMs - frame.engine.runSeconds * 1000);
      this.applyRhythm(frame.engine);
    }
    this.applyAnimationTimers(frame);
    this.applyState(frame.state);
    this.play.judgeTimingMs = frame.judgeTimingMs ?? 0;
    this.activeOps.delete(BEATORAJA_OP.CONSTANT);
    for (const op of resolveBeatorajaConstantOps(frame.visualConstant)) this.activeOps.add(op);
    this.activeOps.delete(BEATORAJA_OP.JUDGE_DISPLAY_HIDDEN);
    for (const op of resolveBeatorajaJudgeDisplayOps(
      frame.judgeTimingAutoAdjust,
      this.chartPlayfield.hideJudge || frame.hideJudgeDisplay === true,
    ))
      this.activeOps.add(op);
    this.judgeWindows = frame.judgeWindows;
    this.applyBMZ(frame);
    return this.renderContextAt(frame.nowMs);
  }

  /** Swaps the ops the play started with for those of AUTO PLAY, or of a manual play, once the play switches to it. */
  private followAutoPlay({ autoState: next }: BeatorajaPlayBridgeFrame): void {
    if (next === undefined || next.autoPlay === this.autoState.autoPlay) return;
    const ops = this.startOpsIn(next);
    const previous = this.startOpsIn(this.autoState);
    for (const op of previous) if (!ops.includes(op)) this.activeOps.delete(op);
    // Only what the switch brings: an op both have may have gone since the start, as NOW_LOADING has.
    for (const op of ops) if (!previous.includes(op)) this.activeOps.add(op);
    this.autoState = next;
  }

  /** What bmz-player's own ids read of the frame. */
  private applyBMZ(frame: BeatorajaPlayBridgeFrame): void {
    const { engine, heldButtons, judgeWindows, longNotes } = frame;
    const tableLevels = frame.hostFacts?.tableLevels;
    const greenNumber = resolveBeatorajaPlayNumber(BEATORAJA_NUM.DURATION_GREEN, this.play);
    this.bmz.update(
      {
        nowMs: frame.nowMs,
        playing: this.timerStartedAt.has(TIMER_PLAY),
        stopped: frame.exiting === true || this.timerStartedAt.has(TIMER_FAILED),
        ...(engine !== undefined
          ? {
              seconds: Math.min(engine.currentSeconds, engine.reversalSeconds ?? Number.POSITIVE_INFINITY),
              score: engine.summary,
            }
          : {}),
        judgeTimingMs: frame.judgeTimingMs ?? 0,
        playSecondsAt: engine?.playSecondsAt ?? ((seconds) => seconds),
        speed: engine?.speed ?? 1,
        text: frame.chartText ?? '',
        hiSpeed: frame.state.view.hiSpeed,
        judgedNotes: engine === undefined ? 0 : (engine.judgedNoteCount ?? beatorajaNotesJudged(engine.summary)),
        firstPlay: frame.hostFacts !== undefined && frame.record === undefined,
        ...(greenNumber !== undefined ? { greenNumber } : {}),
        ...(heldButtons !== undefined ? { heldButtons } : {}),
        ...(judgeWindows !== undefined ? { judgeWindows } : {}),
        ...(longNotes !== undefined ? { longNotes } : {}),
        ...(tableLevels !== undefined ? { tableLevels } : {}),
      },
      this.activeOps,
    );
  }

  /** The scores the play runs against, the names, the buttons held and the volumes. */
  private applyFrameFacts(frame: BeatorajaPlayBridgeFrame): void {
    const { play, texts } = this;
    const { targetEXScore, targetPaceEXScore, targetLabel, bestPaceEXScore } = frame.scoreTargets ?? {};
    const hasTarget = targetEXScore !== undefined && targetEXScore > 0;
    play.bestEXScore = frame.scoreTargets?.bestEXScore ?? frame.record?.exScore;
    play.bestPaceEXScore = bestPaceEXScore;
    play.targetEXScore = hasTarget ? targetEXScore : undefined;
    play.targetPaceEXScore = hasTarget ? targetPaceEXScore : undefined;
    texts.playerName = frame.playerName;
    texts.targetName = targetLabel;
    this.applyHostFacts(frame.hostFacts, frame.playerName);
    texts.options = frame.playOptions;
    this.relightScreenOps({ savesScore: frame.savesScore !== false });
    this.record = frame.record;
    this.heldButtons = frame.heldButtons;
    play.volumes = beatorajaVolumesOf(frame.volumes);
  }

  /** The player's totals, the chart's hashes, the texts about the host, and the ops of the ranking and the README. */
  private applyHostFacts(facts: BeatorajaHostFacts | undefined, playerName: string | undefined): void {
    if (facts === this.hostFacts && playerName === this.hostPlayerName) return;
    this.hostFacts = facts;
    this.hostPlayerName = playerName;
    const { online, readme, host, playerTotals } = beatorajaHostInputs(facts, playerName);
    this.play.playerTotals = playerTotals;
    this.texts.host = host;
    if (this.texts.chart !== undefined) this.texts.chart = { ...this.texts.chart, ...beatorajaHostChartText(facts) };
    this.relightScreenOps({ online, ...(readme !== undefined ? { readme } : {}) });
  }

  private applyAnimationTimers(frame: BeatorajaPlayBridgeFrame): void {
    const engine = frame.engine;
    const score = engine?.summary;
    const pastNotes = engine?.judgedNoteCount ?? (score === undefined ? 0 : beatorajaNotesJudged(score));
    if (score !== undefined) {
      this.applyTimers(
        resolveBeatorajaScoreTimers({
          exScore: score.exScore,
          totalNotes: score.total,
          hasJudgment: this.hasJudgment || pastNotes > 0,
          ...frame.scoreTargets,
          started: new Set(this.timerStartedAt.keys()),
        }),
      );
      this.applyTimers(
        resolveBeatorajaHCNTimers({
          lanes: (engine?.hcnLanes ?? []).map((lane) => ({ ...this.placementOf(lane.channel), gaining: lane.gaining })),
          started: this.timerStartedAt.keys(),
        }),
      );
    }
    const playing = this.timerStartedAt.has(TIMER_PLAY);
    const finished = this.timerStartedAt.has(TIMER_MUSIC_END);
    const stopped = frame.exiting === true && !finished;
    const character = resolveBeatorajaCharacterTimers({
      nowMs: frame.nowMs,
      timers: this.timerStartedAt,
      state: this.characterState,
      stage: finished ? 'finished' : stopped ? 'stopped' : playing ? 'playing' : 'loading',
      pastNotes,
      motionDurationsMs: this.pmCharaMotionDurationsMs,
      latestJudge: this.characterJudge,
      gaugeMax: score?.gauge !== undefined && score.gauge.max > 0 && score.gauge.current >= score.gauge.max,
    });
    this.characterState = character.state;
    this.applyTimers(character.changes);
  }

  /**
   * Starts the scene's timer on the first frame shown, or when the play's scene starts, whichever comes first. The
   * preview timer (141) stays off: it runs only in beatoraja's chart preview, which Be-Music does not have.
   */
  public startScene(atMs: number): void {
    if (this.sceneStarted) return;
    this.sceneStarted = true;
    this.timerStartedAt.set(TIMER_SCENE_START, atMs);
  }

  /** One event of the play: its stages, a lane, a long note held, a judgment, the POOR image. */
  public handle(event: PlayViewEvent): void {
    this.bmz.handle(event);
    switch (event.kind) {
      case 'scene-start':
        this.startScene(event.atMs);
        return;
      case 'input-start':
        if (!this.timerStartedAt.has(TIMER_STARTINPUT)) this.timerStartedAt.set(TIMER_STARTINPUT, event.atMs);
        return;
      case 'play-start':
        if (!this.timerStartedAt.has(TIMER_PLAY)) this.timerStartedAt.set(TIMER_PLAY, event.atMs);
        return;
      case 'music-end':
        if (!this.timerStartedAt.has(TIMER_MUSIC_END)) this.timerStartedAt.set(TIMER_MUSIC_END, event.atMs);
        return;
      case 'load-end':
        this.markLoaded(event.atMs);
        return;
      case 'exit-fade-out':
        if (this.fadeoutStamped) return;
        this.fadeoutStamped = true;
        this.timerStartedAt.set(TIMER_FADEOUT, event.atMs);
        return;
      case 'exit-close':
        // The play failed and stops (beatoraja's `STATE_FAILED`): `TIMER_FAILED` starts, unless the frame that took the
        // gauge to 0 already started it.
        if (this.firedOnce.has(TIMER_FAILED)) return;
        this.firedOnce.add(TIMER_FAILED);
        this.timerStartedAt.set(TIMER_FAILED, event.atMs);
        return;
      case 'lane':
        this.applyLane(event.channel, event.action);
        return;
      case 'lane-hold':
        this.lnHoldHeldByChannel.add(event.channel);
        this.syncHoldTimer(event.channel);
        return;
      case 'hell-charge':
        if (event.state !== 'passed') this.hellCharges.set(event.channel, { beat: event.beat, state: event.state });
        else if (this.hellCharges.get(event.channel)?.beat === event.beat) this.hellCharges.delete(event.channel);
        this.syncHoldTimer(event.channel);
        return;
      case 'long-note-start':
        // An LN's head is not judged until the tail; a CN's or HCN's sets the lane's value with its own judgment.
        this.openLongNotes.add(event.channel);
        if (event.mode === 'ln') this.setLaneJudgeValue(event.channel, BEATORAJA_LANE_HOLD_VALUE);
        return;
      case 'long-note-end':
        this.openLongNotes.delete(event.channel);
        return;
      case 'poor-bga':
        // beatoraja times its miss layer from the miss alone: a later judgment (`clear-poor-bga`) does not end it.
        if (event.shown && event.seconds !== undefined) this.lastMissSeconds = event.seconds;
        return;
      case 'judge':
        this.applyJudge(event);
        return;
      case 'seek':
        this.applySeek(event);
        return;
      case 'full-combo':
        // The moment is the 1P player's in a two-player play, and on the side of the last note otherwise.
        this.startOnce(!this.twoPlayer && this.judgedSide === 2 ? TIMER_FULLCOMBO_2P : TIMER_FULLCOMBO_1P);
        return;
      // These change nothing the bridge keeps.
      case 'bomb':
      case 'bomb-retired':
      case 'gauge':
      case 'view-setting':
        return;
    }
  }

  /**
   * The play sought: every timer but the scene's stops and the once-per-play ones may start again
   * ({@link resolveBeatorajaSeekTimers}); the plates' judgment ops and timings, the lanes' judgment values, the held
   * long notes, the flashes still to end and the miss window go; and the judge-state graph is rebuilt from the
   * judgments before the second sought. The long notes held across it come next, as their own events.
   */
  private applySeek(event: Extract<PlayViewEvent, { kind: 'seek' }>): void {
    const engine = this.engine;
    const changes = resolveBeatorajaSeekTimers({
      started: [...this.timerStartedAt.keys()],
      beat: engine?.currentBeat ?? Number.NaN,
      ...(engine?.summary.gauge !== undefined ? { gauge: engine.summary.gauge } : {}),
      lastNoteBeats: this.lastNoteBeats,
    });
    for (const id of changes.stop) this.firedOnce.delete(id);
    this.applyTimers(changes);
    this.rhythm = undefined;
    for (const plate of [1, 2, 3] as const) {
      const ops = this.plates[plate];
      if (ops.lastJudgeOp !== undefined) this.activeOps.delete(ops.lastJudgeOp);
      if (ops.lastFastSlowOp !== undefined) this.activeOps.delete(ops.lastFastSlowOp);
      ops.lastJudgeOp = undefined;
      ops.lastFastSlowOp = undefined;
      this.play.plateCombos[plate - 1] = 0;
      this.play.plateDeltasMs[plate - 1] = 0;
      this.laneJudgeValues[plate] = this.initialLaneJudgeValues(plate);
    }
    for (const op of this.splitFastSlowOps) if (op !== undefined) this.activeOps.delete(op);
    this.splitFastSlowOps.length = 0;
    this.play.splitDeltasMs.length = 0;
    this.openLongNotes.clear();
    this.lnHoldHeldByChannel.clear();
    this.holdTimerChannels.clear();
    this.hellCharges.clear();
    this.pressedChannels.clear();
    this.pending = [];
    this.lastMissSeconds = undefined;
    this.hasJudgment = event.judgments.length > 0;
    this.characterJudge = event.judgments.at(-1)?.judge;
    this.characterState = { lastNotes: [0, 0] };
  }

  /**
   * The chart has loaded: READY (40) starts, and
   * `LOADED` lights in place of `NOW_LOADING`.
   */
  private markLoaded(atMs: number): void {
    if (this.loaded) return;
    this.loaded = true;
    this.timerStartedAt.set(TIMER_READY, atMs);
    this.activeOps.delete(BEATORAJA_PLAY_STARTED_OPS.off);
    this.activeOps.add(BEATORAJA_PLAY_STARTED_OPS.on);
  }

  private startOnce(timerId: number): void {
    if (this.firedOnce.has(timerId)) return;
    this.firedOnce.add(timerId);
    this.timerStartedAt.set(timerId, this.nowMs);
  }

  /** Start and stop the timers a change of the play asks for. */
  private applyTimers(changes: BeatorajaTimerChanges): void {
    for (const id of changes.start) this.timerStartedAt.set(id, this.nowMs);
    for (const id of changes.startOnce) this.startOnce(id);
    for (const id of changes.stop) this.timerStartedAt.delete(id);
  }

  /** The engine's latest frame: the score, gauge and clock the resolvers read, the score ops and the frame's timers. */
  public applyEngine(engine: BeatorajaPlayEngineInput, hostNowMs: number = this.nowMs): void {
    this.engine = engine;
    const summary = engine.summary;
    this.play.score = summary;
    if (summary.gauge !== undefined) this.play.gauge = summary.gauge;
    else delete this.play.gauge;
    this.play.clock = engine;
    this.frameRate.tick(hostNowMs);
    this.syncScoreOps(summary, summary.gauge);
    this.applyTimers(
      resolveBeatorajaFrameTimers({
        beat: engine.currentBeat,
        ...(summary.gauge !== undefined ? { gauge: summary.gauge } : {}),
        ...(this.lastFrameGauge !== undefined ? { previousGauge: this.lastFrameGauge } : {}),
        lastNoteBeats: this.lastNoteBeats,
      }),
    );
    this.lastFrameGauge = summary.gauge?.current;
  }

  /**
   * Counts the rhythm timer (140) on to the engine's frame, which starts with the play. It stops counting beats once the
   * play has failed or its music has ended, as beatoraja updates it in `STATE_PLAY` alone.
   */
  private applyRhythm(engine: BeatorajaPlayEngineInput): void {
    if (this.timerStartedAt.has(TIMER_FAILED) || this.timerStartedAt.has(TIMER_MUSIC_END)) return;
    const { bpm, bpmSegments = [] } = this.play.chart;
    // LR2 applies no tempo past a negative-BPM reversal; the BPM readout stops there too.
    const tempoSeconds = Math.min(engine.currentSeconds, engine.reversalSeconds ?? Number.POSITIVE_INFINITY);
    this.rhythm = advanceBeatorajaRhythm(this.rhythm, {
      seconds: engine.currentSeconds,
      beat: engine.currentBeat,
      bpm: beatorajaBPMAt(bpmSegments, tempoSeconds * 1000, bpm),
      barBeats: this.barBeats,
    });
    this.timerStartedAt.set(TIMER_RHYTHM, this.nowMs - this.rhythm.elapsedMs);
  }

  /** Swap the score and gauge ops of the last frame for this frame's. */
  private syncScoreOps(score: BeatorajaScoreInput, gauge: BeatorajaGaugeInput | undefined): void {
    const next = [
      ...resolveBeatorajaPlayScoreOps(score, gauge),
      ...resolveBeatorajaComparisonOps(score, beatorajaNotesJudged(score), this.play),
    ];
    for (const op of this.scoreOps) {
      if (!next.includes(op)) this.activeOps.delete(op);
    }
    for (const op of next) this.activeOps.add(op);
    this.scoreOps = next;
  }

  /**
   * The play state: the combo and max combo, the early / late counts, the 1P covers and the
   * hi-speed the notes scroll at. A cover the player moved lights `LANECOVER1_CHANGING` for a moment.
   */
  public applyState(state: PlayState): void {
    this.state = state;
    const play = this.play;
    play.combo = state.combo;
    play.maxCombo = state.maxCombo;
    play.earlyLate = state.earlyLate;
    this.carriedCombo = (state.courseCombo?.combo ?? state.combo) - state.combo;
    const drawn = state.view.hiSpeed.drawn;
    if (Number.isFinite(drawn) && drawn > 0) play.hiSpeed = drawn;
    const covers = state.view.covers;
    if (this.lastCovers !== undefined && covers !== this.lastCovers) this.coverLastChangedAtMs = this.nowMs;
    this.lastCovers = covers;
    // A chart's M-SUDDEN and LINEMOVE change the cover the skin draws, not the player's (which "changing" follows).
    const drawnCovers = applyChartLaneCovers(this.coverTransition.update(covers, this.nowMs), this.chartPlayfield);
    this.drawnCovers = drawnCovers;
    this.settledCovers = applyChartLaneCovers(covers, this.chartPlayfield);
    play.cover = firstPlayerCover(drawnCovers);
    play.settledCover = firstPlayerCover(this.settledCovers);
  }

  private placementOf(channel: string): BeatorajaLanePlacement {
    let placement = this.placements.get(channel);
    if (placement === undefined) {
      placement = this.footPedal === undefined ? this.keyboardPlacement(channel) : this.pedalPlacement(channel);
      this.placements.set(channel, placement);
    }
    return placement;
  }

  private keyboardPlacement(channel: string): BeatorajaLanePlacement {
    const slot = resolveSideKeySlot(channel, this.chartPlayVariant);
    if (this.chartPlayVariant.startsWith('generic-')) {
      return { side: 1, plate: 1, ...(slot >= 0 ? { lane: slot } : {}) };
    }
    const placement = resolveBeatorajaLanePlacement(channel, this.chartPlayVariant, slot);
    return { ...placement, plate: resolveJudgePlate(placement, this.chartPlayVariant, this.judgePlates) };
  }

  /**
   * A pedal chart's lane, where the skin draws its notes (`resolvePedalSkinLane`). One player plays it, so its judgments
   * show on the first plate, but on a nine-lane skin with three plates they go to their lane's, as in 9 KEY.
   */
  private pedalPlacement(channel: string): BeatorajaLanePlacement {
    const pedal = this.footPedal!;
    const lane = resolvePedalSkinLane(channel, pedal.channel, pedal.skinType);
    if (lane === undefined) return { side: 1, plate: 1 };
    if (lane.layout === '9' && pedal.judgePlates >= 3) return resolveBeatorajaLanePlacement(channel, '9', lane.slot);
    return { side: lane.side, plate: 1, lane: lane.slot };
  }

  /** A side's lane values before any press; a pedal chart has the lanes the skin gives it. */
  private initialLaneJudgeValues(side: BeatorajaSide): number[] {
    const variant =
      this.footPedal === undefined ? this.chartPlayVariant : resolvePedalSkinLayout(this.footPedal.skinType);
    return initialBeatorajaLaneJudgeValues(variant, side);
  }

  /** Sets a lane's value (refs 500-519); a channel without a lane, or past the refs' lanes, has none. */
  private setLaneJudgeValue(channel: string, value: number): void {
    const { side, lane } = this.placementOf(channel);
    if (lane !== undefined && lane < JUDGE_LANE_REF_RANGE) this.laneJudgeValues[side][lane] = value;
  }

  private applyLaneAction(action: BeatorajaLaneAction, channel: string): void {
    this.applyTimers(resolveBeatorajaLaneTimers(action, this.placementOf(channel)));
  }

  /**
   * Runs a lane's long-note hold timer while its long note is held, or a hell charge note past its head gains (beatoraja
   * `JudgeManager.java` L632, `switchTimer`): one already running keeps its start, and it stops as soon as the note is
   * over.
   */
  private syncHoldTimer(channel: string): void {
    const held = this.lnHoldHeldByChannel.has(channel) || this.hellCharges.get(channel)?.state === 'gaining';
    if (held === this.holdTimerChannels.has(channel)) return;
    if (held) this.holdTimerChannels.add(channel);
    else this.holdTimerChannels.delete(channel);
    this.applyLaneAction(held ? 'hold' : 'hold-end', channel);
  }

  /** A key went down or up, or the engine flashed a lane (AUTO PLAY's press, which has no release). */
  private applyLane(channel: string, action: 'press' | 'release' | 'flash'): void {
    switch (action) {
      case 'press':
        this.pressedChannels.add(channel);
        this.applyLaneAction('press', channel);
        return;
      case 'release':
        // The engine sends one as a long note ends too: its hold timer goes off and its body sprite back to the unheld
        // one. A key let go while the note is still open (the ruleset's release margin) leaves both.
        this.pressedChannels.delete(channel);
        this.applyLaneAction('release', channel);
        if (this.openLongNotes.has(channel)) return;
        this.lnHoldHeldByChannel.delete(channel);
        this.syncHoldTimer(channel);
        return;
      case 'flash':
        // The key beam flashes, then comes off on its own, unless a real press or a long note took the lane meanwhile.
        this.applyLaneAction('flash', channel);
        this.pending.push({ atMs: this.nowMs + FLASH_LANE_HOLD_MS, channel });
        // The engine flashes a lane on every press and publishes the press's judgment after it, so the 0 stays only
        // when the press judged nothing (beatoraja `JudgeManager.java` L462). A press during a long note belongs to it.
        if (!this.openLongNotes.has(channel)) this.setLaneJudgeValue(channel, 0);
        return;
    }
  }

  /** Moves the time to `nowMs`, ending the flashes whose time has come by then, each at its own time. */
  private endDueLanes(nowMs: number): void {
    const due = this.pending.filter((entry) => entry.atMs <= nowMs);
    if (due.length > 0) this.pending = this.pending.filter((entry) => entry.atMs > nowMs);
    for (const entry of due) {
      this.nowMs = entry.atMs;
      if (this.pressedChannels.has(entry.channel) || this.lnHoldHeldByChannel.has(entry.channel)) continue;
      this.applyLaneAction('flash-end', entry.channel);
    }
    this.nowMs = nowMs;
  }

  /**
   * A judgment: the plate's judgment op and timing, the timers it starts ({@link resolveBeatorajaJudgeEffect}), the
   * plate's combo, the lane's judgment value and the judge-state graph.
   */
  private applyJudge(event: Extract<PlayViewEvent, { kind: 'judge' }>): void {
    this.hasJudgment = true;
    this.characterJudge = event.judge;
    const channel = event.channel;
    const placement = channel !== undefined ? this.placementOf(channel) : undefined;
    this.judgedSide = placement?.side ?? 1;
    const combo = event.combo ?? this.state?.combo ?? 0;
    if (combo === 0 && event.emptyPoor !== true) this.carriedCombo = 0;
    const judge = {
      judge: event.judge,
      combo,
      ...(event.deltaMs !== undefined ? { deltaMs: event.deltaMs } : {}),
      ...(event.emptyPoor === true ? { emptyPoor: true } : {}),
      ...(event.emptyPoorDeltaMs !== undefined ? { emptyPoorDeltaMs: event.emptyPoorDeltaMs } : {}),
    };
    const effect = resolveBeatorajaJudgeEffect(judge, placement, this.engine?.summary.total ?? 0, {
      bombs: !this.chartPlayfield.hideBombs,
      plates: this.judgePlates ?? 1,
      ...(this.bombJudge !== undefined ? { bombJudge: this.bombJudge } : {}),
      // The engine's own verdict is on the play as the frame has it, not as this judgment left it: the `full-combo`
      // event says when.
      ...(this.engine?.summary.fullCombo !== undefined ? { fullCombo: false } : {}),
    });
    const plate = placement?.plate ?? 1;
    const plateOps = this.plates[plate];
    if (plateOps.lastJudgeOp !== undefined && plateOps.lastJudgeOp !== effect.judgeOp) {
      this.activeOps.delete(plateOps.lastJudgeOp);
    }
    if (effect.judgeOp !== undefined) {
      this.activeOps.add(effect.judgeOp);
      plateOps.lastJudgeOp = effect.judgeOp;
    }
    // The judge popup's combo: the live combo at the plate's latest judgment (0 after a break), not the max, and on a
    // course stage the course's (`JudgeManager.getCourseCombo`).
    this.play.plateCombos[plate - 1] = combo + this.carriedCombo;
    if (effect.timing !== undefined) {
      const fastSlowOp = effect.timing.fastSlowOp;
      if (plateOps.lastFastSlowOp !== undefined && plateOps.lastFastSlowOp !== fastSlowOp) {
        this.activeOps.delete(plateOps.lastFastSlowOp);
      }
      if (fastSlowOp !== undefined) this.activeOps.add(fastSlowOp);
      plateOps.lastFastSlowOp = fastSlowOp;
      this.play.plateDeltasMs[plate - 1] = effect.timing.deltaMs;
    }
    this.applyTimers(effect.timers);
    this.applySplitJudge(judge, placement);
    this.bmz.judge(this.nowMs, judge, placement);
    if (channel !== undefined && effect.laneJudge !== undefined) this.setLaneJudgeValue(channel, effect.laneJudge);
  }

  /** The judgment on its plate's keys or scratch alone: their timing, FAST / SLOW op and timer. */
  private applySplitJudge(...judged: Parameters<typeof resolveBeatorajaSplitJudge>): void {
    const split = resolveBeatorajaSplitJudge(...judged);
    if (split === undefined) return;
    const { slot, fastSlowOp } = split;
    const previous = this.splitFastSlowOps[slot];
    if (previous !== undefined) this.activeOps.delete(previous);
    if (fastSlowOp !== undefined) this.activeOps.add(fastSlowOp);
    this.splitFastSlowOps[slot] = fastSlowOp;
    this.play.splitDeltasMs[slot] = split.deltaMs;
    this.timerStartedAt.set(split.timer, this.nowMs);
  }

  /**
   * Relights every screen's ops when a play stops saving its score, as a practice does, the ranking comes or goes, or
   * the host tells whether the chart has a text file.
   */
  private relightScreenOps(change: BeatorajaScreenOpInput): void {
    const next = { ...this.screenOps, ...change };
    const { savesScore, online, readme } = this.screenOps;
    if (next.savesScore === savesScore && next.online === online && next.readme === readme) return;
    for (const op of resolveBeatorajaScreenOps(this.screenOps)) this.activeOps.delete(op);
    for (const op of resolveBeatorajaScreenOps(next)) this.activeOps.add(op);
    this.screenOps = next;
  }

  /**
   * The POOR BGA ops once the play is ready. The screen has one POOR BGA, so two players' play shows it on both sides'
   * ops.
   */
  private syncPoorBGAOps(): void {
    if (!this.loaded) return;
    const showing = this.isPoorBGAActive(this.engine?.currentSeconds ?? Number.NaN);
    for (const op of this.poorBGAOps) this.activeOps.delete(op);
    this.poorBGAOps = resolveBeatorajaPoorBGAOps({ p1: showing, ...(this.twoPlayer ? { p2: showing } : {}) });
    for (const op of this.poorBGAOps) this.activeOps.add(op);
  }

  /** The context the skin view reads at `nowMs`, with the cover and POOR BGA ops and the clock brought up to date. */
  private renderContextAt(nowMs: number): BeatorajaRenderContext {
    this.syncPoorBGAOps();
    const changing =
      this.heldButtons?.start === true ||
      this.heldButtons?.select === true ||
      (this.coverLastChangedAtMs !== undefined && nowMs - this.coverLastChangedAtMs < COVER_CHANGING_WINDOW_MS);
    // The settings light them, not the covers as they slide.
    const coverOps = resolveBeatorajaCoverOps(this.play.settledCover ?? this.play.cover, changing);
    for (const op of BEATORAJA_COVER_OPS) {
      if (coverOps.includes(op)) this.activeOps.add(op);
      else this.activeOps.delete(op);
    }
    this.refreshClock();
    this.renderContext.nowMs = nowMs;
    return this.renderContext;
  }

  /** The wall clock, the time running and the frame rate the clock readouts show. */
  private refreshClock(): void {
    Object.assign(this.play, readScreenClock(this.frameRate));
  }

  public get laneCover(): LaneCoverState | undefined {
    return this.play.cover;
  }

  /** Every side's covers as the skin draws them this frame: sliding, and under the chart's M-SUDDEN and LINEMOVE. */
  public get laneCovers(): readonly LaneCoverState[] {
    return this.drawnCovers;
  }

  /** Every side's covers where their slide ends: the setting, under the chart's M-SUDDEN and LINEMOVE. */
  public get settledLaneCovers(): readonly LaneCoverState[] {
    return this.settledCovers;
  }

  /** Use the selected note destination's height, which may differ from a cover slider's range. */
  public setLaneHeight(height: number): void {
    if (Number.isFinite(height) && height > 0) this.play.laneHeight = height;
  }

  /**
   * The shift of a `SkinProperty.OFFSET_*` id: the play's live value for the LIFT, HIDDEN+ and the judge word shift
   * ({@link writeBeatorajaPlayOffset}), else what the host set with {@link setOffset} (`undefined` reads as no shift).
   */
  public resolveOffset(offsetId: number): Readonly<BeatorajaSkinOffsetValue> | undefined {
    let live = this.liveOffsets.get(offsetId);
    if (live === undefined) {
      live = { x: 0, y: 0, w: 0, h: 0, r: 0, a: 0 };
      this.liveOffsets.set(offsetId, live);
    }
    return writeBeatorajaPlayOffset(offsetId, this.play, live) ? live : this.offsets.get(offsetId);
  }

  /**
   * Set an offset by id (a host slider). A partial value keeps the fields it leaves out at their last value; alpha
   * defaults to 0, no change.
   */
  public setOffset(offsetId: number, value: Readonly<Partial<BeatorajaSkinOffsetValue>>): void {
    const previous = this.offsets.get(offsetId);
    this.offsets.set(offsetId, {
      x: value.x ?? previous?.x ?? 0,
      y: value.y ?? previous?.y ?? 0,
      w: value.w ?? previous?.w ?? 0,
      h: value.h ?? previous?.h ?? 0,
      r: value.r ?? previous?.r ?? 0,
      a: value.a ?? previous?.a ?? 0,
    });
  }

  /**
   * A `text[].ref` string: the course stage titles, the chart's song texts and the skin's own
   * ({@link resolveBeatorajaPlayText}). Without a chart every text renders empty.
   */
  public resolveTextContent(refOp: number): string | undefined {
    const text = this.bmz.readText(refOp);
    if (text !== undefined) return text;
    if (this.chart === undefined) return undefined;
    const value = resolveBeatorajaPlayText(refOp, this.texts);
    if (value === undefined && !this.unresolvedTextRefs.has(refOp)) {
      this.unresolvedTextRefs.add(refOp);
      // eslint-disable-next-line no-console
      console.log('[beatoraja-play] text ref not wired (renders empty)', JSON.stringify({ ref: refOp }));
    }
    return value;
  }

  /**
   * An `image[].ref` / `imageset[].ref` value: each lane's judgment value, which picks its key beam and bomb images
   * (refs 500-519), or an index of bmz-player's; 0 for any other ref.
   */
  public resolveRefValue(refOp: number): number {
    const ref = beatorajaLaneJudgeRef(refOp);
    if (ref === undefined) return this.resolveBMZIndex(refOp) ?? 0;
    return this.laneJudgeValues[ref.side][ref.lane]!;
  }

  /** An image index of bmz-player's, hidden without a value; `undefined` for another ref. */
  public resolveBMZIndex(refOp: number): number | undefined {
    return this.bmz.index(refOp);
  }

  /** Whether the skin draws the chart's text itself, so that Be-Music's own does not show. */
  public get drawsChartText(): boolean {
    return this.bmz.drawsChartText;
  }

  /** The skin was loaded again with other options. */
  public setBMZSkin(skinOps: ReadonlySet<number>, bpmLeadMs: number | undefined): void {
    this.bmz.setSkin(skinOps, bpmLeadMs);
  }

  /**
   * A `value[].ref` number ({@link resolveBeatorajaPlayNumber}); `undefined` (hidden) for one there is nothing to show
   * of, such as the target's without a target or the score's before the first judgment, and for a ref it does not
   * cover, which is logged once.
   */
  public resolveNumberValue(refOp: number): number | undefined {
    const value = resolveBeatorajaPlayNumber(refOp, this.play) ?? this.bmz.number(refOp, this.activeOps);
    if (value === undefined && !isBMZNumberId(refOp) && !this.unresolvedNumberRefs.has(refOp)) {
      this.unresolvedNumberRefs.add(refOp);
      if (resolveBeatorajaPlayNumber(refOp, { ...this.play, ...EVERY_NUMBER_SHOWN }) !== undefined) return undefined;
      // eslint-disable-next-line no-console
      console.log('[beatoraja-play] number ref not wired (hidden)', JSON.stringify({ ref: refOp }));
    }
    return value;
  }

  /** The gauge in percent of its maximum; 0 before the engine's first frame. */
  public resolveGaugePercent(): number {
    return beatorajaGaugePercent(this.engine?.summary.gauge);
  }

  /** The gauge as the gauge element draws it ({@link resolveBeatorajaGaugeState}); `undefined` before the first frame. */
  public resolveGaugeState(): { value: number; max: number; border: number; mode: number } | undefined {
    return resolveBeatorajaGaugeState(this.engine?.summary.gauge);
  }

  /** Whether the player holds a long note on the lane now: the note layer draws the held body sprite. */
  public isLaneLNHeld(channel: string): boolean {
    return this.lnHoldHeldByChannel.has(channel);
  }

  /** Whether the hell charge note with its head at `beat` is past it, and gains or drains the gauge there. */
  public hellChargeState(channel: string, beat: number): 'gaining' | 'draining' | undefined {
    const passing = this.hellCharges.get(channel);
    return passing?.beat === beat ? passing.state : undefined;
  }

  /** A `slider[].type` position ({@link resolveBeatorajaPlaySliderValue}): the lane cover and the song's progress. */
  public resolveSliderValue(type: number): number | undefined {
    return resolveBeatorajaPlaySliderValue(type, this.play);
  }

  private noteBreakdown(chart: ResolvedChart): ReturnType<typeof computeBeatorajaNoteBreakdown> {
    this.cachedNoteBreakdown ??= computeBeatorajaNoteBreakdown(chart);
    return this.cachedNoteBreakdown;
  }

  /**
   * The latest {@link RECENT_TIMINGS_CAPACITY} timed judgments, oldest first (signed offsets, > 0 late), for the timing
   * visualizers. A missed note is not among them (`JudgeManager.updateMicro`: `judge < 4`): nobody pressed it. The list
   * is the same one until another press comes, by which the hit error meter tells a press to move its average for.
   */
  public resolveTimingSamples(): ReadonlyArray<{ deltaMs: number; kind: string }> {
    const source = this.state?.judgeTimings ?? NO_TIMINGS;
    if (this.timingSamples.source === source) return this.timingSamples.samples;
    let last = source.length - 1;
    while (last >= 0 && source.at(last)!.judge === 'POOR') last -= 1;
    const latest = last >= 0 ? source.at(last) : undefined;
    if (this.timingSamples.latest === latest) {
      this.timingSamples.source = source;
    } else {
      const samples: Array<{ deltaMs: number; kind: string }> = [];
      for (let index = last; index >= 0 && samples.length < RECENT_TIMINGS_CAPACITY; index -= 1) {
        const { deltaMs, judge } = source.at(index)!;
        if (judge !== 'POOR') samples.push({ deltaMs, kind: judge });
      }
      this.timingSamples = { source, latest, samples: samples.reverse() };
    }
    return this.timingSamples.samples;
  }

  /** A judge graph (`judgegraph[]` types 1 and 2) of the play so far; `undefined` for another type or without a chart. */
  public resolveJudgeStateBuckets(type: number): BeatorajaNoteGraph | undefined {
    if (this.state !== undefined) this.judgeState?.follow(this.state.judgments);
    return this.judgeState?.graph(type);
  }

  /**
   * The play's key-lane judge windows (its judge ruleset's, which the frames carry from the session), for the timing
   * visualizer's bands; `undefined` until the engine has reported them.
   */
  public resolveTimingJudgeWindows(): BeMusicJudgeWindowSet | undefined {
    return this.judgeWindows?.note;
  }

  /** A `graph[].type` fill ratio ({@link resolveBeatorajaPlayGraphValue}): the gauge, the song's progress, loading. */
  public resolveGraphValue(type: number): number | undefined {
    return resolveBeatorajaPlayGraphValue(type, this.play);
  }

  /** A `value[]` float by its id ({@link resolveBeatorajaPlayFloat}); `undefined` (hidden) for one without a value. */
  public resolveFloatValue(id: number): number | undefined {
    return resolveBeatorajaPlayFloat(id, this.play);
  }

  /** The best record before the play, for a skin's Lua (`main_state.clear_best` and the like); absent without one. */
  public resolveBestRecord(): { clear: number; missCount?: number; maxCombo?: number; playCount?: number } | undefined {
    const record = this.record;
    if (record === undefined) return undefined;
    return {
      clear: BEATORAJA_CLEAR_INDICES[record.lamp],
      ...(record.missCount !== undefined ? { missCount: record.missCount } : {}),
      ...(record.maxCombo !== undefined ? { maxCombo: record.maxCombo } : {}),
      ...(record.playCount !== undefined ? { playCount: record.playCount } : {}),
    };
  }

  /** Whether START and SELECT are held, for a skin's Lua. */
  public resolveHeldButtons(): { readonly start: boolean; readonly select: boolean } {
    return this.heldButtons ?? { start: false, select: false };
  }

  /**
   * Whether a lane whose keys include input `index` is held, for a skin's Lua. The play knows no direction of a
   * scratch, so both of its inputs read held.
   */
  public isInputHeld(index: number): boolean {
    for (const channel of this.pressedChannels) {
      const { side, lane } = this.placementOf(channel);
      if (lane !== undefined && laneInputs(this.chartPlayVariant, side, lane).includes(index)) return true;
    }
    return false;
  }

  /**
   * Replace the skin config's option ops (a `property[]` re-pick mid-chart), keeping the play's ops: ops absent from
   * `next` go, new ones are added.
   */
  public setBaseOps(next: ReadonlySet<number>): void {
    for (const op of this.baseOps) {
      if (!next.has(op)) this.activeOps.delete(op);
    }
    for (const op of next) this.activeOps.add(op);
    this.baseOps = next;
  }

  /**
   * Whether the POOR image shows at chart time `seconds`: for beatoraja's `misslayerDuration` (500 ms by default) from
   * the last miss, as `BGAProcessor.drawBGA` draws it.
   */
  public isPoorBGAActive(seconds: number): boolean {
    return isMissLayerShown(this.lastMissSeconds, seconds, DEFAULT_POOR_BGA_DISPLAY_SECONDS);
  }

  /** Whether `op` is lit (diagnostics, tests). */
  public hasOp(op: number): boolean {
    return this.activeOps.has(op);
  }

  /** When `timerId` started on the play clock, or `undefined` (diagnostics, tests). */
  public getTimerStart(timerId: number): number | undefined {
    return this.timerStartedAt.get(timerId) ?? this.bmz.timerStart(timerId);
  }

  /** Every started timer as `[id, atMs]`, by id (diagnostics). */
  public timerSnapshot(): ReadonlyArray<readonly [number, number]> {
    return Array.from(this.timerStartedAt.entries()).sort((a, b) => a[0] - b[0]);
  }

  /** The lit ops, sorted (diagnostics). */
  public activeOpSnapshot(): ReadonlyArray<number> {
    return Array.from(this.activeOps).sort((a, b) => a - b);
  }
}
