import { mergeBestRecord, type BestRecord, type RecordPlay, type RecordPolicy } from '@be-music/player-engine/records';
import { LR2_NUM, LR2_OP } from '../ids/index.ts';
import type { LR2BestRecord } from './chart-facts.ts';
import { lr2Percent, lr2PercentAfterDot, lr2RankIndex, type LR2PlayerStats } from './score.ts';

/** A finished play as LR2 keeps the player's status after it, with its BAD + POOR as the result says (`missCount`). */
export interface LR2PlayedStats extends LR2PlayerStats {
  /**
   * The BADs, POORs and empty POORs with the notes never reached, as LR2 keeps the fewest of. It is the result's own
   * (`PlayResult.missCount`), which counts the notes of the `#CONDITIONAL` branches taken; the stats' `total` does not.
   */
  readonly missCount: number;
}

/**
 * The best record once `play` is saved, as LR2 has it on the result screen (OpenLR2 `SaveResult`): the better lamp, the
 * higher EX score with its judgments and money score, the higher max combo, the fewer BAD + POOR, one more play that
 * cleared or failed, and the options it was cleared with. `policy` is what the play's options let it change: an assisted
 * play moves no score, one saved nowhere leaves the record as it was, and one with a lamp of its own (D-BATTLE, SP TO
 * DP, EXTRA MODE) adds to the counts alone.
 */
export function lr2RecordAfter(
  before: LR2BestRecord | undefined,
  play: Omit<RecordPlay, 'missCount' | 'score' | 'judgments'>,
  player: LR2PlayedStats,
  policy?: RecordPolicy,
): LR2BestRecord | undefined {
  if (policy?.keepsRecord === false) return before;
  const { missCount, score, perfect, great, good, bad, poor } = player;
  const merged = mergeBestRecord(
    before !== undefined ? engineRecord(before) : undefined,
    { ...play, missCount, score, judgments: { perfect, great, good, bad, poor, emptyPoor: 0 } },
    policy,
  );
  if (policy === undefined || policy.recordSlot === 'main') return merged;
  return { ...merged, lamp: before?.lamp ?? 'NO_PLAY', lr2ClearOptions: before?.lr2ClearOptions ?? 0 };
}

/** `record` as the engine merges records: with a lamp, and the empty POORs counted. */
function engineRecord({ judgments, ...record }: LR2BestRecord): BestRecord {
  return {
    ...record,
    lamp: record.lamp ?? 'NO_PLAY',
    ...(judgments !== undefined ? { judgments: { ...judgments, emptyPoor: judgments.emptyPoor ?? 0 } } : {}),
  };
}

/** How many ninths of the highest EX score a score holds: LR2's rank before it names one. */
function rankStep(exScore: number, notes: number): number {
  return Math.floor((exScore * 9) / (notes * 2));
}

/**
 * The ops of what a play changed in the record it met (OpenLR2 `GetOptionFlag_dst` 320-335): the rank before (320-327),
 * and a higher EX score (330), max combo (331) and rank (335) and fewer BAD + POOR (332). A chart never played has no
 * rank before and no BAD + POOR to beat, so only the EX score and max combo light on it.
 */
export function resolveLR2UpdateOps(player: LR2PlayedStats, before: LR2BestRecord | undefined): number[] {
  const ops: number[] = [];
  if (player.exScore > (before?.exScore ?? 0)) ops.push(LR2_OP.SCORE_UPDATED);
  if (player.maxCombo > (before?.maxCombo ?? 0)) ops.push(LR2_OP.MAX_COMBO_UPDATED);
  if (before?.missCount !== undefined && player.missCount < before.missCount) ops.push(LR2_OP.MIN_BP_UPDATED);
  if (before?.exScore === undefined) return ops;
  const rank = lr2RankIndex(before.exScore, player.total);
  if (rank === undefined) return ops;
  ops.push(LR2_OP.PREVIOUS_RANK_AAA + rank);
  if (rankStep(before.exScore, player.total) < rankStep(player.exScore, player.total)) ops.push(LR2_OP.RANK_UPDATED);
  return ops;
}

/**
 * The numbers of the record a play met, the play and the difference (OpenLR2 `SetObjectValue_Num` 170-178, 183 / 184):
 * the EX score (170-172), max combo (173-175), BAD + POOR (176-178, the empty POORs and the notes never reached among
 * them, so negative where the play did better) and the record's rate with its two digits after the dot. Nothing before
 * the play reads 0. `undefined` for any other number.
 */
export function resolveLR2UpdateNumber(
  num: number,
  player: LR2PlayedStats,
  before: LR2BestRecord | undefined,
): number | undefined {
  const exScore = before?.exScore ?? 0;
  const maxCombo = before?.maxCombo ?? 0;
  const missCount = before?.missCount ?? 0;
  switch (num) {
    case LR2_NUM.RESULT_EXSCORE_BEFORE:
      return exScore;
    case LR2_NUM.RESULT_EXSCORE:
      return player.exScore;
    case LR2_NUM.RESULT_EXSCORE_DIFF:
      return player.exScore - exScore;
    case LR2_NUM.RESULT_MAX_COMBO_BEFORE:
      return maxCombo;
    case LR2_NUM.RESULT_MAX_COMBO:
      return player.maxCombo;
    case LR2_NUM.RESULT_MAX_COMBO_DIFF:
      return player.maxCombo - maxCombo;
    case LR2_NUM.RESULT_MIN_BP_BEFORE:
      return missCount;
    case LR2_NUM.RESULT_MIN_BP:
      return player.missCount;
    case LR2_NUM.RESULT_MIN_BP_DIFF:
      return player.missCount - missCount;
    case LR2_NUM.RESULT_RATE_BEFORE:
      return lr2Percent(exScore, player.total * 2);
    case LR2_NUM.RESULT_RATE_BEFORE_AFTERDOT:
      return lr2PercentAfterDot(exScore, player.total * 2);
    default:
      return undefined;
  }
}
