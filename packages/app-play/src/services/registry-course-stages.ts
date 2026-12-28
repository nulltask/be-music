// The stages a difficulty table's course is missing from the collection, looked up on the Be-Music Registry: a course
// of a table imported from the Registry whose missing stages the Registry delivers is not greyed out, and deciding it
// loads those releases first. Each chart is asked for once a session (by SHA-256, else MD5), found or not.

import type { CourseDefinition, CourseStageRef } from '@be-music/player-engine/course';
import type { LibraryCourse, LibraryFolder } from '@be-music/player-scene-model';
import { isRegistryIssuer, registryOrigin } from '../service-links.ts';
import { findRegistryChartRelease, type RegistryChartRelease } from './replay-link.ts';

/** Finds the Registry release that delivers a chart by its file's hashes (`findRegistryChartRelease`). */
export type FindRegistryStageRelease = (ref: {
  readonly sha256?: string;
  readonly md5?: string;
}) => Promise<RegistryChartRelease | undefined>;

/** How many stages are asked for at a time. */
const CONCURRENCY = 4;

/** The key a stage is asked for by: its SHA-256, else its MD5; `undefined` for a stage named by path alone. */
export function registryStageKey(ref: CourseStageRef): string | undefined {
  const hash = ref.sha256 ?? ref.md5;
  return hash === undefined ? undefined : hash.toLowerCase();
}

/** The stage references of `course` that matched no chart in the collection. A random course has none to ask for. */
export function missingCourseStageRefs(course: LibraryCourse): CourseStageRef[] {
  if (course.playable || course.random !== undefined || course.newCourse === true || course.randomMix === true) {
    return [];
  }
  return course.definition.stages.filter((_, index) => course.stages[index]?.chart === undefined);
}

/**
 * `course` with `registryReleases` set when the Registry delivers every stage it is missing (`releaseOf` gives the
 * manifest URL of a stage's release, or `undefined`): each release once, in stage order. Any other course is returned
 * as it is.
 */
export function withRegistryReleases(
  course: LibraryCourse,
  releaseOf: (ref: CourseStageRef) => string | undefined,
): LibraryCourse {
  const missing = missingCourseStageRefs(course);
  if (missing.length === 0) return course;
  const releases: string[] = [];
  for (const ref of missing) {
    const manifestURL = releaseOf(ref);
    if (manifestURL === undefined) return course;
    if (!releases.includes(manifestURL)) releases.push(manifestURL);
  }
  return { ...course, registryReleases: releases };
}

/** The course listed with `id` in `folders` or the folders inside them (a course's id is stable within a session). */
export function findListedCourse(folders: readonly LibraryFolder[] | undefined, id: string): LibraryCourse | undefined {
  for (const folder of folders ?? []) {
    const course = folder.courses?.find((listed) => listed.id === id) ?? findListedCourse(folder.folders, id);
    if (course !== undefined) return course;
  }
  return undefined;
}

/**
 * The courses of difficulty tables imported from the Registry, and the Registry releases found for the stages they miss
 * this session, by stage key (`null` for none found).
 */
export class RegistryCourseStages {
  private readonly found = new Map<string, string | null>();
  private readonly pending = new Set<string>();
  private readonly tableCourses = new WeakSet<CourseDefinition>();
  private readonly origin: () => string;
  private readonly find: FindRegistryStageRelease;

  /** `origin` gives the Registry's origin; `find` asks it for a stage's release (`findRegistryChartRelease`). */
  public constructor(
    origin: () => string = () => registryOrigin(globalThis.location.hostname),
    find: FindRegistryStageRelease = (ref) => findRegistryChartRelease(ref, origin()),
  ) {
    this.origin = origin;
    this.find = find;
  }

  /** Notes the courses of the difficulty table imported from `url` when the table is on the Registry. */
  public addTable(url: string, courses: Iterable<CourseDefinition>): void {
    let origin: string;
    try {
      origin = this.origin();
    } catch {
      return; // No page to take the Registry's origin from.
    }
    // A table on the Registry's origin is one the Registry serves, as a release it issued is.
    if (!isRegistryIssuer(url, origin)) return;
    this.addCourses(courses);
  }

  /** Notes `courses` as a Registry table's, whose missing stages the Registry is asked for. */
  public addCourses(courses: Iterable<CourseDefinition>): void {
    for (const course of courses) this.tableCourses.add(course);
  }

  /** Whether `course` is a Registry table's. */
  public has(course: CourseDefinition): boolean {
    return this.tableCourses.has(course);
  }

  /** `course` with the Registry releases that deliver its missing stages, for a course of a table on the Registry. */
  public withReleases(course: LibraryCourse): LibraryCourse {
    return this.tableCourses.has(course.definition)
      ? withRegistryReleases(course, (ref) => this.releaseOf(ref))
      : course;
  }

  /** The manifest URL of the release that delivers `ref`, once it has been found. */
  public releaseOf(ref: CourseStageRef): string | undefined {
    const key = registryStageKey(ref);
    return key === undefined ? undefined : (this.found.get(key) ?? undefined);
  }

  /**
   * Asks the Registry for every missing stage of the Registry tables' courses in `folders` not asked for yet (by SHA-256, then MD5). Resolves `true`
   * when a release was found for one of them, so the courses are worth listing again. A stage none was found for, or
   * that the Registry did not answer for, is not asked for again this session.
   */
  public async lookUp(folders: readonly LibraryFolder[], signal?: AbortSignal): Promise<boolean> {
    const refs = new Map<string, CourseStageRef>();
    for (const course of folders.flatMap((folder) => folder.courses ?? [])) {
      if (!this.tableCourses.has(course.definition)) continue;
      for (const ref of missingCourseStageRefs(course)) {
        const key = registryStageKey(ref);
        if (key !== undefined && !this.found.has(key) && !this.pending.has(key)) refs.set(key, ref);
      }
    }
    if (refs.size === 0) return false;
    const queue = [...refs];
    for (const [key] of queue) this.pending.add(key);
    let foundAny = false;
    const worker = async (): Promise<void> => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const [key, ref] = next;
        try {
          if (signal?.aborted === true) continue;
          const release = await this.find({
            ...(ref.sha256 !== undefined ? { sha256: ref.sha256 } : {}),
            ...(ref.md5 !== undefined ? { md5: ref.md5 } : {}),
          });
          this.found.set(key, release?.manifestURL ?? null);
          if (release !== undefined) foundAny = true;
        } finally {
          this.pending.delete(key);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
    return foundAny;
  }
}
