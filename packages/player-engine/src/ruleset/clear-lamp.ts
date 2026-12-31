import type { CourseGaugeId, GaugeId, SingleGaugeId } from './gauge-id.ts';
import type { GaugeType } from './gauge-type.ts';
import { isRulesetId, type RulesetId } from './ruleset-id.ts';

/**
 * Clear lamps, worst first: not played, failed, the clears below EASY (ASSIST EASY, LIGHT ASSIST EASY), the gauge a play
 * cleared on (EASY … EX HARD), FULL COMBO (every note judged GOOD or better), PERFECT (GREAT or better) and MAX (every
 * note a PGREAT). This is the lamps' order: a later lamp is better ({@link compareClearLamps}). Each judge ruleset awards
 * its own subset: LR2 and That-Which-Must-Not-Be-Named stop at FULL COMBO, LR2 has no ASSIST EASY, LIGHT ASSIST EASY or
 * EX HARD, beatoraja goes up to MAX.
 *
 * - ASSIST EASY: beatoraja's `ClearType.AssistEasy` (a clear with an ASSIST-level option) and That-Which-Must-Not-Be-Named's
 *   ASSIST CLEAR (its ASSISTED EASY gauge, and an assist option under its rules).
 * - LIGHT ASSIST EASY: beatoraja's `ClearType.LightAssistEasy`, the ASSIST EASY gauge's clear and a clear with a
 *   LIGHT_ASSIST-level option (beatoraja 0.8.9 `ClearType`, `BMSPlayer.createScoreData`).
 */
export const CLEAR_LAMPS = [
  'NO_PLAY',
  'FAILED',
  'ASSIST_EASY',
  'LIGHT_ASSIST_EASY',
  'EASY',
  'NORMAL',
  'HARD',
  'EX_HARD',
  'FULL_COMBO',
  'PERFECT',
  'MAX',
] as const;

/** The class of clear a play earned, or a best record's best one (see {@link CLEAR_LAMPS}). */
export type ClearLamp = (typeof CLEAR_LAMPS)[number];

/**
 * Each lamp's stored rank, the number the Scoreboard stores it as. The table is append-only: a new lamp takes the next
 * free rank, so a stored rank never changes meaning. Ranks 0-9 are the lamps that predate LIGHT ASSIST EASY, which took
 * 10 (#603). A stored rank names a lamp; it is not an order.
 */
const CLEAR_LAMP_RANKS: Readonly<Record<ClearLamp, number>> = {
  NO_PLAY: 0,
  FAILED: 1,
  ASSIST_EASY: 2,
  EASY: 3,
  NORMAL: 4,
  HARD: 5,
  EX_HARD: 6,
  FULL_COMBO: 7,
  PERFECT: 8,
  MAX: 9,
  LIGHT_ASSIST_EASY: 10,
};

const LAMPS_BY_RANK: ReadonlyMap<number, ClearLamp> = new Map(
  Object.entries(CLEAR_LAMP_RANKS).map(([lamp, rank]) => [rank, lamp as ClearLamp]),
);

/** Whether `value` names a clear lamp. */
export function isClearLamp(value: unknown): value is ClearLamp {
  return typeof value === 'string' && (CLEAR_LAMPS as readonly string[]).includes(value);
}

/**
 * The stored rank of `lamp`: `NO_PLAY` 0 … `MAX` 9 and `LIGHT_ASSIST_EASY` 10. The ranks are append-only, so a stored rank
 * keeps its lamp; they are not an order ({@link compareClearLampRanks} orders them). An unknown lamp ranks 0.
 */
export function clearLampRank(lamp: ClearLamp): number {
  return CLEAR_LAMP_RANKS[lamp] ?? 0;
}

/** The lamp of a stored {@link clearLampRank}, or `undefined` for a rank no lamp has. */
export function clearLampAtRank(rank: number): ClearLamp | undefined {
  return Number.isInteger(rank) ? LAMPS_BY_RANK.get(rank) : undefined;
}

/** The position of `lamp` in the lamp order ({@link CLEAR_LAMPS}): higher is better. An unknown lamp is 0. */
export function clearLampOrder(lamp: ClearLamp): number {
  return Math.max(0, CLEAR_LAMPS.indexOf(lamp));
}

/** Negative when `a` is the worse lamp, positive when it is the better one, 0 when they are the same. */
export function compareClearLamps(a: ClearLamp, b: ClearLamp): number {
  return clearLampOrder(a) - clearLampOrder(b);
}

/** {@link compareClearLamps} for two stored ranks; a rank no lamp has orders as `NO_PLAY`. */
export function compareClearLampRanks(a: number, b: number): number {
  return compareClearLamps(clearLampAtRank(a) ?? 'NO_PLAY', clearLampAtRank(b) ?? 'NO_PLAY');
}

/** The better of two lamps; `current` on a tie. */
export function betterClearLamp(current: ClearLamp, candidate: ClearLamp): ClearLamp {
  return compareClearLamps(candidate, current) > 0 ? candidate : current;
}

/** The best lamp of each ruleset ({@link topClearLamp}). */
const TOP_CLEAR_LAMPS: Readonly<Record<RulesetId, ClearLamp>> = {
  lr2: 'FULL_COMBO',
  beatoraja: 'MAX',
  dx: 'FULL_COMBO',
  // plugout's lamps end at PERFECT (0x43a7d0).
  plugout: 'PERFECT',
};

/**
 * The best lamp a judge ruleset awards: LR2 and That-Which-Must-Not-Be-Named stop at FULL COMBO (they have no PERFECT or MAX lamp); beatoraja,
 * and a ruleset this does not know, go up to MAX.
 */
export function topClearLamp(ruleset: string | undefined): ClearLamp {
  return isRulesetId(ruleset) ? TOP_CLEAR_LAMPS[ruleset] : 'MAX';
}

/**
 * The lamp a cleared single play earns from its gauge, by the gauge ids the rulesets use (`GROOVE` / `EASY` / `HARD` /
 * `DEATH` under LR2, `ASSIST-EASY` / `EASY` / `NORMAL` / `HARD` / `EX-HARD` / `HAZARD` under beatoraja,
 * `ASSISTED-EASY` … under That-Which-Must-Not-Be-Named, the EX variants under plugout). Ruleset-specific exceptions are
 * in {@link SINGLE_GAUGE_LAMPS}.
 */
const GAUGE_LAMPS: Readonly<Record<SingleGaugeId, ClearLamp>> = {
  // beatoraja 0.8.9 `ClearType`: the ASSIST EASY gauge (gauge type 0) clears on LightAssistEasy.
  'ASSIST-EASY': 'LIGHT_ASSIST_EASY',
  // That-Which-Must-Not-Be-Named's ASSISTED EASY gauge clears on its own lamp below EASY.
  'ASSISTED-EASY': 'ASSIST_EASY',
  EASY: 'EASY',
  GROOVE: 'NORMAL',
  NORMAL: 'NORMAL',
  HARD: 'HARD',
  'P-ATTACK': 'HARD',
  'G-ATTACK': 'HARD',
  'EX-HARD': 'EX_HARD',
  DEATH: 'EX_HARD',
  'DEATH-CORRECTED': 'EX_HARD',
  HAZARD: 'EX_HARD',
  'EX-NORMAL': 'NORMAL',
  'EX-EASY': 'EASY',
  'EX-HAZARD': 'PERFECT',
};

/**
 * Course gauges → the lamp a course run's clear earns, before the full-combo lamps: beatoraja's class gauges (CLASS
 * NORMAL, EXCLASS HARD, EXHARDCLASS EX HARD), LR2's course gauges for a ruleset the course rule does not know, and
 * plugout's, which are lamped as the single-play gauges they come from.
 */
const COURSE_GAUGE_LAMPS: Readonly<Record<CourseGaugeId, ClearLamp>> = {
  CLASS: 'NORMAL',
  EXCLASS: 'HARD',
  EXHARDCLASS: 'EX_HARD',
  GRADE: 'NORMAL',
  'GRADE-EASY': 'EASY',
  'GRADE-HARD': 'HARD',
  'GRADE-DEATH': 'HARD',
  'GRADE-HAZARD': 'FULL_COMBO',
  'GRADE-EX-HARD': 'HARD',
  'GRADE-EX-HAZARD': 'PERFECT',
  COURSE: 'NORMAL',
  'COURSE-EASY': 'EASY',
  'COURSE-HARD': 'HARD',
  'COURSE-DEATH': 'HARD',
  'COURSE-HAZARD': 'FULL_COMBO',
  'COURSE-EX-HARD': 'HARD',
  'COURSE-EX-HAZARD': 'PERFECT',
};

/**
 * plugout's gauge lamps (0x43a7d0): NORMAL CLEAR, EASY CLEAR, HARD CLEAR, and FULLCOMBO for a HAZARD clear (PERFECT for
 * EXHAZARD); an EX gauge clears on its type's lamp. It has no EX HARD lamp.
 */
const PLUGOUT_GAUGE_LAMPS: Readonly<Record<GaugeId, ClearLamp>> = {
  ...GAUGE_LAMPS,
  ...COURSE_GAUGE_LAMPS,
  'EX-HARD': 'HARD',
  HAZARD: 'FULL_COMBO',
};

/**
 * The single-play gauge lamps of each ruleset. LR2 awards HARD only for its HARD-family gauges and NORMAL for every other
 * one but EASY, so a DEATH clear is NORMAL there (OpenLR2 `LR2f.cpp` L2593-L2600, LR2body.exe CheckClear @0x405da0).
 * beatoraja maps HAZARD (gauge type 5) to FULL COMBO in `ClearType`.
 */
const SINGLE_GAUGE_LAMPS: Readonly<Record<RulesetId, Readonly<Partial<Record<GaugeId, ClearLamp>>>>> = {
  lr2: { ...GAUGE_LAMPS, DEATH: 'NORMAL', 'DEATH-CORRECTED': 'NORMAL' },
  beatoraja: { ...GAUGE_LAMPS, HAZARD: 'FULL_COMBO' },
  dx: GAUGE_LAMPS,
  plugout: PLUGOUT_GAUGE_LAMPS,
};

/** The lamp `lamps` gives a gauge id (any case), or `undefined` for a gauge it does not have. */
function lampOfGauge(lamps: Readonly<Partial<Record<GaugeId, ClearLamp>>>, id: string | undefined) {
  return id === undefined ? undefined : lamps[id.toUpperCase() as GaugeId];
}

/**
 * The lamp a cleared single play earns from its gauge (a ruleset gauge id, any case), before the full-combo lamps:
 * `NORMAL` for a gauge the ruleset's table does not know, and the shared table for a ruleset this does not know.
 */
function gaugeClearLamp(gauge: string | undefined, ruleset: string | undefined): ClearLamp {
  return lampOfGauge(isRulesetId(ruleset) ? SINGLE_GAUGE_LAMPS[ruleset] : GAUGE_LAMPS, gauge) ?? 'NORMAL';
}

/**
 * The lamp a cleared course run earns from its gauge. LR2's follows the player's gauge pick (option 3 EASY → EASY, HARD
 * → HARD, anything else NORMAL: LR2 awards HARD only for its HARD-family gauges, so a DEATH clear is NORMAL,
 * LR2body.exe CheckCourseClear @0x4086d0); beatoraja's follows the class gauge the run played on.
 */
function courseGaugeClearLamp(gauge: string, ruleset: string, gaugeType: GaugeType): ClearLamp {
  if (!isRulesetId(ruleset)) return lampOfGauge(COURSE_GAUGE_LAMPS, gauge) ?? 'NORMAL';
  switch (ruleset) {
    case 'lr2':
      // LR2 resets EASY and G.ATTACK to GROOVE when a grade course starts.
      if (gauge === 'GRADE' && (gaugeType === 'EASY' || gaugeType === 'G-ATTACK')) return 'NORMAL';
      return gaugeType === 'EASY'
        ? 'EASY'
        : gaugeType === 'HARD' || gaugeType === 'P-ATTACK' || gaugeType === 'G-ATTACK'
          ? 'HARD'
          : 'NORMAL';
    case 'beatoraja':
    case 'dx':
      return lampOfGauge(COURSE_GAUGE_LAMPS, gauge) ?? 'NORMAL';
    case 'plugout':
      return lampOfGauge(PLUGOUT_GAUGE_LAMPS, gauge) ?? 'NORMAL';
  }
}

/**
 * The one clear-lamp rule. A run that did not clear is FAILED whatever its judgments. A cleared full combo is FULL
 * COMBO, PERFECT without a GOOD and MAX with nothing but PGREATs; any other clear takes the lamp of its gauge. The lamp
 * is then kept to the ruleset's own set: no better than `top`.
 */
function finishClearLamp(play: {
  top: ClearLamp;
  cleared: boolean;
  gaugeLamp: ClearLamp;
  fullCombo: boolean;
  great: number;
  good: number;
}): ClearLamp {
  if (!play.cleared) return 'FAILED';
  const lamp: ClearLamp = !play.fullCombo
    ? play.gaugeLamp
    : play.good > 0
      ? 'FULL_COMBO'
      : play.great > 0
        ? 'PERFECT'
        : 'MAX';
  return compareClearLamps(lamp, play.top) > 0 ? play.top : lamp;
}

/**
 * Whether a play is a full combo: it has notes and judged every one of them GOOD or better. A play that stopped before
 * its last note is none. The play's own verdict (`fullCombo`) stands where the counts cannot tell: in a mode that breaks
 * combo on empty POOR, and on a chart with `#CONDITIONAL` blocks, where `total` counts the `#DEFAULT` branches and not
 * the notes played.
 */
export function isFullCombo(score: {
  total: number;
  perfect: number;
  great: number;
  good: number;
  fullCombo?: boolean;
}): boolean {
  return score.fullCombo ?? (score.total > 0 && score.perfect + score.great + score.good >= score.total);
}

/**
 * Whether a combo of `combo` makes the play a full combo: it covers every note. A running play goes by its combo and not
 * by its counts, which on 9 KEY may hold a BAD on a note hit afterwards, and which do not tell that an empty POOR cut the
 * combo. The play's own verdict (`fullCombo`) stands where `total` is not the notes played, as in {@link isFullCombo}.
 */
export function reachesFullCombo(play: {
  readonly total: number;
  readonly combo: number;
  readonly fullCombo?: boolean | undefined;
}): boolean {
  return play.fullCombo ?? (play.total > 0 && play.combo >= play.total);
}

/** What the clear lamp of a single play is read from. */
export interface PlayClearLampFacts {
  /** The judge ruleset the play ran under (`lr2`, `beatoraja`, `dx`); an unknown or missing value uses the shared defaults. */
  ruleset?: string;
  /** The ruleset's verdict on the gauge the play ended on. */
  cleared: boolean;
  /** The gauge the play ran on, by its source's gauge id (`GROOVE`, `HARD`, `EX-HARD`, …); none counts as NORMAL. */
  gauge?: string;
  /**
   * The source whose gauge that is, when it is not the judge ruleset's own (`lr2:HARD` under beatoraja judging, #1171).
   * The gauge's lamp follows its source; the full-combo lamps and the top lamp stay the judge ruleset's.
   */
  gaugeSource?: string;
  /** The judgments over the ruleset's `total` judgment notes (PGREATs are `perfect`). */
  score: { total: number; perfect: number; great: number; good: number; fullCombo?: boolean; emptyPoor?: number };
}

/**
 * The clear lamp of a single play: FAILED when its gauge did not clear, FULL COMBO / PERFECT / MAX for a cleared full
 * combo ({@link isFullCombo}), else the lamp of the gauge it cleared on, kept to the judge ruleset's own lamps: under
 * LR2 and That-Which-Must-Not-Be-Named a full combo is the top lamp. LR2 awards it before the gauge check; a DEATH clear is NORMAL.
 */
export function resolveClearLamp(play: PlayClearLampFacts): ClearLamp {
  const fullCombo = isFullCombo(play.score);
  // LR2 CheckClear (0x405da4–0x405dc9) returns FULL COMBO before inspecting the gauge.
  if (play.ruleset === 'lr2' && fullCombo) return 'FULL_COMBO';
  const lamp = finishClearLamp({
    top: topClearLamp(play.ruleset),
    cleared: play.cleared,
    gaugeLamp: gaugeClearLamp(play.gauge, play.gaugeSource ?? play.ruleset),
    fullCombo,
    great: play.score.great,
    good: play.score.good,
  });
  // plugout's PERFECT also needs no empty POOR; with one it is a FULLCOMBO.
  return play.ruleset === 'plugout' && lamp === 'PERFECT' && (play.score.emptyPoor ?? 0) > 0 ? 'FULL_COMBO' : lamp;
}

/** What the clear lamp of a course run is read from. */
export interface CourseClearLampFacts {
  /** The judge ruleset the run was judged under; a ruleset this does not know stops at FULL COMBO. */
  ruleset: string;
  /** Whether the run cleared: every stage reached and the last one's gauge cleared. */
  cleared: boolean;
  /** The course gauge the run ended on (`GRADE`, `COURSE-HARD`, `CLASS`, …). */
  gauge: string;
  /** The source whose course gauge that is, when it is not the judge ruleset's own (#1171). */
  gaugeSource?: string;
  /** The gauge the player picked: LR2's course lamps follow it. */
  gaugeType: GaugeType;
  /** Judgment notes over every stage of the course, reached or not. */
  noteCount: number;
  /** The course-wide max combo. */
  maxCombo: number;
  /** The run's own verdict, where `noteCount` cannot tell ({@link isFullCombo}). */
  fullCombo?: boolean;
  /** The judgments summed over the stages played. */
  judge: { great: number; good: number };
}

/**
 * The clear lamp of a course run (LR2 `CheckCourseClear`, beatoraja `MusicResult`): FAILED when it did not clear; a FULL
 * COMBO when the course max combo covers every note (Σ notes == course max combo, as both check), PERFECT without a GOOD
 * and MAX with only PGREATs; otherwise the lamp of its gauge — LR2's by the gauge picked, beatoraja's and That-Which-Must-Not-Be-Named's by the
 * class gauge. Kept to the ruleset's own lamps, with FULL COMBO the top lamp for a ruleset this does not know.
 */
export function resolveCourseClearLamp(run: CourseClearLampFacts): ClearLamp {
  return finishClearLamp({
    top: isRulesetId(run.ruleset) ? topClearLamp(run.ruleset) : 'FULL_COMBO',
    cleared: run.cleared,
    gaugeLamp: courseGaugeClearLamp(run.gauge, run.gaugeSource ?? run.ruleset, run.gaugeType),
    fullCombo: reachesFullCombo({ total: run.noteCount, combo: run.maxCombo, fullCombo: run.fullCombo }),
    great: run.judge.great,
    good: run.judge.good,
  });
}

/**
 * BP (miss count): BADs, missed POORs and empty POORs, as LR2 and beatoraja count it (LR2 adds an empty POOR to its POOR
 * count, LR2body.exe ApplyJudgeNote @0x4061f1), plus `unjudgedNotes`: the notes a play or course stage that failed or
 * was given up mid-way, or a course run's unreached stages, never judged, which LR2 and beatoraja count in BP (OpenLR2
 * L9111-L9113 and L9436-L9439, beatoraja `BMSPlayer` L915).
 */
export function resolveMissCount(judge: { bad: number; poor: number; emptyPoor: number }, unjudgedNotes = 0): number {
  return judge.bad + judge.poor + judge.emptyPoor + Math.max(0, unjudgedNotes);
}
