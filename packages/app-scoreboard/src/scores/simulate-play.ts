import {
  rejudgeReplay,
  resolveReplayNotesEndUs,
  type BeMusicReplay,
  type ReplayNotSimulatedReason,
  type ReplayRulesetResult,
  isReplayGivenUp,
} from '@be-music/player-engine/replay';
import { RULESET_IDS, type ResultOutcome, type RulesetId } from '../rulesets.ts';

/** A ruleset a play cannot be judged under, with the reason (ADR 0019): it has no figures. */
export interface NotSimulatedOutcome {
  ruleset: RulesetId;
  reason: ReplayNotSimulatedReason;
}

/** A play under one ruleset. */
export interface SimulatedPlay {
  ruleset: RulesetId;
  /** Why the figures take no place in a ranking; undefined for a play judged in full. */
  outcome: ResultOutcome | undefined;
  result: ReplayRulesetResult;
  /** The tenth of the chart (0 to 9) the gauge failed in; undefined when it did not, or the player gave up. */
  failureSegment: number | undefined;
}

/**
 * Re-judges a play under each ruleset the Scoreboard ranks, by ADR 0019's rules: one that cannot read it has no
 * figures, and one under which a run that ended on failure would have survived gives its truncated figures. A play given
 * up with ESC did not clear, whatever its gauge stood at: it is a failed play, as LR2 and beatoraja save one, its BP
 * counting the notes it never reached.
 */
export function simulatePlay(replay: BeMusicReplay): {
  simulated: SimulatedPlay[];
  notSimulated: NotSimulatedOutcome[];
} {
  const givenUp = isReplayGivenUp(replay.play);
  const chartEndUs = resolveReplayNotesEndUs(replay.chart) ?? 0;
  const simulated: SimulatedPlay[] = [];
  const notSimulated: NotSimulatedOutcome[] = [];
  for (const ruleset of RULESET_IDS) {
    let failureSegment: number | undefined;
    const outcome = rejudgeReplay(replay, {
      ruleset,
      onFailure(atUs) {
        if (!givenUp && chartEndUs > 0) {
          failureSegment = Math.max(0, Math.min(9, Math.floor((10 * atUs) / chartEndUs)));
        }
      },
    });
    if (outcome.status === 'not-simulated') {
      notSimulated.push({ ruleset, reason: outcome.reason });
      continue;
    }
    const { result } = outcome;
    simulated.push({
      ruleset,
      outcome: outcome.status === 'truncated' ? 'truncated' : undefined,
      result: givenUp ? { ...result, gauge: { ...result.gauge, cleared: false } } : result,
      failureSegment,
    });
  }
  return { simulated, notSimulated };
}
