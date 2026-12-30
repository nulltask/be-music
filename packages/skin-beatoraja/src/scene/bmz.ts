/**
 * What bmz-player's own ids read on the decide, play and result screens, from the facts a screen has: the key modes, the
 * judge ruleset, the long-note policy, the hi-speed mode, the session mode, the grades around the score, the first play,
 * the chart's difficulty tables and a course's stages. A fact the screen does not have leaves its numbers without a
 * value and its ops off.
 *
 * bmz-player's setting for the direction of the grade difference has no counterpart here: the current, the next and the
 * nearest grade each have their own ids.
 */

import type { SevenToNinePattern } from '@be-music/player-engine/lanes';
import type { HiSpeedState, PlayOptions } from '@be-music/player-scene-model';
import { BMZ_NUM, BMZ_OP, BMZ_TEXT, isBMZIndexId } from '../bmz-ids.ts';
import { BEATORAJA_HIDDEN_INDEX } from './option-index.ts';
import { beatorajaPlannedPlayStyle } from './play-style.ts';

/** How the hi-speed is set. */
export interface BMZHiSpeed {
  readonly floating: boolean;
  /** NORMAL HI-SPEED, set by its level; CLASSIC otherwise, which stands for every multiplier too. */
  readonly normal: boolean;
  /** 1 to 20. */
  readonly normalLevel?: number;
  /** The green number the player set: the floating hi-speed's target, else the one shown now. */
  readonly greenNumber?: number;
}

/** One stage of a course as its result reads it; a figure it does not know is absent. */
export interface BMZCourseStage {
  readonly exScore?: number;
  /** In percent. */
  readonly gauge?: number;
  readonly missCount?: number;
  readonly notes?: number;
}

export interface BMZFacts {
  /** The keys the play is judged on: 4 to 10, 14, 24 or 48. */
  readonly keyMode?: number;
  /** The chart's own, before any option turned it into another. */
  readonly sourceKeyMode?: number;
  /** The kinds of long note in the chart as written ({@link BMZ_LONG_NOTE_KIND}, added up); 0 without any. */
  readonly longNoteProfile?: number;
  readonly judgeRuleset?: string;
  readonly longNotes?: Pick<PlayOptions, 'longNoteMode' | 'longNoteOverride'>;
  readonly hiSpeed?: BMZHiSpeed;
  /** How the play was started ({@link planBMZSessionMode}). */
  readonly sessionMode?: number;
  /** The chart's level in each difficulty table that lists it, with the table's symbol (`★11`). */
  readonly tableLevels?: readonly string[];
  readonly score?: { readonly exScore: number; readonly total: number };
  /** The player had no record on the chart before the play. */
  readonly firstPlay?: boolean;
  readonly courseStages?: readonly BMZCourseStage[];
}

/** The bits of a chart's long-note profile. `UNDEFINED` is a long note whose kind the chart leaves to the player. */
export const BMZ_LONG_NOTE_KIND = { UNDEFINED: 1, LN: 2, CN: 4, HCN: 8 } as const;

const KEY_MODE_ORDER = [4, 5, 6, 7, 8, 9, 10, 14];
const LANES_WITH_SCRATCH: Readonly<Record<number, number>> = { 5: 6, 7: 8, 10: 12, 14: 16, 24: 26, 48: 52 };
const DOUBLED: Readonly<Record<string, string>> = { 5: '10', 7: '14', 24: '48' };
const RULESETS = ['beatoraja', undefined, 'dx', 'lr2'];
const RULE_NAMES = ['beatoraja', 'LR2oraja', 'DX', 'LR2'];
const LN_POLICY_NAMES = ['AUTO(LN)', 'AUTO(CN)', 'AUTO(HCN)', 'FORCE(LN)', 'FORCE(CN)', 'FORCE(HCN)'];
const LN_MODES = ['LN', 'CN', 'HCN'];
const GRADE_NAMES = ['F', 'E', 'D', 'C', 'B', 'A', 'AA', 'AAA', 'MAX'];
const HISPEED_SETTING_NAMES = ['NORMAL', 'CLASSIC', 'FLOATING', 'NORMAL+FLOATING', 'CLASSIC+FLOATING', 'LR2'];
const COURSE_STAGE_IDS = 10;
const DIFFICULTY_TABLE_IDS = 10;
const SESSION_MODES = { NORMAL: 0, PRACTICE: 1, AUTOPLAY: 2, AUTOPLAY_BATTLE: 3 } as const;

/** The key count of a play variant (`'7'`, `'generic-6'`); `undefined` for one BMZ has no mode for. */
export function bmzKeyMode(variant: string | undefined): number | undefined {
  const keys = Number(variant?.replace('generic-', ''));
  return KEY_MODE_ORDER.includes(keys) || keys === 24 || keys === 48 ? keys : undefined;
}

/** The key count a chart will be played on under the BATTLE and 7 TO 9 options, before the play has made its chart. */
export function planBMZKeyMode(
  chartVariant: string,
  battleMode: PlayOptions['battleMode'] = 'OFF',
  sevenToNine: SevenToNinePattern = 0,
): number | undefined {
  if (sevenToNine > 0 && chartVariant === '7') return 9;
  const doubles = beatorajaPlannedPlayStyle(chartVariant, battleMode) !== 'SINGLE';
  return bmzKeyMode(doubles ? (DOUBLED[chartVariant] ?? chartVariant) : chartVariant);
}

/**
 * bmz-player's SESSION MODE a play is started in: PRACTICE, AUTO PLAY, AUTO PLAY of a two-player BATTLE, else NORMAL. A
 * replay played back is NORMAL, as is a course without AUTO PLAY, and a course's AUTO PLAY is never a BATTLE.
 * bmz-player's G-BATTLE (4), a mode of its own there, has no counterpart: a ghost here leaves the mode as it is.
 */
export function planBMZSessionMode(play: {
  readonly replay?: boolean;
  readonly course?: boolean;
  readonly practice?: boolean;
  readonly autoPlay?: boolean;
  /** Two players play the chart ({@link beatorajaPlannedPlayStyle}). */
  readonly battle?: boolean;
}): number {
  if (play.replay === true) return SESSION_MODES.NORMAL;
  if (play.practice === true && play.course !== true) return SESSION_MODES.PRACTICE;
  if (play.autoPlay !== true) return SESSION_MODES.NORMAL;
  return play.battle === true && play.course !== true ? SESSION_MODES.AUTOPLAY_BATTLE : SESSION_MODES.AUTOPLAY;
}

/** The hi-speed the player's options set, for a screen without a running play. */
export function bmzHiSpeedOfOptions(
  options: Pick<PlayOptions, 'classicHiSpeed' | 'floatingHiSpeed' | 'normalHiSpeedLevel'>,
): BMZHiSpeed {
  const normal = !options.classicHiSpeed && options.normalHiSpeedLevel > 0;
  return {
    floating: options.floatingHiSpeed,
    normal,
    ...(normal ? { normalLevel: options.normalHiSpeedLevel } : {}),
  };
}

/** The hi-speed of a running play. `greenNumber` is the one shown now, which a floating hi-speed's target replaces. */
export function bmzHiSpeedOfPlay(
  state: Pick<HiSpeedState, 'multiplier' | 'normalLevel' | 'floating'>,
  greenNumber: number | undefined,
): BMZHiSpeed {
  const { floating, normalLevel, multiplier } = state;
  // The target on the scale of beatoraja's green number: three fifths of the four beats a note is in sight.
  const target =
    floating !== undefined
      ? Math.trunc((144_000 / (floating.hiSpeed * multiplier * floating.bpm)) * floating.visibleFraction)
      : greenNumber;
  return {
    floating: floating !== undefined,
    normal: normalLevel !== undefined,
    ...(normalLevel !== undefined ? { normalLevel } : {}),
    ...(target !== undefined && Number.isFinite(target) ? { greenNumber: target } : {}),
  };
}

interface Grades {
  readonly current: number;
  readonly next: number;
  readonly currentDiff: number;
  readonly nextDiff: number;
}

/** The grades around an EX score, F (0) to MAX (8), each with how far the score is past its border. */
function gradesAround({ score }: BMZFacts): Grades | undefined {
  if (score === undefined || !(score.total > 0)) return undefined;
  const { exScore, total } = score;
  const border = (grade: number): number => (grade === 0 ? 0 : Math.ceil(((grade + 1) * total * 2) / 9));
  let current = 0;
  while (current < 8 && exScore >= border(current + 1)) current += 1;
  const next = Math.min(8, current + 1);
  return { current, next, currentDiff: exScore - border(current), nextDiff: exScore - border(next) };
}

/** The current grade is the nearest when both are as near. */
function nearestIsCurrent({ currentDiff, nextDiff }: Grades): boolean {
  return currentDiff <= Math.abs(nextDiff);
}

function hiSpeedSetting({ floating, normal }: BMZHiSpeed): number {
  return floating ? (normal ? 3 : 4) : normal ? 0 : 1;
}

function longNotePolicy({ longNotes }: BMZFacts): number | undefined {
  if (longNotes === undefined) return undefined;
  const { longNoteMode, longNoteOverride } = longNotes;
  const forced = LN_MODES.indexOf(longNoteOverride.replace('FORCE_', ''));
  return forced >= 0 ? forced + 3 : Math.max(0, LN_MODES.indexOf(longNoteMode));
}

function ruleIndex({ judgeRuleset }: BMZFacts): number | undefined {
  const index = judgeRuleset !== undefined ? RULESETS.indexOf(judgeRuleset) : -1;
  return index >= 0 ? index : undefined;
}

function courseStageNumber(id: number, stages: readonly BMZCourseStage[]): number | undefined {
  const stage = stages[(id - BMZ_NUM.COURSE_STAGE_EXSCORE) % COURSE_STAGE_IDS];
  if (stage === undefined) return undefined;
  if (id < BMZ_NUM.COURSE_STAGE_GAUGE) return stage.exScore;
  if (id < BMZ_NUM.COURSE_STAGE_MISSCOUNT) return stage.gauge !== undefined ? Math.trunc(stage.gauge) : undefined;
  if (id < BMZ_NUM.COURSE_STAGE_RATE) return stage.missCount;
  const { exScore, notes } = stage;
  if (exScore === undefined || notes === undefined || notes <= 0) return undefined;
  return Math.floor((exScore * 10_000) / (notes * 2));
}

/** A number of BMZ's that a screen's facts give; `undefined` for another id and for one without a value. */
export function resolveBMZNumber(id: number, facts: BMZFacts): number | undefined {
  const { hiSpeed, keyMode, courseStages } = facts;
  if (id >= BMZ_NUM.COURSE_STAGE_EXSCORE && id < BMZ_NUM.COURSE_STAGE_RATE + COURSE_STAGE_IDS) {
    return courseStages !== undefined ? courseStageNumber(id, courseStages) : undefined;
  }
  switch (id) {
    case BMZ_NUM.HISPEED_MODE:
    case BMZ_NUM.FLOATING_HISPEED:
      return hiSpeed !== undefined ? Number(hiSpeed.floating) : undefined;
    case BMZ_NUM.TARGET_GREEN_NUMBER:
      return hiSpeed?.greenNumber;
    case BMZ_NUM.BASE_HISPEED:
      return hiSpeed !== undefined ? Number(hiSpeed.normal) : undefined;
    case BMZ_NUM.NORMAL_HISPEED_LEVEL:
      return hiSpeed?.normalLevel;
    case BMZ_NUM.HISPEED_SETTING:
      return hiSpeed !== undefined ? hiSpeedSetting(hiSpeed) : undefined;
    case BMZ_NUM.SESSION_MODE:
      return facts.sessionMode;
    case BMZ_NUM.KEYMODE:
      return keyMode;
    case BMZ_NUM.KEYMODE_LANES:
      return keyMode !== undefined ? (LANES_WITH_SCRATCH[keyMode] ?? keyMode) : undefined;
    case BMZ_NUM.SOURCE_KEYMODE:
      return facts.sourceKeyMode;
    case BMZ_NUM.SOURCE_LN_PROFILE:
      return facts.longNoteProfile;
    case BMZ_NUM.RULE:
      return ruleIndex(facts);
    case BMZ_NUM.LN_POLICY:
      return longNotePolicy(facts);
    case BMZ_NUM.LEGACY_GRADE_DIFF:
      return 1;
    case BMZ_NUM.COURSE_STAGES:
      return courseStages?.length;
    default:
      return gradeNumber(id, facts);
  }
}

function gradeNumber(id: number, facts: BMZFacts): number | undefined {
  if (id < BMZ_NUM.GRADE_CURRENT || id > BMZ_NUM.GRADE_NEAREST_DISTANCE) return undefined;
  const grades = gradesAround(facts);
  if (grades === undefined) return undefined;
  const { current, next, currentDiff, nextDiff } = grades;
  const nearestDiff = nearestIsCurrent(grades) ? currentDiff : nextDiff;
  switch (id) {
    case BMZ_NUM.GRADE_CURRENT:
      return current;
    case BMZ_NUM.GRADE_NEXT:
      return next;
    case BMZ_NUM.GRADE_NEAREST:
      return nearestIsCurrent(grades) ? current : next;
    case BMZ_NUM.GRADE_CURRENT_DIFF:
      return currentDiff;
    case BMZ_NUM.GRADE_NEXT_DIFF:
      return nextDiff;
    case BMZ_NUM.GRADE_NEAREST_DIFF:
      return nearestDiff;
    case BMZ_NUM.GRADE_NEAREST_DISTANCE:
      return Math.abs(nearestDiff);
    default:
      return undefined;
  }
}

/** An image index of BMZ's: hidden without a value, and `undefined` for an id that is none of its indices. */
export function resolveBMZIndex(id: number, facts: BMZFacts): number | undefined {
  return isBMZIndexId(id) ? (resolveBMZNumber(id, facts) ?? BEATORAJA_HIDDEN_INDEX) : undefined;
}

/** The chart's levels in the difficulty tables, one after another; empty for a chart no table lists. */
function tableLevelsText({ tableLevels = [] }: BMZFacts): string {
  return tableLevels.join(' ');
}

/**
 * A text of BMZ's: the name of a number's value or the chart's difficulty tables, empty without one, and `undefined`
 * for an id that is no such text.
 */
export function resolveBMZText(id: number, facts: BMZFacts): string | undefined {
  if (id === BMZ_TEXT.DIFFICULTY_TABLES) return tableLevelsText(facts);
  if (id >= BMZ_TEXT.DIFFICULTY_TABLE && id < BMZ_TEXT.DIFFICULTY_TABLE + DIFFICULTY_TABLE_IDS) {
    return facts.tableLevels?.[id - BMZ_TEXT.DIFFICULTY_TABLE] ?? '';
  }
  const named = (names: readonly string[]): string => names[resolveBMZNumber(id, facts) ?? -1] ?? '';
  switch (id) {
    case BMZ_NUM.HISPEED_MODE:
      return facts.hiSpeed === undefined ? '' : facts.hiSpeed.floating ? 'FHS' : facts.hiSpeed.normal ? 'NHS' : 'CHS';
    case BMZ_NUM.BASE_HISPEED:
      return named(['CHS', 'NHS']);
    case BMZ_NUM.HISPEED_SETTING:
      return named(HISPEED_SETTING_NAMES);
    case BMZ_NUM.RULE:
      return named(RULE_NAMES);
    case BMZ_NUM.LN_POLICY:
      return named(LN_POLICY_NAMES);
    case BMZ_NUM.GRADE_CURRENT:
    case BMZ_NUM.GRADE_NEXT:
    case BMZ_NUM.GRADE_NEAREST:
      return named(GRADE_NAMES);
    default:
      return undefined;
  }
}

function keyModeOps(keyMode: number | undefined, first: number, keys24: number, keys48: number): number[] {
  if (keyMode === 24) return [keys24];
  if (keyMode === 48) return [keys48];
  const index = keyMode !== undefined ? KEY_MODE_ORDER.indexOf(keyMode) : -1;
  return index >= 0 ? [first + index] : [];
}

/** The ops of BMZ's that a screen's facts light. */
export function resolveBMZOps(facts: BMZFacts): number[] {
  const { keyMode, longNoteProfile } = facts;
  const ops: number[] = [BMZ_OP.LEGACY_GRADE_DIFF_NEXT];
  if (facts.hiSpeed?.floating === true) ops.push(BMZ_OP.FLOATING_HISPEED);
  ops.push(...keyModeOps(keyMode, BMZ_OP.KEYMODE_4K, BMZ_OP.KEYMODE_24K, BMZ_OP.KEYMODE_48K));
  if (keyMode !== undefined) {
    if (LANES_WITH_SCRATCH[keyMode] === undefined) ops.push(BMZ_OP.KEYMODE_NO_SCRATCH);
    else ops.push(DOUBLED[keyMode] !== undefined ? BMZ_OP.KEYMODE_SINGLE : BMZ_OP.KEYMODE_DOUBLE);
  }
  ops.push(
    ...keyModeOps(facts.sourceKeyMode, BMZ_OP.SOURCE_KEYMODE_4K, BMZ_OP.SOURCE_KEYMODE_24K, BMZ_OP.SOURCE_KEYMODE_48K),
  );
  if (longNoteProfile !== undefined) {
    const kinds = [0, 1, 2, 3].filter((bit) => (longNoteProfile & (1 << bit)) !== 0);
    ops.push(BMZ_OP.SOURCE_LN_KNOWN, ...kinds.map((bit) => BMZ_OP.SOURCE_LN_UNDEFINED + bit));
    if (kinds.length > 1) ops.push(BMZ_OP.SOURCE_LN_MIXED);
  }
  const rule = ruleIndex(facts);
  if (rule !== undefined) ops.push(BMZ_OP.RULE_BEATORAJA + rule);
  const policy = longNotePolicy(facts);
  if (policy !== undefined) {
    ops.push(BMZ_OP.LN_POLICY_KNOWN, BMZ_OP.LN_POLICY_AUTO_LN + policy);
    ops.push(policy < 3 ? BMZ_OP.LN_POLICY_AUTO : BMZ_OP.LN_POLICY_FORCE);
  }
  const grades = gradesAround(facts);
  if (grades !== undefined) {
    const { current, next, currentDiff, nextDiff } = grades;
    ops.push(BMZ_OP.HAS_GRADE);
    ops.push(nearestIsCurrent(grades) ? BMZ_OP.NEAREST_GRADE_IS_CURRENT : BMZ_OP.NEAREST_GRADE_IS_NEXT);
    if (currentDiff === 0) ops.push(BMZ_OP.ON_GRADE_BORDER);
    if (current !== next && currentDiff === -nextDiff) ops.push(BMZ_OP.GRADES_EQUALLY_NEAR);
  }
  if (facts.firstPlay === true) ops.push(BMZ_OP.FIRST_PLAY);
  if (tableLevelsText(facts) !== '') ops.push(BMZ_OP.DIFFICULTY_TABLES_VISIBLE);
  return ops;
}
