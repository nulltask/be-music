import { isBmsonRecoveryDisabled, type BmsonTotalMode } from './bmson-total.ts';
import { applyChartGaugeModifiers, applyChartJudgeModifiers, type ChartJudgeModifiers } from './chart-judge.ts';
import { applyCustomJudgeTables, type BeatorajaCustomJudge } from './custom-judge.ts';
import { BEATORAJA_MODES, resolveBeatorajaMode } from './beatoraja-windows.ts';
import {
  mapGaugeValues,
  resolveDXGauge,
  resolveBeatorajaDefaultTotal,
  resolveBeatorajaGauge,
  resolveBeatorajaGaugeCategory,
  resolveLR2DefaultTotal,
  resolveLR2Gauge,
  resolveLR2HardDamageMultiplier,
  type BeatorajaGaugeCategory,
  type GaugeSpec,
} from './gauge-tables.ts';
import type { GaugeAutoShift, GaugeShiftBottom } from './gauge-type.ts';
import { resolveGaugeShiftBottomIndex, resolveGaugeShiftFallbackId, resolveGaugeShiftLadder } from './gauge-shift.ts';
import {
  BEATORAJA_PRACTICE_GAUGE_TYPES,
  isPracticeGaugeType,
  practiceReadsTotal,
  resolveDefaultPracticeGauge,
  splitPracticeGaugePick,
  type PracticeGaugePick,
} from './practice-gauge.ts';
import {
  bmsExRankValueToJudgeRankPercent,
  resolveBMSJudgeWindowsMsForExRankValue,
  resolveBMSJudgeWindowsMsForPercent,
  resolveBMSRankJudgeRankPercent,
  resolveLR2GambolWindowsMs,
  resolveLR2NonstopRankWindowsMs,
  type LR2GambolLevel,
  type JudgeWindowsMs,
  resolveExRankValue,
  resolveJudgeRankPercent,
} from '../core/judge-window.ts';
import {
  applyCourseJudgeConstraint,
  resolveClassGauge,
  resolveCourseGauge,
  resolveCourseGaugeId,
  type RulesetCourseOptions,
} from './course.ts';
import {
  countBaseNotes,
  countJudgmentUnits,
  withoutRulesetNotes,
  type RulesetChartFacts,
  type RulesetNoteCounts,
} from './facts.ts';
import type { GaugeId } from './gauge-id.ts';
import { DEFAULT_LONG_NOTE_TICK, type LongNoteTickRule } from './long-note.ts';
import { resolvePlugoutDefaultTotal, resolvePlugoutGauge, resolvePlugoutGaugeId } from './plugout.ts';
import { resolvePlugoutRuleset } from './plugout-ruleset.ts';
import { isRulesetId, type RulesetId } from './ruleset-id.ts';

/**
 * The tables of the judge rulesets.
 *
 * Every numeric constant here was read from primary sources (2026-08 HEAD):
 * - beatoraja: `exch-bms2/beatoraja` — `play/JudgeProperty.java`, `play/JudgeAlgorithm.java`,
 *   `play/JudgeManager.java`, `play/GaugeProperty.java`, `play/GrooveGauge.java`, `play/BMSPlayerRule.java`.
 * - LR2: `wcko87/lr2oraja` / `seraxis/lr2oraja-endlessdream` (`JudgeProperty.LR2`, `JudgeWindowRule.LR2`,
 *   `GaugeProperty` LR2 variants with `death = 2` / guts `{32, 0.6}`) cross-checked against
 *   the OpenLR2 transcription (`GOMazk/OpenLR2` — `Scene04_Play.cpp`, `LR2_bmsload.cpp`,
 *   `LR2f.cpp` ProcSinglenote for the forward BAD re-judge chain).
 * - That-Which-Must-Not-Be-Named: community measurements (https://iidx.org compendium; dbm_capture / leisurely1 measurements). That-Which-Must-Not-Be-Named internals are
 *   not public — those values are the current community consensus, not vendor data.
 *
 * Window convention (borrowed from beatoraja): `dmTimeUs = noteTimeUs - inputTimeUs`, so POSITIVE deltas are
 * EARLY (FAST) presses. A window is a `[lateBoundUs, earlyBoundUs]` pair with `lateBoundUs <= 0 <= earlyBoundUs`
 * (except the LR2 empty-POOR window, which is early-only).
 */

export { isRulesetId, RULESET_IDS, type RulesetId } from './ruleset-id.ts';
export {
  resolveDXGaugeUnit,
  resolveBeatorajaDefaultTotal,
  resolveBeatorajaHardRecoverMultiplier,
  resolveLR2DefaultTotal,
  resolveLR2HardDamageMultiplier,
  type BeatorajaGaugeCategory,
  type GaugeGutsStep,
  type GaugeSpec,
} from './gauge-tables.ts';

export type WindowPairUs = readonly [number, number];

export interface JudgeWindowSetUs {
  /** PGREAT / GREAT / GOOD / BAD windows, inner to outer. */
  judges: readonly [WindowPairUs, WindowPairUs, WindowPairUs, WindowPairUs];
  /** Empty-POOR (空POOR) window, or undefined when the context has none (long-note ends). */
  ms?: WindowPairUs;
}

export interface RulesetWindowTables {
  note: JudgeWindowSetUs;
  scratch: JudgeWindowSetUs;
  longNoteEnd: JudgeWindowSetUs;
  longScratchEnd: JudgeWindowSetUs;
}

export type BeatorajaJudgeAlgorithm = 'combo' | 'duration' | 'lowest' | 'score';

/**
 * When a mine detonates.
 *
 * - `'press-ahead-or-hold'` — LR2beta3 takes the objects of a lane one at a time, in time order. While a mine is the
 *   lane's next object, a press goes to it alone: it sets the mine off strictly inside the GREAT window and does nothing
 *   otherwise. A mine also goes off when its lane is held as it crosses the line, or, while a note before it is still to
 *   be judged, as that note leaves the lane. Hits count as POOR without changing combo or EX-SCORE.
 *   That-Which-Must-Not-Be-Named has no mines, so its ruleset imports this policy whole, reading the reach on its own
 *   GREAT window (#1169).
 * - `'hold'` — beatoraja (`JudgeManager` L244): the key is down at the moment the mine crosses the line; a press
 *   shortly before or after does nothing.
 */
export type MineTrigger = 'press-ahead-or-hold' | 'hold';

/**
 * How an LN (long-note mode 1) let go before its tail is judged. The LN's single judgment is otherwise the head's,
 * confirmed when the tail is reached.
 *
 * - `'head-unless-beyond-good'` — LR2 (OpenLR2 `ProcLongnote`, `LR2f.cpp:7612-7621`): a release more than the GOOD
 *   window before the tail is a BAD; a later one keeps the head's judgment.
 * - `'worse-of-head-and-tail'` — beatoraja (`JudgeManager` L533-545): the release is judged against the long-note-end
 *   windows and the LN takes the worse of that and the head; when that is BAD or worse and the release came before
 *   the tail, it is a BAD.
 */
export type LNEarlyReleaseRule = 'head-unless-beyond-good' | 'worse-of-head-and-tail';

/**
 * What a press does on a lane whose long note is being held (a second key bound to the lane, such as the turntable's
 * other direction). It never judges another note on that lane: the lane's current note is the long note.
 *
 * - `'rejudge-head-or-empty-poor'` — LR2 (OpenLR2 `ProcLongnote`, `LR2f.cpp:7547-7590`): a press within the BAD window of
 *   the LN's head judges the head again; any other press is an empty POOR.
 * - `'ignore'` — beatoraja (`JudgeManager` L355-377): a re-press during the hold, judging nothing. That-Which-Must-Not-Be-Named follows it: one
 *   button per lane cannot be pressed again while held.
 */
export type PressDuringLongNoteRule = 'rejudge-head-or-empty-poor' | 'ignore';

/**
 * The revision of each ruleset, as a result names the one it was judged by. Revision 0 is a development one, whose rules
 * may change without another number. After it, raise a revision when a correction changes the results of plays already
 * judged; docs/versioning.md section 3 says what else such a change needs.
 */
export const RULESET_REVISIONS: { readonly [Id in RulesetId]: `${Id}/${number}` } = {
  lr2: 'lr2/0',
  beatoraja: 'beatoraja/0',
  dx: 'dx/0',
  plugout: 'plugout/0',
};

export interface RulesetConfig {
  /** The ruleset's entry of {@link RULESET_REVISIONS}, written into the result. */
  id: (typeof RULESET_REVISIONS)[RulesetId];
  rulesetId: RulesetId;
  windows: RulesetWindowTables;
  /**
   * LR2 dynamic `#EXRANKxx` support: returns the window tables active at `timeUs`. Rulesets without dynamic
   * rank support return the static tables.
   */
  windowsAt: (timeUs: number) => RulesetWindowTables;
  selection: BeatorajaJudgeAlgorithm;
  /**
   * LR2: after a tap BAD the same press goes to the lane's next object, until one it does not judge BAD. An LN there is
   * judged once, as a tap, and a mine ends it, going off inside the GREAT window (OpenLR2 `ProcSinglenote`,
   * `LR2f.cpp:7518-7521`). A CN or HCN, which LR2 does not have, ends it untouched.
   */
  multiBad: boolean;
  /**
   * How far after the press, in µs, a note {@link multiBad} re-judges may lie (exclusive). Absent: the BAD window's early
   * edge (LR2). plugout re-runs the press only on a note earlier than 3 ms after it.
   */
  multiBadAheadUs?: number;
  /** LR2: a long-note head is never judged as a LATE bad — the press is ignored instead. */
  ignoreLateBadOnLNHead: boolean;
  /** How an LN released before its tail is judged (see {@link LNEarlyReleaseRule}). */
  lnEarlyRelease: LNEarlyReleaseRule;
  /** What a press on a lane whose long note is held does (see {@link PressDuringLongNoteRule}). */
  pressDuringLongNote: PressDuringLongNoteRule;
  /**
   * How long (µs) a long-note release that would score BAD or worse before the tail waits before it is settled, per
   * lane kind. Pressing the lane again inside it resumes the hold, as if it had never been let go; any other release
   * settles at once. beatoraja's `JudgeProperty.longnoteMargin` / `longscratchMargin` (200 ms on PMS keys, 0
   * elsewhere); LR2 and That-Which-Must-Not-Be-Named settle every release at once.
   */
  longNoteReleaseMarginUs: { note: number; scratch: number };
  /**
   * beatoraja 0.9.0: an LN let go early for a GOOD or better is judged once its tail passes, by the release. Pressing the
   * lane again first takes the release back, and the head's judgment stays. Absent: such a release settles the LN at once.
   */
  lnReleaseWaitsForTail?: true;
  /** That-Which-Must-Not-Be-Named: a BAD / POOR on a charge-note head skips the tail judgment entirely. */
  headBadSkipsTail: boolean;
  /**
   * beatoraja's `sckey` (#605): a scratch long note remembers the input source that hit its head. An LN on a scratch
   * lane is let go only by that source's release; a back-spin scratch ends on that source's release when the release
   * would judge POOR (otherwise it is ignored). A press from another source ends a back-spin scratch under every
   * ruleset that plays one. LR2 and That-Which-Must-Not-Be-Named release scratch holds on any key.
   */
  scratchHoldsBySource: boolean;
  comboBreaksOnEmptyPoor: boolean;
  /**
   * Whether the POOR image shows only after a judgment that leaves the combo at 0, as in beatoraja
   * (`BMSPlayer.update`): an empty POOR that keeps a running combo shows none. LR2 shows it on every BAD, POOR and
   * empty POOR (OpenLR2 `ApplyJudgeNote`, `LR2f.cpp:1937-1943`), and the rulesets without a rule of their own follow it.
   */
  poorBGAOnlyWithoutCombo: boolean;
  /**
   * beatoraja's 9 KEY rule (`JudgeProperty.PMS`: `MissCondition.ONE`, and a BAD not in `judgeVanish`): a note draws one
   * miss at most. An empty POOR or a BAD is charged to the note it is on and leaves it on the lane; from then on only a
   * press within GOOD takes the note, and if none does it goes by without another POOR. Absent: a BAD takes its note, and
   * a note draws an empty POOR as often as it is pressed too far from.
   */
  oneMissPerNote?: true;
  /**
   * An empty POOR is about the lane's next note not judged yet, never about one already judged. LR2 (OpenLR2
   * `ProcSinglenote`, `LR2f.cpp:7524`) and plugout look at that note alone. Absent: the note
   * nearest to the press in the miss window, judged or not (beatoraja's `MissCondition.ALWAYS`).
   */
  emptyPoorOnNextNoteOnly?: true;
  /** When a mine detonates (see {@link MineTrigger}). */
  mineTrigger: MineTrigger;
  /**
   * KaleidBeat's `#OPTION STRICTMINE`: the first item takes a press through late GREAT under every ruleset, for
   * potions too. Whether a detonation counts a POOR stays with {@link mineTrigger}.
   */
  strictMine?: true;
  /**
   * The gauge tick of a passing HCN or HLN: the source's own value where it defines one, else the shared
   * {@link DEFAULT_LONG_NOTE_TICK}. Never absent, so the kinds keep their ticks under every ruleset.
   */
  hcnTick: LongNoteTickRule;
  /**
   * The source whose gauges the play runs on: the judge ruleset itself, or another one when the gauge pick names it
   * (`lr2:HARD` under beatoraja judging, #1171). The gauge table, its TOTAL reading, the auto-shift ladder and
   * fallback, and the course gauges are that source's; every other field stays the judge ruleset's.
   */
  gaugeSource: RulesetId;
  gauge: GaugeSpec;
  /** SURVIVAL TO GROOVE tracks NORMAL from chart start, never on course class gauges. */
  gaugeFallback?: GaugeSpec;
  /** Source-ordered parallel gauges and minimum eligible index (CLASS family starts at zero). */
  gaugeBank?: { specs: readonly GaugeSpec[]; bottomIndex: number; upperExclusive?: number };
  /** The judgments the play yields ({@link countJudgmentUnits}), EX-SCORE's denominator: not the number of note objects. */
  noteCount: number;
  /**
   * The TOTAL the gauge runs on: BMS `#TOTAL` as is, bmson `info.total` as a percentage of this ruleset's default, or
   * the default itself when the chart names none (or a value ≤ 0). Spec-mode zero disables recovery separately,
   * retaining this value for damage scaling.
   */
  effectiveTotal: number;
  /** LR2 money score (`(4PG + 2GR + GD) × 50000 / notes`, floored). */
  moneyScore: boolean;
  /** plugout's score (`100000·PG/n + 50000·GR/n + 25000·GOOD/n`) instead of the EX-SCORE or LR2's money score. */
  plugoutScore?: boolean;
  /**
   * What a charge-note tail still held past its end becomes. Absent: a missed POOR once the tail's late window closes
   * (beatoraja, AC). plugout: a key lane's tail is a BAD at that point, and a scratch lane's tail is a PGREAT as soon as
   * the end is reached; a release before the tail's windows is a BAD, not a POOR.
   */
  heldChargeTail?: { note: 'BAD'; scratch: 'PGREAT'; earlyRelease: 'BAD' };
  /**
   * How a press with nothing to judge picks its lane's sound. Absent: the note an empty POOR is about, or else the last
   * note the lane has got to (`findLaneSoundCandidate`), as LR2 and beatoraja play it. `plugout`: the lane's sound
   * cursor, moved by judged presses, long-note releases and hidden notes (`core/plugout-lane-sound.ts`). Audio only: no
   * judgment or score depends on it.
   */
  laneSound?: 'plugout';
  /** plugout: AUTO SCRATCH notes only sound; they are neither judged nor counted. */
  autoScratchUnjudged?: boolean;
}

/** Notes of a chart that plugout leaves out of its note count. */
export interface LeftOutNotes {
  /** The notes AUTO SCRATCH plays. plugout leaves them out of judging and the note count. */
  autoScratchNotes?: RulesetNoteCounts;
  /** Judged notes plugout leaves out of its note count: LRX chain notes that start their lane. */
  uncountedNotes?: RulesetNoteCounts;
}

export interface ResolveRulesetOptions extends LeftOutNotes {
  /** bmson zero-total policy. Absent retains beatoraja-compatible recovery. */
  bmsonTotalMode?: BmsonTotalMode;
  /** Forces a specific ruleset-scoped gauge id (see the gauge tables), bypassing {@link selectedGauge} mapping. */
  gauge?: string;
  /**
   * The LR2-family gauge the player picked (`'GROOVE'` / `'EASY'` / `'HARD'` / `'DEATH'`). Mapped onto each
   * ruleset's own line-up by `resolveDefaultGaugeId`. Defaults to `'GROOVE'`.
   */
  selectedGauge?: string;
  /** Gauge auto-shift, along the ruleset's own ladder (`resolveGaugeShiftLadder`). */
  gaugeAutoShift?: GaugeAutoShift;
  bottomShiftableGauge?: GaugeShiftBottom;
  /**
   * Debug BAD-window override (`PlayerOptions.judgeWindowMs`), non-standard. The `lr2` and `plugout` windows take it, the
   * others ignore it.
   */
  judgeWindowOverrideMs?: number;
  /** beatoraja note-selection algorithm (default `'combo'`, beatoraja's own default). */
  judgeAlgorithm?: BeatorajaJudgeAlgorithm;
  /** beatoraja CUSTOM JUDGE window and long-note margin rates; absent while the option is off. */
  customJudge?: BeatorajaCustomJudge;
  /** LR2's mania option GAMBOL (LR2 rules only): fixes the judge windows for the play; absent while it is off. */
  lr2Gambol?: LR2GambolLevel;
  /** PRACTICE (beatoraja's `PracticeProperty`, under every ruleset): replaces the gauge, TOTAL and judgerank of the play. */
  practice?: PracticeRules;
  /**
   * The play is a course stage: it runs on the ruleset's course gauge (see `resolveCourseGauge`), starting from the
   * value carried in, and under the course's judge constraint.
   */
  course?: RulesetCourseOptions;
  /** The chart's judgment CRAZY options (`GOOD2BAD`, `GREAT2BAD`, `HELLJUDGE`, #844), applied before a course constraint. */
  chartJudge?: ChartJudgeModifiers;
  /** The chart declares KaleidBeat's `#OPTION STRICTMINE` (`RulesetConfig.strictMine`). */
  strictMine?: true;
}

const scale = (windows: { pgreat: number; great: number; good: number; bad: number }): JudgeWindowSetUs => ({
  judges: [
    [-windows.pgreat * 1000, windows.pgreat * 1000],
    [-windows.great * 1000, windows.great * 1000],
    [-windows.good * 1000, windows.good * 1000],
    [-windows.bad * 1000, windows.bad * 1000],
  ],
  // The note has to be less than 1000 ms ahead (OpenLR2 `ProcSinglenote`, `LR2f.cpp:7524`).
  ms: [0, 999_999],
});

/** LR2 long-note end tolerance is the (rank-scaled) GOOD window on both ends (OpenLR2 `ProcLongnote`). */
const lr2LongNoteEnd = (windows: { good: number; bad: number }): JudgeWindowSetUs => ({
  judges: [
    [-windows.good * 1000, windows.good * 1000],
    [-windows.good * 1000, windows.good * 1000],
    [-windows.good * 1000, windows.good * 1000],
    [-windows.bad * 1000, windows.bad * 1000],
  ],
});

function resolveLR2WindowTables(percent: number, overrideBadMs: number | undefined): RulesetWindowTables {
  return lr2WindowTables(resolveBMSJudgeWindowsMsForPercent(percent, overrideBadMs));
}

function lr2WindowTables(windows: JudgeWindowsMs): RulesetWindowTables {
  const note = scale(windows);
  const longEnd = lr2LongNoteEnd(windows);
  return { note, scratch: note, longNoteEnd: longEnd, longScratchEnd: longEnd };
}

/** bmson `info.judge_rank` default (bmson 1.0.0; beatoraja's bmson model initialises it to 100). */
const BMSON_DEFAULT_JUDGE_RANK = 100;

/** beatoraja judgerank percent per `BMSPlayerRule.validate` (NORMAL window rule). */
function resolveBeatorajaJudgeRank(chart: RulesetChartFacts, rankTable: readonly number[]): number {
  const exRank = resolveExRankValue(chart.judgeRank);
  // bmson's judge_rank is the judgerank itself; a chart that omits it gets the format default, not BMS #RANK 2.
  if (chart.sourceFormat === 'bmson') return exRank ?? BMSON_DEFAULT_JUDGE_RANK;
  // BMS #DEFEXRANK: value × (the mode's rank-2 percent: 75, or 70 on 9 KEY) / 100, in integers. beatoraja validates a
  // chart twice before it is played, and the second pass takes a judgerank of 0 (from `#DEFEXRANK 1`) for an unset one.
  if (exRank !== undefined) return Math.trunc((exRank * rankTable[2]!) / 100) || BMSON_DEFAULT_JUDGE_RANK;
  const { rank } = chart.judgeRank;
  return (rank?.unit === 'index' ? rankTable[rank.value] : undefined) ?? rankTable[2]!;
}

/**
 * Applies beatoraja's `JudgeWindowRule.create` to one flat window table: scale the non-fixed judges by
 * `judgerank / 100`, clamp every leg to the resolved BAD leg, then enforce inner-to-outer monotonicity.
 * NORMAL scales BAD too; PMS keeps it fixed.
 */
function scaleBeatorajaWindows(
  flat: readonly number[],
  judgeRank: number,
  scaled: readonly [boolean, boolean, boolean, boolean],
): JudgeWindowSetUs {
  const legs = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let judge = 0; judge < 4; judge += 1) {
    for (let side = 0; side < 2; side += 1) {
      let value = flat[judge * 2 + side]!;
      if (scaled[judge]) {
        value = (value * judgeRank) / 100;
      }
      const badLeg = flat[3 * 2 + side]! * (scaled[3] ? judgeRank / 100 : 1);
      if (Math.abs(value) > Math.abs(badLeg)) {
        value = badLeg;
      }
      if (judge > 0 && Math.abs(value) < Math.abs(legs[(judge - 1) * 2 + side]!)) {
        value = legs[(judge - 1) * 2 + side]!;
      }
      legs[judge * 2 + side] = Math.round(value);
    }
  }
  const set: JudgeWindowSetUs = {
    judges: [
      [legs[0]!, legs[1]!],
      [legs[2]!, legs[3]!],
      [legs[4]!, legs[5]!],
      [legs[6]!, legs[7]!],
    ],
  };
  // A fifth pair is the table's MS window.
  if (flat.length >= 10) set.ms = [flat[8]!, flat[9]!];
  return set;
}

function resolveBeatorajaWindowTables(chart: RulesetChartFacts, judgeRankOverride?: number): RulesetWindowTables {
  const mode = resolveBeatorajaMode(chart.laneMode);
  const judgeRank = judgeRankOverride ?? resolveBeatorajaJudgeRank(chart, mode.rankTable);
  const note = scaleBeatorajaWindows(mode.note, judgeRank, mode.scaled);
  const scratch = mode.scratch ? scaleBeatorajaWindows(mode.scratch, judgeRank, mode.scaled) : note;
  const longNoteEnd = scaleBeatorajaWindows(mode.longNoteEnd, judgeRank, mode.scaled);
  const longScratchEnd = mode.longScratchEnd
    ? scaleBeatorajaWindows(mode.longScratchEnd, judgeRank, mode.scaled)
    : longNoteEnd;
  return { note, scratch, longNoteEnd, longScratchEnd };
}

// That-Which-Must-Not-Be-Named community-consensus windows [C] (https://iidx.org): PG ±1F / GR ±2F / GD ±7F / BD ±15F at 60 fps. Only these
// ordinary-note windows rest on evidence about the game itself.
const DX_NOTE: JudgeWindowSetUs = {
  judges: [
    [-16667, 16667],
    [-33333, 33333],
    [-116667, 116667],
    [-250000, 250000],
  ],
  // Provisional (#1189): the That-Which-Must-Not-Be-Named empty-POOR window is not known ("?" in https://iidx.org/compendium/gauges_and_timing
  // [C]: "exact numbers for excessive POORs in IIDX are not precisely known"). beatoraja's MS window (late 150 ms /
  // early 500 ms, `JudgeProperty` SEVENKEYS [V]) is borrowed as a donor value: evidence of beatoraja, not of this game.
  ms: [-150000, 500000],
};
// That-Which-Must-Not-Be-Named's CN release (#1189). Its one rule on record [C] (https://iidx.org/compendium/gauges_and_timing): the release
// judgment "only has PGREAT; GREAT and GOODs get automatically upgraded to PGREAT", so a release inside the GOOD window
// is a PGREAT and the PGREAT and GREAT windows reach as far as the GOOD one. A BAD or POOR head skips the tail
// (`headBadSkipsTail`). The bounds stay provisional: no source gives them. beatoraja's SEVENKEYS long-note end GOOD
// (±200 ms) and BAD (+220 / -280 ms) windows (`JudgeProperty` [V]) are borrowed unscaled as donor values, evidence of
// beatoraja, not of this game; iidx.org's "±120, ±160, ±200, {+220, -280}" are beatoraja's too. `judge.test.ts` pins
// them, so a later measured value replaces them deliberately.
const DX_LN_END_GOOD: WindowPairUs = [-200000, 200000];
const DX_LN_END: JudgeWindowSetUs = {
  judges: [DX_LN_END_GOOD, DX_LN_END_GOOD, DX_LN_END_GOOD, [-280000, 220000]],
};

const DX_WINDOWS: RulesetWindowTables = {
  note: DX_NOTE,
  scratch: DX_NOTE,
  longNoteEnd: DX_LN_END,
  longScratchEnd: DX_LN_END,
};

/**
 * The play rules PRACTICE sets (beatoraja's `BMSPlayer` STATE_PRACTICE, `PracticeModifier`, `getGauge`), read under the
 * judge ruleset (#933): beatoraja as the source does; LR2 on its own gauges, window table and TOTAL; That-Which-Must-Not-
 * Be-Named on its own gauges only, since its windows are fixed and its gauges do not use TOTAL.
 */
export interface PracticeRules {
  /** The scorable note counts before PracticeModifier moved the notes outside the range to the background. */
  sourceNotes: RulesetNoteCounts;
  /** Those of {@link sourceNotes} that plugout does not count, as the play's own options name those of its range. */
  sourceLeftOut?: LeftOutNotes;
  /**
   * `TOTAL`; absent keeps the whole chart's. beatoraja scales it by the notes left in the range for NORMAL and gentler
   * gauges; LR2 uses it as is. Ignored under That-Which-Must-Not-Be-Named.
   */
  total?: number;
  /**
   * `JUDGERANK`, a judgerank percent; absent keeps the chart's. beatoraja reads it on its `NORMAL` rule (rank 2 = 75),
   * LR2 on its `#RANK` table, where 25 / 50 / 75 / 100 are `#RANK` 0-3. The other rulesets ignore it.
   */
  judgeRank?: number;
  /**
   * `GAUGE TYPE`: one of the judge ruleset's `resolvePracticeGaugeTypes`, or another source's qualified with it
   * (`beatoraja:ASSIST-EASY`), which plays on that source's gauge and TOTAL reading (ADR 0019).
   */
  gauge: PracticeGaugePick;
  /** `GAUGE CATEGORY` (beatoraja only); absent uses the play mode's. */
  gaugeCategory?: BeatorajaGaugeCategory;
  /** `GAUGE VALUE`, clamped to the gauge's range. */
  startGauge: number;
}

/** The gauge id each ruleset plays for the picks it may name in its own way. plugout names every one of its own. */
const GAUGE_PICK_IDS: Readonly<
  Record<Exclude<RulesetId, 'plugout'>, Readonly<Record<'ASSIST-EASY' | 'DEATH' | 'DEATH-CORRECTED', GaugeId>>>
> = {
  lr2: { 'ASSIST-EASY': 'ASSIST-EASY', DEATH: 'DEATH', 'DEATH-CORRECTED': 'DEATH-CORRECTED' },
  beatoraja: { 'ASSIST-EASY': 'ASSIST-EASY', DEATH: 'HAZARD', 'DEATH-CORRECTED': 'HAZARD' },
  dx: { 'ASSIST-EASY': 'ASSISTED-EASY', DEATH: 'EX-HARD', 'DEATH-CORRECTED': 'EX-HARD' },
};

/** Maps the replay's LR2-family gauge pick onto each ruleset's own gauge id. */
function resolveDefaultGaugeId(rulesetId: RulesetId, playGauge: string): GaugeId {
  if (rulesetId === 'plugout') return resolvePlugoutGaugeId(playGauge);
  switch (playGauge) {
    case 'P-ATTACK':
    case 'G-ATTACK':
      return playGauge;
    case 'EX-HARD':
      return 'EX-HARD';
    case 'EASY':
      return 'EASY';
    case 'HARD':
      return 'HARD';
    case 'ASSIST-EASY':
    case 'DEATH':
    case 'DEATH-CORRECTED':
      return GAUGE_PICK_IDS[rulesetId][playGauge];
    default:
      return resolveGaugeShiftFallbackId(rulesetId);
  }
}

/** beatoraja's gauge `id` of a chart, by the tables the play is judged with. */
function resolveChartBeatorajaGauge(id: string, total: number, noteCount: number, chart: RulesetChartFacts): GaugeSpec {
  return resolveBeatorajaGauge(id, total, noteCount, chart.laneMode);
}

/**
 * One source's single-play gauges for a play another ruleset judges: its TOTAL reading and its gauge table, both over
 * `noteCount` judgments. `baseNoteCount` is the note-object count That-Which-Must-Not-Be-Named's reported TOTAL follows.
 */
function resolveSourceGauges(
  source: RulesetId,
  chart: RulesetChartFacts,
  baseNoteCount: number,
  noteCount: number,
): { effectiveTotal: number; gaugeOf: (id: string) => GaugeSpec } {
  switch (source) {
    case 'lr2': {
      const effectiveTotal = resolveEffectiveTotal('lr2', chart, noteCount);
      return { effectiveTotal, gaugeOf: (id) => resolveLR2Gauge(id, effectiveTotal, noteCount) };
    }
    case 'beatoraja': {
      const effectiveTotal = resolveEffectiveTotal('beatoraja', chart, noteCount);
      return { effectiveTotal, gaugeOf: (id) => resolveChartBeatorajaGauge(id, effectiveTotal, noteCount, chart) };
    }
    case 'plugout': {
      const effectiveTotal = resolveEffectiveTotal('plugout', chart, noteCount);
      return { effectiveTotal, gaugeOf: (id) => resolvePlugoutGauge(id, effectiveTotal, noteCount) };
    }
    case 'dx':
      return {
        effectiveTotal: resolveEffectiveTotal('dx', chart, baseNoteCount),
        gaugeOf: (id) => resolveDXGauge(id, noteCount),
      };
  }
}

/**
 * Another source's PRACTICE gauge under the judge ruleset's judging (`beatoraja:ASSIST-EASY` under LR2): the gauge as that
 * source's PRACTICE builds it, on its TOTAL reading of PRACTICE's TOTAL (LR2 as is, beatoraja scaled by the notes left in
 * the range for NORMAL and gentler gauges, AC none), over the judgments the judge ruleset issues (`noteCount`), starting
 * at `GAUGE VALUE`. `gaugeOf` builds the source's single gauges for auto-shift.
 */
function resolveSourcePracticeGauges(
  source: RulesetId,
  chart: RulesetChartFacts,
  baseNoteCount: number,
  noteCount: number,
  practice: PracticeRules,
): { effectiveTotal: number; gauge: GaugeSpec; gaugeOf: (id: string) => GaugeSpec } {
  switch (source) {
    case 'lr2': {
      const effectiveTotal = readPracticeTotal('lr2', chart, practice);
      const gaugeOf = (id: string): GaugeSpec => resolveLR2Gauge(id, effectiveTotal, noteCount);
      return { effectiveTotal, gauge: startPracticeGauge(gaugeOf(practice.gauge), practice), gaugeOf };
    }
    case 'beatoraja': {
      const effectiveTotal = resolvePracticeTotal(chart, noteCount, practice);
      return {
        effectiveTotal,
        gauge: resolvePracticeGauge(practice, effectiveTotal, noteCount, chart.laneMode),
        gaugeOf: (id) => resolveChartBeatorajaGauge(id, effectiveTotal, noteCount, chart),
      };
    }
    case 'plugout': {
      // plugout has no PRACTICE: PRACTICE's TOTAL (else the chart's) over the judgments issued, starting at `GAUGE VALUE`.
      const effectiveTotal = readPracticeTotal('plugout', chart, practice);
      const gaugeOf = (id: string): GaugeSpec => resolvePlugoutGauge(id, effectiveTotal, noteCount);
      return { effectiveTotal, gauge: startPracticeGauge(gaugeOf(practice.gauge), practice), gaugeOf };
    }
    case 'dx': {
      const gaugeOf = (id: string): GaugeSpec => resolveDXGauge(id, noteCount);
      return {
        effectiveTotal: resolveEffectiveTotal('dx', chart, baseNoteCount),
        gauge: startPracticeGauge(gaugeOf(practice.gauge), practice),
        gaugeOf,
      };
    }
  }
}

/**
 * The TOTAL a ruleset falls back to when the chart names none: LR2's note-count curve for `lr2`, beatoraja's formula
 * for `beatoraja`. The `dx` gauge never reads TOTAL (its recovery comes from {@link resolveDXGaugeUnit}), so its
 * reported TOTAL follows the `lr2` curve.
 */
function resolveDefaultTotal(rulesetId: RulesetId, baseNoteCount: number, laneMode: string): number {
  switch (rulesetId) {
    case 'lr2':
    case 'dx':
      return resolveLR2DefaultTotal(baseNoteCount);
    case 'beatoraja':
      return resolveBeatorajaMode(laneMode) === BEATORAJA_MODES.KEYBOARD
        ? Math.max(300, (7.605 * (baseNoteCount + 100)) / (0.01 * baseNoteCount + 6.5))
        : resolveBeatorajaDefaultTotal(baseNoteCount);
    case 'plugout':
      return resolvePlugoutDefaultTotal(baseNoteCount);
  }
}

/** The index of a beatoraja PRACTICE gauge in the source's `GAUGE TYPE` order. */
function beatorajaPracticeGaugeIndex(practice: PracticeRules): number {
  return (BEATORAJA_PRACTICE_GAUGE_TYPES as readonly string[]).indexOf(practice.gauge);
}

/** PRACTICE's TOTAL as `source` reads it: the set `TOTAL`, else the whole chart's (its notes before the range was cut). */
function readPracticeTotal(source: RulesetId, chart: RulesetChartFacts, practice: PracticeRules): number {
  const { total, sourceNotes: notes } = practice;
  return total ?? resolveEffectiveTotal(source, { ...chart, notes }, countJudgmentUnits(notes));
}

/**
 * beatoraja's TOTAL of a PRACTICE: {@link readPracticeTotal}, scaled by the notes left in the range when the gauge is
 * NORMAL or gentler (`PracticeModifier`: `total × totalNotes / totalNotesBefore` for `gaugetype < 3`).
 */
function resolvePracticeTotal(chart: RulesetChartFacts, noteCount: number, practice: PracticeRules): number {
  const sourceCount = countJudgmentUnits(practice.sourceNotes);
  const total = readPracticeTotal('beatoraja', chart, practice);
  return beatorajaPracticeGaugeIndex(practice) < 3 && sourceCount > 0 ? (total * noteCount) / sourceCount : total;
}

/** `PracticeConfiguration.getGauge`: the picked type of the picked category, starting at `GAUGE VALUE`. */
function resolvePracticeGauge(practice: PracticeRules, total: number, noteCount: number, laneMode: string): GaugeSpec {
  const category = practice.gaugeCategory ?? resolveBeatorajaGaugeCategory(laneMode);
  const spec =
    beatorajaPracticeGaugeIndex(practice) >= 6
      ? resolveClassGauge(
          practice.gauge,
          ({ FIVEKEYS: '5k', SEVENKEYS: '7k', PMS: '9k', KEYBOARD: '24k', LR2: 'lr2' } as const)[category],
        )
      : resolveBeatorajaGauge(practice.gauge, total, noteCount, laneMode, { category });
  return startPracticeGauge(spec, practice);
}

/** A PRACTICE gauge starting at `GAUGE VALUE`, clamped to the gauge's range. */
function startPracticeGauge(spec: GaugeSpec, practice: PracticeRules): GaugeSpec {
  return { ...spec, initial: Math.min(spec.max, Math.max(spec.min, practice.startGauge)) };
}

/**
 * Gauge auto-shift's parallel gauges for a play starting on `initialGauge` (#933), on the ruleset's own ladder
 * (`resolveGaugeShiftLadder`); `gaugeOf` builds a ladder gauge by id.
 *
 * - BEST CLEAR / SELECT TO UNDER run the whole ladder in parallel ({@link RulesetConfig.gaugeBank}); SELECT TO UNDER
 *   stops at the picked gauge. A gauge off the ladder (LR2's P.ATTACK and G.ATTACK, a PRACTICE class gauge in a single
 *   play) has no place to shift from: it plays alone, to the end, as CONTINUE does.
 * - SURVIVAL TO GROOVE runs the ruleset's default recovery gauge alongside a survival gauge, outside a course
 *   ({@link RulesetConfig.gaugeFallback}).
 */
function resolveGaugeShift(
  rulesetId: RulesetId,
  options: ResolveRulesetOptions,
  initialGauge: GaugeSpec,
  gaugeOf: (id: string) => GaugeSpec,
): Pick<RulesetConfig, 'gaugeBank' | 'gaugeFallback'> {
  const { gaugeAutoShift: policy, course } = options;
  if (policy === 'BEST_CLEAR' || policy === 'SELECT_TO_UNDER') {
    // The corrected HAZARD takes HAZARD's place on LR2's ladder.
    const ladder = resolveGaugeShiftLadder(rulesetId, course?.kind).map((id) =>
      id === 'DEATH' && initialGauge.id === 'DEATH-CORRECTED' ? 'DEATH-CORRECTED' : id,
    );
    const selected = ladder.indexOf(initialGauge.id);
    if (selected < 0) return {};
    return {
      gaugeBank: {
        specs: ladder.map(gaugeOf),
        bottomIndex: resolveGaugeShiftBottomIndex(rulesetId, options.bottomShiftableGauge, course?.kind),
        ...(policy === 'SELECT_TO_UNDER' ? { upperExclusive: selected + 1 } : {}),
      },
    };
  }
  if (policy === 'SURVIVAL_TO_GROOVE' && course === undefined && initialGauge.survival)
    return { gaugeFallback: gaugeOf(resolveGaugeShiftFallbackId(rulesetId)) };
  return {};
}

/**
 * The TOTAL the gauge runs on. BMS `#TOTAL` is absolute; bmson `info.total` is a percentage of the ruleset's own
 * default TOTAL (bmson 1.0.0; beatoraja `BMSPlayerRule.validate`: `total > 0 ? total / 100 × default : default`).
 * Either way a value ≤ 0 supplies the default for arithmetic. The optional bmson spec policy suppresses
 * recovery on final gauge tables separately, without changing this damage-scaling value.
 */
function resolveEffectiveTotal(rulesetId: RulesetId, chart: RulesetChartFacts, baseNoteCount: number): number {
  // LR2 keeps TOTAL in an int: `#TOTAL` through `atol`, the default assigned to it, and a value below 1 replaced by the
  // default (OpenLR2 `LR2f.cpp` L25824, L26299, L27566-L27579).
  const lr2 = rulesetId === 'lr2';
  const fallback = lr2
    ? Math.trunc(resolveDefaultTotal(rulesetId, baseNoteCount, chart.laneMode))
    : resolveDefaultTotal(rulesetId, baseNoteCount, chart.laneMode);
  const { total } = chart;
  if (total === undefined || !Number.isFinite(total.value) || total.value <= 0) {
    return fallback;
  }
  if (total.unit === 'percent') return (total.value / 100) * fallback;
  if (!lr2) return total.value;
  const truncated = Math.trunc(total.value);
  return truncated < 1 ? fallback : truncated;
}

/**
 * Builds the ruleset a play runs under, from chart facts plus the per-play choices.
 *
 * This is the single source of truth shared by the live engine and replay re-judging: both produce a
 * {@link RulesetChartFacts} from their own chart representation and get back the same tables.
 */
export function resolveRuleset(
  chart: RulesetChartFacts,
  rulesetId: RulesetId,
  options: ResolveRulesetOptions = {},
): RulesetConfig {
  if (options.bmsonTotalMode === 'spec' && chart.total?.unit === 'percent' && chart.total.value < 0)
    throw new RangeError('bmson spec TOTAL must be normalized to a non-negative percentage.');
  const tables = withChartGaugeModifiers(resolveRulesetTables(chart, rulesetId, options), options.chartJudge);
  const config: RulesetConfig = options.strictMine === true ? { ...tables, strictMine: true } : tables;
  const practiceTotal = practiceReadsTotal(rulesetId) ? options.practice?.total : undefined;
  const disabled = isBmsonRecoveryDisabled(chart, options.bmsonTotalMode) && practiceTotal === undefined;
  if (!disabled) return config;
  const suppress = (spec: GaugeSpec): GaugeSpec => ({
    ...spec,
    recoveryDisabled: true,
    values: mapGaugeValues(spec.values, (delta) => Math.min(0, delta)),
  });
  return {
    ...config,
    gauge: suppress(config.gauge),
    ...(config.gaugeFallback === undefined ? {} : { gaugeFallback: suppress(config.gaugeFallback) }),
    ...(config.gaugeBank === undefined
      ? {}
      : { gaugeBank: { ...config.gaugeBank, specs: config.gaugeBank.specs.map(suppress) } }),
  };
}

/** A ruleset with a chart's GOOD2BAD / GREAT2BAD applied to every gauge it may run on (`applyChartGaugeModifiers`). */
function withChartGaugeModifiers(config: RulesetConfig, modifiers: ChartJudgeModifiers | undefined): RulesetConfig {
  if (modifiers?.judge === undefined) return config;
  const apply = (spec: GaugeSpec): GaugeSpec => applyChartGaugeModifiers(spec, modifiers);
  return {
    ...config,
    gauge: apply(config.gauge),
    ...(config.gaugeFallback === undefined ? {} : { gaugeFallback: apply(config.gaugeFallback) }),
    ...(config.gaugeBank === undefined
      ? {}
      : { gaugeBank: { ...config.gaugeBank, specs: config.gaugeBank.specs.map(apply) } }),
  };
}

/** `chart` without the notes plugout does not count. */
function withoutLeftOutNotes(
  chart: RulesetChartFacts,
  { autoScratchNotes, uncountedNotes }: LeftOutNotes = {},
): RulesetChartFacts {
  return withoutRulesetNotes(withoutRulesetNotes(chart, autoScratchNotes), uncountedNotes);
}

function resolveRulesetTables(
  chart: RulesetChartFacts,
  rulesetId: RulesetId,
  options: ResolveRulesetOptions,
): RulesetConfig {
  const baseNotes = countBaseNotes(chart.notes);
  const { course } = options;
  // PRACTICE's GAUGE TYPE is a gauge of the judge ruleset's own PRACTICE list, or another source's qualified with it
  // (`beatoraja:ASSIST-EASY` under LR2), which keeps that source's gauge as a qualified gauge pick does (ADR 0019).
  const practicePick = options.practice === undefined ? undefined : splitPracticeGaugePick(options.practice.gauge);
  if (
    options.practice !== undefined &&
    (practicePick === undefined ||
      (practicePick.source === undefined && !isPracticeGaugeType(practicePick.type, rulesetId)))
  )
    throw new RangeError(`PRACTICE under ${rulesetId} rules has no ${String(options.practice.gauge)} gauge.`);
  const practiceSource = practicePick?.source ?? rulesetId;
  // The practice the judge ruleset's branch below reads: its own gauge, or its default one while another source's gauge
  // replaces it (`borrowedGauges`). `sourcePractice` names the gauge on its source's own list.
  const picked = options.practice;
  // The whole chart's notes, counted as the judge ruleset counts the range's.
  const practiced: PracticeRules | undefined =
    picked !== undefined && rulesetId === 'plugout'
      ? {
          ...picked,
          sourceNotes: withoutLeftOutNotes({ ...chart, notes: picked.sourceNotes }, picked.sourceLeftOut).notes,
        }
      : picked;
  const practice: PracticeRules | undefined =
    practiced === undefined
      ? undefined
      : {
          ...practiced,
          gauge: practiceSource === rulesetId ? practicePick!.type : resolveDefaultPracticeGauge(rulesetId),
        };
  const sourcePractice: PracticeRules | undefined =
    practiced === undefined || practiceSource === rulesetId ? undefined : { ...practiced, gauge: practicePick!.type };
  // A qualified pick (`lr2:HARD`) keeps its source's gauges under this ruleset's judging; a bare one is the ruleset's
  // own (ADR 0019, #1171). PRACTICE plays on its own GAUGE TYPE, so the play's own pick does not apply: a pick only
  // another source has (`beatoraja:ASSIST-EASY` under LR2) must not stop it.
  const pickedGauge = practice === undefined ? (options.selectedGauge ?? 'GROOVE') : 'GROOVE';
  const pickedSource = pickedGauge.slice(0, Math.max(0, pickedGauge.indexOf(':')));
  const selectedGauge = isRulesetId(pickedSource) ? pickedGauge.slice(pickedSource.length + 1) : pickedGauge;
  const gaugeSource = practice !== undefined ? practiceSource : isRulesetId(pickedSource) ? pickedSource : rulesetId;
  if (
    gaugeSource !== 'lr2' &&
    (['P-ATTACK', 'G-ATTACK'].includes(selectedGauge) || ['P-ATTACK', 'G-ATTACK'].includes(options.gauge ?? ''))
  )
    throw new RangeError('Attack gauges are available only for LR2.');
  if (gaugeSource === 'lr2' && (selectedGauge === 'EX-HARD' || selectedGauge === 'ASSIST-EASY')) {
    throw new RangeError(`LR2 beta3 has no ${selectedGauge} gauge.`);
  }
  // That-Which-Must-Not-Be-Named's menu has no DEATH. A bare one is refused, as every other gauge a ruleset lacks is,
  // rather than played as EX-HARD: re-judging never maps a bare gauge to a lookalike, and the Options dialog returns it
  // to GROOVE (`keepGaugePick`). A course stage plays it on the course gauges, which take it (`resolveCourseGaugeId`).
  if (
    gaugeSource === 'dx' &&
    course === undefined &&
    (selectedGauge === 'DEATH' || selectedGauge === 'DEATH-CORRECTED')
  ) {
    throw new RangeError(`That-Which-Must-Not-Be-Named has no ${selectedGauge} gauge outside a course.`);
  }
  if (gaugeSource === 'plugout' && selectedGauge === 'ASSIST-EASY') {
    throw new RangeError('plugout has no ASSIST-EASY gauge.');
  }
  if (gaugeSource !== 'plugout' && ['EX-GROOVE', 'EX-EASY', 'EX-DEATH'].includes(selectedGauge)) {
    throw new RangeError(`Only plugout has a ${selectedGauge} gauge.`);
  }
  const gaugeId =
    options.gauge ??
    (course === undefined
      ? resolveDefaultGaugeId(gaugeSource, selectedGauge)
      : resolveCourseGaugeId(gaugeSource, course.kind, selectedGauge));
  const overrideBadMs = options.judgeWindowOverrideMs;
  if (options.customJudge !== undefined && rulesetId !== 'beatoraja')
    throw new RangeError('CUSTOM JUDGE is available only for beatoraja.');
  const gambol = options.lr2Gambol;
  if (gambol !== undefined && rulesetId !== 'lr2') throw new RangeError('GAMBOL is available only for LR2.');
  if (practice !== undefined && course !== undefined) throw new RangeError('PRACTICE plays a single chart.');
  const constrain = (tables: RulesetWindowTables): RulesetWindowTables =>
    applyCourseJudgeConstraint(applyChartJudgeModifiers(tables, options.chartJudge), course?.judge);
  // A course gauge starts from the value its own id carried in (auto-shift carries every ladder gauge's), else from the
  // value the played gauge carried.
  // LR2 keeps a GROOVE or EASY pick's mine damage at 2 % on its course gauge too (#1082).
  const courseMineFloor = gaugeSource === 'lr2' && ['GROOVE', 'EASY'].includes(selectedGauge) ? 2 : undefined;
  // `notes` is the count LR2's HARD damage scales by: the judgments the judge ruleset issues.
  const courseGaugeOf = (id: string, total: number, stage: RulesetCourseOptions, notes = baseNotes): GaugeSpec => {
    const spec = resolveCourseGauge(
      gaugeSource,
      id,
      { ...stage, initialGauge: stage.initialGauges?.[id] ?? stage.initialGauge },
      chart.laneMode,
      resolveLR2HardDamageMultiplier(total, notes),
      notes,
    );
    return courseMineFloor === undefined ? spec : { ...spec, mineFloor: courseMineFloor };
  };
  const courseGauge = (total: number, notes = baseNotes): GaugeSpec | undefined =>
    course === undefined ? undefined : courseGaugeOf(gaugeId, total, course, notes);
  // Gauge auto-shift's parallel gauges; `singleGaugeOf` builds a single-play gauge of the gauge's source by id.
  const shiftGauges = (
    initialGauge: GaugeSpec,
    total: number,
    singleGaugeOf: (id: string) => GaugeSpec,
    notes = baseNotes,
  ): Pick<RulesetConfig, 'gaugeBank' | 'gaugeFallback'> =>
    resolveGaugeShift(gaugeSource, options, initialGauge, (id) =>
      course === undefined ? singleGaugeOf(id) : courseGaugeOf(id, total, course, notes),
    );
  // Another source's gauges under this ruleset's judging: the source's own tables and TOTAL reading, over the number of
  // judgments this ruleset issues (`notes`), so a play of PGREATs still recovers the source's TOTAL. They replace the
  // ruleset's own as a whole: a gauge off its source's ladder has no parallel gauges.
  const borrowedGauges = (
    notes: number,
  ):
    | (Pick<RulesetConfig, 'gauge' | 'gaugeBank' | 'gaugeFallback' | 'effectiveTotal'> & { gaugeSource: RulesetId })
    | undefined => {
    if (gaugeSource === rulesetId) return undefined;
    if (sourcePractice !== undefined) {
      const source = resolveSourcePracticeGauges(gaugeSource, chart, baseNotes, notes, sourcePractice);
      return {
        gaugeSource,
        gauge: source.gauge,
        ...shiftGauges(source.gauge, source.effectiveTotal, source.gaugeOf, notes),
        effectiveTotal: source.effectiveTotal,
      };
    }
    const source = resolveSourceGauges(gaugeSource, chart, baseNotes, notes);
    const gauge = courseGauge(source.effectiveTotal, notes) ?? source.gaugeOf(gaugeId);
    return {
      gaugeSource,
      gauge,
      ...shiftGauges(gauge, source.effectiveTotal, source.gaugeOf, notes),
      effectiveTotal: source.effectiveTotal,
    };
  };

  const ctx: RulesetTablesContext = {
    chart,
    options,
    baseNotes,
    practice,
    gaugeId,
    gaugeSource,
    overrideBadMs,
    gambol,
    constrain,
    courseGauge,
    shiftGauges,
    borrowedGauges,
  };
  switch (rulesetId) {
    case 'lr2':
      return resolveLR2RulesetTables(ctx);
    case 'beatoraja':
      return resolveBeatorajaRulesetTables(ctx);
    case 'dx':
      return resolveDXRulesetTables(ctx);
    case 'plugout':
      return resolvePlugoutRulesetTables(ctx);
  }
}

/** What `resolveRulesetTables` hands each ruleset's branch: the play's resolved gauge pick and its shared helpers. */
interface RulesetTablesContext {
  chart: RulesetChartFacts;
  options: ResolveRulesetOptions;
  /** The chart's notes before a ruleset counts its judgments. */
  baseNotes: number;
  practice: PracticeRules | undefined;
  gaugeId: string;
  gaugeSource: RulesetId;
  overrideBadMs: number | undefined;
  gambol: ResolveRulesetOptions['lr2Gambol'];
  constrain: (tables: RulesetWindowTables) => RulesetWindowTables;
  courseGauge: (total: number, notes?: number) => GaugeSpec | undefined;
  shiftGauges: (
    initialGauge: GaugeSpec,
    total: number,
    singleGaugeOf: (id: string) => GaugeSpec,
    notes?: number,
  ) => Pick<RulesetConfig, 'gaugeBank' | 'gaugeFallback'>;
  borrowedGauges: (
    notes: number,
  ) =>
    | (Pick<RulesetConfig, 'gauge' | 'gaugeBank' | 'gaugeFallback' | 'effectiveTotal'> & { gaugeSource: RulesetId })
    | undefined;
}

/** LR2's windows, gauges and judging rules for a play (`resolveRulesetTables`). */
function resolveLR2RulesetTables(ctx: RulesetTablesContext): RulesetConfig {
  const { chart, practice, gaugeId, gaugeSource, overrideBadMs, gambol, constrain, courseGauge } = ctx;
  const { shiftGauges, borrowedGauges } = ctx;
  // LR2 judges every note once, so its TOTAL, gauge recovery and HARD damage scale by the judgments: a CN or HCN, which
  // LR2 itself does not have, counts as the two judgments it yields.
  const noteCount = countJudgmentUnits(chart.notes);
  const effectiveTotal = practice
    ? readPracticeTotal('lr2', chart, practice)
    : resolveEffectiveTotal('lr2', chart, noteCount);
  // PRACTICE's JUDGERANK replaces the chart's rank for the whole play, `#EXRANKxx` changes included.
  const practiceRank = practice?.judgeRank;
  const timeline = practiceRank !== undefined ? [] : (chart.judgeRank.timeline ?? []);
  const initialStage =
    chart.sourceFormat === 'bmson' ? chart.judgeRank.stageRanks?.find((change) => change.timeUs === 0) : undefined;
  // `#DEFEXRANK` / `#EXRANKxx` scale the `#RANK 2` windows (#1190); bmson `judge_rank` and `#RANK` sit on LR2's
  // percent axis.
  const exRankTables = (value: number): RulesetWindowTables =>
    lr2WindowTables(resolveBMSJudgeWindowsMsForExRankValue(value, overrideBadMs));
  const stageTablesOf = (rank: number, table: string): RulesetWindowTables =>
    table === 'bms-exrank' || table === 'bms-exrank-change'
      ? exRankTables(rank)
      : resolveLR2WindowTables(
          table === 'bmson' ? bmsExRankValueToJudgeRankPercent(rank) : resolveBMSRankJudgeRankPercent(rank),
          overrideBadMs,
        );
  const exRank = chart.sourceFormat === 'bmson' ? undefined : resolveExRankValue(chart.judgeRank);
  // GAMBOL fixes the windows whatever the chart's rank: LR2 sets them after the rank's own, as the chart opens and at
  // each NONSTOP rank object. LR2 has no `#EXRANKxx`, so a fixed window ignores those changes too.
  const gambolTables = (table: 'opening' | 'nonstop'): RulesetWindowTables =>
    constrain(lr2WindowTables(resolveLR2GambolWindowsMs(gambol!, table, overrideBadMs)));
  const staticTables =
    gambol !== undefined
      ? gambolTables('opening')
      : constrain(
          practiceRank !== undefined
            ? resolveLR2WindowTables(practiceRank, overrideBadMs)
            : initialStage !== undefined
              ? stageTablesOf(initialStage.rank, initialStage.table)
              : exRank !== undefined
                ? exRankTables(exRank)
                : resolveLR2WindowTables(resolveJudgeRankPercent(chart.judgeRank), overrideBadMs),
        );
  const timelineTables = [
    ...(gambol !== undefined ? [] : timeline).map((change) => ({
      timeUs: change.timeUs,
      tables: constrain(exRankTables(change.exRankValue)),
    })),
    // A stitched NONSTOP chart's later stages (`RulesetStageRank`); stable after the `#EXRANKxx` changes on a tie.
    ...(practiceRank !== undefined ? [] : (chart.judgeRank.stageRanks ?? [])).map((change) => ({
      timeUs: change.timeUs,
      tables:
        gambol !== undefined
          ? gambolTables(change.table === 'lr2-nonstop' ? 'nonstop' : 'opening')
          : constrain(
              change.table === 'lr2-nonstop'
                ? lr2WindowTables(resolveLR2NonstopRankWindowsMs(change.rank, overrideBadMs))
                : stageTablesOf(change.rank, change.table),
            ),
    })),
  ].sort((left, right) => left.timeUs - right.timeUs);
  const initialGauge = practice
    ? startPracticeGauge(resolveLR2Gauge(practice.gauge, effectiveTotal, noteCount), practice)
    : (courseGauge(effectiveTotal, noteCount) ?? resolveLR2Gauge(gaugeId, effectiveTotal, noteCount));
  return {
    id: RULESET_REVISIONS.lr2,
    rulesetId: 'lr2',
    windows: staticTables,
    windowsAt: (timeUs) => {
      let active = staticTables;
      for (const change of timelineTables) {
        if (change.timeUs <= timeUs) {
          active = change.tables;
        } else {
          break;
        }
      }
      return active;
    },
    selection: 'lowest',
    multiBad: true,
    ignoreLateBadOnLNHead: true,
    lnEarlyRelease: 'head-unless-beyond-good',
    pressDuringLongNote: 'rejudge-head-or-empty-poor',
    longNoteReleaseMarginUs: { note: 0, scratch: 0 },
    headBadSkipsTail: false,
    scratchHoldsBySource: false,
    comboBreaksOnEmptyPoor: false,
    poorBGAOnlyWithoutCombo: false,
    emptyPoorOnNextNoteOnly: true,
    mineTrigger: 'press-ahead-or-hold',
    hcnTick: DEFAULT_LONG_NOTE_TICK,
    ...(borrowedGauges(noteCount) ?? {
      gaugeSource,
      gauge: initialGauge,
      ...shiftGauges(initialGauge, effectiveTotal, (id) => resolveLR2Gauge(id, effectiveTotal, noteCount), noteCount),
      effectiveTotal,
    }),
    noteCount,
    moneyScore: true,
  };
}

/** beatoraja's windows, gauges and judging rules for a play (`resolveRulesetTables`). */
function resolveBeatorajaRulesetTables(ctx: RulesetTablesContext): RulesetConfig {
  const { chart, options, practice, gaugeId, gaugeSource, constrain, courseGauge, shiftGauges, borrowedGauges } = ctx;
  const noteCount = countJudgmentUnits(chart.notes);
  const effectiveTotal = practice
    ? resolvePracticeTotal(chart, noteCount, practice)
    : resolveEffectiveTotal('beatoraja', chart, noteCount);
  const customize = (tables: RulesetWindowTables): RulesetWindowTables =>
    options.customJudge === undefined ? tables : applyCustomJudgeTables(tables, options.customJudge);
  // A stitched NONSTOP chart's stages (`RulesetStageRank`): each is judged by its own rank, as beatoraja judges the chart
  // alone. A stage's `#EXRANKxx` changes (`bms-exrank-change`) stay with LR2, as beatoraja ignores `A0` in a chart alone.
  const stageTables =
    practice?.judgeRank !== undefined
      ? []
      : (chart.judgeRank.stageRanks ?? [])
          .filter((change) => change.table !== 'bms-exrank-change')
          .map((change) => ({
            timeUs: change.timeUs,
            tables: constrain(
              customize(
                resolveBeatorajaWindowTables({
                  ...chart,
                  sourceFormat: change.table === 'bmson' ? 'bmson' : 'bms',
                  judgeRank:
                    change.table === 'bms-exrank'
                      ? { defExRank: change.rank }
                      : { rank: { value: change.rank, unit: change.table === 'bmson' ? 'percent' : 'index' } },
                }),
              ),
            ),
          }));
  const tables =
    stageTables.find((change) => change.timeUs === 0)?.tables ??
    constrain(customize(resolveBeatorajaWindowTables(chart, practice?.judgeRank)));
  const mode = resolveBeatorajaMode(chart.laneMode);
  const initialGauge = practice
    ? resolvePracticeGauge(practice, effectiveTotal, noteCount, chart.laneMode)
    : (courseGauge(effectiveTotal) ?? resolveChartBeatorajaGauge(gaugeId, effectiveTotal, noteCount, chart));
  // FIVEKEYS / PMS break combo on an empty POOR (JudgeProperty combo[MS] = false).
  const comboBreaksOnEmptyPoor = mode === BEATORAJA_MODES.FIVEKEYS || mode === BEATORAJA_MODES.PMS;
  return {
    id: RULESET_REVISIONS.beatoraja,
    rulesetId: 'beatoraja',
    windows: tables,
    windowsAt: (timeUs) => {
      let active = tables;
      for (const change of stageTables) {
        if (change.timeUs > timeUs) break;
        active = change.tables;
      }
      return active;
    },
    selection: options.judgeAlgorithm ?? 'combo',
    multiBad: false,
    ignoreLateBadOnLNHead: false,
    lnEarlyRelease: 'worse-of-head-and-tail',
    pressDuringLongNote: 'ignore',
    // JudgeManager: only the key margin takes the CUSTOM JUDGE rate (`nreleasemargin`).
    longNoteReleaseMarginUs: {
      note: Math.trunc(
        ((mode === BEATORAJA_MODES.PMS ? 200_000 : 0) * (options.customJudge?.longNoteMargin ?? 100)) / 100,
      ),
      scratch: 0,
    },
    lnReleaseWaitsForTail: true,
    headBadSkipsTail: false,
    scratchHoldsBySource: true,
    comboBreaksOnEmptyPoor,
    poorBGAOnlyWithoutCombo: true,
    ...(mode === BEATORAJA_MODES.PMS ? { oneMissPerNote: true as const } : {}),
    mineTrigger: 'hold',
    hcnTick: DEFAULT_LONG_NOTE_TICK,
    ...(borrowedGauges(noteCount) ?? {
      gaugeSource,
      gauge: initialGauge,
      ...shiftGauges(initialGauge, effectiveTotal, (id) =>
        resolveChartBeatorajaGauge(id, effectiveTotal, noteCount, chart),
      ),
      effectiveTotal,
    }),
    noteCount,
    moneyScore: false,
  };
}

/** That-Which-Must-Not-Be-Named's windows, gauges and judging rules for a play (`resolveRulesetTables`). */
function resolveDXRulesetTables(ctx: RulesetTablesContext): RulesetConfig {
  const { chart, baseNotes, practice, gaugeId, gaugeSource, constrain, courseGauge, shiftGauges, borrowedGauges } = ctx;
  const noteCount = countJudgmentUnits(chart.notes);
  const effectiveTotal = resolveEffectiveTotal('dx', chart, baseNotes);
  const dxTables = constrain(DX_WINDOWS);
  // PRACTICE sets only the gauge here: the windows are fixed and the gauges do not use TOTAL.
  const initialGauge = practice
    ? startPracticeGauge(resolveDXGauge(practice.gauge, noteCount), practice)
    : (courseGauge(effectiveTotal) ?? resolveDXGauge(gaugeId, noteCount));
  return {
    id: RULESET_REVISIONS.dx,
    rulesetId: 'dx',
    windows: dxTables,
    windowsAt: () => dxTables,
    selection: 'lowest',
    multiBad: false,
    ignoreLateBadOnLNHead: false,
    // AC has no LN: one is judged once, by beatoraja's rule on AC's own windows. Supplied, not AC's behaviour.
    lnEarlyRelease: 'worse-of-head-and-tail',
    pressDuringLongNote: 'ignore',
    longNoteReleaseMarginUs: { note: 0, scratch: 0 },
    headBadSkipsTail: true,
    scratchHoldsBySource: false,
    comboBreaksOnEmptyPoor: false,
    poorBGAOnlyWithoutCombo: false,
    // AC has no mines: import LR2's policy, trigger and POOR accounting together (#1169).
    mineTrigger: 'press-ahead-or-hold',
    hcnTick: { heldJudge: 0, heldRate: 1, releasedJudge: 5, releasedRate: 1 },
    ...(borrowedGauges(noteCount) ?? {
      gaugeSource,
      gauge: initialGauge,
      ...shiftGauges(initialGauge, effectiveTotal, (id) => resolveDXGauge(id, noteCount)),
      effectiveTotal,
    }),
    noteCount,
    moneyScore: false,
  };
}

/** plugout's windows, gauges and judging rules for a play (`resolveRulesetTables`). */
function resolvePlugoutRulesetTables(ctx: RulesetTablesContext): RulesetConfig {
  const { chart, options, practice, gaugeId, gaugeSource, overrideBadMs, constrain, courseGauge } = ctx;
  const { shiftGauges, borrowedGauges } = ctx;
  // Long notes count twice: the tail is a judgment of its own, and TOTAL's default counts it too.
  const played = withoutLeftOutNotes(chart, options);
  const noteCount = countJudgmentUnits(played.notes);
  const effectiveTotal =
    practice === undefined
      ? resolveEffectiveTotal('plugout', played, noteCount)
      : readPracticeTotal('plugout', played, practice);
  return resolvePlugoutRuleset({
    chart: played,
    practice,
    gaugeId,
    gaugeSource,
    noteCount,
    effectiveTotal,
    overrideBadMs,
    constrain,
    startPracticeGauge,
    courseGauge,
    shiftGauges,
    borrowedGauges,
  });
}
