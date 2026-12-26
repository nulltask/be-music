import type { ReplayCourseCarry, ReplayRulesetResult } from './format.ts';

/**
 * The state a stage's result hands to the next stage of its course: the live run, a re-simulated one and the stages cut
 * out of a NONSTOP play all carry the same. Under gauge auto-shift every course gauge goes on with its own value.
 */
export function resolveCourseCarry(
  previous: Pick<ReplayRulesetResult, 'course' | 'maxCombo'> & {
    gauge: Pick<ReplayRulesetResult['gauge'], 'final' | 'values'>;
  },
): ReplayCourseCarry {
  const { gauge, course, maxCombo } = previous;
  return {
    gauge: gauge.final,
    ...(gauge.values !== undefined ? { gauges: { ...gauge.values } } : {}),
    combo: course?.combo ?? 0,
    maxCombo: course?.maxCombo ?? maxCombo,
  };
}
