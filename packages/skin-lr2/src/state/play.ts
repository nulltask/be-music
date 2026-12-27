import { isSPToDPBattleMode } from '@be-music/player-engine/lanes';
import type { ChartPlayVariant } from '@be-music/chart-model';
import type { PlayTime } from '@be-music/player-engine/replay';
import type { GaugeType, ScoreSummary } from '@be-music/player-engine/ruleset';
import type {
  CourseView,
  JudgmentKind,
  LaneCoverState,
  LibraryChart,
  PlayOptions,
  PlaySide,
  PlayState,
} from '@be-music/player-scene-model';
import {
  LR2_BARGRAPH,
  LR2_LANE_TIMER_BANK_SIZE,
  LR2_NUM,
  LR2_OP,
  LR2_SLIDER,
  LR2_TEXT,
  LR2_TIMER,
} from '../ids/index.ts';
import { lr2UnansweredNumber } from './chart-facts.ts';
import { lr2ShowsCourseCombo, resolveLR2CourseOps } from './course.ts';
import { isLR2RedGauge, resolveLR2OptionNumber, resolveLR2OptionSlider, type LR2LaneOptions } from './options.ts';
import { resolveLR2VolumeSlider } from './host-settings.ts';
import {
  lr2EmptyStats,
  lr2FastSlowOf,
  lr2GaugeNumber,
  lr2Percent,
  lr2PlayerStats,
  lr2RankIndex,
  lr2Ratio,
  lr2TargetStats,
  notesJudged,
  resolveLR2FastSlowBargraph,
  resolveLR2FastSlowNumber,
  resolveLR2PaceBargraph,
  resolveLR2PaceNumber,
  resolveLR2PlayerBargraph,
  resolveLR2PlayerNumber,
  resolveLR2ScoreOps,
  type LR2EarlyLate,
  type LR2FastSlow,
  type LR2Pace,
  type LR2PlayerStats,
} from './score.ts';
import {
  isLR2HostNumber,
  lr2ClockNumber,
  lr2TimerUpdate,
  type LR2Clock,
  type LR2SceneState,
  type LR2TimerUpdate,
} from './scene-state.ts';
import {
  resolveLR2SongSceneBargraph,
  resolveLR2SongSceneButton,
  resolveLR2SongSceneNumber,
  resolveLR2SongSceneOps,
  resolveLR2SongSceneText,
  type LR2SongSceneInput,
} from './song-scene.ts';

/** The lanes a play is laid out on: its play variant and the lane channels in use. */
export interface LR2PlayLanes {
  readonly playVariant: ChartPlayVariant;
  /** The lane channels the chart plays (`11` … `19`, `21` … `29`). */
  readonly channels: readonly string[];
  /** The play variant of the chart a battle mode converted: LR2's key-mode ops read it, not the converted lanes. */
  readonly battleSourceVariant?: ChartPlayVariant;
}

/**
 * What stays the same for a whole LR2 play: the chart and what the player has on it, its lanes and features, the
 * options, the gauge, the course.
 */
export interface LR2PlaySetup extends LR2SongSceneInput {
  /** The chart played: the chart texts, the start BPM and the STAGEFILE / BANNER / BACKBMP ops. */
  readonly chart?: LibraryChart;
  /** The lanes played: the key-mode op (160-164). */
  readonly lanes: LR2PlayLanes;
  /** What the play has, read off the chart resolved for it: long notes, BPM changes and a BGA (ops 170-177). */
  readonly features: { readonly longNote: boolean; readonly bpmChange: boolean; readonly bga: boolean };
  /**
   * The play options the play runs with. Every option passed answers its ops, number, label and button; the gauge ops
   * read `gauge` and `gauge2P`.
   */
  readonly options: Pick<
    PlayOptions,
    'autoPlay' | 'autoScratch1P' | 'autoScratch2P' | 'scoreGraph' | 'bga' | 'bgaSize'
  > &
    Partial<PlayOptions>;
  /** The gauge the play runs on (ops 42-45). */
  readonly gauge: GaugeType;
  /** The 2P player's gauge in a two-player BATTLE (ops 43 / 45); `gauge` when absent. */
  readonly gauge2P?: GaugeType;
  /** Whether the play runs on a course's gauge: LR2 reports the course gauge as the red one (OpenLR2 L4613-L4628). */
  readonly courseGauge?: boolean;
  /** Whether the play is a replay played back: REPLAY PLAYING (op 84) in place of REPLAY OFF (op 82). */
  readonly replay?: boolean;
  /** The course the play is a stage of, or the NONSTOP course it stitches, with the stage being played. */
  readonly course?: CourseView;
  /** The skin's selected custom options: their ops (900-999). A skin that picks the BGA size keeps its pick. */
  readonly customOps?: Iterable<number>;
  /** Whether the play skin declares `#FLIPRESULT` (op 351; 350 otherwise). */
  readonly flipResult?: boolean;
}

/**
 * The running play as an LR2 skin reads it; a `PlayState` fits: the gauge (percent), the combo and max combo, the
 * course combo of a course stage, the player's hi-speed and lane covers, and the early and late hits.
 */
export interface LR2PlayView {
  readonly gauge: PlayState['gauge'];
  readonly combo: PlayState['combo'];
  readonly maxCombo: PlayState['maxCombo'];
  readonly courseCombo?: { readonly combo: number; readonly maxCombo: number };
  readonly view: {
    readonly hiSpeed: { readonly player: number };
    /** Each side's lane cover and lift now (numbers 14 / 15, 421 / 422; sliders 4 / 5, 27 / 28); the options' when absent. */
    readonly covers?: readonly LaneCoverState[];
  };
  /** The early and late hits so far (OpenLR2's numbers 212 / 214, bar graphs 48 / 49). */
  readonly earlyLate?: LR2EarlyLate;
}

/** The 2P player of a two-player BATTLE: its running play and its score (numbers 120-136, ops 210-217 and 250-260). */
export interface LR2SecondPlayerFrame {
  readonly play: Pick<LR2PlayView, 'gauge' | 'combo' | 'maxCombo'> & Partial<Pick<LR2PlayView, 'view' | 'earlyLate'>>;
  readonly score: ScoreSummary;
  /** The POOR judgments alone; see {@link LR2PlayFrame.judgedPoor}. */
  readonly judgedPoor?: number;
  /** The gauge readout (number 127), easing toward the gauge; the gauge when absent. */
  readonly displayedGauge?: number;
  /** The score readout (number 120), easing toward the score; the score when absent. */
  readonly displayedScore?: number;
}

/** One frame of an LR2 play. Time and randomness come in here: the resolvers read no clock and roll nothing. */
export interface LR2PlayFrame {
  /** The running play. */
  readonly play: LR2PlayView;
  /** The judgement counts and scores so far. */
  readonly score: ScoreSummary;
  /**
   * The POOR judgments alone, for a score whose `poor` counts the empty POORs too (the LR2 ruleset's): they judge no
   * note, so the rate and rank so far (numbers 102 / 103, ops 200-207) leave them out, while LR2's POOR (number 114)
   * counts them. `score.poor` stands for both when absent.
   */
  readonly judgedPoor?: number;
  /** Chart time now, in seconds. */
  readonly seconds: number;
  /**
   * The time played and the chart's length (numbers 161-164, slider 6 and bar graph 1), in seconds of play: LR2 counts
   * both on its own clock (OpenLR2 `GetTimeLapse(41)` and `song_runtime`), whatever speed the chart runs at.
   */
  readonly time: PlayTime;
  /** Whether the chart has loaded (op 81; op 80 before); loaded when absent. */
  readonly loaded?: boolean;
  /** How much of the chart has loaded, 0..1 (number 165, bar graph 2); all of it once `loaded` when absent. */
  readonly loadProgress?: number;
  /** The stage a stitched NONSTOP play shows (`resolveLR2NonstopStage`): its stage ops and title from the second on. */
  readonly nonstopStage?: number;
  /** The score readout (number 100), easing toward the score; the score when absent. */
  readonly displayedScore?: number;
  /** The gauge readout (number 107), easing toward the gauge; the gauge when absent. */
  readonly displayedGauge?: number;
  /** The BPM now (number 160); the chart's start BPM when absent. */
  readonly bpm?: number;
  /** What number 160 reads while the BPM is 0 or below, where LR2 draws a new random number from 1 to 998 every frame. */
  readonly rolledBPM?: number;
  /** The frame rate (number 20). */
  readonly fps?: number;
  /** The time of day (numbers 21-26). */
  readonly clock?: LR2Clock;
  /** The judge timing the notes are drawn with now (number 12), moved by the automatic adjustment; 0 when absent. */
  readonly judgeTimingMs?: number;
  /** The 2P player of a two-player BATTLE. */
  readonly secondPlayer?: LR2SecondPlayerFrame;
  /** Latest displayed judgment per side; retained after the judge plate fades. */
  readonly judgments?: Readonly<Partial<Record<PlaySide, JudgmentKind | 'EMPTY_POOR'>>>;
  /** How far off the last hit of each side was in milliseconds, early negative (OpenLR2's numbers 201 / 213, 210 / 211). */
  readonly lastHitMs?: Readonly<Partial<Record<PlaySide, number>>>;
  /** Whether each side had a BAD or a POOR within the last second: the miss layer shows (ops 247 / 248, 267 / 268). */
  readonly missShown?: Readonly<Partial<Record<PlaySide, boolean>>>;
  /** Whether each side holds START or SELECT, which move its lane cover or lift (ops 270 / 271). */
  readonly coverKeysHeld?: Readonly<Partial<Record<PlaySide, boolean>>>;
  /** The best record at this point of the play and over the chart: numbers 150, 152 and 155, bar graphs 12 / 13. */
  readonly best?: LR2Pace;
  /**
   * The target the play paces against (a replay ghost, a rank border): numbers 151, 153 and 157, bar graphs 14 / 15
   * and, outside a two-player BATTLE, the second player (numbers 108 and 120-136), which LR2 fills with it.
   */
  readonly target?: LR2PlayTarget;
}

/** A target's EX score at this point of the play and over the whole chart (OpenLR2 `targetScore`), and its name. */
export interface LR2PlayTarget extends LR2Pace {
  /** The target's name (text 1); the one of the option (`scoreTarget`) when absent. */
  readonly name?: string;
}

/** The LR2 play screen's state: a {@link LR2SceneState}, the fill of each bar graph and the cell of each button. */
export interface LR2PlayState extends LR2SceneState {
  /** How full a `#SRC_BARGRAPH` of this `type` is, 0..1. */
  bargraph(type: number): number;
  /** The cell a `#SRC_BUTTON` of this `type` draws; `undefined` for a button that shows no option the setup has. */
  button(type: number): number | undefined;
}

/**
 * The key-mode op (160-164) of the lanes a play is laid out on: 9 KEYS for a PMS variant; else 10 or 14 KEYS when 2P
 * lanes are in use and 5 or 7 KEYS otherwise, by whether keys 6 / 7 are. So a 5-key chart lights 5 KEYS and gets the
 * LR2 default skin's DISABLE LANE overlay on keys 6 and 7.
 */
export function resolveLR2PlayKeyModeOp(lanes: LR2PlayLanes): number {
  if (lanes.playVariant === '9') return LR2_OP.KEYS_9;
  const usesPlayer2 = lanes.channels.some((channel) => channel.startsWith('2'));
  const uses6or7 = lanes.channels.some(
    (channel) => channel === '18' || channel === '19' || channel === '28' || channel === '29',
  );
  if (usesPlayer2) return uses6or7 ? LR2_OP.KEYS_14 : LR2_OP.KEYS_10;
  return uses6or7 ? LR2_OP.KEYS_7 : LR2_OP.KEYS_5;
}

const SOURCE_KEY_MODE_OPS: Partial<Record<ChartPlayVariant, number>> = {
  '5': LR2_OP.KEYS_5,
  '7': LR2_OP.KEYS_7,
  '9': LR2_OP.KEYS_9,
  '10': LR2_OP.KEYS_10,
  '14': LR2_OP.KEYS_14,
};

/**
 * The key-mode ops of a play (OpenLR2 `GetOptionFlag_dst` L5024-L5040): LR2 reads the selected chart's key mode, so a
 * battle mode keeps the source's op — BATTLE on a 7KEY chart lights 7 KEYS — and D-BATTLE / SP TO DP on a 5/7KEY chart
 * light 10 / 14 KEYS beside it. Without a battle mode, the lanes' {@link resolveLR2PlayKeyModeOp}.
 */
export function resolveLR2PlayKeyModeOps(
  lanes: LR2PlayLanes,
  battleMode: PlayOptions['battleMode'] | undefined,
): number[] {
  const source = lanes.battleSourceVariant;
  const sourceOp = source === undefined ? undefined : SOURCE_KEY_MODE_OPS[source];
  if (sourceOp === undefined) return [resolveLR2PlayKeyModeOp(lanes)];
  const doubled = battleMode === 'D-BATTLE' || isSPToDPBattleMode(battleMode);
  if (doubled && source === '7') return [sourceOp, LR2_OP.KEYS_14];
  if (doubled && source === '5') return [sourceOp, LR2_OP.KEYS_10];
  return [sourceOp];
}

/** The ops of a play that hold from its start to its end. */
function setupOps(setup: LR2PlaySetup): readonly number[] {
  const ops = resolveLR2SongSceneOps(
    setup.chart,
    {
      ...setup,
      options: { ...setup.options, gauge1P: setup.gauge, gauge2P: setup.gauge2P ?? setup.gauge },
    },
    {
      autoPlay: setup.options.autoPlay,
      replay: setup.replay === true,
      // A course stage runs on the course gauge, which LR2 reports as the red one.
      course: setup.courseGauge === true,
      keyModeOps: resolveLR2PlayKeyModeOps(setup.lanes, setup.options.battleMode),
    },
  );
  // A play knows its chart without a list entry too, and its own features: those of the branch and modifiers played.
  ops.add(LR2_OP.PLAYABLE_BAR);
  const { longNote, bpmChange, bga } = setup.features;
  for (const [op, on] of [
    [LR2_OP.HAS_LN, longNote],
    [LR2_OP.HAS_BPM_CHANGE, bpmChange],
    [LR2_OP.HAS_BGA, bga],
  ] as const) {
    ops.delete(on ? op - 1 : op);
    ops.add(on ? op : op - 1);
  }
  ops.add(setup.flipResult === true ? LR2_OP.RESULT_FLIP_ON : LR2_OP.RESULT_FLIP_OFF);
  // The course's stage moves with a NONSTOP play: the frame's.
  if (setup.course !== undefined) for (const op of resolveLR2CourseOps(setup.course)) ops.delete(op);
  return [...ops];
}

/**
 * LR2's gauge-type ops for a gauge, as `[1P, 2P]`: GROOVE and EASY light the normal gauge ops (42 / 44), every other
 * gauge the red ones (43 / 45). Skins gate their gauge frame on them.
 */
export function resolveLR2GaugeTypeOps(gauge: GaugeType): readonly [number, number] {
  return isLR2RedGauge(gauge) ? LR2_RED_GAUGE_OPS : LR2_NORMAL_GAUGE_OPS;
}

const LR2_RED_GAUGE_OPS: readonly [number, number] = Object.freeze([LR2_OP.GAUGE_1P_RED, LR2_OP.GAUGE_2P_RED] as const);
const LR2_NORMAL_GAUGE_OPS: readonly [number, number] = Object.freeze([
  LR2_OP.GAUGE_1P_NORMAL,
  LR2_OP.GAUGE_2P_NORMAL,
] as const);

/**
 * LR2's gauge-range op for a gauge in percent: 230 for 0-9 %, 231 for 10-19 %, …, 240 for 100 % on 1P, and 250-260 on
 * 2P.
 */
export function resolveLR2GaugeRangeOp(gaugePercent: number, side: PlaySide = '1P'): number {
  const base = side === '2P' ? LR2_OP.GAUGE_2P_0_9 : LR2_OP.GAUGE_1P_0_9;
  return base + Math.min(10, Math.max(0, Math.floor(gaugePercent / 10)));
}

/**
 * LR2's rank op (200 AAA … 207 F on 1P, 210-217 on 2P): the DJ Rank of the EX score over the notes judged so far, not
 * over every note (OpenLR2 `GetOptionFlag_dst` ranks `exscore × 9 / (note_current × 2)`); none before the first note
 * is judged.
 */
export function resolveLR2RankOp(
  score: Pick<ScoreSummary, 'perfect' | 'great' | 'good' | 'bad' | 'poor' | 'exScore'>,
  side: PlaySide = '1P',
): number | undefined {
  return rankOp(score.exScore, notesJudged(score), side);
}

function rankOp(exScore: number, judged: number, side: PlaySide): number | undefined {
  const rank = lr2RankIndex(exScore, judged);
  return rank === undefined ? undefined : (side === '2P' ? LR2_OP.RANK_2P_AAA : LR2_OP.RANK_1P_AAA) + rank;
}

/** The course a frame shows: a stitched NONSTOP play's course at the stage it shows from the second stage on. */
function frameCourse(setup: LR2PlaySetup, frame: LR2PlayFrame): CourseView | undefined {
  const course = setup.course;
  if (course === undefined || frame.nonstopStage === undefined || frame.nonstopStage <= 0) return course;
  return { ...course, stageIndex: frame.nonstopStage };
}

/** The frame as LR2 keeps it: both players, whoever the second is. */
interface LR2PlayPlayers {
  readonly player: LR2PlayerStats;
  /** The 2P player of a two-player BATTLE; else the target LR2 fills it with, or nothing. */
  readonly second: LR2PlayerStats;
  /** The 2P player of a two-player BATTLE. */
  readonly rival?: LR2PlayerStats;
}

function framePlayers(setup: LR2PlaySetup, frame: LR2PlayFrame): LR2PlayPlayers {
  const { play, score } = frame;
  // In an expert or grade course the combo numbers count the whole course.
  const kind = setup.course?.kind;
  const courseCombo = kind !== undefined && lr2ShowsCourseCombo(kind) ? play.courseCombo : undefined;
  const player = lr2PlayerStats(score, {
    ...(frame.judgedPoor !== undefined ? { judgedPoor: frame.judgedPoor } : {}),
    displayedScore: Math.round(frame.displayedScore ?? score.score),
    combo: courseCombo?.combo ?? play.combo,
    maxCombo: courseCombo?.maxCombo ?? play.maxCombo,
    gauge: frame.displayedGauge ?? play.gauge,
  });
  const other = frame.secondPlayer;
  if (other !== undefined) {
    const rival = lr2PlayerStats(other.score, {
      ...(other.judgedPoor !== undefined ? { judgedPoor: other.judgedPoor } : {}),
      displayedScore: Math.round(other.displayedScore ?? other.score.score),
      combo: other.play.combo,
      maxCombo: other.play.maxCombo,
      gauge: other.displayedGauge ?? other.play.gauge,
    });
    return { player, second: rival, rival };
  }
  const target = frame.target;
  return {
    player,
    second:
      target !== undefined ? lr2TargetStats(target.exScore, player.rateNotes, score.total) : lr2EmptyStats(score.total),
  };
}

/** The options of a side's lane as they are now: the play's hi-speed, judge timing, lane cover and lift. */
function laneOptions(setup: LR2PlaySetup, frame: LR2PlayFrame, side: PlaySide): LR2LaneOptions {
  const view = (side === '2P' ? frame.secondPlayer?.play.view : undefined) ?? frame.play.view;
  const covers = view.covers ?? [];
  const cover = covers.find((candidate) => candidate.side === side) ?? covers[0];
  const liftOn = cover?.liftOn !== false;
  return {
    ...setup.options,
    hiSpeed: view.hiSpeed.player,
    judgeTimingMs: frame.judgeTimingMs ?? 0,
    ...(cover !== undefined
      ? {
          shutter: cover.sudden,
          laneCover: cover.suddenOn,
          lift1P: cover.lift,
          lift2P: cover.lift,
          liftOn1P: liftOn,
          liftOn2P: liftOn,
        }
      : {}),
  };
}

/** The ids of the 2P side among the option numbers and sliders; LIFT has its own there in a two-player BATTLE only. */
function laneSide(second: boolean, lift: boolean, setup: LR2PlaySetup): PlaySide {
  return second && (!lift || setup.options.battleMode === 'TWO-PLAYER') ? '2P' : '1P';
}

function elapsedRatio(frame: LR2PlayFrame): number {
  return lr2Ratio(frame.time.playedSeconds, frame.time.lengthSeconds);
}

function loadProgress(frame: LR2PlayFrame): number {
  return frame.loadProgress ?? (frame.loaded === false ? 0 : 1);
}

/** OpenLR2's FAST (1) or SLOW (2) mark of a side's last judgment (numbers 210 / 211), 0 for none and a PERFECT. */
function lastFastSlow(frame: LR2PlayFrame, side: PlaySide): number {
  const hit = frame.lastHitMs?.[side];
  switch (frame.judgments?.[side]) {
    case undefined:
    case 'PERFECT':
      return 0;
    // A note missed is late, and a press with no note near it early.
    case 'POOR':
      return 2;
    case 'EMPTY_POOR':
      return hit === undefined ? 0 : 1;
    default:
      return hit === undefined ? 0 : hit < 0 ? 1 : 2;
  }
}

/** OpenLR2's numbers of the play screen (201, 210-218), which the other screens read as the internet ranking's. */
function extensionNumber(num: number, frame: LR2PlayFrame, player: LR2PlayerStats): number | undefined {
  switch (num) {
    case LR2_NUM.IR_PLAY_COUNT:
      return Math.trunc(frame.lastHitMs?.['1P'] ?? 0);
    case LR2_NUM.IR_EASY_RATE:
      return Math.trunc(frame.lastHitMs?.['2P'] ?? 0);
    case LR2_NUM.IR_FAILED_COUNT:
      return lastFastSlow(frame, '1P');
    case LR2_NUM.IR_FAILED_RATE:
      return lastFastSlow(frame, '2P');
    case LR2_NUM.IR_HARD_RATE:
      return player.total;
    default:
      return resolveLR2FastSlowNumber(num, fastSlowOf(frame.play), player.comboBreaks, player.rateNotes);
  }
}

function fastSlowOf(play: { readonly earlyLate?: LR2EarlyLate } | undefined): LR2FastSlow | undefined {
  return play?.earlyLate === undefined ? undefined : lr2FastSlowOf(play.earlyLate);
}

/** The BPM as LR2 draws it: whole, and the number rolled for the frame while it is not above 0. */
function bpmNumber(setup: LR2PlaySetup, frame: LR2PlayFrame): number | undefined {
  const bpm = frame.bpm ?? setup.chart?.bpm;
  if (bpm === undefined) return undefined;
  // A BPM a stored fraction rounded down a hair below a whole number still reads as that number.
  return bpm > 0 ? Math.trunc(bpm + 1e-6) : (frame.rolledBPM ?? 0);
}

function playNumber(
  num: number,
  setup: LR2PlaySetup,
  frame: LR2PlayFrame,
  players: LR2PlayPlayers,
  keyModeOp: number,
): number | undefined {
  const { player, second } = players;
  const elapsed = frame.time.playedSeconds;
  const remaining = Math.max(0, frame.time.lengthSeconds - elapsed);
  switch (num) {
    case LR2_NUM.FPS:
      return frame.fps !== undefined ? Math.round(frame.fps) : undefined;
    case LR2_NUM.BPM:
      return bpmNumber(setup, frame);
    case LR2_NUM.PLAY_MINUTE:
      return Math.floor(elapsed / 60);
    case LR2_NUM.PLAY_SECOND:
      return Math.floor(elapsed % 60);
    case LR2_NUM.REMAINING_MINUTE:
      return Math.floor(remaining / 60);
    case LR2_NUM.REMAINING_SECOND:
      return Math.floor(remaining % 60);
    case LR2_NUM.LOADING_PROGRESS:
      return lr2Percent(loadProgress(frame), 1);
  }
  if (isLR2HostNumber(num)) return lr2ClockNumber(num, frame.clock);
  const lift = num === LR2_NUM.LIFT_1P || num === LR2_NUM.LIFT_2P;
  const of2P = num === LR2_NUM.HISPEED_2P || num === LR2_NUM.LANE_COVER_2P || num === LR2_NUM.LIFT_2P;
  return (
    resolveLR2PlayerNumber(num, player, second, keyModeOp) ??
    resolveLR2PaceNumber(num, player, paces(frame)) ??
    extensionNumber(num, frame, player) ??
    resolveLR2OptionNumber(num, laneOptions(setup, frame, laneSide(of2P, lift, setup))) ??
    resolveLR2SongSceneNumber(num, setup.chart, setup) ??
    lr2UnansweredNumber(num)
  );
}

function paces(frame: LR2PlayFrame): { readonly best?: LR2Pace; readonly target?: LR2Pace } {
  return {
    ...(frame.best !== undefined ? { best: frame.best } : {}),
    ...(frame.target !== undefined ? { target: frame.target } : {}),
  };
}

function playText(st: number, setup: LR2PlaySetup, frame: LR2PlayFrame, keyModeOp: number): string | undefined {
  const chart = setup.chart;
  if (chart === undefined) return undefined;
  // A stitched NONSTOP play titles the stage LR2 last announced (after a BLANK connection); before that, the course.
  if (st === LR2_TEXT.TITLE && frame.nonstopStage !== undefined && frame.nonstopStage > 0) {
    const title = setup.course?.stages[frame.nonstopStage]?.title;
    if (title !== undefined) return title;
  }
  return resolveLR2SongSceneText(st, chart, setup, frame.target, keyModeOp);
}

function playSlider(type: number, setup: LR2PlaySetup, frame: LR2PlayFrame): number {
  if (type === LR2_SLIDER.PLAY_PROGRESS) return elapsedRatio(frame);
  const lift = type === LR2_SLIDER.LIFT_1P || type === LR2_SLIDER.LIFT_2P;
  const of2P = type === LR2_SLIDER.HISPEED_2P || type === LR2_SLIDER.LANE_COVER_2P || type === LR2_SLIDER.LIFT_2P;
  return (
    resolveLR2VolumeSlider(type, setup.volumes) ??
    resolveLR2OptionSlider(type, laneOptions(setup, frame, laneSide(of2P, lift, setup))) ??
    0
  );
}

/**
 * How full a play bar graph is (OpenLR2 `SetObjectValue_Bargraph`): 1 the chart's progress, 2 the loading, 3 and 5-9
 * the levels, 10-15 the score graph's, 20-27 and 30-37 each player's counts, 40-47 the best record's, 48 / 49 and 58 /
 * 59 OpenLR2's SLOW and FAST shares. 0 for any other.
 */
function playBargraph(type: number, setup: LR2PlaySetup, frame: LR2PlayFrame, players: LR2PlayPlayers): number {
  if (type === LR2_BARGRAPH.PLAY_PROGRESS) return elapsedRatio(frame);
  if (type === LR2_BARGRAPH.LOADING_PROGRESS) return lr2Ratio(loadProgress(frame), 1);
  const { player, second, rival } = players;
  return (
    resolveLR2PaceBargraph(type, player, paces(frame), rival) ??
    resolveLR2PlayerBargraph(type, player, second) ??
    resolveLR2FastSlowBargraph(type, fastSlowOf(frame.play), fastSlowOf(frame.secondPlayer?.play)) ??
    resolveLR2SongSceneBargraph(type, setup.chart, setup) ??
    0
  );
}

const JUDGMENT_OPS: Record<JudgmentKind | 'EMPTY_POOR', number> = {
  PERFECT: LR2_OP.JUDGE_1P_PERFECT,
  GREAT: LR2_OP.JUDGE_1P_GREAT,
  GOOD: LR2_OP.JUDGE_1P_GOOD,
  BAD: LR2_OP.JUDGE_1P_BAD,
  POOR: LR2_OP.JUDGE_1P_POOR,
  EMPTY_POOR: LR2_OP.JUDGE_1P_MISS,
};

const SETUP_OPS = new WeakMap<LR2PlaySetup, readonly number[]>();

/** The ops of the miss layer, the lane cover and the last judgment on a side (241-248, 261-268, 270 / 271, 274 / 275). */
function sideOps(setup: LR2PlaySetup, frame: LR2PlayFrame, side: PlaySide): number[] {
  const second = side === '2P';
  const base = second ? LR2_OP.JUDGE_2P_PERFECT - LR2_OP.JUDGE_1P_PERFECT : 0;
  const ops = [
    base + JUDGMENT_OPS[frame.judgments?.[side] ?? 'EMPTY_POOR'],
    base + (frame.missShown?.[side] === true ? LR2_OP.POOR_BGA_ON_1P : LR2_OP.POOR_BGA_OFF_1P),
  ];
  const covers = frame.play.view.covers ?? [];
  const cover = covers.find((candidate) => candidate.side === side) ?? covers[0];
  // As OpenLR2 has them: the 1P side's needs a cover or a lift to move, and outside a two-player BATTLE the 2P side's
  // buttons move it too.
  const held = frame.coverKeysHeld;
  const changing = second
    ? held?.['2P'] === true
    : (held?.['1P'] === true || (held?.['2P'] === true && frame.secondPlayer === undefined)) &&
      cover !== undefined &&
      ((setup.options.laneCover === true && (cover.suddenOn || cover.hiddenOn)) || (cover.liftOn ?? cover.lift > 0));
  if (changing) ops.push(second ? LR2_OP.LANE_COVER_CHANGING_2P : LR2_OP.LANE_COVER_CHANGING_1P);
  // OpenLR2 lights it unless the player put the lane cover away for the play.
  const putAway = setup.options.laneCover === true && cover !== undefined && !cover.suddenOn && !cover.hiddenOn;
  if (!putAway) ops.push(second ? LR2_OP.LANE_COVER_SHOWN_2P : LR2_OP.LANE_COVER_SHOWN_1P);
  return ops;
}

/**
 * The LR2 play screen's state for a frame. The ops are the play's fixed ones from its setup (the chart and the player's
 * facts on it, the options, the gauge type, the key mode) and the frame's: loading (80 / 81), the rank so far (200-207,
 * 210-217 for a 2P player), the ranks over every note (220-227, 300-318, 340-347) and who is ahead (352-354), the gauge
 * range (230-240, 250-260), each side's last judgment, miss layer and lane cover (241-275) and the course with the
 * stage a NONSTOP play shows. The numbers, texts, sliders, bar graphs and buttons are everything LR2 answers on the
 * play screen. The setup's ops are kept per setup object, so a scene builds its setup once and passes it every frame.
 */
export function resolveLR2PlayState(setup: LR2PlaySetup, frame: LR2PlayFrame): LR2PlayState {
  let fixed = SETUP_OPS.get(setup);
  if (fixed === undefined) {
    fixed = setupOps(setup);
    SETUP_OPS.set(setup, fixed);
  }
  const players = framePlayers(setup, frame);
  const { player, second, rival } = players;
  const ops = new Set(fixed);
  ops.add(frame.loaded === false ? LR2_OP.LOADING : LR2_OP.LOADED);
  const rank = rankOp(player.exScore, player.rateNotes, '1P');
  if (rank !== undefined) ops.add(rank);
  ops.add(resolveLR2GaugeRangeOp(frame.play.gauge));
  if (frame.secondPlayer !== undefined && rival !== undefined) {
    const rank2P = rankOp(rival.exScore, rival.rateNotes, '2P');
    if (rank2P !== undefined) ops.add(rank2P);
    ops.add(resolveLR2GaugeRangeOp(frame.secondPlayer.play.gauge, '2P'));
  }
  for (const op of resolveLR2ScoreOps(player, second)) ops.add(op);
  for (const op of sideOps(setup, frame, '1P')) ops.add(op);
  for (const op of sideOps(setup, frame, '2P')) ops.add(op);
  const course = frameCourse(setup, frame);
  if (course !== undefined) for (const op of resolveLR2CourseOps(course)) ops.add(op);
  const keyModeOp = resolveLR2PlayKeyModeOps(setup.lanes, setup.options.battleMode)[0]!;
  return {
    ops,
    number: (num) => playNumber(num, setup, frame, players, keyModeOp),
    text: (st) => playText(st, setup, frame, keyModeOp),
    slider: (type) => playSlider(type, setup, frame),
    bargraph: (type) => playBargraph(type, setup, frame, players),
    button: (type) => resolveLR2SongSceneButton(type, setup),
  };
}

/**
 * Whether a lane draws the skin's AUTO note graphics (`#SRC_AUTO_*`): a lane the player's options play by themselves,
 * the 1P scratch (lane 0) while 1P auto scratch is on (op 55) and the 2P scratch (lane 10) while 2P's is (op 57). Full
 * AUTOPLAY (op 33) keeps the regular notes, as in LR2. Op 53 is EXTRA MODE, which plays no lane by itself.
 */
export function isLR2AutoLane(laneIndex: number, ops: ReadonlySet<number>): boolean {
  if (laneIndex === 0) return ops.has(LR2_OP.AUTO_SCRATCH_1P_ON);
  return laneIndex === 10 && ops.has(LR2_OP.AUTO_SCRATCH_2P_ON);
}

/** A timer bank of the lanes: bombs (50 / 60), long-note holds (70 / 80), key on (100 / 110) and key off (120 / 130). */
export type LR2LaneTimerBank = 'bomb' | 'ln-hold' | 'key-on' | 'key-off';

/** A lane of a play: its chart channel, its index on its side (0 the scratch, keys from 1) and the play variant. */
export interface LR2Lane {
  readonly channel: string;
  readonly laneIndex: number;
  readonly playVariant: ChartPlayVariant;
}

const LANE_BANKS: Readonly<Record<LR2LaneTimerBank, readonly [number, number]>> = {
  bomb: [LR2_TIMER.BOMB_1P, LR2_TIMER.BOMB_2P],
  'ln-hold': [LR2_TIMER.LN_HOLD_1P, LR2_TIMER.LN_HOLD_2P],
  'key-on': [LR2_TIMER.KEY_ON_1P, LR2_TIMER.KEY_ON_2P],
  'key-off': [LR2_TIMER.KEY_OFF_1P, LR2_TIMER.KEY_OFF_2P],
};

/**
 * The LR2 timer of a lane in a timer bank: the side's bank base plus the lane's index (0 the scratch). 9 KEYS (PMS)
 * runs every lane through the 1P bank, whichever side the chart puts it on. A lane past the bank (the 24-key modes'
 * lanes) has no timer: `base + lane` would run into the next bank. The key-on bank addresses keys 1-7 (1-9 for PMS),
 * the others keys 1-9.
 */
export function resolveLR2LaneTimer(bank: LR2LaneTimerBank, lane: LR2Lane): number | undefined {
  const pms = lane.playVariant === '9';
  const maxIndex = bank === 'key-on' && !pms ? 7 : LR2_LANE_TIMER_BANK_SIZE - 1;
  if (lane.laneIndex < 0 || lane.laneIndex > maxIndex) return undefined;
  const [base1P, base2P] = LANE_BANKS[bank];
  return (!pms && lane.channel.startsWith('2') ? base2P : base1P) + lane.laneIndex;
}

/** A moment of the play screen that starts or stops LR2 timers; `at` is on the clock the scene stamps timers with. */
export type LR2PlayTimerEvent =
  /** The scene starts: timer 0. (`#STARTINPUT` and the other skin timings are the scene's to schedule.) */
  | { readonly kind: 'scene-start'; readonly at: number }
  /** The chart has loaded: READY (timer 40). */
  | { readonly kind: 'load-end'; readonly at: number }
  /** The chart starts playing (timers 41 and 142). */
  | { readonly kind: 'play-start'; readonly at: number }
  /** The scene fades out (timer 2). */
  | { readonly kind: 'exit-fade-out'; readonly at: number }
  /** The play failed and the scene closes (timer 3). */
  | { readonly kind: 'exit-close'; readonly at: number }
  /** A judgement on a side (timer 46 / 47): it restarts on each one. */
  | { readonly kind: 'judge'; readonly side: PlaySide; readonly at: number }
  /** A full combo: timer 48 or 49 for the `side` of a two-player BATTLE, both for a play of one player. */
  | { readonly kind: 'full-combo'; readonly side?: PlaySide; readonly at: number }
  /** Every note of the chart is judged: timer 143, or 144 for the 2P player of a two-player BATTLE. */
  | { readonly kind: 'last-note'; readonly side?: PlaySide; readonly at: number }
  /**
   * The gauge moved from `previous` to `next` percent, on 1P unless `side` says 2P: up (timer 42 / 43), reaching 100 %
   * (timer 44 / 45, which stops below). LR2 compares the even percentages it draws.
   */
  | {
      readonly kind: 'gauge';
      readonly side?: PlaySide;
      readonly previous: number;
      readonly next: number;
      readonly at: number;
    }
  /** A lane's bomb, long-note hold, key on or key off (`resolveLR2LaneTimer`). */
  | { readonly kind: 'lane'; readonly bank: LR2LaneTimerBank; readonly lane: LR2Lane; readonly at: number }
  /**
   * The play sought to another chart second, its gauge `gauge` percent there: what the judgments started is void (see
   * {@link LR2_SEEK_STOPPED_TIMERS}), and the gauge-max timer (44) runs again from `at` when the gauge is full, and 45
   * when the 2P player's (`gauge2P`) is.
   */
  | { readonly kind: 'seek'; readonly gauge: number; readonly gauge2P?: number; readonly at: number };

/**
 * The timers a seek stops: the ones the judgments and the lanes start — the gauge rise (42 / 43) and full gauge (44 /
 * 45), the judgements (46 / 47), the full combo (48 / 49), the last note (143 / 144) and every lane bank (bombs 50-69,
 * long-note holds 70-89, key on 100-119 and key off 120-139). The scene's timers (0-3, READY 40, play 41 and 142) and
 * the rhythm (140) run on; a long note held across the second sought starts its hold timer again as the play announces
 * it.
 */
const LR2_SEEK_STOPPED_TIMERS: readonly number[] = [
  LR2_TIMER.GAUGE_UP_1P,
  LR2_TIMER.GAUGE_UP_2P,
  LR2_TIMER.GAUGE_MAX_1P,
  LR2_TIMER.GAUGE_MAX_2P,
  LR2_TIMER.JUDGE_1P,
  LR2_TIMER.JUDGE_2P,
  LR2_TIMER.FULL_COMBO_1P,
  LR2_TIMER.FULL_COMBO_2P,
  LR2_TIMER.LAST_NOTE_1P,
  LR2_TIMER.LAST_NOTE_2P,
  ...[LR2_TIMER.BOMB_1P, LR2_TIMER.BOMB_2P, LR2_TIMER.LN_HOLD_1P, LR2_TIMER.LN_HOLD_2P].flatMap((base) =>
    Array.from({ length: LR2_LANE_TIMER_BANK_SIZE }, (_, lane) => base + lane),
  ),
  ...[LR2_TIMER.KEY_ON_1P, LR2_TIMER.KEY_ON_2P, LR2_TIMER.KEY_OFF_1P, LR2_TIMER.KEY_OFF_2P].flatMap((base) =>
    Array.from({ length: LR2_LANE_TIMER_BANK_SIZE }, (_, lane) => base + lane),
  ),
];

/** The LR2 timers a moment of the play screen starts and stops. */
export function resolveLR2PlayTimers(event: LR2PlayTimerEvent): LR2TimerUpdate {
  switch (event.kind) {
    case 'scene-start':
      return lr2TimerUpdate([LR2_TIMER.SCENE_START], event.at);
    case 'load-end':
      return lr2TimerUpdate([LR2_TIMER.READY], event.at);
    case 'play-start':
      return lr2TimerUpdate([LR2_TIMER.PLAY, LR2_TIMER.PLAY_ALT], event.at);
    case 'exit-fade-out':
      return lr2TimerUpdate([LR2_TIMER.FADE_OUT], event.at);
    case 'exit-close':
      return lr2TimerUpdate([LR2_TIMER.FAILED], event.at);
    case 'judge':
      return lr2TimerUpdate([event.side === '2P' ? LR2_TIMER.JUDGE_2P : LR2_TIMER.JUDGE_1P], event.at);
    case 'full-combo':
      return lr2TimerUpdate(
        event.side === undefined
          ? [LR2_TIMER.FULL_COMBO_1P, LR2_TIMER.FULL_COMBO_2P]
          : [event.side === '2P' ? LR2_TIMER.FULL_COMBO_2P : LR2_TIMER.FULL_COMBO_1P],
        event.at,
      );
    case 'last-note':
      return lr2TimerUpdate([event.side === '2P' ? LR2_TIMER.LAST_NOTE_2P : LR2_TIMER.LAST_NOTE_1P], event.at);
    case 'gauge': {
      const [up, max] =
        event.side === '2P'
          ? [LR2_TIMER.GAUGE_UP_2P, LR2_TIMER.GAUGE_MAX_2P]
          : [LR2_TIMER.GAUGE_UP_1P, LR2_TIMER.GAUGE_MAX_1P];
      const previous = lr2GaugeNumber(event.previous);
      const next = lr2GaugeNumber(event.next);
      // Reaching 100 % ends the rise's animation for the full gauge's.
      if (next > previous) {
        return next >= 100 ? lr2TimerUpdate([max], event.at, [up]) : lr2TimerUpdate([up], event.at, [max]);
      }
      return lr2TimerUpdate([], event.at, next < 100 ? [max] : []);
    }
    case 'lane': {
      const timer = resolveLR2LaneTimer(event.bank, event.lane);
      return lr2TimerUpdate(timer !== undefined ? [timer] : [], event.at);
    }
    case 'seek':
      return lr2TimerUpdate(
        [
          ...(event.gauge >= 100 ? [LR2_TIMER.GAUGE_MAX_1P] : []),
          ...((event.gauge2P ?? 0) >= 100 ? [LR2_TIMER.GAUGE_MAX_2P] : []),
        ],
        event.at,
        LR2_SEEK_STOPPED_TIMERS,
      );
  }
}
