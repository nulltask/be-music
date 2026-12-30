/**
 * What a recorded play came to under the ruleset it was judged by. A replay file keeps it in `results`, a cache a file
 * may do without: reading it here instead of from the file gives the same answer either way.
 */
import {
  simulateCourseReplay,
  type BeMusicCourseReplay,
  type NonstopCourseReplay,
  type ReplayCourseResult,
} from './course.ts';
import { listCoursePlays } from './course-plays.ts';
import type { BeMusicReplay, ReplayRulesetResult } from './format.ts';
import { simulateReplay } from './simulate.ts';

/** The result of a recorded play: the engine's own, or the play judged again under the ruleset it was played on. */
export function resolveReplayNativeResult(replay: BeMusicReplay): ReplayRulesetResult {
  return replay.results?.native ?? simulateReplay(replay, { ruleset: replay.play.rules.ruleset });
}

/** {@link resolveReplayNativeResult} for a course run; `undefined` for one that played no stage. */
export function resolveCourseReplayNativeResult(courseReplay: NonstopCourseReplay): ReplayCourseResult;
export function resolveCourseReplayNativeResult(courseReplay: BeMusicCourseReplay): ReplayCourseResult | undefined;
export function resolveCourseReplayNativeResult(courseReplay: BeMusicCourseReplay): ReplayCourseResult | undefined {
  if (courseReplay.results?.native !== undefined) return courseReplay.results.native;
  const first = listCoursePlays(courseReplay).at(0);
  return first && simulateCourseReplay(courseReplay, { ruleset: first.play.rules.ruleset });
}
