import { runWithConcurrency } from '@be-music/shared-utils/core';

/**
 * Bundles a preparation puts together at once while it reads their files. Each holds a buffer of up to
 * `BUNDLE_MAX_BYTES` from its first file to its last, beside the files waiting to be converted and the cache, all within
 * a Worker's 128 MB: without this bound a draft of hundreds of small sounds opened a bundle for every few files in
 * flight and ran out of memory.
 */
export const OPEN_BUNDLES = 2;

/**
 * Runs the items of `groups` in the groups' order: the items of at most `open` groups at once, which start only once a
 * group before them has finished, and at most `perGroup` items of a group at once.
 */
export async function runOpenGroups<T>(
  groups: readonly (readonly T[])[],
  open: number,
  perGroup: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  await runWithConcurrency(groups, open, (items) => runWithConcurrency(items, perGroup, run));
}
