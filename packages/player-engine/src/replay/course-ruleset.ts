import type { RulesetId } from '../ruleset/definitions.ts';
import { listCoursePlays, type CoursePlays } from './course-plays.ts';

/**
 * The judge ruleset every stage of a course run was judged under (`play.rules.ruleset`), or
 * `undefined` when they differ. A NONSTOP run was one play: the ruleset of its stitched play. A run is ranked, and its
 * best record kept, under this ruleset.
 */
export function resolveCoursePlayedRuleset(courseLog: CoursePlays): RulesetId | undefined {
  const rulesets = new Set(listCoursePlays(courseLog).map(({ play }) => play.rules.ruleset));
  return rulesets.size === 1 ? [...rulesets][0] : undefined;
}
