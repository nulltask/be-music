import type { JudgmentKind } from '../ruleset/score.ts';
import type { RecordJudgments } from './best-record.ts';

/**
 * What a player has played over every chart and ruleset, as LR2 keeps it on its player (`playerstat`) and beatoraja on
 * its (`PlayerData`): the plays with how many cleared and failed, the judgments, the combo carried from play to play and
 * the time played.
 */
export interface PlayerTotals {
  readonly plays: number;
  readonly clears: number;
  readonly fails: number;
  readonly judgments: RecordJudgments;
  /** The combo running over the plays: a play goes on with the combo the one before it ended on. */
  readonly combo: number;
  /** The longest combo over the plays. */
  readonly maxCombo: number;
  readonly playSeconds: number;
}

export const EMPTY_PLAYER_TOTALS: PlayerTotals = {
  plays: 0,
  clears: 0,
  fails: 0,
  judgments: { perfect: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0 },
  combo: 0,
  maxCombo: 0,
  playSeconds: 0,
};

/** The combos of one play: the notes hit before its first break, its longest combo and the one it ended on. */
export interface PlayComboRuns {
  readonly first: number;
  readonly longest: number;
  readonly last: number;
  readonly broken: boolean;
}

/**
 * The combos of a play from the judgment of each note, oldest first. A GOOD or better goes on with the combo and a BAD
 * or POOR breaks it (OpenLR2 `ApplyJudgeNote`); an empty POOR judges no note and breaks none.
 */
export function resolvePlayComboRuns(judgments: Iterable<JudgmentKind>): PlayComboRuns {
  let first = 0;
  let longest = 0;
  let last = 0;
  let broken = false;
  for (const judgment of judgments) {
    if (judgment === 'BAD' || judgment === 'POOR') {
      broken = true;
      last = 0;
      continue;
    }
    last += 1;
    if (!broken) first = last;
    if (last > longest) longest = last;
  }
  return { first, longest, last, broken };
}

/** What one play adds to a player's totals. */
export interface PlayerTotalsPlay {
  /** Whether the play cleared; absent for a course stage, whose course counts as the one play. */
  readonly cleared?: boolean;
  readonly judgments?: RecordJudgments;
  readonly combos?: PlayComboRuns;
  readonly playSeconds?: number;
}

/**
 * Adds a play to a player's totals. A course adds each stage without a verdict and the run with its verdict alone, so
 * the course is one play whose judgments and time are its stages' (OpenLR2 `SaveResult` and `ProcS_subCourseResult`).
 */
export function addPlayToTotals(totals: PlayerTotals, play: PlayerTotalsPlay): PlayerTotals {
  const { cleared, judgments, combos } = play;
  const seconds = play.playSeconds ?? 0;
  const combo = combos === undefined ? totals.combo : combos.broken ? combos.last : totals.combo + combos.last;
  return {
    plays: totals.plays + (cleared === undefined ? 0 : 1),
    clears: totals.clears + (cleared === true ? 1 : 0),
    fails: totals.fails + (cleared === false ? 1 : 0),
    judgments: judgments === undefined ? totals.judgments : sumJudgments(totals.judgments, judgments),
    combo,
    maxCombo: Math.max(totals.maxCombo, combo, combos?.longest ?? 0, totals.combo + (combos?.first ?? 0)),
    playSeconds: totals.playSeconds + (Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0),
  };
}

function sumJudgments(left: RecordJudgments, right: RecordJudgments): RecordJudgments {
  return {
    perfect: left.perfect + right.perfect,
    great: left.great + right.great,
    good: left.good + right.good,
    bad: left.bad + right.bad,
    poor: left.poor + right.poor,
    emptyPoor: left.emptyPoor + right.emptyPoor,
  };
}
