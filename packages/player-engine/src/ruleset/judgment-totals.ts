/**
 * What a play's judgment counts come to: the notes judged, the combo breaks and the BP. A play counts three kinds of
 * POOR, and each figure takes different ones in, so everything reads them from here instead of adding the counts up:
 *
 * | POOR                                         | notes judged, combo breaks | BP  |
 * | -------------------------------------------- | -------------------------- | --- |
 * | a note judged POOR (`notePoor`)              | yes                        | yes |
 * | an empty POOR (`emptyPoor`)                  | no                         | yes |
 * | a mine hit counted as a POOR (`minePoor`)    | no                         | yes |
 *
 * As LR2 counts them: an empty POOR and a mine add to its POOR alone, and neither moves its note count nor breaks the
 * combo (OpenLR2 `ApplyJudgeNote`, `ApplyJudgeMine`).
 *
 * Under a ruleset that charges a note one miss at most (beatoraja's 9 KEY) the counts do not say how many notes were
 * judged: a BAD leaves its note to be judged again, and a note that drew its miss goes by without a POOR. The play then
 * counts them itself (`judgedNotes`).
 *
 * `poor` is always the engine's: the notes judged POOR and the mine hits, never the empty POORs. The POOR a screen shows
 * under LR2 has them too (`resolveDisplayedPoor`); a result that carries that one is read through
 * {@link resolveResultJudgments}.
 */

import { resolveMissCount } from './clear-lamp.ts';
import type { ScoreSummary } from './score.ts';

/** The counts that say how many notes were judged, as the engine keeps them ({@link ScoreSummary}). */
export type NoteJudgmentCounts = Readonly<
  Pick<ScoreSummary, 'perfect' | 'great' | 'good' | 'bad' | 'poor'> & {
    minePoor?: number | undefined;
    judgedNotes?: number | undefined;
  }
>;

/** The counts {@link countJudgmentTotals} reads. */
export type JudgmentCounts = NoteJudgmentCounts & { readonly emptyPoor?: number | undefined };

/** What a play's judgment counts come to; see {@link countJudgmentTotals}. */
export interface JudgmentTotals {
  /** The notes judged POOR: no empty POOR and no mine hit. */
  readonly notePoor: number;
  /** The empty POORs. */
  readonly emptyPoor: number;
  /** The notes judged so far: every PERFECT, GREAT, GOOD and BAD, and {@link notePoor}, unless the play counted them. */
  readonly judgedNotes: number;
  /** The judgments that break a combo: every BAD, and {@link notePoor}. */
  readonly comboBreaks: number;
  /** The BP so far: every BAD and every POOR, the empty POORs and mine hits too. */
  readonly missCount: number;
}

/** The notes `counts` have judged: the play's own count, else every judgment that takes a note, which a mine hit does not. */
export function countJudgedNotes(counts: NoteJudgmentCounts): number {
  const { perfect, great, good, bad, poor, minePoor = 0, judgedNotes } = counts;
  return judgedNotes ?? perfect + great + good + bad + poor - minePoor;
}

/** What `counts` come to: the notes judged, the combo breaks and the BP (see the module comment). */
export function countJudgmentTotals(counts: JudgmentCounts): JudgmentTotals {
  const { bad, poor, emptyPoor = 0, minePoor = 0 } = counts;
  const notePoor = poor - minePoor;
  return {
    notePoor,
    emptyPoor,
    judgedNotes: countJudgedNotes(counts),
    comboBreaks: bad + notePoor,
    missCount: resolveMissCount({ bad, poor, emptyPoor }),
  };
}

/**
 * The score of a play's result with the engine's `poor`. The result of a play under LR2 shows its empty POORs in
 * `score.poor` and keeps the count without them beside it (`judgedPoor`).
 */
export function resolveResultJudgments<Score extends { readonly poor: number }>(result: {
  readonly score: Score;
  readonly judgedPoor?: number | undefined;
}): Score {
  return result.judgedPoor === undefined ? result.score : { ...result.score, poor: result.judgedPoor };
}
