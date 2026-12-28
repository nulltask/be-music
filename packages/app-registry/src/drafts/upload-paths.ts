import { checkDistributionPath, distributionPathCollisionKey } from '@be-music/registry-schema';

/** What is wrong with a path, as an answer lists it. */
export interface PathProblem {
  path: string;
  message: string;
}

/** The paths of one request a BMS cannot hold: those no distribution takes, and those that collide with one before. */
export function uploadPathProblems(paths: Iterable<string>): PathProblem[] {
  const problems: PathProblem[] = [];
  const keys = new Map<string, string>();
  for (const path of paths) {
    const problem = checkDistributionPath(path);
    if (problem !== undefined) problems.push({ path, message: problem });
    const key = distributionPathCollisionKey(path);
    const other = keys.get(key);
    if (other !== undefined) problems.push({ path, message: `collides with ${JSON.stringify(other)}` });
    keys.set(key, path);
  }
  return problems;
}

/** The paths of a request that collide with another path the draft holds, one for each file they collide with. */
export function uploadPathClashes(
  stored: readonly { path: string; pathKey: string }[],
  paths: Iterable<string>,
): PathProblem[] {
  const keys = new Map<string, string>();
  for (const path of paths) keys.set(distributionPathCollisionKey(path), path);
  return stored.flatMap((file) => {
    const path = keys.get(file.pathKey);
    return path === undefined || path === file.path
      ? []
      : [{ path, message: `collides with ${JSON.stringify(file.path)}` }];
  });
}

/**
 * The first files that declare up to `limit` bytes together, and the paths of the others. The first file always fits,
 * and a file too large for what is left does not stop a smaller one after it.
 */
export function splitByDeclaredBytes<T extends { path: string; size: number }>(
  files: readonly T[],
  limit: number,
): { within: T[]; deferred: string[] } {
  const within: T[] = [];
  const deferred: string[] = [];
  let declared = 0;
  for (const file of files) {
    if (within.length > 0 && declared + file.size > limit) {
      deferred.push(file.path);
      continue;
    }
    declared += file.size;
    within.push(file);
  }
  return { within, deferred };
}
