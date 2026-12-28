import { qualifyGaugePick, splitGaugePick, type GaugePick } from '../ruleset/gauge-type.ts';
import type { ReplayCourseStage } from '../replay/format.ts';
import type { BattleMode } from '../core/battle-mode.ts';
import type { LongNoteOverride } from '../core/long-note-override.ts';
import type { CourseConstraint, CourseDefinition } from './definition.ts';
import { optionValueName, type QualifiedOptionValue } from '../ruleset/option-source.ts';

/*
 * The rules a course sets for each of its stages: the course settings the engine plays a stage under, the lane options
 * it allows, the hi-speed lock and LR2's GRADE resets. The long-note constraint is `applyCourseLongNoteConstraint`.
 */

const GAUGE_SETS = { gauge_lr2: 'lr2', gauge_5k: '5k', gauge_7k: '7k', gauge_9k: '9k', gauge_24k: '24k' } as const;

/** The course settings every stage plays under (`PlayerOptions.course` without the carried-in state). */
export function resolveCourseStageSettings(definition: CourseDefinition): Omit<ReplayCourseStage, 'carryIn'> {
  const settings: Omit<ReplayCourseStage, 'carryIn'> = { kind: definition.kind };
  for (const constraint of definition.constraints) {
    if (Object.hasOwn(GAUGE_SETS, constraint)) settings.gaugeSet = GAUGE_SETS[constraint as keyof typeof GAUGE_SETS];
    if (constraint === 'no_good') settings.judge = 'no-good';
    if (constraint === 'no_great') settings.judge = 'no-great';
  }
  return settings;
}

/** The lane options a host offers, as the select screen names them; S-RANDOM and CONVERGE may carry a source. */
export type CourseLaneOption =
  | QualifiedOptionValue<'S-RANDOM' | 'CONVERGE'>
  | 'OFF'
  | 'MIRROR'
  | 'RANDOM'
  | 'R-RANDOM'
  | 'S-RANDOM'
  | 'SPIRAL'
  | 'H-RANDOM'
  | 'ALL-SCR'
  | 'RANDOM-EX'
  | 'S-RANDOM-EX'
  // nanasigroove's, which only a chart's `774:RANDOM_RANDOM+` selects (#1244).
  | 'RANDOM+'
  | 'RANDOM_PLAYABLE'
  | 'S_RANDOM_PLAYABLE'
  | 'CONVERGE'
  | 'SCATTER'
  | 'SCATTER-CORRECTED'
  | 'S-RANDOM-CORRECTED'
  | 'CONVERGE-CORRECTED'
  | 'SYNCHRONIZE-RANDOM'
  | 'SYMMETRY-RANDOM';

/** The lane options of a play: each side's lane option and DP FLIP. */
export interface CourseLaneOptions {
  random1P: CourseLaneOption;
  random2P: CourseLaneOption;
  dpFlip: boolean;
}

/** beatoraja's random options up to index 5 (`grade_random` keeps them): OFF, MIRROR, RANDOM, R-RANDOM S-RANDOM and SPIRAL here. */
function isPlainRandomFamily(option: CourseLaneOption): boolean {
  return ['OFF', 'MIRROR', 'RANDOM', 'R-RANDOM', 'S-RANDOM', 'SPIRAL'].includes(optionValueName(option));
}

/**
 * The lane options a course allows in place of the ones the player picked (beatoraja `MusicSelector._readCourse`):
 *
 * - `grade` turns both sides and DP FLIP off;
 * - `grade_mirror` keeps a 1P MIRROR and then plays 2P on MIRROR with FLIP on; any other 1P pick turns both sides and
 *   FLIP off;
 * - `grade_random` keeps the plain random family (beatoraja's options up to index 5: MIRROR, RANDOM, S-RANDOM here) on
 *   each side, turns anything else off, and leaves FLIP alone.
 *
 * A course without a lane-option constraint keeps the picks.
 */
export function resolveCourseLaneOptions(
  constraints: readonly CourseConstraint[],
  picked: CourseLaneOptions,
): CourseLaneOptions {
  const off: CourseLaneOptions = { random1P: 'OFF', random2P: 'OFF', dpFlip: false };
  if (constraints.includes('grade')) return off;
  if (constraints.includes('grade_mirror')) {
    return picked.random1P === 'MIRROR' ? { random1P: 'MIRROR', random2P: 'MIRROR', dpFlip: true } : off;
  }
  if (constraints.includes('grade_random')) {
    return {
      random1P: isPlainRandomFamily(picked.random1P) ? picked.random1P : 'OFF',
      random2P: isPlainRandomFamily(picked.random2P) ? picked.random2P : 'OFF',
      dpFlip: picked.dpFlip,
    };
  }
  return { ...picked };
}

/**
 * The Long Note Override a course allows: the player's, or `AUTO` in a course that sets its long notes itself (`ln` /
 * `cn` / `hcn`), whose stages play the course's kinds. Be-Music's rule: neither LR2 nor beatoraja has the option.
 */
export function resolveCourseLongNoteOverride(
  constraints: readonly CourseConstraint[],
  picked: LongNoteOverride,
): LongNoteOverride {
  return constraints.includes('ln') || constraints.includes('cn') || constraints.includes('hcn') ? 'AUTO' : picked;
}

/**
 * Whether a course is an LR2 GRADE course: one read from a `.lr2crs` file or made with the course maker. LR2 resets
 * the player's play options when such a course starts ({@link resolveLR2GradeCoursePlaySettings}); a difficulty
 * table's grade or a beatoraja course is not one.
 */
export function isLR2GradeCourse(definition: Pick<CourseDefinition, 'kind' | 'source'>): boolean {
  return definition.kind === 'grade' && definition.source.format === 'lr2crs';
}

/** The play settings LR2 resets when a GRADE course starts. */
export interface LR2GradeResetSettings {
  /** The gauge pick, bare or qualified with its source (`lr2:EASY`). */
  gauge: GaugePick;
  /** Each side's lane cover, as the select screen names it. */
  hiddenSudden1P: 'OFF' | 'HIDDEN' | 'SUDDEN' | 'HID+SUD';
  hiddenSudden2P: 'OFF' | 'HIDDEN' | 'SUDDEN' | 'HID+SUD';
  autoScratch1P: boolean;
  autoScratch2P: boolean;
  dpFlip: boolean;
  /** The play tempo (1 = the chart's own). */
  tempo: number;
  battleMode?: BattleMode;
  lr2ExtraMode?: boolean;
  lr2ExtraLevel?: number;
  lr2AddNotes?: number;
  lr2Loudness?: number;
  lr2Gambol?: 0 | 1 | 2;
  lr2SideJump?: number;
  lr2SpiralEffect?: number;
  lr2Wave?: number;
  lr2SinCurve?: number;
  lr2Nabeatsu?: number;
  lr2Heartbeat?: number;
  lr2Char?: number;
  lr2Tornado?: number;
  lr2Earthquake?: number;
  lr2Acceleration?: 'OFF' | 'ACCELERATION' | 'DECELERATION' | 'RANDOM';
}

/**
 * The value each option is left with when an LR2 GRADE course starts (OpenLR2 `Main.cpp` L1124-L1170). The gauge is not
 * listed: only EASY and G-ATTACK are changed. LR2 leaves ADD MINES, ADD LONGNOTES and SUPERLOOP on.
 */
const LR2_GRADE_RESETS = {
  hiddenSudden1P: 'OFF',
  hiddenSudden2P: 'OFF',
  autoScratch1P: false,
  autoScratch2P: false,
  dpFlip: false,
  tempo: 1,
  battleMode: 'OFF',
  lr2ExtraMode: false,
  lr2ExtraLevel: 0,
  lr2AddNotes: 0,
  lr2Loudness: 0,
  lr2Gambol: 0,
  lr2SideJump: 0,
  lr2SpiralEffect: 0,
  lr2Wave: 0,
  lr2SinCurve: 0,
  lr2Nabeatsu: 0,
  lr2Heartbeat: 0,
  lr2Char: 0,
  lr2Tornado: 0,
  lr2Earthquake: 0,
  lr2Acceleration: 'OFF',
} as const satisfies Required<Omit<LR2GradeResetSettings, 'gauge'>>;

/**
 * The settings an LR2 GRADE course plays its stages with (OpenLR2 `Main.cpp` M1124-M1170, which LR2 applies when the
 * course starts): EASY and G.ATTACK gauge picks play on GROOVE, a source-qualified one on its own source's
 * (`beatoraja:EASY` on `beatoraja:GROOVE`; the reset reads the gauge type, a Be-Music choice no reference defines);
 * HIDDEN / SUDDEN, the assists (auto scratch), DP FLIP, the play tempo (LR2's pitch), every BATTLE mode, EXTRA MODE and
 * the mania options LR2 resets are turned off. Only the settings given are reset. A course that is not an LR2 GRADE
 * course ({@link isLR2GradeCourse}) keeps the settings. The lane options are reset by the course's `grade` constraint
 * ({@link resolveCourseLaneOptions}). LR2 writes the resets into its config; a host applies them to the course's
 * stages only, so the player's own settings come back afterwards.
 */
export function resolveLR2GradeCoursePlaySettings<T extends Partial<LR2GradeResetSettings>>(
  definition: Pick<CourseDefinition, 'kind' | 'source'>,
  settings: T,
): T {
  // Spread over `settings` so the other fields a host carries along pass through.
  if (!isLR2GradeCourse(definition)) return settings;
  return resetLR2GradePlaySettings({ ...settings });
}

function resetLR2GradePlaySettings<T extends Partial<LR2GradeResetSettings>>(settings: T): T {
  for (const key of Object.keys(LR2_GRADE_RESETS) as Array<keyof typeof LR2_GRADE_RESETS>) {
    if (settings[key] !== undefined) Object.assign(settings, { [key]: LR2_GRADE_RESETS[key] });
  }
  if (settings.gauge === undefined) return settings;
  // A bare pick, the common case, needs no split.
  const pick = settings.gauge.includes(':') ? splitGaugePick(settings.gauge) : undefined;
  const type = pick?.type ?? settings.gauge;
  const reset = type === 'EASY' || type === 'G-ATTACK';
  if (reset) settings.gauge = pick?.source === undefined ? 'GROOVE' : qualifyGaugePick(pick.source, 'GROOVE');
  return settings;
}

/** Whether the course forbids changing the hi-speed during play (`no_speed`). */
export function isCourseHiSpeedLocked(constraints: readonly CourseConstraint[]): boolean {
  return constraints.includes('no_speed');
}

/** The player's picks a course may override for a stage: the lane options and what LR2 resets on a GRADE course. */
export interface CourseStagePlaySettings extends CourseLaneOptions, LR2GradeResetSettings {
  lr2RandomScratch1P?: boolean;
  lr2RandomScratch2P?: boolean;
}

/**
 * The settings a stage plays with in place of the player's picks: the lane options the course allows
 * ({@link resolveCourseLaneOptions}), then, on an LR2 GRADE course, LR2's resets ({@link resolveLR2GradeCoursePlaySettings}:
 * EASY gauge to GROOVE; HIDDEN / SUDDEN, auto scratch, FLIP, BATTLE and the tempo off). The other fields a host carries along
 * pass through. The player's own settings are left as they are, so they come back after the course.
 */
export function resolveCourseStagePlaySettings<T extends CourseStagePlaySettings>(
  definition: Pick<CourseDefinition, 'kind' | 'source' | 'constraints'>,
  picked: T,
): T {
  const allowScratchRandom = !definition.constraints.some(
    (constraint) => constraint === 'grade' || constraint === 'grade_mirror' || constraint === 'grade_random',
  );
  const settings = { ...picked };
  if (picked.lr2RandomScratch1P !== undefined)
    settings.lr2RandomScratch1P = allowScratchRandom && picked.lr2RandomScratch1P;
  if (picked.lr2RandomScratch2P !== undefined)
    settings.lr2RandomScratch2P = allowScratchRandom && picked.lr2RandomScratch2P;
  if (!allowScratchRandom) Object.assign(settings, resolveCourseLaneOptions(definition.constraints, picked));
  return isLR2GradeCourse(definition) ? resetLR2GradePlaySettings(settings) : settings;
}
