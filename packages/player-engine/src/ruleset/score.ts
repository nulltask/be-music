/**
 * The score vocabulary: the judgment counts and scores of a play, its score rate, its DJ Rank and LR2's money score.
 * Every judge ruleset scores with it, and hosts, skins and the Scoreboard read a result with it
 * (`@be-music/player-engine/ruleset`). The engine's running combo and the trackers that fill a summary stay in `core/scoring`.
 */

export type JudgmentKind = 'PERFECT' | 'GREAT' | 'GOOD' | 'BAD' | 'POOR';

export interface ScoreSummary {
  /** Whether the play is a full combo, where the counts cannot tell (`PlayerSummary.fullCombo`); absent otherwise. */
  fullCombo?: boolean;
  /** How many judgments a play with `#CONDITIONAL` blocks has to make (`PlayerSummary.playedNoteCount`); absent otherwise. */
  playedNoteCount?: number;
  total: number;
  perfect: number;
  great: number;
  good: number;
  bad: number;
  poor: number;
  /** Empty POOR (空POOR) count — see `PlayerSummary.emptyPoor`. Never a note judgment, so `applyJudgeToSummary`
   * does not touch it; the engine increments it on the empty-POOR path. */
  emptyPoor: number;
  /** LR2 mine hits already included in `poor`; not judgment notes and never a combo break. */
  minePoor?: number;
  exScore: number;
  score: number;
}

export const _____EX_SCORE_PER_PGREAT = 2;
export const _____EX_SCORE_PER_GREAT = 1;
/** LR2's money-score ceiling: `(4 × PGREAT) × 50000 / notes` reaches exactly this on a full PGREAT clear. */
export const LR2_MONEY_SCORE_MAX = 200000;
const LR2_MONEY_SCORE_UNIT = 50000;

export function createEmptyScore(total: number): ScoreSummary {
  return { total, perfect: 0, great: 0, good: 0, bad: 0, poor: 0, emptyPoor: 0, exScore: 0, score: 0 };
}

/**
 * The POOR figure a ruleset's own result screen shows. LR2 folds empty POORs into it (OpenLR2 `ApplyJudgeNote`
 * increments `playerstat.poor` for the empty-POOR branch, and LR2 exposes no separate stat), so a run judged under
 * LR2 must display the sum to match the real thing. Rulesets that report them apart pass `false`.
 */
export function resolveDisplayedPoor(
  score: Pick<ScoreSummary, 'poor' | 'emptyPoor'>,
  emptyPoorCountsInPoor: boolean,
): number {
  return emptyPoorCountsInPoor ? score.poor + score.emptyPoor : score.poor;
}

export function computeScoreRate(score: Pick<ScoreSummary, 'total' | 'exScore'>): number {
  if (score.total <= 0) {
    return 0;
  }
  const max = score.total * _____EX_SCORE_PER_PGREAT;
  return Math.max(0, Math.min(1, score.exScore / max));
}

export function resolve____RankIndexFromScore(score: Pick<ScoreSummary, 'total' | 'exScore'>): number | undefined {
  if (score.total <= 0) {
    return undefined;
  }
  return resolve____RankIndexFromRate(computeScoreRate(score));
}

export function resolve____RankIndexFromRate(rate: number): number {
  const index = ____RANK_MIN_RATES.findIndex((minimum) => rate >= minimum);
  return index < 0 ? ____RANK_MIN_RATES.length : index;
}

/** The lowest score rate of each DJ Rank but the last, best first. */
const ____RANK_MIN_RATES = [8 / 9, 7 / 9, 6 / 9, 5 / 9, 4 / 9, 3 / 9, 2 / 9] as const;

/** The DJ Rank above the one `exScore` has, and the EX score points still missing; `undefined` at AAA or without notes. */
export function resolveNext____Rank(
  exScore: number,
  total: number,
): { rank: ____RankLabel; points: number } | undefined {
  const index = resolve____RankIndexFromScore({ exScore, total });
  if (index === undefined || index === 0) return undefined;
  const rate = ____RANK_MIN_RATES[index - 1]!;
  const highest = total * _____EX_SCORE_PER_PGREAT;
  // The first whole EX score `computeScoreRate` puts in that rank, whichever way the product rounds.
  let first = Math.floor(highest * rate);
  while (first / highest < rate) first += 1;
  return { rank: _____RANK_LABELS[index - 1]!, points: first - exScore };
}

export function resolve____RankLabel(exScore: number, total: number): string {
  const rankIndex = resolve____RankIndexFromScore({ exScore, total });
  if (rankIndex === undefined) {
    return '-';
  }
  return _____RANK_LABELS[rankIndex]!;
}

/**
 * LR2's money score: `floor((4×PGREAT + 2×GREAT + GOOD) × 50000 / notes)`, capped at 200000 (OpenLR2
 * `LR2_play.cpp`). Purely a function of the judge tally — no combo bonus, unlike the invented curve this replaced.
 */
export function resolveLR2MoneyScore(summary: Pick<ScoreSummary, 'total' | 'perfect' | 'great' | 'good'>): number {
  const notes = Math.max(1, summary.total);
  const weighted = 4 * summary.perfect + 2 * summary.great + summary.good;
  return Math.min(LR2_MONEY_SCORE_MAX, Math.floor((weighted * LR2_MONEY_SCORE_UNIT) / notes));
}

/** The DJ Ranks (DJ LEVEL) on the That-Which-Must-Not-Be-Named ninths, best first: the labels `resolve____RankLabel` returns. */
export const _____RANK_LABELS = ['AAA', 'AA', 'A', 'B', 'C', 'D', 'E', 'F'] as const;
export type ____RankLabel = (typeof _____RANK_LABELS)[number];
