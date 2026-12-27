/**
 * What a play's judgment counts come to: the notes judged, the combo breaks and the BP. A play counts three kinds of
 * POOR, and each figure takes different ones in, so every screen reads them from here instead of adding the counts up:
 *
 * | POOR                                         | notes judged, combo breaks | BP  |
 * | -------------------------------------------- | -------------------------- | --- |
 * | a note judged POOR (`notePoor`)              | yes                        | yes |
 * | an empty POOR (`emptyPoor`)                  | no                         | yes |
 * | a mine hit counted as a POOR (`minePoor`)    | no                         | yes |
 *
 * As LR2 counts them: an empty POOR and a mine add to its POOR alone, and neither moves its note count nor breaks the
 * combo (OpenLR2 `ApplyJudgeNote`, `ApplyJudgeMine`).
 */

import { resolveMissCount, type ScoreSummary } from '@be-music/player-engine/ruleset';

/**
 * A play's score as its readouts show it. Under LR2 `poor` counts the empty POORs too, as LR2's own POOR does, and
 * `judgedPoor` keeps the count without them; the other rulesets show them apart and leave `judgedPoor` out.
 */
export interface DisplayedScore extends ScoreSummary {
  /**
   * The POOR count without the empty POORs, present when `poor` counts them in. It still counts the mine hits
   * (`minePoor`).
   */
  judgedPoor?: number;
}

/** The counts {@link countJudgmentTotals} reads; a {@link DisplayedScore} and an engine summary both fit. */
export type JudgmentCounts = Readonly<
  Pick<DisplayedScore, 'perfect' | 'great' | 'good' | 'bad' | 'poor'> & {
    emptyPoor?: number | undefined;
    minePoor?: number | undefined;
    judgedPoor?: number | undefined;
  }
>;

/** What a play's judgment counts come to; see {@link countJudgmentTotals}. */
export interface JudgmentTotals {
  /** The notes judged POOR: no empty POOR and no mine hit. */
  readonly notePoor: number;
  /** The empty POORs, whether or not the POOR shown counts them in. */
  readonly emptyPoor: number;
  /** The notes judged so far: every PERFECT, GREAT, GOOD and BAD, and {@link notePoor}. */
  readonly judgedNotes: number;
  /** The judgments that break a combo: every BAD, and {@link notePoor}. */
  readonly comboBreaks: number;
  /** The BP so far: every BAD and every POOR, the empty POORs and mine hits too. */
  readonly missCount: number;
}

/** What `counts` come to: the notes judged, the combo breaks and the BP (see the module comment). */
export function countJudgmentTotals(counts: JudgmentCounts): JudgmentTotals {
  const { perfect, great, good, bad, emptyPoor = 0, minePoor = 0 } = counts;
  const poor = counts.judgedPoor ?? counts.poor;
  const notePoor = poor - minePoor;
  return {
    notePoor,
    emptyPoor,
    judgedNotes: perfect + great + good + bad + notePoor,
    comboBreaks: bad + notePoor,
    missCount: resolveMissCount({ bad, poor, emptyPoor }),
  };
}
