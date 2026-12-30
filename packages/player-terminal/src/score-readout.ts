import {
  poorCountsEmptyPoors,
  resolveDisplayedPoor,
  resolveLR2MoneyScore,
  resolvePlugoutScore,
  type RulesetId,
  type ScoreSummary,
} from '@be-music/player-engine/ruleset';

/**
 * The highest score of each judge ruleset, which is what it gives a play of nothing but PGREATs. `undefined` where the
 * ruleset has no score of its own: `ScoreSummary.score` repeats the EX-SCORE there, and it has no maximum to show.
 */
const RULESET_SCORE_MAX: Readonly<Record<RulesetId, number | undefined>> = {
  lr2: resolveLR2MoneyScore({ total: 1, perfect: 1, great: 0, good: 0 }),
  plugout: resolvePlugoutScore({ pgreat: 1, great: 0, good: 0 }, 1),
  beatoraja: undefined,
  dx: undefined,
};

/** The POOR to show for a play judged under `judgeRuleset`: LR2's counts the empty POORs. */
export function shownPoorOf(score: Pick<ScoreSummary, 'poor' | 'emptyPoor'>, judgeRuleset: RulesetId): number {
  return resolveDisplayedPoor(score, poorCountsEmptyPoors(judgeRuleset));
}

/** `EX-SCORE n/max`, followed by `SCORE n/max` under a ruleset that has a score of its own. */
export function formatScoreReadout(
  score: Pick<ScoreSummary, 'total' | 'exScore' | 'score'>,
  judgeRuleset: RulesetId,
  exScoreLabel: string,
): string {
  const maxExScore = Math.max(0, Math.floor(score.total) * 2);
  const maxScore = RULESET_SCORE_MAX[judgeRuleset];
  const exScore = `${exScoreLabel} ${score.exScore}/${maxExScore}`;
  return maxScore === undefined ? exScore : `${exScore}  SCORE ${score.score}/${maxScore}`;
}
