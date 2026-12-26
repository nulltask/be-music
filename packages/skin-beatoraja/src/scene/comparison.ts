import { BEATORAJA_NUM, BEATORAJA_OP } from '../runtime-ids.ts';
import type { BeatorajaComparison, BeatorajaScoreInput } from './inputs.ts';
import { beatorajaScoreRate, RANK_BORDERS_IN_27THS } from './score.ts';

/** The part of a score the comparison reads. */
export type BeatorajaComparedScore = Pick<BeatorajaScoreInput, 'exScore' | 'total'>;

/** What the EX score of `finalEXScore` over the whole chart comes to by the notes judged so far, truncated. */
function paceOf(finalEXScore: number, total: number, judged: number): number {
  return total > 0 ? Math.trunc((finalEXScore * Math.min(judged, total)) / total) : 0;
}

/** The target's EX score by now: its ghost's when it has one, else its share of the whole. `undefined` without one. */
function targetPace(comparison: BeatorajaComparison, total: number, judged: number): number | undefined {
  if (comparison.targetEXScore === undefined) return undefined;
  return comparison.targetPaceEXScore ?? paceOf(comparison.targetEXScore, total, judged);
}

/** An EX score's rate over every note; beatoraja's best and target rates are 0, not 100 %, on a chart without notes. */
function comparedRate(exScore: number, total: number): { readonly whole: number; readonly afterDot: number } {
  return total > 0 ? beatorajaScoreRate(exScore, total) : { whole: 0, afterDot: 0 };
}

/**
 * The points left to the next rank (number 154, `ScoreDataProperty.nextrank`): from the EX score's rate over every note
 * to the next border (3/27, 6/27 … 24/27), counted in the points of the notes judged so far. Past AAA, the points missed
 * so far.
 */
function nextRankPoints(score: BeatorajaComparedScore, judged: number): number {
  const progressMaximum = judged * 2;
  const rate = score.total > 0 ? Math.fround(score.exScore / (score.total * 2)) : 1;
  if (score.total <= 0) return progressMaximum - score.exScore;
  for (let border = 3; border < 27; border += 3) {
    if (rate < Math.fround(border / 27)) return Math.ceil((border / 27 - rate) * progressMaximum);
  }
  return progressMaximum - score.exScore;
}

/**
 * A play's or a result's number that compares its score with the best record and the target (`IntegerPropertyFactory`,
 * `ScoreDataProperty`); `undefined` for another id. `judged` is the notes judged so far (every note on a result).
 *
 * - The best record's EX score (150 / 170) and its rate (183 / 184), and the score against the record's share by now
 *   (152 / 172). A chart without a record reads 0.
 * - The target's EX score (121 / 151 / 271) and its rate (122 / 123, 135 / 136, 157 / 158), and the score against its
 *   pace (108 / 128 / 153). They hide without a target (`TargetProperty.isTargetAvailable`).
 * - The points to the next rank (154).
 */
export function resolveBeatorajaComparisonNumber(
  id: number,
  score: BeatorajaComparedScore | undefined,
  judged: number,
  comparison: BeatorajaComparison,
): number | undefined {
  const exScore = score?.exScore ?? 0;
  const total = score?.total ?? 0;
  const best = comparison.bestEXScore ?? 0;
  const target = comparison.targetEXScore;
  switch (id) {
    case BEATORAJA_NUM.HIGHSCORE:
    case BEATORAJA_NUM.HIGHSCORE2:
      return best;
    case BEATORAJA_NUM.BEST_RATE:
      return comparedRate(best, total).whole;
    case BEATORAJA_NUM.BEST_RATE_AFTERDOT:
      return comparedRate(best, total).afterDot;
    case BEATORAJA_NUM.DIFF_HIGHSCORE:
    case BEATORAJA_NUM.DIFF_HIGHSCORE2:
      return exScore - paceOf(best, total, judged);
    case BEATORAJA_NUM.TARGET_SCORE:
    case BEATORAJA_NUM.TARGET_SCORE2:
    case BEATORAJA_NUM.RIVAL_SCORE:
      return target;
    case BEATORAJA_NUM.TARGET_SCORE_RATE:
    case BEATORAJA_NUM.TARGET_TOTAL_RATE:
    case BEATORAJA_NUM.TARGET_SCORE_RATE2:
      return target !== undefined ? comparedRate(target, total).whole : undefined;
    case BEATORAJA_NUM.TARGET_SCORE_RATE_AFTERDOT:
    case BEATORAJA_NUM.TARGET_TOTAL_RATE_AFTERDOT:
    case BEATORAJA_NUM.TARGET_SCORE_RATE_AFTERDOT2:
      return target !== undefined ? comparedRate(target, total).afterDot : undefined;
    case BEATORAJA_NUM.DIFF_EXSCORE:
    case BEATORAJA_NUM.DIFF_EXSCORE2:
    case BEATORAJA_NUM.DIFF_TARGETSCORE: {
      const pace = targetPace(comparison, total, judged);
      return pace !== undefined ? exScore - pace : undefined;
    }
    case BEATORAJA_NUM.DIFF_NEXTRANK:
      return score !== undefined ? nextRankPoints(score, judged) : 0;
    default:
      return undefined;
  }
}

/**
 * A score bar's length as a rate, 0..1 (`FloatPropertyFactory.RateType`), `undefined` for another type: the EX score
 * over every note (110, and 147) and over the notes judged so far (111), the best record's by now (112) and whole
 * (113), and the target's by now (114) and whole (115; both 0 without a target).
 */
export function resolveBeatorajaScoreRateValue(
  type: number,
  score: BeatorajaComparedScore | undefined,
  judged: number,
  comparison: BeatorajaComparison,
): number | undefined {
  const total = score?.total ?? 0;
  const maximum = total * 2;
  const over = (exScore: number): number => (maximum > 0 ? exScore / maximum : 0);
  switch (type) {
    case 110:
      return maximum > 0 ? over(score!.exScore) : 1;
    case 147:
      return over(score?.exScore ?? 0);
    case 111:
      return judged > 0 ? (score?.exScore ?? 0) / (judged * 2) : 1;
    case 112:
      return over(paceOf(comparison.bestEXScore ?? 0, total, judged));
    case 113:
      return over(comparison.bestEXScore ?? 0);
    case 114:
      return over(targetPace(comparison, total, judged) ?? 0);
    case 115:
      return over(comparison.targetEXScore ?? 0);
    default:
      return undefined;
  }
}

/**
 * The ops that compare a play's or a result's score (`BooleanPropertyFactory`): the best record's rank (320 AAA … 327 F;
 * F without a record, as `ScoreDataProperty` rates a missing one 0), whether the score's rate so far is above (335) or
 * at (1335) the record's, and against the target's whole score a win (352), a loss (353) or a draw (354), none of the
 * three without a target.
 */
export function resolveBeatorajaComparisonOps(
  score: BeatorajaComparedScore,
  judged: number,
  comparison: BeatorajaComparison,
): number[] {
  const ops: number[] = [];
  const best = comparison.bestEXScore ?? 0;
  const maximum = score.total * 2;
  const rank = RANK_BORDERS_IN_27THS.findIndex((border) => best * 27 >= border * maximum);
  ops.push(BEATORAJA_OP.BEST_AAA_1P + (maximum > 0 ? rank : RANK_BORDERS_IN_27THS.length - 1));
  // Cross-multiplied, so two equal rates compare equal: score / (judged × 2) against best / maximum.
  const ahead =
    judged > 0
      ? score.exScore * maximum - best * judged * 2
      : // Nothing judged yet rates 100 %, against a record's 0 % on a chart without notes.
        maximum > 0
        ? maximum - best
        : 1;
  if (ahead > 0) ops.push(BEATORAJA_OP.UPDATE_SCORERANK);
  else if (ahead === 0) ops.push(BEATORAJA_OP.DRAW_SCORERANK);
  const target = comparison.targetEXScore;
  if (target !== undefined) {
    ops.push(
      score.exScore > target
        ? BEATORAJA_OP.RESULT_1P_WIN
        : score.exScore < target
          ? BEATORAJA_OP.RESULT_2P_WIN
          : BEATORAJA_OP.RESULT_DRAW,
    );
  }
  return ops;
}
