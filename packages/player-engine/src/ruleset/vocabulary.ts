/**
 * `@be-music/player-engine/ruleset`: the vocabulary hosts, skins and the Scoreboard share about how a play is judged — the
 * judge rulesets, the judge windows a play is judged by, the gauge the player picks,
 * clear lamps and BP, the score a play earns (its judgment counts, score rate, DJ Rank and LR2's money score) — and the
 * one rule that lamps a play or a course run.
 */
export * from './clear-lamp.ts';
export * from './gauge-id.ts';
export * from './gauge-type.ts';
export { isBmsonRecoveryDisabled, type BmsonTotalMode } from './bmson-total.ts';
export * from './option-source.ts';
export {
  clampCustomJudgeRate,
  DEFAULT_BEATORAJA_CUSTOM_JUDGE,
  isCustomJudgeAssist,
  type BeatorajaCustomJudge,
} from './custom-judge.ts';
export * from './practice-gauge.ts';
export { resolveGaugeShiftLadder } from './gauge-shift.ts';
export {
  gaugeBorderPercent,
  gaugePercent,
  resolveGaugeBorders,
  resolveGaugeClearPercent,
  type GaugeBorder,
} from './gauge-clear.ts';
export {
  isRulesetId,
  RULESET_IDS,
  RULESET_REVISIONS,
  type BeatorajaGaugeCategory,
  type JudgeWindowSetUs,
  type RulesetId,
  type RulesetWindowTables,
  type WindowPairUs,
} from './definitions.ts';
export { resolveJudgeRankPercent, resolveJudgeWindowsMs, type JudgeWindowsMs } from '../core/judge-window.ts';
export { resolveChartGaugeType } from './chart-gauge.ts';
export { resolvePlugoutScore } from './plugout.ts';
export * from './judgment-totals.ts';
export {
  computeScoreRate,
  createEmptyScore,
  poorCountsEmptyPoors,
  DX_RANK_LABELS,
  resolveDisplayedPoor,
  resolveDXRankIndexFromScore,
  resolveNextDXRank,
  resolveDXRankLabel,
  resolveLR2MoneyScore,
  type DXRankLabel,
  type JudgmentKind,
  type ScoreSummary,
} from './score.ts';
