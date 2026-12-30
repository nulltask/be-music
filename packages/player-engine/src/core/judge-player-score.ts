import {
  GAUGE_JUDGE_BAD,
  GAUGE_JUDGE_EMPTY_POOR,
  GAUGE_JUDGE_GOOD,
  GAUGE_JUDGE_GREAT,
  GAUGE_JUDGE_MISS_POOR,
  GAUGE_JUDGE_PGREAT,
  RulesetGauge,
  type GaugeJudgeIndex,
} from '../ruleset/gauge.ts';
import type { LongNoteMode } from '@be-music/chart-model';
import type { TimedPlayableNote } from '../playable-notes.ts';
import type { RulesetConfig } from '../ruleset/definitions.ts';
import { isConditionalFullCombo } from './conditional-full-combo.ts';
import { createConditionalNoteCounter } from './conditional-note-count.ts';
import type { ConditionalPlay } from './conditional-play.ts';
import type { PlayerSummary } from './engine-types.ts';
import type { GrooveGaugeJudgmentKind } from './groove-gauge.ts';
import type { JudgeCoreScore } from './judge-core.ts';
import { createScoreTracker, type ScoreTracker } from './scoring.ts';
import type { PlayerGaugeSummary } from './ui-signal-bus.ts';

/**
 * What a player scores on a ruleset, live or re-judged from a replay: the judgment counts, the gauge, the combo and the
 * score, as the judge core updates them.
 */

/** A player's score and gauge on `ruleset`, and how to put them back to the play's start. */
export function createPlayerScore(
  ruleset: RulesetConfig,
  courseCarry: { readonly combo: number; readonly maxCombo: number } | undefined,
): { score: JudgeCoreScore; summary: PlayerSummary; resetScore: () => void } {
  const { reset: resetSummary, ...initialSummary } = createInitialPlayerSummary(ruleset, ruleset.noteCount);
  const score: JudgeCoreScore = {
    ...initialSummary,
    scoreTracker: createScoreTracker({
      moneyScore: ruleset.moneyScore,
      plugoutScore: ruleset.plugoutScore === true,
      ...(courseCarry !== undefined ? { course: courseCarry } : {}),
    }),
  };
  const summary: PlayerSummary = score.summary;
  const tracker = score.scoreTracker;
  // The summary reads the combos off the tracker the judges update, so it always shows the live ones.
  Object.defineProperties(summary, {
    combo: { get: () => tracker.combo, enumerable: true, configurable: true },
    maxCombo: { get: () => tracker.maxCombo, enumerable: true, configurable: true },
  });
  if (tracker.course !== undefined) {
    // The same object the tracker updates, so the summary always shows the live course combo.
    summary.course = tracker.course;
  }
  return {
    score,
    summary,
    resetScore: () => {
      resetSummary();
      tracker.combo = 0;
      tracker.maxCombo = 0;
      if (tracker.course !== undefined && courseCarry !== undefined) {
        tracker.course.combo = courseCarry.combo;
        tracker.course.maxCombo = Math.max(courseCarry.maxCombo, courseCarry.combo);
      }
    },
  };
}

export function createInitialPlayerSummary(
  ruleset: RulesetConfig,
  totalNotes: number,
): {
  summary: PlayerSummary;
  applyGaugeJudge: (judge: GrooveGaugeJudgmentKind) => void;
  applyGaugeDelta: (delta: number) => void;
  applyGaugeTick: (judge: GaugeJudgeIndex, rate: number) => void;
  /** Empties the gauge for good (LR2's `HP = 0` on leaving a reversed play with notes outstanding). */
  drainGaugeToZero: () => void;
  /** Puts the summary and the gauge back to the play's start, in place (a seek rebuilds the play from there). */
  reset: () => void;
} {
  let gauge = new RulesetGauge(ruleset.gauge, ruleset.gaugeFallback, ruleset.gaugeBank);
  const gaugeSummary: PlayerGaugeSummary = {
    current: gauge.value,
    max: gauge.spec.max,
    clearThreshold: gauge.spec.border,
    initial: gauge.spec.initial,
    effectiveTotal: ruleset.effectiveTotal,
    cleared: gauge.cleared(),
    // Ruleset-scoped gauge id (`GROOVE` / `NORMAL` / `HARD` / `EX-HARD` / …) so consumers can label the run's
    // clear lamp without inferring from the threshold, which collides between line-ups.
    type: gauge.spec.id,
    ...(ruleset.gaugeSource !== ruleset.rulesetId ? { source: ruleset.gaugeSource } : {}),
    survival: gauge.spec.survival,
    failedMidPlay: gauge.failedMidPlay,
    ...(gauge.values ? { values: gauge.values } : {}),
  };
  const syncGaugeSummary = (): void => {
    if (gauge.values) gaugeSummary.values = gauge.values;
    gaugeSummary.type = gauge.spec.id;
    gaugeSummary.max = gauge.spec.max;
    gaugeSummary.clearThreshold = gauge.spec.border;
    gaugeSummary.initial = gauge.spec.initial;
    gaugeSummary.survival = gauge.spec.survival;
    gaugeSummary.current = gauge.value;
    gaugeSummary.cleared = gauge.cleared();
    gaugeSummary.failedMidPlay = gauge.failedMidPlay;
  };

  const summary: PlayerSummary = {
    total: totalNotes,
    perfect: 0,
    fast: 0,
    slow: 0,
    great: 0,
    good: 0,
    bad: 0,
    poor: 0,
    emptyPoor: 0,
    ...(ruleset.oneMissPerNote === true ? { judgedNotes: 0 } : {}),
    exScore: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    gauge: gaugeSummary,
  };

  return {
    summary,
    applyGaugeJudge: (judge: GrooveGaugeJudgmentKind): void => {
      gauge.applyJudge(GROOVE_GAUGE_JUDGE_TO_RULESET_INDEX[judge]);
      syncGaugeSummary();
    },
    applyGaugeDelta: (delta: number): void => {
      // Raw deltas (mine damage) bypass the per-judge table, the guts softening, and the TOTAL modifier — every
      // ruleset specifies mine damage directly as a gauge percentage — but still kill a survival gauge that bottoms out.
      gauge.applyRawDelta(delta);
      syncGaugeSummary();
    },
    applyGaugeTick: (judge: GaugeJudgeIndex, rate: number): void => {
      gauge.applyJudge(judge, rate);
      syncGaugeSummary();
    },
    drainGaugeToZero: (): void => {
      gauge.drainToZero();
      syncGaugeSummary();
    },
    reset: (): void => {
      gauge = new RulesetGauge(ruleset.gauge, ruleset.gaugeFallback, ruleset.gaugeBank);
      syncGaugeSummary();
      delete summary.minePoor;
      if (summary.judgedNotes !== undefined) summary.judgedNotes = 0;
      for (const key of ['perfect', 'fast', 'slow', 'great', 'good', 'bad', 'poor', 'emptyPoor', 'exScore'] as const) {
        summary[key] = 0;
      }
      summary.score = 0;
    },
  };
}

/** Engine judge kinds mapped onto the ruleset gauge tables' beatoraja-ordered indices. */
export const GROOVE_GAUGE_JUDGE_TO_RULESET_INDEX: Record<GrooveGaugeJudgmentKind, GaugeJudgeIndex> = {
  PERFECT: GAUGE_JUDGE_PGREAT,
  GREAT: GAUGE_JUDGE_GREAT,
  GOOD: GAUGE_JUDGE_GOOD,
  BAD: GAUGE_JUDGE_BAD,
  POOR: GAUGE_JUDGE_MISS_POOR,
  EMPTY_POOR: GAUGE_JUDGE_EMPTY_POOR,
};

/**
 * Whether the play is a full combo, where the counts cannot tell: an empty POOR or a kept BAD that broke the combo can be
 * followed by one that takes in every note. `undefined` where the counts do.
 */
export function resolveFullComboVerdict(
  { comboBreaksOnEmptyPoor, oneMissPerNote }: Pick<RulesetConfig, 'comboBreaksOnEmptyPoor' | 'oneMissPerNote'>,
  summary: Pick<PlayerSummary, 'total' | 'emptyPoor' | 'bad'>,
  { combo }: Pick<ScoreTracker, 'combo'>,
): boolean | undefined {
  const mayRecover = summary.emptyPoor > 0 || (oneMissPerNote === true && summary.bad > 0);
  return comboBreaksOnEmptyPoor && mayRecover ? summary.total > 0 && combo === summary.total : undefined;
}

/**
 * Makes the summary of a player whose chart has `#CONDITIONAL` blocks show what its note count cannot tell, read live as
 * its combos are: how many judgments the play has to make ({@link createConditionalNoteCounter}) and whether it is a full
 * combo so far ({@link isConditionalFullCombo}).
 */
export function defineConditionalResults(
  player: { readonly ruleset: RulesetConfig; readonly score: JudgeCoreScore },
  { scorableNotes, lnMode }: { readonly scorableNotes: readonly TimedPlayableNote[]; readonly lnMode: LongNoteMode },
  conditional: ConditionalPlay,
  autoScratchChannels: ReadonlySet<string> | undefined,
): void {
  const { summary, scoreTracker } = player.score;
  const { autoScratchUnjudged, comboBreaksOnEmptyPoor, noteCount, oneMissPerNote } = player.ruleset;
  const notes = {
    conditional,
    scorableNotes,
    ...(autoScratchUnjudged === true && autoScratchChannels !== undefined
      ? { uncountedChannels: autoScratchChannels }
      : {}),
  };
  const playedNoteCount = createConditionalNoteCounter({ ...notes, chartLNMode: lnMode, noteCount });
  const facts = { ...notes, playedNoteCount, summary, oneMissPerNote };
  Object.defineProperties(summary, {
    playedNoteCount: { get: playedNoteCount, enumerable: true, configurable: true },
    fullCombo: {
      get: () => isConditionalFullCombo(comboBreaksOnEmptyPoor ? { ...facts, combo: scoreTracker.combo } : facts),
      enumerable: true,
      configurable: true,
    },
  });
}
