/**
 * What each play option decides. Every list that needs "all the options that …" is taken from this one table, so an
 * option added to `PlayOptions` does not compile until its role is given, and no list can miss it.
 */
import type { PlayOptions } from './options.ts';

/**
 * - `arrangement`: what is there to play: the note layout, the timeline and the chart's gameplay program (nanasigroove's
 *   judge options are part of it). A replay and a repeated arrangement play the recorded ones.
 * - `judge`: who plays the notes, and how they are judged and move the gauge. A replay plays with the recorded ones; a
 *   repeated arrangement with the player's. Auto scratch is one: under SP TO DP it also shapes the layout, which a
 *   repeated arrangement keeps as recorded.
 * - `view`: what the player sees and hears. It moves no note, judgment or record.
 * - `practice`: how a PRACTICE start is set up. No replay is recorded of one.
 * - `browse`: what the select screen lists.
 */
export type PlayOptionRole = 'arrangement' | 'judge' | 'view' | 'practice' | 'browse';

/** The role of every play option. */
export const PLAY_OPTION_ROLES = {
  bmsonTotalMode: 'judge',
  openingMeasure: 'arrangement',
  hiSpeed: 'view',
  classicHiSpeed: 'view',
  floatingHiSpeed: 'view',
  fixedDisplayArea: 'view',
  normalHiSpeedLevel: 'view',
  judgeTimingMs: 'view',
  visualConstant: 'view',
  noteDurationMs: 'view',
  constantFadeMs: 'view',
  bpmGuide: 'view',
  bpmChangeWarning: 'view',
  guideSE: 'view',
  windowHold: 'view',
  judgeCounts: 'view',
  judgeDetailSplit: 'view',
  judgeDetail: 'view',
  judgeTargetDiff: 'view',
  scoreTargetRate: 'view',
  judgePosition: 'view',
  judgeDisplay: 'view',
  laneBrightness: 'view',
  scoreTarget: 'view',
  markProcessedNotes: 'view',
  showJudgeArea: 'view',
  lr2AddMines: 'arrangement',
  lr2AddLongNotes: 'arrangement',
  lr2Loudness: 'arrangement',
  lr2AddNotes: 'arrangement',
  lr2Gambol: 'judge',
  lr2SideJump: 'view',
  lr2SpiralEffect: 'view',
  lr2Wave: 'view',
  lr2SinCurve: 'view',
  lr2Nabeatsu: 'view',
  lr2Heartbeat: 'view',
  lr2Char: 'view',
  lr2SuperLoop: 'view',
  lr2Tornado: 'view',
  lr2Earthquake: 'view',
  lr2Acceleration: 'view',
  autoScratchNotes: 'view',
  playSide: 'view',
  judgeTimingAutoAdjust: 'view',
  autoPlay: 'judge',
  bga: 'view',
  bgaSize: 'view',
  scoreGraph: 'view',
  difficultyFilter: 'browse',
  keysFilter: 'browse',
  sort: 'browse',
  hsFix: 'view',
  displayAreaInfo: 'view',
  hiddenSudden1P: 'view',
  hiddenSudden2P: 'view',
  shutter: 'view',
  laneCover: 'view',
  lift1P: 'view',
  lift2P: 'view',
  liftOn1P: 'view',
  liftOn2P: 'view',
  judgeAlgorithm: 'judge',
  longNoteModifier: 'arrangement',
  longNoteRate: 'arrangement',
  longNoteOverride: 'arrangement',
  extraNoteDepth: 'arrangement',
  extraNoteScratch: 'arrangement',
  sevenToNinePattern: 'arrangement',
  sevenToNineType: 'arrangement',
  battleMode: 'arrangement',
  dBattleScratch: 'arrangement',
  mRan1P: 'arrangement',
  mRan2P: 'arrangement',
  longNoteMode: 'arrangement',
  customJudge: 'judge',
  practice: 'practice',
  practiceGauge: 'practice',
  practiceGaugeCategory: 'practice',
  practiceStartGauge: 'practice',
  practiceJudgeRank: 'practice',
  practiceTotal: 'practice',
  practiceRestBefore: 'practice',
  practiceRestAfter: 'practice',
  practiceCarriedLongNotes: 'practice',
  customJudgeKeyPerfectGreat: 'judge',
  customJudgeKeyGreat: 'judge',
  customJudgeKeyGood: 'judge',
  customJudgeScratchPerfectGreat: 'judge',
  customJudgeScratchGreat: 'judge',
  customJudgeScratchGood: 'judge',
  customJudgeLongNoteMargin: 'judge',
  lr2ExtraMode: 'arrangement',
  lr2ExtraLevel: 'arrangement',
  mineModifier: 'arrangement',
  crazyJudge: 'arrangement',
  crazyHellJudge: 'arrangement',
  crazyAddMine: 'arrangement',
  crazyNotes: 'arrangement',
  scrollModifier: 'arrangement',
  scrollSection: 'arrangement',
  scrollRate: 'arrangement',
  gaugeAutoShift: 'judge',
  bottomShiftableGauge: 'judge',
  autoScratch1P: 'judge',
  autoScratch2P: 'judge',
  dpFlip: 'arrangement',
  random1P: 'arrangement',
  hRandomThresholdBPM: 'arrangement',
  randomSeed1P: 'arrangement',
  randomSeed2P: 'arrangement',
  randomFixedLane1P: 'arrangement',
  randomFixedLane2P: 'arrangement',
  lr2RandomScratch1P: 'arrangement',
  lr2RandomScratch2P: 'arrangement',
  random2P: 'arrangement',
  gauge1P: 'judge',
  gauge2P: 'judge',
} as const;

/** Takes only a table with a role for every play option, and the error names the option without one. */
type EveryOptionHasARole<Roles extends Readonly<Record<keyof PlayOptions, PlayOptionRole>>> = Roles;

/** {@link PLAY_OPTION_ROLES}, checked: an option added to `PlayOptions` does not compile until the table has it. */
export type PlayOptionRoles = EveryOptionHasARole<typeof PLAY_OPTION_ROLES>;

/** The play options with one of the roles `Role`. */
export type PlayOptionOf<Role extends PlayOptionRole> = {
  [Key in keyof PlayOptions]: PlayOptionRoles[Key] extends Role ? Key : never;
}[keyof PlayOptions];

/** The options a repeated arrangement restores, and a change of which asks for a new one. */
export const ARRANGEMENT_PLAY_OPTIONS: readonly PlayOptionOf<'arrangement'>[] = (
  Object.keys(PLAY_OPTION_ROLES) as (keyof PlayOptions)[]
).filter((key): key is PlayOptionOf<'arrangement'> => PLAY_OPTION_ROLES[key] === 'arrangement');
