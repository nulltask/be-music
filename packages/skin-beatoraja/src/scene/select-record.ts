import { BEATORAJA_OP } from '../runtime-ids.ts';
import { resolveBeatorajaComparisonOps, type BeatorajaComparedScore } from './comparison.ts';
import { beatorajaGenericRankOps, beatorajaRankOps } from './score.ts';
import type { BeatorajaSelectInput } from './select.ts';

/** What the select screen reads of a bar's best record; a score kept before a field was has none of it. */
export interface BeatorajaSelectRecord {
  readonly exScore?: number;
  readonly maxCombo?: number;
  /** The fewest BP of a play (`resolveMissCount`: BAD, POOR, empty POOR and the notes never judged). */
  readonly missCount?: number;
  readonly playCount?: number;
}

/**
 * The notes of the bar under the cursor: a chart's, or a course's stages' together when the library has them all.
 * `undefined` for a folder bar and for a count nobody knows.
 */
export function beatorajaSelectNotes(input: Pick<BeatorajaSelectInput, 'focused'>): number | undefined {
  const entry = input.focused;
  if (entry?.kind === 'chart') {
    const { catalogStats, totalNotes } = entry.chart;
    return catalogStats === undefined ? totalNotes : catalogStats.noteCount;
  }
  if (entry?.kind !== 'course' || entry.course.stages.length === 0) return undefined;
  let notes = 0;
  for (const { chart } of entry.course.stages) {
    const count = chart?.catalogStats === undefined ? chart?.totalNotes : chart.catalogStats.noteCount;
    if (count === undefined) return undefined;
    notes += count;
  }
  return notes;
}

/** The focused bar's best score, as the score numbers compare it; `undefined` without one. */
export function beatorajaSelectScore(
  input: Pick<BeatorajaSelectInput, 'focused' | 'record'>,
): BeatorajaComparedScore | undefined {
  const exScore = input.record?.exScore;
  const total = beatorajaSelectNotes(input);
  return exScore !== undefined && total !== undefined ? { exScore, total } : undefined;
}

/**
 * The rank ops of the focused bar's best score: the bar's own `ScoreDataProperty` holds it as the score and as the best
 * one, so the 1P (200-207), result (300-307) and "now" (340-347) ranks, every rank it reaches (220-227) and the best
 * record's (320-327) are all its own, and its rate draws with itself (1335). A bar never played lights no rank but the
 * best record's F and `UPDATE_SCORERANK` (335), as beatoraja rates a missing score 100 % and a missing record 0 %.
 */
export function resolveBeatorajaSelectRecordOps(input: BeatorajaSelectInput): number[] {
  const score = beatorajaSelectScore(input);
  if (score === undefined) {
    // A record whose score is not known is no missing one: nothing says which rank it has.
    return input.record === undefined ? [BEATORAJA_OP.BEST_F_1P, BEATORAJA_OP.UPDATE_SCORERANK] : [];
  }
  return [
    ...beatorajaRankOps(score, score.total),
    ...beatorajaGenericRankOps(score),
    ...resolveBeatorajaComparisonOps(score, score.total, { bestEXScore: score.exScore }),
  ];
}
