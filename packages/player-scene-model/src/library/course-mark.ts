import { sha256Hex } from '@be-music/shared-utils/hash';
import type { LibraryCourse } from './entries.ts';

/** A course mark follows the listed revision and rules. It never marks the stages. */
export function courseMark(course: LibraryCourse): string | undefined {
  if (course.newCourse || course.randomMix || course.random) return undefined;
  const { name, kind, stages, keyMode, constraints, connections, trophies, release } = course.definition;
  const refs = stages.map(({ md5, sha256, path }) => [md5, sha256, path]);
  return sha256Hex(JSON.stringify([course.id, name, kind, refs, keyMode, constraints, connections, trophies, release]));
}
