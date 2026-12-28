import { resolveBeatorajaGaugeTypeOps } from './play-ops.ts';
import { countJudgmentTotals, gaugePercent } from '@be-music/player-scene-model';
import { BEATORAJA_NUM, BEATORAJA_OP, computeJudgeExistOps } from '../runtime-ids.ts';
import type { BeatorajaEarlyLate, BeatorajaGaugeInput, BeatorajaScoreInput } from './inputs.ts';
import { beatorajaPlayScore } from './rates.ts';

/** What the score numbers a play skin and a result skin share read. */
export interface BeatorajaScoreNumberInput {
  /** The judgment counts and scores; absent before the engine reports any (they read 0). */
  readonly score?: BeatorajaScoreInput;
  readonly gauge?: BeatorajaGaugeInput;
  /** The combo shown as number 104: the running combo during a play. */
  readonly combo: number;
  /** The longest combo (number 105). */
  readonly maxCombo: number;
  readonly earlyLate?: BeatorajaEarlyLate;
  /** The chart's `#TOTAL` as written, which number 368 shows until a gauge reports the TOTAL it runs on. */
  readonly chartTotal?: number;
}

/**
 * The gauge's digit after the dot (number 407, `createGrooveGaugeAfterDotProperty`): one digit, not two, and 1 for a
 * gauge above 0 that would round down to it, so a gauge that is not empty never reads 0.0.
 */
function gaugeAfterDot(value: number): number {
  return value > 0 && value < 0.1 ? 1 : Math.trunc(value * 10) % 10;
}

/** A rate as beatoraja's numbers draw it: the whole percent and its two digits after the dot. */
export interface BeatorajaRate {
  readonly whole: number;
  readonly afterDot: number;
}

/**
 * The EX score as a percentage of the highest one `notes` notes can give (beatoraja `ScoreDataProperty`: `exscore /
 * (notes × 2)`, 100 % for no notes), truncated to hundredths of a percent as the `*_RATE` / `*_AFTERDOT` pairs draw it.
 */
export function beatorajaScoreRate(exScore: number, notes: number): BeatorajaRate {
  if (notes <= 0) return { whole: 100, afterDot: 0 };
  const hundredths = Math.floor((exScore * 10_000) / (notes * 2));
  return { whole: Math.floor(hundredths / 100), afterDot: hundredths % 100 };
}

/** The 27ths of the highest EX score the next-rank distance stops at: every third step, one of them below rank E. */
const NEXT_RANK_STEPS_IN_27THS = [3, 6, 9, 12, 15, 18, 21, 24] as const;

/**
 * The EX score still to go to the next rank (number 154, beatoraja `ScoreDataProperty.getNextRank`): the distance to the
 * first step of {@link NEXT_RANK_STEPS_IN_27THS} the EX score has not reached, rounded up, and to the highest EX score
 * once it has reached AAA. 0 on a chart without notes.
 *
 * `judged` is the notes judged so far: every note of a finished run. beatoraja picks the step by the EX score over
 * every note but measures the distance over the notes judged so far, and so does this. The rate is a `float` there,
 * kept here so that a distance rounds the same way.
 */
export function beatorajaNextRankDistance(exScore: number, notes: number, judged: number = notes): number {
  if (notes <= 0) return 0;
  const rate = Math.fround(exScore / (notes * 2));
  const maxEXScore = judged * 2;
  const next = NEXT_RANK_STEPS_IN_27THS.find((step) => rate < Math.fround(step / 27));
  if (next === undefined) return maxEXScore - exScore;
  return Math.ceil((next * maxEXScore) / 27 - Math.fround(rate * maxEXScore)) || 0;
}

/** The notes judged so far: every PERFECT … POOR (an empty POOR judges no note, and neither does LR2's mine POOR). */
export function beatorajaNotesJudged(
  score: Pick<BeatorajaScoreInput, 'perfect' | 'great' | 'good' | 'bad' | 'poor' | 'minePoor' | 'judgedNotes'>,
): number {
  return countJudgmentTotals(score).judgedNotes;
}

/**
 * The chart TOTAL readout (number 368, `chart_totalgauge`). beatoraja reads it after `BMSPlayerRule.validate`, i.e. the
 * TOTAL the gauge actually runs on — a bmson `total` is a percentage of the ruleset's default TOTAL and a missing
 * `#TOTAL` is that default — so the gauge's `effectiveTotal` wins whenever a gauge reports one. Without one (before the
 * first frame) the chart header is shown as written. Floored, since the readout has no fraction digits; `undefined`
 * when there is nothing to show.
 */
export function beatorajaChartTotalReadout(
  gauge: Pick<BeatorajaGaugeInput, 'effectiveTotal'> | undefined,
  chartTotal: number | undefined,
): number | undefined {
  const effectiveTotal = gauge?.effectiveTotal;
  if (typeof effectiveTotal === 'number' && Number.isFinite(effectiveTotal) && effectiveTotal > 0) {
    return Math.floor(effectiveTotal);
  }
  return typeof chartTotal === 'number' && Number.isFinite(chartTotal) ? Math.floor(chartTotal) : undefined;
}

/**
 * 0 for the score numbers that read 0 without a score, on the decide screen and on a bar never played: the score (100)
 * and its maximum (72), the judgment counts (110-114, 410-427), the best EX score, its rate and the points to the next
 * rank (150, 152, 154, 170, 172, 183 / 184) and the play time (161 / 162). `undefined` for the others, which hide
 * (`Integer.MIN_VALUE`).
 */
export function beatorajaUnplayedNumber(id: number): 0 | undefined {
  switch (id) {
    case BEATORAJA_NUM.POINT:
    case BEATORAJA_NUM.BEST_MAXSCORE:
    case BEATORAJA_NUM.HIGHSCORE:
    case BEATORAJA_NUM.HIGHSCORE2:
    case BEATORAJA_NUM.DIFF_HIGHSCORE:
    case BEATORAJA_NUM.DIFF_HIGHSCORE2:
    case BEATORAJA_NUM.DIFF_NEXTRANK:
    case BEATORAJA_NUM.BEST_RATE:
    case BEATORAJA_NUM.BEST_RATE_AFTERDOT:
    case BEATORAJA_NUM.PLAYTIME_MINUTE:
    case BEATORAJA_NUM.PLAYTIME_SECOND:
      return 0;
    default:
      return (id >= BEATORAJA_NUM.PERFECT && id <= BEATORAJA_NUM.POOR) ||
        (id >= BEATORAJA_NUM.EARLY_PERFECT && id <= BEATORAJA_NUM.BAD_PLUS_POOR_PLUS_MISS)
        ? 0
        : undefined;
  }
}

type EarlyLateJudge = keyof NonNullable<BeatorajaEarlyLate>;

/** The judgments of the early / late rows in order: 410 / 411 PERFECT … 418 / 419 POOR; MISS is 421 / 422. */
const EARLY_LATE_ROWS: readonly EarlyLateJudge[] = ['PERFECT', 'GREAT', 'GOOD', 'BAD', 'POOR'];

function early({ earlyLate, score }: BeatorajaScoreNumberInput, judge: EarlyLateJudge): number {
  // The counts have no side for an empty POOR. Its window reaches much further before a note than after it (beatoraja's
  // -150 .. +500 ms; LR2 has only the early part), so one without a side counts as early and 421 + 422 stays 420.
  if (judge === 'MISS' && earlyLate?.MISS === undefined) return score?.emptyPoor ?? 0;
  const counts = earlyLate?.[judge];
  if (counts === undefined) return 0;
  // beatoraja counts a judgment early unless it was late (`addJudgeCount(judge, mfast >= 0, 1)`): one right on time and
  // an autoplayed note are among them. No POOR is either; one without a side is late (see `late`).
  if (judge === 'POOR') return counts.early;
  return Math.max(counts.early, judgeCount(score, EARLY_LATE_ROWS.indexOf(judge)) - counts.late);
}

function late({ earlyLate, score }: BeatorajaScoreNumberInput, judge: EarlyLateJudge): number {
  const counts = earlyLate?.[judge];
  if (counts === undefined || judge !== 'POOR') return counts?.late ?? 0;
  // A POOR without a side is the tail of a charge note never pressed, which beatoraja judges with the late time of its
  // head (`updateMicro(state, ln.getPair(), mtime, 4, mjudge, true)`). LR2's mine POOR judges no note.
  return Math.max(counts.late, (score !== undefined ? countJudgmentTotals(score).notePoor : 0) - counts.early);
}

/** The judgments the early / late totals (423 / 424) count: every one but PERFECT (`getJudgeCount(1 … 5)`). */
const TOTAL_EARLY_LATE_JUDGES: readonly EarlyLateJudge[] = ['GREAT', 'GOOD', 'BAD', 'POOR', 'MISS'];

function judgeCount(score: BeatorajaScoreInput | undefined, index: number): number {
  if (score === undefined) return 0;
  return [score.perfect, score.great, score.good, score.bad, score.poor][index] ?? 0;
}

/**
 * The score numbers a play skin and a result skin share (`IntegerPropertyFactory`): the score and its rates, the
 * combo, the judgment counts and their early / late split, the gauge and the chart TOTAL. `undefined` for an id that is
 * not one of them.
 *
 * - `POINT` (100) shows the displayed score; 71, 101 and 171 the EX score of the play (`createScoreProperty`, LR2's
 *   number 101) and 72 its maximum. `TOTAL_RATE` (115 / 116, 155 / 156) is the EX score as a rate of every note
 *   ({@link beatorajaScoreRate}), and so is `SCORE_RATE` (102 / 103) here: a finished run's rate, as beatoraja's result
 *   reads it (a play reads it over the notes judged so far, `resolveBeatorajaPlayNumber`). The rates read 0 before the
 *   engine reports a score.
 * - 75, 105 and 174 are the run's max combo. 80-84 count its judgments as 110-114 do, 85-89 in percent of its notes.
 * - The gauge (107 / 407) is the gauge's own value, not a percentage of its maximum: a 120 gauge at 114 reads 114.
 * - `MISS` (420) reads empty POORs separately from note POORs, with their own early / late rows (421 / 422).
 * - The early / late rows (410-419) and totals (423 / 424) count a judgment that was not late as early, one right on
 *   time too. The totals count every judgment but PERFECT, a missed note among the late ones, both of a charge note's
 *   POORs too; LR2's FAST / SLOW counts (GREAT and GOOD alone) stand in without early / late counts.
 * - `COMBOBREAK` (425) counts BAD + POOR; 426 adds empty POORs to POOR and 427 adds them to BAD + POOR.
 */
export function resolveBeatorajaScoreNumber(id: number, input: BeatorajaScoreNumberInput): number | undefined {
  const { score, earlyLate } = input;
  if (id >= BEATORAJA_NUM.EARLY_PERFECT && id <= BEATORAJA_NUM.LATE_MISS && id !== BEATORAJA_NUM.MISS) {
    return resolveEarlyLateNumber(id, input);
  }
  switch (id) {
    case BEATORAJA_NUM.POINT:
      return score?.score ?? 0;
    case BEATORAJA_NUM.BEST_SCORE:
    case BEATORAJA_NUM.SCORE2:
    case BEATORAJA_NUM.SCORE3:
      return score?.exScore ?? 0;
    case BEATORAJA_NUM.BEST_MAXSCORE:
      return (score?.total ?? 0) * 2;
    case BEATORAJA_NUM.DIFF_NEXTRANK:
      return score !== undefined ? beatorajaNextRankDistance(score.exScore, score.total) : 0;
    case BEATORAJA_NUM.SCORE_RATE:
    case BEATORAJA_NUM.TOTAL_RATE:
    case BEATORAJA_NUM.SCORE_RATE2:
      return score !== undefined ? beatorajaScoreRate(score.exScore, score.total).whole : 0;
    case BEATORAJA_NUM.SCORE_RATE_AFTERDOT:
    case BEATORAJA_NUM.TOTAL_RATE_AFTERDOT:
    case BEATORAJA_NUM.SCORE_RATE_AFTERDOT2:
      return score !== undefined ? beatorajaScoreRate(score.exScore, score.total).afterDot : 0;
    case BEATORAJA_NUM.COMBO:
      return input.combo;
    case BEATORAJA_NUM.BEST_MAXCOMBO:
    case BEATORAJA_NUM.MAXCOMBO_LIVE:
    case BEATORAJA_NUM.MAXCOMBO3:
      return input.maxCombo;
    case BEATORAJA_NUM.TOTALNOTES:
    case BEATORAJA_NUM.TOTALNOTES_LIVE:
      return score?.total ?? 0;
    case BEATORAJA_NUM.GROOVEGAUGE:
      return Math.trunc(input.gauge?.current ?? 0);
    case BEATORAJA_NUM.GROOVEGAUGE_AFTERDOT:
      return gaugeAfterDot(input.gauge?.current ?? 0);
    case BEATORAJA_NUM.BMS_TOTAL:
      return beatorajaChartTotalReadout(input.gauge, input.chartTotal) ?? 0;
    case BEATORAJA_NUM.BEST_PERFECT:
    case BEATORAJA_NUM.BEST_GREAT:
    case BEATORAJA_NUM.BEST_GOOD:
    case BEATORAJA_NUM.BEST_BAD:
    case BEATORAJA_NUM.BEST_POOR:
      return judgeCount(score, id - BEATORAJA_NUM.BEST_PERFECT);
    case BEATORAJA_NUM.PERFECT_RATE:
    case BEATORAJA_NUM.GREAT_RATE:
    case BEATORAJA_NUM.GOOD_RATE:
    case BEATORAJA_NUM.BAD_RATE:
    case BEATORAJA_NUM.POOR_RATE:
      return score !== undefined && score.total > 0
        ? Math.trunc((judgeCount(score, id - BEATORAJA_NUM.PERFECT_RATE) * 100) / score.total)
        : undefined;
    case BEATORAJA_NUM.PERFECT:
    case BEATORAJA_NUM.GREAT:
    case BEATORAJA_NUM.GOOD:
    case BEATORAJA_NUM.BAD:
    case BEATORAJA_NUM.POOR:
      return judgeCount(score, id - BEATORAJA_NUM.PERFECT);
    case BEATORAJA_NUM.MISS:
      return score?.emptyPoor ?? 0;
    case BEATORAJA_NUM.POOR_PLUS_MISS:
      return (score?.poor ?? 0) + (score?.emptyPoor ?? 0);
    case BEATORAJA_NUM.COMBOBREAK:
      return score !== undefined ? countJudgmentTotals(score).comboBreaks : 0;
    case BEATORAJA_NUM.BAD_PLUS_POOR_PLUS_MISS:
      return score !== undefined ? countJudgmentTotals(score).missCount : 0;
    case BEATORAJA_NUM.TOTALEARLY:
      if (earlyLate === undefined) return score?.fast ?? 0;
      return TOTAL_EARLY_LATE_JUDGES.reduce((sum, judge) => sum + early(input, judge), 0);
    case BEATORAJA_NUM.TOTALLATE:
      if (earlyLate === undefined) return score?.slow ?? 0;
      return TOTAL_EARLY_LATE_JUDGES.reduce((sum, judge) => sum + late(input, judge), 0);
    default:
      return undefined;
  }
}

function resolveEarlyLateNumber(id: number, input: BeatorajaScoreNumberInput): number {
  if (id === BEATORAJA_NUM.EARLY_MISS) return early(input, 'MISS');
  if (id === BEATORAJA_NUM.LATE_MISS) return late(input, 'MISS');
  const row = id - BEATORAJA_NUM.EARLY_PERFECT;
  const judge = EARLY_LATE_ROWS[Math.floor(row / 2)]!;
  return row % 2 === 0 ? early(input, judge) : late(input, judge);
}

/** The 1P gauge range ops (230-240: 0-9 % … 90-99 %, 100 %), lowest first. */
const GAUGE_RANGE_OPS: readonly number[] = [
  BEATORAJA_OP.P1_BAND_0_9,
  BEATORAJA_OP.P1_BAND_10_19,
  BEATORAJA_OP.P1_BAND_20_29,
  BEATORAJA_OP.P1_BAND_30_39,
  BEATORAJA_OP.P1_BAND_40_49,
  BEATORAJA_OP.P1_BAND_50_59,
  BEATORAJA_OP.P1_BAND_60_69,
  BEATORAJA_OP.P1_BAND_70_79,
  BEATORAJA_OP.P1_BAND_80_89,
  BEATORAJA_OP.P1_BAND_90_99,
  BEATORAJA_OP.P1_BAND_100,
];

/**
 * The gauge range op of a gauge: its tenth of the maximum, the full gauge on its own (beatoraja
 * `BooleanPropertyFactory.GaugeDrawCondition`: `value >= range × 10 % of max && value < (range + 1) × 10 %`; LR2's
 * "1P gauge 0-9 %" … "100 %").
 */
function gaugeRangeOp(gauge: Pick<BeatorajaGaugeInput, 'current' | 'max'>): number {
  const range = Math.floor(gaugePercent(gauge) / 10);
  return GAUGE_RANGE_OPS[Math.max(0, Math.min(GAUGE_RANGE_OPS.length - 1, range))]!;
}

/** The 27ths of the highest EX score each rank starts at, AAA first (beatoraja `BooleanPropertyFactory`). */
export const RANK_BORDERS_IN_27THS = [24, 21, 18, 15, 12, 9, 6, 0] as const;

/**
 * The rank ops of a score over the notes judged so far, AAA first in each block: the 1P rank (200-207), the "now" rank
 * (340-347) and the result rank (300-307), which are one property in beatoraja on every screen (`createNowRank`,
 * `ScoreDataProperty.nowrate`: `exscore / (notes judged × 2)`, 100 % while nothing but empty POORs have been judged). A
 * finished run has judged every note. None on a chart without notes. The rate is compared with each border exactly, in
 * 27ths.
 */
export function beatorajaRankOps(score: Pick<BeatorajaScoreInput, 'exScore' | 'total'>, judged: number): number[] {
  if (score.total <= 0) return [];
  const index =
    judged === 0 ? 0 : RANK_BORDERS_IN_27THS.findIndex((border) => score.exScore * 27 >= border * judged * 2);
  return [BEATORAJA_OP.P1_RANK_AAA + index, BEATORAJA_OP.NOW_AAA_1P + index, BEATORAJA_OP.RESULT_RANK_AAA_1P + index];
}

/** The generic rank ops (220 AAA … 227 F), AAA first, in the order of {@link RANK_BORDERS_IN_27THS}. */
const GENERIC_RANK_OPS = [
  BEATORAJA_OP.RANK_AAA,
  BEATORAJA_OP.RANK_AA,
  BEATORAJA_OP.RANK_A,
  BEATORAJA_OP.RANK_B,
  BEATORAJA_OP.RANK_C,
  BEATORAJA_OP.RANK_D,
  BEATORAJA_OP.RANK_E,
  BEATORAJA_OP.RANK_F,
] as const;

/**
 * The generic rank ops (220 AAA … 227 F) a score lights: every rank its EX score reaches over the chart's notes, as
 * beatoraja's `BooleanPropertyFactory` asks `ScoreDataProperty.qualifyRank` (`rate >= border / 27`, with
 * `rate = exscore / (notes × 2)`), so an AAA lights all eight and any score on a chart with notes lights F. The rate is
 * compared with each border exactly, in 27ths. None on a chart without notes. `computeGenericRankOp` names one rank,
 * the highest of these.
 */
export function beatorajaGenericRankOps(score: Pick<BeatorajaScoreInput, 'exScore' | 'total'>): number[] {
  if (score.total <= 0) return [];
  const ops: number[] = [];
  RANK_BORDERS_IN_27THS.forEach((border, index) => {
    if (score.exScore * 27 >= border * score.total * 2) ops.push(GENERIC_RANK_OPS[index]!);
  });
  return ops;
}

/**
 * The ops a play's running score and gauge light on a play skin, as of the engine's latest frame: the rank ops over the
 * notes judged so far ({@link beatorajaRankOps}), the generic rank ops the EX score reaches
 * ({@link beatorajaGenericRankOps}), no rank before the first judgment ({@link beatorajaPlayScore}), and its
 * judgment-exists ops (2241-2246); and with a gauge, its range op (230-240),
 * `P1_BAND_BORDER_OR_MORE` (1240) while the gauge would clear (beatoraja `Gauge.isQualified`: above 0 and at its border
 * or more), and `GAUGE_NOW_AT_MAX_1P` while it is full.
 */
export function resolveBeatorajaPlayScoreOps(
  score: BeatorajaScoreInput,
  gauge: Pick<BeatorajaGaugeInput, 'current' | 'max' | 'clearThreshold' | 'type'> | undefined,
): number[] {
  const ops = [
    ...resolveBeatorajaGaugeTypeOps(gauge?.type),
    ...(beatorajaPlayScore(score) !== undefined
      ? [...beatorajaRankOps(score, beatorajaNotesJudged(score)), ...beatorajaGenericRankOps(score)]
      : []),
    ...computeJudgeExistOps(score),
  ];
  if (gauge !== undefined && gauge.max > 0) {
    ops.push(gaugeRangeOp(gauge));
    if (gauge.current > 0 && gauge.current >= (gauge.clearThreshold ?? 0)) {
      ops.push(BEATORAJA_OP.P1_BAND_BORDER_OR_MORE);
    }
    if (gaugePercent(gauge) >= 100) ops.push(BEATORAJA_OP.GAUGE_NOW_AT_MAX_1P);
  }
  return ops;
}
