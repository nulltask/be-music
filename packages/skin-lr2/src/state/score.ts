import type { ScoreSummary } from '@be-music/player-engine/ruleset';
import { countJudgmentTotals } from '@be-music/player-scene-model';
import { LR2_BARGRAPH, LR2_NUM, LR2_OP } from '../ids/index.ts';

/** `count` over `of` as LR2 draws a percentage: truncated, with its two digits after the dot apart. */
function percent(count: number, of: number): { whole: number; afterDot: number } {
  if (of <= 0) return { whole: 0, afterDot: 0 };
  const hundredths = Math.floor((count * 10_000) / of);
  return { whole: Math.floor(hundredths / 100), afterDot: hundredths % 100 };
}

/** `count` over `of` as a whole percentage, truncated; 0 without anything to count over. */
export function lr2Percent(count: number, of: number): number {
  return percent(count, of).whole;
}

/** The two digits after the dot of {@link lr2Percent}. */
export function lr2PercentAfterDot(count: number, of: number): number {
  return percent(count, of).afterDot;
}

/** `value` over `max` as the fill of a bar graph, 0..1. */
export function lr2Ratio(value: number, max: number): number {
  return max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
}

/**
 * The notes judged so far: every PERFECT … POOR (an empty POOR judges no note, and neither does a mine). LR2's
 * `note_current`. `judgedPoor` is the POOR judgments alone, for a score whose `poor` counts the empty ones too.
 */
export function notesJudged(
  score: Pick<ScoreSummary, 'perfect' | 'great' | 'good' | 'bad' | 'poor' | 'minePoor'>,
  judgedPoor: number = score.poor,
): number {
  return countJudgmentTotals({ ...score, judgedPoor }).judgedNotes;
}

/**
 * The money score as LR2 draws it (numbers 70, 100, 120 and 270): out of 200000 on a 7 or 14 KEYS chart, out of 100000
 * in tens on any other (OpenLR2 `SetObjectValue_Num`: `score / 20 * 10`).
 */
export function lr2ScoreNumber(score: number, keyModeOp: number | undefined): number {
  const whole = Math.trunc(score);
  return keyModeOp === LR2_OP.KEYS_7 || keyModeOp === LR2_OP.KEYS_14 ? whole : Math.trunc(whole / 20) * 10;
}

/** The gauge as LR2 draws it (numbers 107 / 127): the even percentage at or below it. */
export function lr2GaugeNumber(gauge: number): number {
  return Math.trunc(Math.trunc(gauge) / 2) * 2;
}

/**
 * The rank an EX score holds over `notes`, 0 AAA … 7 F, as every rank op of LR2 reads it (OpenLR2 `GetOptionFlag_dst`:
 * `exscore * 9 / (notes * 2)`, truncated). `undefined` without notes.
 */
export function lr2RankIndex(exScore: number, notes: number): number | undefined {
  if (notes <= 0) return undefined;
  return Math.max(0, Math.min(7, 8 - Math.floor((exScore * 9) / (notes * 2))));
}

/**
 * The op of a finished play's rank from `base` (300 for 1P, 310 for 2P): AAA … F, and the ninth op for an EX score of 0
 * or a chart without notes (OpenLR2 `GetOptionFlag_dst` 300-318).
 */
export function resolveLR2ResultRankOp(base: number, exScore: number, notes: number): number {
  const rank = lr2RankIndex(exScore, notes);
  return base + (rank === undefined || exScore === 0 ? 8 : rank);
}

/**
 * The ops of the rank the EX score has secured over every note of the chart (220-227): each rank from E up to the one
 * held, or F alone below E (OpenLR2 `GetOptionFlag_dst` 220-227). None on a chart without notes.
 */
export function resolveLR2SecuredRankOps(exScore: number, notes: number): number[] {
  const rank = lr2RankIndex(exScore, notes);
  if (rank === undefined) return [];
  if (rank === 7) return [LR2_OP.RANK_SECURED_F];
  const ops: number[] = [];
  for (let index = rank; index < 7; index += 1) ops.push(LR2_OP.RANK_SECURED_AAA + index);
  return ops;
}

/**
 * LR2's distance to the next DJ Rank (numbers 109 / 129 / 154, OpenLR2 `SetObjectValue_Num`): the EX score less the
 * next rank's border over every note, `floor(notes × 2 × (rank + 1) / 9)` for the rank `exscore × 9 / (notes × 2)` held
 * between E's border and AAA. So it reads negative until the border is reached, F counts down to E, and AAA to the
 * maximum. 0 at the maximum or before the chart has notes.
 */
export function lr2NextRankDiff(score: Pick<ScoreSummary, 'total' | 'exScore'>): number {
  const max = score.total * 2;
  if (score.total <= 0 || score.exScore === max) return 0;
  const rank = Math.min(8, Math.max(1, Math.floor((score.exScore * 9) / max)));
  return score.exScore - Math.floor((max * (rank + 1)) / 9);
}

/** One player's play as LR2's numbers and bar graphs read it (its `PLAYERSTATUS`). */
export interface LR2PlayerStats {
  /** The chart's notes. */
  readonly total: number;
  /** The notes the running score rate counts (102 / 103): those judged so far. */
  readonly rateNotes: number;
  readonly perfect: number;
  readonly great: number;
  readonly good: number;
  readonly bad: number;
  /** Every POOR, the empty ones too. */
  readonly poor: number;
  /** The judgments that broke the combo: the BADs and the notes missed. */
  readonly comboBreaks: number;
  readonly exScore: number;
  /** The money score, out of 200000. */
  readonly score: number;
  /** The money score the readout shows, easing toward `score`. */
  readonly displayedScore: number;
  readonly combo: number;
  readonly maxCombo: number;
  /** The gauge the readout shows, in percent. */
  readonly gauge: number;
}

/** What {@link lr2PlayerStats} reads of a player beside the score. */
export interface LR2PlayerStatsInput {
  /**
   * The POOR judgments alone (`PlayResult.judgedPoor`). LR2 counts the empty POORs into its POOR (OpenLR2
   * `ApplyJudgeNote`), so the POOR shown is these and the empty ones; without it the score's `poor` is shown as it is.
   */
  readonly judgedPoor?: number;
  readonly displayedScore?: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly gauge: number;
}

/** A player's score, combo and gauge as LR2 keeps them. */
export function lr2PlayerStats(score: ScoreSummary, input: LR2PlayerStatsInput): LR2PlayerStats {
  const { judgedNotes, comboBreaks } = countJudgmentTotals({ ...score, judgedPoor: input.judgedPoor });
  return {
    total: score.total,
    rateNotes: judgedNotes,
    perfect: score.perfect,
    great: score.great,
    good: score.good,
    bad: score.bad,
    poor: input.judgedPoor === undefined ? score.poor : input.judgedPoor + score.emptyPoor,
    comboBreaks,
    exScore: score.exScore,
    score: score.score,
    displayedScore: input.displayedScore ?? score.score,
    combo: input.combo,
    maxCombo: input.maxCombo,
    gauge: input.gauge,
  };
}

/**
 * The second player outside a BATTLE: LR2 fills it with the target it paces against (OpenLR2 `PLAYSCORE::SetScore`),
 * after `judged` of the chart's `total` notes. A target known by its EX score alone is all PERFECT and GREAT
 * (`SetGhost`), its combo every note so far and its rate over the whole chart; its max combo and gauge stay 0.
 */
export function lr2TargetStats(exScore: number, judged: number, total: number): LR2PlayerStats {
  const perfect = Math.max(0, Math.min(judged, exScore - judged));
  const great = Math.max(0, Math.min(judged - perfect, exScore - perfect * 2));
  const score = total > 0 ? Math.floor(((great + perfect * 2) * 2 * 50_000) / total) : 0;
  return {
    total,
    rateNotes: total,
    perfect,
    great,
    good: 0,
    bad: 0,
    poor: 0,
    comboBreaks: 0,
    exScore,
    score,
    displayedScore: score,
    combo: judged,
    maxCombo: 0,
    gauge: 0,
  };
}

/** The second player when there is none and no target either: LR2 reads 0 for everything but the chart's notes. */
export function lr2EmptyStats(total: number): LR2PlayerStats {
  return { ...lr2TargetStats(0, 0, total), rateNotes: 0 };
}

/** The offset of the 2P player's numbers (120-136) from the 1P player's (100-116). */
const SECOND_PLAYER_NUMBER_OFFSET = LR2_NUM.SCORE_2P - LR2_NUM.SCORE;
/** The offset of the 2P player's bar graphs (30-37) from the 1P player's (20-27). */
const SECOND_PLAYER_GRAPH_OFFSET = LR2_BARGRAPH.PERFECT_2P - LR2_BARGRAPH.PERFECT;

/**
 * A player's numbers of a play or its result (OpenLR2 `SetObjectValue_Num`): 100-116 off `player` and 120-136 off
 * `second`, with 108 / 128 each EX score less the other's. `undefined` for any other number.
 */
export function resolveLR2PlayerNumber(
  num: number,
  player: LR2PlayerStats,
  second: LR2PlayerStats,
  keyModeOp: number | undefined,
): number | undefined {
  if (num >= LR2_NUM.SCORE_2P && num <= LR2_NUM.TOTAL_RATE_AFTERDOT_2P) {
    return ownPlayerNumber(num - SECOND_PLAYER_NUMBER_OFFSET, second, player, keyModeOp);
  }
  return ownPlayerNumber(num, player, second, keyModeOp);
}

function ownPlayerNumber(
  num: number,
  player: LR2PlayerStats,
  other: LR2PlayerStats,
  keyModeOp: number | undefined,
): number | undefined {
  switch (num) {
    case LR2_NUM.SCORE:
      return lr2ScoreNumber(player.displayedScore, keyModeOp);
    case LR2_NUM.EXSCORE:
      return player.exScore;
    case LR2_NUM.SCORE_RATE:
      return lr2Percent(player.exScore, player.rateNotes * 2);
    case LR2_NUM.SCORE_RATE_AFTERDOT:
      return lr2PercentAfterDot(player.exScore, player.rateNotes * 2);
    case LR2_NUM.COMBO:
      return player.combo;
    case LR2_NUM.MAX_COMBO:
      return player.maxCombo;
    case LR2_NUM.NOTES:
      return player.total;
    case LR2_NUM.GAUGE:
      return lr2GaugeNumber(player.gauge);
    case LR2_NUM.EXSCORE_DIFF:
      return player.exScore - other.exScore;
    case LR2_NUM.NEXT_RANK_DIFF_ALT:
      return lr2NextRankDiff(player);
    case LR2_NUM.PERFECT:
      return player.perfect;
    case LR2_NUM.GREAT:
      return player.great;
    case LR2_NUM.GOOD:
      return player.good;
    case LR2_NUM.BAD:
      return player.bad;
    case LR2_NUM.POOR:
      return player.poor;
    case LR2_NUM.TOTAL_RATE:
      return lr2Percent(player.exScore, player.total * 2);
    case LR2_NUM.TOTAL_RATE_AFTERDOT:
      return lr2PercentAfterDot(player.exScore, player.total * 2);
    default:
      return undefined;
  }
}

/** What the bar graphs of a score draw: its counts, max combo, money score and EX score. */
export type LR2GraphStats = Pick<
  LR2PlayerStats,
  'total' | 'perfect' | 'great' | 'good' | 'bad' | 'poor' | 'maxCombo' | 'score' | 'exScore'
>;

/**
 * A score's bar graphs from its first type on (20 for 1P, 30 for 2P, 40 for the best record; OpenLR2
 * `SetObjectValue_Bargraph`): PERFECT … POOR and the max combo over the notes, the money score, and the EX score over
 * the highest one. The money score fills over 200000, as LR2's `bargraph.txt` documents it; OpenLR2 divides by 20000
 * and 10000, which would fill the graph at a tenth of the score. `undefined` past the eight types.
 */
export function resolveLR2ScoreBargraph(type: number, first: number, stats: LR2GraphStats): number | undefined {
  switch (type - first + LR2_BARGRAPH.PERFECT) {
    case LR2_BARGRAPH.PERFECT:
      return lr2Ratio(stats.perfect, stats.total);
    case LR2_BARGRAPH.GREAT:
      return lr2Ratio(stats.great, stats.total);
    case LR2_BARGRAPH.GOOD:
      return lr2Ratio(stats.good, stats.total);
    case LR2_BARGRAPH.BAD:
      return lr2Ratio(stats.bad, stats.total);
    case LR2_BARGRAPH.POOR:
      return lr2Ratio(stats.poor, stats.total);
    case LR2_BARGRAPH.MAX_COMBO:
      return lr2Ratio(stats.maxCombo, stats.total);
    case LR2_BARGRAPH.SCORE:
      return lr2Ratio(stats.score, 200_000);
    case LR2_BARGRAPH.EXSCORE_ALT:
      return lr2Ratio(stats.exScore, stats.total * 2);
    default:
      return undefined;
  }
}

/** The bar graphs of both players (20-27 and 30-37). `undefined` for any other. */
export function resolveLR2PlayerBargraph(
  type: number,
  player: LR2PlayerStats,
  second: LR2PlayerStats,
): number | undefined {
  return (
    resolveLR2ScoreBargraph(type, LR2_BARGRAPH.PERFECT, player) ??
    resolveLR2ScoreBargraph(type, LR2_BARGRAPH.PERFECT + SECOND_PLAYER_GRAPH_OFFSET, second)
  );
}

/** A score to pace against: its EX score at this point of the play and over the whole chart. */
export interface LR2Pace {
  /** The EX score it holds now. */
  readonly exScore: number;
  /** Its EX score over the whole chart. */
  readonly finalEXScore: number;
}

/** The scores a play is drawn against: the player's best record and the target, each paced to the notes so far. */
export interface LR2Paces {
  readonly best?: LR2Pace;
  readonly target?: LR2Pace;
}

/**
 * The numbers of the best record's and the target's pace (150-158, OpenLR2 `SetObjectValue_Num`): each one's EX score
 * now (150 / 151), the play's less it (152 / 153), the distance to the next rank (154), and each one's rate over the
 * whole chart with its two digits after the dot (155-158). Without a record or a target they read 0, so the differences
 * read the play's EX score. `undefined` for any other number.
 */
export function resolveLR2PaceNumber(num: number, player: LR2PlayerStats, paces: LR2Paces): number | undefined {
  const best = paces.best?.exScore ?? 0;
  const target = paces.target?.exScore ?? 0;
  switch (num) {
    case LR2_NUM.HIGH_SCORE:
      return best;
    case LR2_NUM.TARGET_SCORE:
      return target;
    case LR2_NUM.HIGH_SCORE_DIFF:
      return player.exScore - best;
    case LR2_NUM.TARGET_SCORE_DIFF:
      return player.exScore - target;
    case LR2_NUM.NEXT_RANK_DIFF:
      return lr2NextRankDiff(player);
    case LR2_NUM.HIGH_SCORE_RATE:
      return lr2Percent(best, player.total * 2);
    case LR2_NUM.HIGH_SCORE_RATE_AFTERDOT:
      return lr2PercentAfterDot(best, player.total * 2);
    case LR2_NUM.TARGET_SCORE_RATE:
      return lr2Percent(target, player.total * 2);
    case LR2_NUM.TARGET_SCORE_RATE_AFTERDOT:
      return lr2PercentAfterDot(target, player.total * 2);
    default:
      return undefined;
  }
}

/**
 * The score graph's bar graphs (10-15, OpenLR2 `SetObjectValue_Bargraph`), each over the chart's highest EX score: the
 * play's EX score (10) and the one it is on course for (11), the best record's pace and final EX score (12 / 13), and
 * the target's (14 / 15). `rival` is the second player of a two-player BATTLE, which takes graph 14 over. `undefined`
 * for any other graph.
 */
export function resolveLR2PaceBargraph(
  type: number,
  player: LR2PlayerStats,
  paces: LR2Paces,
  rival: LR2PlayerStats | undefined,
): number | undefined {
  const max = player.total * 2;
  switch (type) {
    case LR2_BARGRAPH.EXSCORE:
      return lr2Ratio(player.exScore, max);
    case LR2_BARGRAPH.EXSCORE_PREDICTED:
      return player.rateNotes > 0 ? lr2Ratio(Math.trunc((player.exScore * player.total) / player.rateNotes), max) : 0;
    case LR2_BARGRAPH.HIGH_SCORE:
      return lr2Ratio(paces.best?.exScore ?? 0, max);
    case LR2_BARGRAPH.HIGH_SCORE_FINAL:
      return lr2Ratio(paces.best?.finalEXScore ?? 0, max);
    case LR2_BARGRAPH.TARGET_SCORE:
      return rival !== undefined ? lr2Ratio(rival.exScore, rival.total * 2) : lr2Ratio(paces.target?.exScore ?? 0, max);
    case LR2_BARGRAPH.TARGET_SCORE_FINAL:
      return lr2Ratio(paces.target?.finalEXScore ?? 0, max);
    default:
      return undefined;
  }
}

/** The BAD and POOR of a play with the empty POORs and the notes it has not reached, as LR2 keeps the fewest of. */
export function lr2MissCount(player: LR2PlayerStats): number {
  return player.total - player.rateNotes + player.bad + player.poor;
}

/**
 * The ops LR2 reads off the EX scores alike during a play and on its result (OpenLR2 `GetOptionFlag_dst`): the ranks
 * secured (220-227), each player's rank over every note (300-308, 310-318), which player is ahead (352-354), and the
 * rank of the player whose record it is among the updated ranks (340-347): the first, unless a flipped result has moved
 * them to the second.
 */
export function resolveLR2ScoreOps(
  player: LR2PlayerStats,
  second: LR2PlayerStats,
  own: LR2PlayerStats = player,
): number[] {
  const ops = [
    ...resolveLR2SecuredRankOps(player.exScore, player.total),
    resolveLR2ResultRankOp(LR2_OP.RESULT_RANK_AAA, player.exScore, player.total),
    resolveLR2ResultRankOp(LR2_OP.RESULT_RANK_2P_AAA, second.exScore, second.total),
    player.exScore > second.exScore
      ? LR2_OP.RESULT_WIN
      : player.exScore < second.exScore
        ? LR2_OP.RESULT_LOSE
        : LR2_OP.RESULT_DRAW,
  ];
  const rank = lr2RankIndex(own.exScore, own.total);
  if (rank !== undefined) ops.push(LR2_OP.UPDATED_RANK_AAA + rank);
  return ops;
}

/** The counts of early and late hits of each judgment (`PlayState.earlyLate`). */
export type LR2EarlyLate = Readonly<
  Partial<Record<'GREAT' | 'GOOD' | 'BAD', { readonly early: number; readonly late: number }>>
>;

/** The FAST and SLOW hits as OpenLR2 counts them: the GREATs, GOODs and BADs by side of the beat. */
export function lr2FastSlowOf(counts: LR2EarlyLate): LR2FastSlow {
  let fast = 0;
  let slow = 0;
  for (const kind of ['GREAT', 'GOOD', 'BAD'] as const) {
    fast += counts[kind]?.early ?? 0;
    slow += counts[kind]?.late ?? 0;
  }
  return { fast, slow };
}

/**
 * OpenLR2's numbers of a play on the play and result screens: the FAST (212) and SLOW (214) hits, the combo breaks
 * (216: the BADs and the notes missed) and the notes judged (218). `undefined` for any other number.
 */
export function resolveLR2FastSlowNumber(
  num: number,
  counts: LR2FastSlow | undefined,
  comboBreaks: number,
  judged: number,
): number | undefined {
  switch (num) {
    case LR2_NUM.IR_EASY_COUNT:
      return counts?.fast ?? 0;
    case LR2_NUM.IR_CLEAR_COUNT:
      return counts?.slow ?? 0;
    case LR2_NUM.IR_HARD_COUNT:
      return comboBreaks;
    case LR2_NUM.IR_FULL_COMBO_COUNT:
      return judged;
    default:
      return undefined;
  }
}

/** The hits of a play that came early (FAST) and late (SLOW), the PERFECTs aside. */
export interface LR2FastSlow {
  readonly fast: number;
  readonly slow: number;
}

/** OpenLR2's SLOW and FAST bar graphs (48 / 49 for 1P, 58 / 59 for 2P): each one's share of the two. */
export function resolveLR2FastSlowBargraph(
  type: number,
  player: LR2FastSlow | undefined,
  second: LR2FastSlow | undefined,
): number | undefined {
  const share = (counts: LR2FastSlow | undefined, of: 'fast' | 'slow'): number =>
    counts === undefined ? 0 : lr2Ratio(counts[of], counts.fast + counts.slow);
  switch (type) {
    case LR2_BARGRAPH.SLOW_1P:
      return share(player, 'slow');
    case LR2_BARGRAPH.FAST_1P:
      return share(player, 'fast');
    case LR2_BARGRAPH.SLOW_2P:
      return share(second, 'slow');
    case LR2_BARGRAPH.FAST_2P:
      return share(second, 'fast');
    default:
      return undefined;
  }
}
