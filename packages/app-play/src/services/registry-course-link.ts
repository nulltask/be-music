// Opens a Registry Course by its play link (`?course=`): read from its Registry, and put on a row of the select list
// without adding it to the library.

import type { BrowseSnapshot } from '@be-music/player-scene-model';
import type { CoursePlayLink } from '../play-link.ts';
import { FetchNetworkError, FetchStatusError, type Fetch } from './bemuse-fetch.ts';
import type { RecentCourses } from './recent-courses.ts';
import { registryCourseRowId, type RegistryCourses } from './registry-courses.ts';
import { registryCourseOf, type RegistryCourse } from './registry-library.ts';
import { RegistryReleaseError } from './registry-releases.ts';

/** Reads the published Course `link` names; throws what `releaseLoadFailure` tells apart. */
export async function readLinkedCourse(
  { issuer, courseId }: CoursePlayLink,
  doFetch: Fetch = fetch,
): Promise<RegistryCourse> {
  const url = new URL(`/v0/courses/${courseId}`, issuer).href;
  const response = await doFetch(url, { credentials: 'omit' }).catch((error: unknown) => {
    throw new FetchNetworkError(`${url}: ${error instanceof Error ? error.message : String(error)}`);
  });
  if (!response.ok) {
    // A Registry asks who is there before it tells a draft from nothing.
    throw new FetchStatusError(`${url}: HTTP ${response.status}`, response.status === 401 ? 404 : response.status);
  }
  const course = registryCourseOf(await response.json().catch(() => undefined));
  if (course === undefined) throw new RegistryReleaseError('invalid', `${url}: not a published course`);
  return course;
}

/**
 * Where the Course `link` names opens, wherever the select screen lists it: on its own row when the player added that
 * revision, else on the one Recent lists it on from now. `commit` runs once it is read, before Recent notes it.
 */
export async function openLinkedCourse(
  link: CoursePlayLink,
  lists: {
    readonly added: Pick<RegistryCourses, 'loaded' | 'list'>;
    readonly recent: Pick<RecentCourses, 'loaded' | 'noteLinked'>;
  },
  doFetch?: Fetch,
  commit: () => void = () => undefined,
): Promise<BrowseSnapshot> {
  const { course, courseFingerprint } = await readLinkedCourse(link, doFetch);
  await Promise.all([lists.added.loaded(), lists.recent.loaded]);
  commit();
  const added = lists.added
    .list()
    .some((saved) => saved.issuer === link.issuer && saved.courseFingerprint === courseFingerprint);
  const id = added ? registryCourseRowId(link.issuer, link.courseId) : lists.recent.noteLinked(course);
  return { folderPath: [], cursors: [0], focusKey: `course:${id}`, locate: true };
}
