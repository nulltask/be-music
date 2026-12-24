// The Registry Courses the player added (select-library spec §7): kept by issuer, Course ID and revision
// (`registry-course-store.ts`), listed under the Registry's course folders, and never replaced on their own. A newer
// revision on the Registry is only offered: the player takes it, or keeps the revision they have.

import { resolveCourseEntry } from '@be-music/player-browser';
import type { CourseChartLookup, CourseKind } from '@be-music/player-engine/course';
import type { LibraryChart, LibraryCourse, LibraryFolder } from '@be-music/player-scene-model';
import type { RegistryCourseStages } from './registry-course-stages.ts';
import type { RegistryCourseStore, SavedRegistryCourse } from './registry-course-store.ts';
import type { LibraryAnswer, RegistryCourse } from './registry-library.ts';

/** The ID prefix of a Registry Course's row in the select list. */
export const REGISTRY_COURSE_ID_PREFIX = 'registry-course:';

/** The ID of a saved Registry Course's row: its issuer and Course ID. */
export const registryCourseRowId = (issuer: string, courseId: string): string =>
  `${REGISTRY_COURSE_ID_PREFIX}${issuer} ${courseId}`;

/** What the select screen offers for a saved Registry Course under the cursor: its name, and a newer revision. */
export interface RegistryCourseOffer {
  readonly issuer: string;
  readonly courseId: string;
  readonly name: string;
  readonly revision: number;
  /** The Registry's current revision, when it is newer than the one kept. */
  readonly newer?: RegistryCourse;
}

export interface RegistryCoursesDeps {
  readonly store: RegistryCourseStore;
  /** The Registry this page reads (`issuer` of the Courses it adds); `undefined` when it has none. */
  readonly origin: () => string | undefined;
  readonly fetchCourse: (origin: string, courseId: string) => Promise<LibraryAnswer<RegistryCourse>>;
  /** Lists the course folders again after a Course is added, removed or updated, or a newer revision is found. */
  readonly relist: () => Promise<void>;
  /** Which courses the Registry is asked for the stages the library misses. */
  readonly stages: Pick<RegistryCourseStages, 'addCourses' | 'withReleases'>;
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

export class RegistryCourses {
  /** Newest added first. */
  private saved: SavedRegistryCourse[] = [];
  /** The Registry's current revision of a saved Course, when it is newer, by row ID. */
  private readonly newer = new Map<string, RegistryCourse>();
  private read: Promise<void> | undefined;
  private started: Promise<void> | undefined;
  private readonly deps: RegistryCoursesDeps;

  public constructor(deps: RegistryCoursesDeps) {
    this.deps = deps;
  }

  /**
   * Reads the saved Courses once, lists them, then asks the Registry once a session whether each has a newer revision.
   * Later calls return the first.
   */
  public start(): Promise<void> {
    this.started ??= this.loaded().then(() => this.checkForUpdates());
    return this.started;
  }

  /** Reads the saved Courses once and lists them. */
  public loaded(): Promise<void> {
    this.read ??= this.load();
    return this.read;
  }

  private async load(): Promise<void> {
    try {
      const saved = await this.deps.store.readAll();
      this.saved = [...saved].sort((a, b) => b.addedAt - a.addedAt);
      this.deps.stages.addCourses(this.saved.map(({ course }) => course));
    } catch (error) {
      this.deps.warn('Registry courses could not be read', error);
    }
    await this.deps.relist();
  }

  /** Asks this page's Registry for the current revision of each of its saved Courses. */
  private async checkForUpdates(): Promise<void> {
    const origin = this.deps.origin();
    if (origin === undefined) return;
    let found = false;
    for (const saved of this.saved.filter((course) => course.issuer === origin)) {
      const answer = await this.deps.fetchCourse(origin, saved.courseId);
      // A Course taken down or out of reach keeps the revision saved.
      if (!answer.ok || answer.value.courseFingerprint === saved.courseFingerprint) continue;
      if (answer.value.revision <= saved.revision) continue;
      this.newer.set(registryCourseRowId(saved.issuer, saved.courseId), answer.value);
      found = true;
    }
    if (found) await this.deps.relist();
  }

  /** The saved Courses, newest added first. */
  public list(): readonly SavedRegistryCourse[] {
    return this.saved;
  }

  /** Keeps `course` from `issuer`, replacing a revision saved before; it lists first. */
  public async add(issuer: string, course: RegistryCourse): Promise<void> {
    const saved: SavedRegistryCourse = { ...course, issuer, addedAt: this.deps.now() };
    await this.deps.store.put(saved);
    this.deps.stages.addCourses([saved.course]);
    this.saved = [
      saved,
      ...this.saved.filter((other) => other.issuer !== issuer || other.courseId !== course.courseId),
    ];
    this.newer.delete(registryCourseRowId(issuer, course.courseId));
    await this.deps.relist();
  }

  /** Takes the newer revision offered for a saved Course; `false` when there is none. */
  public async update(issuer: string, courseId: string): Promise<boolean> {
    const newer = this.newer.get(registryCourseRowId(issuer, courseId));
    if (newer === undefined) return false;
    await this.add(issuer, newer);
    return true;
  }

  public async remove(issuer: string, courseId: string): Promise<void> {
    await this.deps.store.delete(issuer, courseId);
    this.saved = this.saved.filter((saved) => saved.issuer !== issuer || saved.courseId !== courseId);
    this.newer.delete(registryCourseRowId(issuer, courseId));
    await this.deps.relist();
  }

  /** The offer for a select-list course, when it is a saved Registry Course. */
  public offerOf(course: Pick<LibraryCourse, 'id'>): RegistryCourseOffer | undefined {
    const saved = this.saved.find((each) => registryCourseRowId(each.issuer, each.courseId) === course.id);
    if (saved === undefined) return undefined;
    const newer = this.newer.get(course.id);
    return {
      issuer: saved.issuer,
      courseId: saved.courseId,
      name: saved.name,
      revision: saved.revision,
      ...(newer === undefined ? {} : { newer }),
    };
  }

  /** The course folders of the saved Courses, one per kind in `labels` that has any, matched to the library's charts. */
  public folders(
    lookup: CourseChartLookup<LibraryChart>,
    labels: Readonly<Partial<Record<CourseKind, string>>>,
  ): LibraryFolder[] {
    return (Object.entries(labels) as [CourseKind, string][]).flatMap(([kind, label]) => {
      const courses = this.saved.filter((saved) => saved.course.kind === kind);
      if (courses.length === 0) return [];
      return [
        {
          label,
          charts: [],
          courses: courses.map((saved) =>
            this.deps.stages.withReleases(
              resolveCourseEntry(registryCourseRowId(saved.issuer, saved.courseId), saved.course, lookup),
            ),
          ),
        },
      ];
    });
  }
}
