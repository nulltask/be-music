import { countLR2UnplayedStages, LR2_MAX_PLAYED_STAGES } from '@be-music/player-engine/course';
import type { CourseDefinitionGroup } from '@be-music/player-browser/collection';

/**
 * What to say of the courses of a course file that LR2 plays only the first stages of, which are read cut short: the
 * line for the log, which names them, and the one for the status bar. `undefined` when every course is whole.
 */
export function describeCutShortCourses(
  groups: readonly Pick<CourseDefinitionGroup, 'courses'>[],
): { readonly log: string; readonly status: string } | undefined {
  const cutShort = groups.flatMap(({ courses }) => courses).filter((course) => countLR2UnplayedStages(course) > 0);
  if (cutShort.length === 0) return undefined;
  const names = cutShort.map(({ name }) => name || '(untitled)').join(', ');
  const max = LR2_MAX_PLAYED_STAGES;
  return {
    log: `read as the first ${max} stages LR2 plays: ${names}`,
    status: `${cutShort.length} course(s) list more than ${max} stages; LR2 plays only the first ${max}, so the rest were left out`,
  };
}
