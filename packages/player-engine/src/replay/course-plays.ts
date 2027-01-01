import type { NonstopCourseReplay, StagedCourseReplay } from './course.ts';
import type { BeMusicReplay } from './format.ts';

/** What was played on a course, for a reader that asks nothing else of its replay. */
export type CoursePlays =
  | Pick<StagedCourseReplay, 'stages' | 'nonstop'>
  | Pick<NonstopCourseReplay, 'stages' | 'nonstop'>;

/**
 * The plays a course run was judged by: the replay of each stage played, in order, or a NONSTOP run's one stitched play.
 */
export function listCoursePlays(courseLog: CoursePlays): BeMusicReplay[] {
  return courseLog.nonstop !== undefined
    ? [courseLog.nonstop.replay]
    : courseLog.stages.flatMap((entry) => (entry.played ? [entry.replay] : []));
}

/** How many stages the course has, reached or not. */
export function countCourseStages(courseLog: CoursePlays): number {
  return (courseLog.nonstop ?? courseLog).stages.length;
}
