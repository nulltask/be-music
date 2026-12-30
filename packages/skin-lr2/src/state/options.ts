import { isSPToDPBattleMode } from '@be-music/player-engine/lanes';
import {
  LR2_GAUGE_TYPES,
  gaugePickType,
  optionValueName,
  type GaugePick,
  type GaugeType,
} from '@be-music/player-engine/ruleset';
import {
  BGA_CYCLE,
  BGA_SIZE_CYCLE,
  DIFFICULTY_FILTER_CYCLE,
  HIDDEN_SUDDEN_CYCLE,
  HS_FIX_CYCLE,
  KEYS_FILTER_CYCLE,
  RANDOM_CYCLE,
  SORT_CYCLE,
  type BGAMode,
  type DifficultyFilter,
  type PlayOptions,
} from '@be-music/player-scene-model';
import { LR2_BUTTON, LR2_NUM, LR2_OP, LR2_SLIDER, LR2_TEXT } from '../ids/index.ts';

/**
 * LR2's BATTLE button cycle (`config.play.battle` 0-3): OFF, BATTLE (two players), D-BATTLE and SP TO DP. G-BATTLE
 * (4), a ghost battle against a rival's score, is not offered.
 */
export const LR2_BATTLE_CYCLE: readonly PlayOptions['battleMode'][] = ['OFF', 'TWO-PLAYER', 'D-BATTLE', 'SP-TO-DP'];

/**
 * LR2's automatic judge-timing button cycle (`config.play.autojudge` 0-2): OFF, ON and SILENT. beatoraja's calibration
 * is not on it, and reads as OFF.
 */
export const LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE: readonly PlayOptions['judgeTimingAutoAdjust'][] = [
  'OFF',
  'LR2-ON',
  'LR2-SILENT',
];

/** The range LR2's JUDGE TIMING button (74) steps the judge timing within, in milliseconds either way. */
export const LR2_JUDGE_TIMING_LIMIT_MS = 99;

/**
 * The judge timing after a click on LR2's JUDGE TIMING button (74): 1 ms up or down (`step`'s sign), stopping at ±99
 * (OpenLR2 `LR2f.cpp` 10617). A timing the automatic adjustment carried past the range only moves back toward it.
 */
export function stepLR2JudgeTiming(currentMs: number, step: number): number {
  if (step > 0) return currentMs < LR2_JUDGE_TIMING_LIMIT_MS ? currentMs + 1 : currentMs;
  if (step < 0) return currentMs > -LR2_JUDGE_TIMING_LIMIT_MS ? currentMs - 1 : currentMs;
  return currentMs;
}

/**
 * The score rate after a click on LR2's target rate button (76): 1 % up or down (`step`'s sign) within 50-100 %, going
 * round at either end (`ButtonByInput`).
 */
export function stepLR2TargetRate(current: number, step: number): number {
  const next = Math.trunc(current) + (step < 0 ? -1 : 1);
  return next > 100 ? 50 : next < 50 ? 100 : next;
}

/** The automatic judge-timing label of the option panel (text 80): OFF, ON or SILENT. */
function judgeAutoAdjustLabel(mode: PlayOptions['judgeTimingAutoAdjust']): string {
  return mode === 'LR2-ON' ? 'ON' : mode === 'LR2-SILENT' ? 'SILENT' : 'OFF';
}

/**
 * The BATTLE label of the option panel (text 69) as LR2's `optionstr.csv` names it for the selected chart's key mode:
 * BATTLE on a double-play chart is COUPLE, SP TO DP is DP-TO-SP or 9-TO-7, and an option the chart cannot take is
 * DISABLE (`SetObjectStrings_SongSelect`).
 */
function battleLabel(battle: PlayOptions['battleMode'], keyModeOp: number | undefined): string {
  const double = keyModeOp === LR2_OP.KEYS_10 || keyModeOp === LR2_OP.KEYS_14;
  const nine = keyModeOp === LR2_OP.KEYS_9;
  switch (battle) {
    case 'AUTO':
      return 'CHART';
    case 'COUPLE':
      return nine ? 'DISABLE' : 'COUPLE';
    case 'TWO-PLAYER':
      return double ? 'COUPLE' : nine ? 'DISABLE' : 'BATTLE';
    case 'D-BATTLE':
      return double || nine ? 'DISABLE' : 'D-BATTLE';
    case 'BATTLE':
    case 'beatoraja:BATTLE':
    case 'dx:BATTLE':
      // beatoraja's and That-Which-Must-Not-Be-Named's one-player BATTLE, picked from the Options dialog: the nearest LR2
      // label is its own BATTLE (ADR 0019).
      return double || nine ? 'DISABLE' : 'BATTLE';
    case 'SP-TO-DP':
    case 'SP-TO-DP-CORRECTED':
      return double ? 'DP-TO-SP' : nine ? '9-TO-7' : 'SP-TO-DP';
    // beatoraja's BATTLE with AUTO SCRATCH has no LR2 label.
    case 'BATTLE-AS':
    case 'OFF':
      return 'OFF';
  }
}

/**
 * Adds LR2's battle ops (10-13) for the key filter and BATTLE option: op 10 a double-play filter (DOUBLE, 14KEYS, 10KEYS)
 * or D-BATTLE / SP TO DP, op 11 and 13 BATTLE, op 12 either. LR2 reads them off the select screen's settings on every
 * screen.
 */
function addBattleOps(ops: Set<number>, options: Partial<Pick<PlayOptions, 'keysFilter' | 'battleMode'>>): void {
  const doubleFilter = options.keysFilter === 'KEYS_10' || options.keysFilter === 'KEYS_14';
  const battle = options.battleMode === 'TWO-PLAYER' || options.battleMode === 'COUPLE';
  const doubleBattle = options.battleMode === 'D-BATTLE' || isSPToDPBattleMode(options.battleMode);
  if (doubleFilter || doubleBattle) ops.add(LR2_OP.DOUBLE);
  if (battle) ops.add(LR2_OP.BATTLE).add(LR2_OP.GHOST_BATTLE_OR_BATTLE);
  if (doubleFilter || battle || doubleBattle) ops.add(LR2_OP.DOUBLE_OR_BATTLE);
}

/**
 * Whether a gauge is one of LR2's red gauges: every one but GROOVE and EASY (OpenLR2 `GetOptionFlag_dst` 42-45), so
 * HARD, DEATH, P-ATTACK and G-ATTACK, with the corrected DEATH and beatoraja's EX-HARD and EX-DEATH. A source-qualified
 * pick (`beatoraja:HARD`) reads as its gauge type.
 */
export function isLR2RedGauge(pick: GaugePick | GaugeType): boolean {
  // A bare pick is its own gauge type; only a source-qualified one needs splitting.
  return isRedGaugeType(pick) || (pick.includes(':') && isRedGaugeType(gaugePickType(pick)));
}

function isRedGaugeType(gauge: string): boolean {
  return RED_GAUGE_TYPES.has(gauge);
}

const RED_GAUGE_TYPES: ReadonlySet<string> = new Set<GaugeType>([
  'HARD',
  'DEATH',
  'DEATH-CORRECTED',
  'P-ATTACK',
  'G-ATTACK',
  'EX-HARD',
  'EX-DEATH',
]);

/**
 * The LR2 gauge cell a pick draws on: beatoraja's and AC's extra gauges and the corrected HAZARD on their nearest, and a
 * source-qualified pick on its gauge type's (ADR 0019).
 */
function lr2GaugeCell(pick: GaugePick): GaugeType {
  const gauge = gaugePickType(pick);
  return gauge === 'EX-HARD'
    ? 'HARD'
    : gauge === 'ASSIST-EASY'
      ? 'EASY'
      : gauge === 'DEATH-CORRECTED'
        ? 'DEATH'
        : gauge;
}

/**
 * Adds the BGA op of the BGA setting: 40 for OFF, 41 for ON and for AUTOPLAY ONLY during AUTOPLAY or a replay. AUTOPLAY ONLY
 * in any other play lights neither (OpenLR2 `GetOptionFlag_dst` 40 / 41).
 */
function addBGAOp(ops: Set<number>, bga: BGAMode, plays: boolean): void {
  if (bga === 'OFF') ops.add(LR2_OP.BGA_OFF);
  else if (bga === 'ON' || plays) ops.add(LR2_OP.BGA_ON);
}

/** The play options the option ops read; a missing one reads as LR2's default. */
export type LR2OpOptions = Partial<
  Pick<
    PlayOptions,
    | 'keysFilter'
    | 'battleMode'
    | 'bga'
    | 'bgaSize'
    | 'scoreGraph'
    | 'autoScratch1P'
    | 'autoScratch2P'
    | 'gauge1P'
    | 'gauge2P'
    | 'lr2ExtraMode'
    | 'lr2AddMines'
    | 'lr2AddLongNotes'
    | 'lr2Loudness'
    | 'lr2AddNotes'
    | 'hsFix'
    | 'random1P'
    | 'random2P'
  >
>;

/** What a screen knows of the play the options are for. */
export interface LR2OpContext {
  /** Whether the play runs in AUTOPLAY (ops 32 / 33, 41). */
  readonly autoPlay?: boolean;
  /** Whether the play is a replay played back (ops 41, 60 / 61, 82 / 84). */
  readonly replay?: boolean;
  /** Whether a course runs: its gauge reads as the red one on both sides (OpenLR2 `GetOptionFlag_dst` 42-45). */
  readonly course?: boolean;
  /** Whether the chart is a double-play one, whose 2P auto scratch assists the play. */
  readonly doublePlay?: boolean;
  /** The size of the BGA the skin fixed with a custom option on op 30 / 31: the player's is left out. */
  readonly customBGASize?: boolean;
}

/** Whether a lane option scatters the notes over the lanes, which LR2 counts as an assist: SCATTER or CONVERGE. */
function isScatterOrBeyond(option: PlayOptions['random1P'] | undefined): boolean {
  if (option === undefined) return false;
  const name = optionValueName(option);
  return name === 'SCATTER' || name === 'CONVERGE';
}

/** Whether the options add or fill in notes (LR2's mania options), which keeps no clear lamp. */
function addsNotes(options: LR2OpOptions): boolean {
  return (
    (options.lr2AddMines ?? 0) > 0 ||
    (options.lr2AddLongNotes ?? 0) > 0 ||
    (options.lr2Loudness ?? 0) > 0 ||
    (options.lr2AddNotes ?? 0) > 0
  );
}

/** Whether the options assist the play as LR2 counts it: an auto scratch, a CONSTANT scroll, SCATTER or CONVERGE. */
function isAssisted(options: LR2OpOptions, context: LR2OpContext): boolean {
  return (
    isScatterOrBeyond(options.random1P) ||
    isScatterOrBeyond(options.random2P) ||
    options.hsFix === 'CONSTANT' ||
    options.autoScratch1P === true ||
    (options.autoScratch2P === true && context.doublePlay === true)
  );
}

/**
 * Whether a play with these options saves its score (ops 60 / 61, OpenLR2 `CheckCourseScoreSaveCondition`): not in a
 * battle mode, in EXTRA MODE, with notes added, assisted, or played back from a replay. It is what LR2 shows;
 * Be-Music's records keep their own rules.
 */
function savesScore(options: LR2OpOptions, context: LR2OpContext): boolean {
  const battle = options.battleMode ?? 'OFF';
  return (
    (battle === 'OFF' || battle === 'AUTO') &&
    options.lr2ExtraMode !== true &&
    !addsNotes(options) &&
    !isAssisted(options, context) &&
    context.replay !== true
  );
}

/**
 * The op of the best clear lamp a play with these options can save (62 none … 66, OpenLR2 `CheckClearLampChallenge`):
 * none in a two-player BATTLE or with notes added, EASY when assisted or on the EASY gauge, NORMAL on GROOVE, HARD on
 * HARD and G-ATTACK, and FULL COMBO on DEATH and P-ATTACK.
 */
function clearSaveOp(options: LR2OpOptions, context: LR2OpContext): number {
  if (addsNotes(options) || options.battleMode === 'TWO-PLAYER' || options.battleMode === 'COUPLE') {
    return LR2_OP.CLEAR_SAVE_OFF;
  }
  if (isAssisted(options, context)) return LR2_OP.CLEAR_SAVE_EASY;
  switch (lr2GaugeCell(options.gauge1P ?? 'GROOVE')) {
    case 'EASY':
      return LR2_OP.CLEAR_SAVE_EASY;
    case 'HARD':
    case 'G-ATTACK':
      return LR2_OP.CLEAR_SAVE_HARD;
    case 'DEATH':
    case 'EX-DEATH':
    case 'P-ATTACK':
      return LR2_OP.CLEAR_SAVE_FULL_COMBO;
    case 'ASSIST-EASY':
    case 'EX-EASY':
    case 'GROOVE':
    case 'EX-GROOVE':
    case 'EX-HARD':
    case 'DEATH-CORRECTED':
      return LR2_OP.CLEAR_SAVE_NORMAL;
  }
}

/**
 * Adds the ops LR2 reads off the player's options on every screen: the battle modes (10-13), the BGA (40 / 41) and its size
 * (30 / 31), AUTOPLAY (32 / 33), the ghost, which Be-Music does not have (34), the score graph (38 / 39), each side's
 * gauge (42-45) and auto scratch (54-57), the difficulty filter (46: LR2's config can take it away, which Be-Music's
 * cannot), EXTRA MODE (52 / 53), what the play can save (60-66), and the replay (82 / 84).
 */
export function addLR2PlayOptionOps(ops: Set<number>, options: LR2OpOptions, context: LR2OpContext = {}): void {
  const autoPlay = context.autoPlay === true;
  const replay = context.replay === true;
  const redGauge = (gauge: GaugePick | undefined): boolean =>
    context.course === true || isLR2RedGauge(gauge ?? 'GROOVE');
  addBattleOps(ops, options);
  addBGAOp(ops, options.bga ?? 'ON', autoPlay || replay);
  ops.add(autoPlay ? LR2_OP.AUTOPLAY_ON : LR2_OP.AUTOPLAY_OFF);
  ops.add(LR2_OP.GHOST_OFF);
  ops.add(options.scoreGraph === true ? LR2_OP.SCORE_GRAPH_ON : LR2_OP.SCORE_GRAPH_OFF);
  ops.add(redGauge(options.gauge1P) ? LR2_OP.GAUGE_1P_RED : LR2_OP.GAUGE_1P_NORMAL);
  ops.add(redGauge(options.gauge2P) ? LR2_OP.GAUGE_2P_RED : LR2_OP.GAUGE_2P_NORMAL);
  ops.add(LR2_OP.DIFFICULTY_FILTER_ON);
  ops.add(options.lr2ExtraMode === true ? LR2_OP.EXTRA_MODE_ON : LR2_OP.EXTRA_MODE_OFF);
  ops.add(options.autoScratch1P === true ? LR2_OP.AUTO_SCRATCH_1P_ON : LR2_OP.AUTO_SCRATCH_1P_OFF);
  ops.add(options.autoScratch2P === true ? LR2_OP.AUTO_SCRATCH_2P_ON : LR2_OP.AUTO_SCRATCH_2P_OFF);
  ops.add(savesScore(options, context) ? LR2_OP.SCORE_SAVE_ON : LR2_OP.SCORE_SAVE_OFF);
  ops.add(clearSaveOp(options, context));
  ops.add(replay ? LR2_OP.REPLAY_PLAYING : LR2_OP.REPLAY_OFF);
  if (context.customBGASize !== true) {
    ops.add(options.bgaSize === 'EXTEND' ? LR2_OP.BGA_EXTEND : LR2_OP.BGA_NORMAL);
  }
}

/** The difficulty filter each of LR2's direct difficulty buttons (91 ALL … 96 INSANE) sets. */
export const LR2_DIFFICULTY_FILTER_BUTTONS: Readonly<Record<number, DifficultyFilter>> = {
  [LR2_BUTTON.DIFFICULTY_FILTER_ALL]: 'ALL',
  [LR2_BUTTON.DIFFICULTY_FILTER_BEGINNER]: 'BEGINNER',
  [LR2_BUTTON.DIFFICULTY_FILTER_NORMAL]: 'NORMAL',
  [LR2_BUTTON.DIFFICULTY_FILTER_HYPER]: 'HYPER',
  [LR2_BUTTON.DIFFICULTY_FILTER_ANOTHER]: 'ANOTHER',
  [LR2_BUTTON.DIFFICULTY_FILTER_INSANE]: 'INSANE',
};

/** The play-style label of the option panel (text 60) for a key-mode op. */
function playStyleLabel(keyModeOp: number | undefined): string {
  switch (keyModeOp) {
    case LR2_OP.KEYS_5:
      return '5KEYS';
    case LR2_OP.KEYS_7:
      return '7KEYS';
    case LR2_OP.KEYS_10:
      return '10KEYS';
    case LR2_OP.KEYS_14:
      return '14KEYS';
    case LR2_OP.KEYS_9:
      return '9KEYS';
    case undefined:
    default:
      return 'SINGLE';
  }
}

/** The play option each option label reads. */
const TEXT_OPTIONS: Readonly<Record<number, keyof PlayOptions>> = {
  [LR2_TEXT.OPTION_SORT]: 'sort',
  [LR2_TEXT.OPTION_DIFFICULTY_FILTER]: 'difficultyFilter',
  [LR2_TEXT.OPTION_RANDOM_1P]: 'random1P',
  [LR2_TEXT.OPTION_RANDOM_2P]: 'random2P',
  [LR2_TEXT.OPTION_GAUGE_1P]: 'gauge1P',
  [LR2_TEXT.OPTION_GAUGE_2P]: 'gauge2P',
  [LR2_TEXT.OPTION_ASSIST_1P]: 'autoScratch1P',
  [LR2_TEXT.OPTION_ASSIST_2P]: 'autoScratch2P',
  [LR2_TEXT.OPTION_FLIP]: 'dpFlip',
  [LR2_TEXT.OPTION_SCORE_GRAPH]: 'scoreGraph',
  [LR2_TEXT.OPTION_LANE_COVER]: 'laneCover',
  [LR2_TEXT.OPTION_BGA_SIZE]: 'bgaSize',
  [LR2_TEXT.OPTION_BGA]: 'bga',
  [LR2_TEXT.OPTION_EFFECT_1P]: 'hiddenSudden1P',
  [LR2_TEXT.OPTION_EFFECT_2P]: 'hiddenSudden2P',
  [LR2_TEXT.OPTION_BATTLE]: 'battleMode',
  [LR2_TEXT.OPTION_SCROLL_TYPE]: 'hsFix',
  [LR2_TEXT.OPTION_JUDGE_AUTO_ADJUST]: 'judgeTimingAutoAdjust',
};

/**
 * The option panel's labels (texts 60-85): each option's setting as the LR2 default skin names it, the play style from
 * the selected chart's key-mode op (`SINGLE` without one). The options Be-Music does not have read as their off
 * setting. LR2 keeps the labels through the later screens. `undefined` for any other text and for an option a screen
 * does not have.
 */
export function resolveLR2OptionText(
  st: number,
  options: Partial<PlayOptions>,
  keyModeOp: number | undefined,
): string | undefined {
  const option = TEXT_OPTIONS[st];
  if (option !== undefined && options[option] === undefined) return undefined;
  return optionLabel(st, options as PlayOptions, keyModeOp);
}

function optionLabel(st: number, options: PlayOptions, keyModeOp: number | undefined): string | undefined {
  switch (st) {
    case LR2_TEXT.OPTION_PLAY_STYLE:
      return playStyleLabel(keyModeOp);
    case LR2_TEXT.OPTION_SORT:
      return options.sort;
    case LR2_TEXT.OPTION_DIFFICULTY_FILTER:
      return options.difficultyFilter;
    // A source-qualified lane option reads as its bare name (`beatoraja:S-RANDOM` as S-RANDOM, ADR 0019).
    case LR2_TEXT.OPTION_RANDOM_1P:
      return optionValueName(options.random1P);
    case LR2_TEXT.OPTION_RANDOM_2P:
      return optionValueName(options.random2P);
    // A source-qualified gauge reads as its gauge type (`beatoraja:EX-HARD` as EX-HARD, ADR 0019).
    case LR2_TEXT.OPTION_GAUGE_1P:
      return gaugePickType(options.gauge1P);
    case LR2_TEXT.OPTION_GAUGE_2P:
      return gaugePickType(options.gauge2P);
    case LR2_TEXT.OPTION_ASSIST_1P:
      return options.autoScratch1P ? 'AUTOSCRATCH' : 'OFF';
    case LR2_TEXT.OPTION_ASSIST_2P:
      return options.autoScratch2P ? 'AUTOSCRATCH' : 'OFF';
    case LR2_TEXT.OPTION_FLIP:
      return options.dpFlip ? 'ON' : 'OFF';
    case LR2_TEXT.OPTION_SCORE_GRAPH:
      return options.scoreGraph ? 'ON' : 'OFF';
    case LR2_TEXT.OPTION_LANE_COVER:
      // The ON / OFF switch; the height is the slider next to it.
      return options.laneCover ? 'ON' : 'OFF';
    case LR2_TEXT.OPTION_BGA_SIZE:
      return options.bgaSize;
    case LR2_TEXT.OPTION_BGA:
      return options.bga === 'AUTOPLAY_ONLY' ? 'AUTOPLAY' : options.bga;
    case LR2_TEXT.OPTION_EFFECT_1P:
      return options.hiddenSudden1P;
    case LR2_TEXT.OPTION_EFFECT_2P:
      return options.hiddenSudden2P;
    case LR2_TEXT.OPTION_BATTLE:
      return battleLabel(options.battleMode, keyModeOp);
    case LR2_TEXT.OPTION_JUDGE_AUTO_ADJUST:
      return judgeAutoAdjustLabel(options.judgeTimingAutoAdjust);
    // LR2 names the HS-FIX setting here (`SetObjectStrings_SongSelect`).
    case LR2_TEXT.OPTION_SCROLL_TYPE:
      return options.hsFix;
    case LR2_TEXT.OPTION_GHOST:
    case LR2_TEXT.OPTION_REPLAY_SAVE:
      return 'OFF';
    case LR2_TEXT.OPTION_COLOR_DEPTH:
      return '32 BIT';
    case LR2_TEXT.OPTION_VSYNC:
      return 'ON';
    case LR2_TEXT.OPTION_SCREEN_MODE:
      return 'FULL';
    case LR2_TEXT.OPTION_TRIAL_LINE_1:
    case LR2_TEXT.OPTION_TRIAL_LINE_2:
      return '';
    default:
      return undefined;
  }
}

/** The play options the option numbers and sliders read. */
export type LR2LaneOptions = Partial<
  Pick<
    PlayOptions,
    'hiSpeed' | 'judgeTimingMs' | 'shutter' | 'laneCover' | 'lift1P' | 'lift2P' | 'liftOn1P' | 'liftOn2P'
  >
> &
  LR2TargetOptions;

/** A height of the lane, 0..1, as LR2's lane cover numbers draw it: 0 to 100. */
export function lr2LaneHeightNumber(height: number): number {
  return Math.round(Math.max(0, Math.min(1, height)) * 100);
}

/**
 * The option numbers: each side's hi-speed × 100 (10 / 11; both sides read the one hi-speed), the judge timing in
 * milliseconds (12), the rate of the score rate target (13), each side's lane cover from 0 to 100, also while it is off
 * (14 / 15; both sides read the one height), and OpenLR2's LIFT on the same scale (421 / 422). `undefined` for any
 * other number.
 */
export function resolveLR2OptionNumber(num: number, options: LR2LaneOptions): number | undefined {
  switch (num) {
    case LR2_NUM.HISPEED_1P:
    case LR2_NUM.HISPEED_2P:
      return Math.round((options.hiSpeed ?? 1) * 100);
    case LR2_NUM.JUDGE_TIMING:
      return options.judgeTimingMs ?? 0;
    case LR2_NUM.TARGET_RATE:
      return Math.trunc(options.scoreTargetRate ?? 0);
    case LR2_NUM.LANE_COVER_1P:
    case LR2_NUM.LANE_COVER_2P:
      return lr2LaneHeightNumber(options.shutter ?? 0);
    case LR2_NUM.LIFT_1P:
      return lr2LaneHeightNumber(options.lift1P ?? 0);
    case LR2_NUM.LIFT_2P:
      // Only a two-player BATTLE has a LIFT of its own on 2P (OpenLR2 `SetObjectValue_Num` 422).
      return lr2LaneHeightNumber((options.battleMode === 'TWO-PLAYER' ? options.lift2P : options.lift1P) ?? 0);
    default:
      return undefined;
  }
}

/**
 * The hi-speed, lane cover and lift sliders (2-5, 27 / 28): each side's hi-speed over LR2's range and the lane cover
 * and lift heights, 0 while they are off (OpenLR2 `SetObjectValue_Slider`). `undefined` for any other slider.
 */
export function resolveLR2OptionSlider(type: number, options: LR2LaneOptions): number | undefined {
  const height = (value: number | undefined, on: boolean | undefined): number =>
    on === true ? Math.max(0, Math.min(1, value ?? 0)) : 0;
  switch (type) {
    case LR2_SLIDER.HISPEED_1P:
    case LR2_SLIDER.HISPEED_2P:
      return lr2HiSpeedSlider(options.hiSpeed ?? 1);
    case LR2_SLIDER.LANE_COVER_1P:
    case LR2_SLIDER.LANE_COVER_2P:
      return height(options.shutter, options.laneCover);
    case LR2_SLIDER.LIFT_1P:
      return height(options.lift1P, options.liftOn1P);
    case LR2_SLIDER.LIFT_2P:
      return options.battleMode === 'TWO-PLAYER'
        ? height(options.lift2P, options.liftOn2P)
        : height(options.lift1P, options.liftOn1P);
    default:
      return undefined;
  }
}

/** A hi-speed as a slider position: its place in LR2's range of 0.10 to 9.90, 0..1. */
export function lr2HiSpeedSlider(hiSpeed: number): number {
  return Math.max(0, Math.min(1, (hiSpeed * 100 - 10) / (990 - 10)));
}

/** The play options a target's name and rate come from. */
export type LR2TargetOptions = Partial<Pick<PlayOptions, 'scoreTarget' | 'scoreTargetRate' | 'battleMode'>>;

/**
 * LR2's targets (`config.play.p1_target`) Be-Music has, by the cell of its TARGET button (77): 0 NO TARGET and 1 MY
 * BEST have no counterpart, then the ranks AAA, AA and A, a score rate, and the top of the ranking and the next place
 * on it. 8, the ranking's average, has none either.
 */
export const LR2_SCORE_TARGET_CYCLE: readonly PlayOptions['scoreTarget'][] = [
  'RATE_AAA',
  'RATE_AA',
  'RATE_A',
  'SCORE_RATE',
  'IR_RANK_1',
  'IR_NEXT_1',
];
const FIRST_TARGET_CELL = 2;

/**
 * The name of the target the options pick (text 1), as LR2 writes its own (`SetObjectStrings_SongSelect`): RANK AAA,
 * RANK AA, RANK A, a score rate as `90%`, IR TOP and IR NEXT. `undefined` for a target LR2 does not have.
 */
export function lr2TargetName(options: LR2TargetOptions): string | undefined {
  // LR2 has these targets and no other.
  // oxlint-disable-next-line typescript/switch-exhaustiveness-check
  switch (options.scoreTarget) {
    case 'RATE_AAA':
      return 'RANK AAA';
    case 'RATE_AA':
      return 'RANK AA';
    case 'RATE_A':
      return 'RANK A';
    case 'SCORE_RATE':
      return `${options.scoreTargetRate ?? 0}%`;
    case 'IR_RANK_1':
      return 'IR TOP';
    case 'IR_NEXT_1':
      return 'IR NEXT';
    default:
      return undefined;
  }
}

/** The index of `value` in `choices`, 0 when it is not one of them. */
function cell<T>(choices: readonly T[], value: T): number {
  return Math.max(0, choices.indexOf(value));
}

/** The lane option cell of LR2's RANDOM buttons (42 / 43): by the bare name, so any source's S-RANDOM draws S-RANDOM. */
function laneCell(value: PlayOptions['random1P'] | undefined): number {
  return value === undefined ? 0 : cell(RANDOM_CYCLE.map(optionValueName), optionValueName(value));
}

/**
 * The lane option a click on LR2's RANDOM button (42 / 43) moves to: the next of LR2's own values (`RANDOM_CYCLE`), one
 * step from the cell `current` draws, in `step`'s direction. Another source's RANDOM, S-RANDOM or CONVERGE steps from the
 * cell of its bare name, and a value LR2 does not have (SPIRAL, H-RANDOM, ...) moves to OFF (ADR 0019).
 */
export function stepLR2LaneOption(current: PlayOptions['random1P'] | undefined, step: number): PlayOptions['random1P'] {
  const names = RANDOM_CYCLE.map(optionValueName);
  const index = current === undefined ? 0 : names.indexOf(optionValueName(current));
  if (index < 0) return RANDOM_CYCLE[0]!;
  const delta = step < 0 ? -1 : 1;
  return RANDOM_CYCLE[(index + delta + RANDOM_CYCLE.length) % RANDOM_CYCLE.length]!;
}

/**
 * The cell an option button draws (`#SRC_BUTTON` types 10-12, 40-46, 50-56, 70, 72, 73, 75, 77, 91-96, 331): the index of
 * the option's value in its LR2 cycle order (an on / off option: 0 off, 1 on; a direct difficulty button: 1 while its
 * difficulty is the filter). LR2 draws its buttons on every screen from the same options, so every state answers with
 * this. `undefined` for any other button and for an option a screen does not have; the caller clamps it to the button's
 * cells.
 */
export function resolveLR2OptionButton(type: number, options: Partial<PlayOptions>): number | undefined {
  const option = LR2_BUTTON_OPTIONS[type];
  if (option !== undefined && options[option] === undefined) return undefined;
  return optionButtonCell(type, options as PlayOptions);
}

/** The play option each LR2 option button draws and, on the select screen, cycles. */
export const LR2_BUTTON_OPTIONS: Readonly<
  Record<number, Exclude<keyof PlayOptions, 'hiSpeed' | 'shutter' | 'autoPlay'>>
> = {
  [LR2_BUTTON.DIFFICULTY_FILTER]: 'difficultyFilter',
  [LR2_BUTTON.KEY_MODE_FILTER]: 'keysFilter',
  [LR2_BUTTON.SORT]: 'sort',
  [LR2_BUTTON.GAUGE_1P]: 'gauge1P',
  [LR2_BUTTON.GAUGE_2P]: 'gauge2P',
  [LR2_BUTTON.RANDOM_1P]: 'random1P',
  [LR2_BUTTON.RANDOM_2P]: 'random2P',
  [LR2_BUTTON.AUTO_SCRATCH_1P]: 'autoScratch1P',
  [LR2_BUTTON.AUTO_SCRATCH_2P]: 'autoScratch2P',
  [LR2_BUTTON.LANE_COVER]: 'laneCover',
  [LR2_BUTTON.EFFECT_1P]: 'hiddenSudden1P',
  [LR2_BUTTON.EFFECT_2P]: 'hiddenSudden2P',
  [LR2_BUTTON.FLIP]: 'dpFlip',
  [LR2_BUTTON.BATTLE]: 'battleMode',
  [LR2_BUTTON.HS_FIX]: 'hsFix',
  [LR2_BUTTON.SCORE_GRAPH]: 'scoreGraph',
  [LR2_BUTTON.BGA]: 'bga',
  [LR2_BUTTON.BGA_SIZE]: 'bgaSize',
  [LR2_BUTTON.JUDGE_AUTO_ADJUST]: 'judgeTimingAutoAdjust',
  [LR2_BUTTON.TARGET]: 'scoreTarget',
};

function optionButtonCell(type: number, options: PlayOptions): number | undefined {
  switch (type) {
    case LR2_BUTTON.TARGET: {
      const index = LR2_SCORE_TARGET_CYCLE.indexOf(options.scoreTarget);
      return index < 0 ? 0 : index + FIRST_TARGET_CELL;
    }
    case LR2_BUTTON.BGA:
      return cell(BGA_CYCLE, options.bga);
    case LR2_BUTTON.BGA_SIZE:
      return cell(BGA_SIZE_CYCLE, options.bgaSize);
    case LR2_BUTTON.SCORE_GRAPH:
      return options.scoreGraph ? 1 : 0;
    case LR2_BUTTON.DIFFICULTY_FILTER:
      return cell(DIFFICULTY_FILTER_CYCLE, options.difficultyFilter);
    case LR2_BUTTON.KEY_MODE_FILTER:
      return cell(KEYS_FILTER_CYCLE, options.keysFilter);
    case LR2_BUTTON.SORT:
      return cell(SORT_CYCLE, options.sort);
    case LR2_BUTTON.HS_FIX:
      return cell(HS_FIX_CYCLE, options.hsFix);
    case LR2_BUTTON.EFFECT_1P:
      return cell(HIDDEN_SUDDEN_CYCLE, options.hiddenSudden1P);
    case LR2_BUTTON.EFFECT_2P:
      return cell(HIDDEN_SUDDEN_CYCLE, options.hiddenSudden2P);
    case LR2_BUTTON.LANE_COVER:
      return options.laneCover ? 1 : 0;
    case LR2_BUTTON.LIFT:
      return options.liftOn1P === undefined ? undefined : options.liftOn1P ? 1 : 0;
    case LR2_BUTTON.AUTO_SCRATCH_1P:
      return options.autoScratch1P ? 1 : 0;
    case LR2_BUTTON.AUTO_SCRATCH_2P:
      return options.autoScratch2P ? 1 : 0;
    case LR2_BUTTON.FLIP:
      return options.dpFlip ? 1 : 0;
    case LR2_BUTTON.BATTLE:
      return Math.max(0, LR2_BATTLE_CYCLE.indexOf(options.battleMode));
    case LR2_BUTTON.JUDGE_AUTO_ADJUST:
      return cell(LR2_JUDGE_TIMING_AUTO_ADJUST_CYCLE, options.judgeTimingAutoAdjust);
    case LR2_BUTTON.RANDOM_1P:
      return laneCell(options.random1P);
    case LR2_BUTTON.RANDOM_2P:
      return laneCell(options.random2P);
    case LR2_BUTTON.GAUGE_1P:
      return cell(LR2_GAUGE_TYPES, lr2GaugeCell(options.gauge1P));
    case LR2_BUTTON.GAUGE_2P:
      return cell(LR2_GAUGE_TYPES, lr2GaugeCell(options.gauge2P));
    default: {
      const difficulty = LR2_DIFFICULTY_FILTER_BUTTONS[type];
      if (difficulty === undefined || options.difficultyFilter === undefined) return undefined;
      return options.difficultyFilter === difficulty ? 1 : 0;
    }
  }
}
