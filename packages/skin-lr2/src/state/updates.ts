import { mergeBestRecord, type RecordPlay } from '@be-music/player-engine/records';
import { LR2_NUM, LR2_OP } from '../ids/index.ts';
import type { LR2BestRecord } from './chart-facts.ts';
import { lr2MissCount, lr2Percent, lr2PercentAfterDot, lr2RankIndex, type LR2PlayerStats } from './score.ts';

/**
 * The best record once `play` is saved, as LR2 has it on the result screen (OpenLR2 `SaveResult`): the better lamp, the
 * higher EX score with its judgments and money score, the higher max combo, the fewer BAD + POOR and one more play.
 */
export function lr2RecordAfter(
  before: LR2BestRecord | undefined,
  play: Omit<RecordPlay, 'missCount'>,
  player: LR2PlayerStats,
): LR2BestRecord {
  const merged = mergeBestRecord(before === undefined ? undefined : { ...before, lamp: before.lamp ?? 'NO_PLAY' }, {
    ...play,
    missCount: lr2MissCount(player),
  });
  if (before?.exScore !== undefined && play.exScore <= before.exScore) {
    return {
      ...merged,
      ...(before.score !== undefined ? { score: before.score } : {}),
      ...(before.judgments !== undefined ? { judgments: before.judgments } : {}),
    };
  }
  const { score, perfect, great, good, bad, poor } = player;
  return { ...merged, score, judgments: { perfect, great, good, bad, poor } };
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
export function resolveLR2UpdateOps(player: LR2PlayerStats, before: LR2BestRecord | undefined): number[] {
  const ops: number[] = [];
  if (player.exScore > (before?.exScore ?? 0)) ops.push(LR2_OP.SCORE_UPDATED);
  if (player.maxCombo > (before?.maxCombo ?? 0)) ops.push(LR2_OP.MAX_COMBO_UPDATED);
  if (before?.missCount !== undefined && lr2MissCount(player) < before.missCount) ops.push(LR2_OP.MIN_BP_UPDATED);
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
  player: LR2PlayerStats,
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
      return lr2MissCount(player);
    case LR2_NUM.RESULT_MIN_BP_DIFF:
      return lr2MissCount(player) - missCount;
    case LR2_NUM.RESULT_RATE_BEFORE:
      return lr2Percent(exScore, player.total * 2);
    case LR2_NUM.RESULT_RATE_BEFORE_AFTERDOT:
      return lr2PercentAfterDot(exScore, player.total * 2);
    default:
      return undefined;
  }
}
