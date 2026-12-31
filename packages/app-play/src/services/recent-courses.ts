// The courses played lately, newest first, kept on this device beside the charts (the select list spec, §6.4): what the
// built-in select screen's Recent category lists in their own folder. Each is kept by its definition, so Recent still
// lists it once its course file, its table or the added Registry Course is gone, matched to the library's charts again
// each time the library is listed.

import { resolveCourseEntry } from '@be-music/player-browser';
import {
  normalizeCourseConstraints,
  type CourseChartLookup,
  type CourseDefinition,
  type CourseStageRef,
} from '@be-music/player-engine/course';
import type { LibraryChart, LibraryCourse } from '@be-music/player-scene-model';
import { DATABASES } from '../player-storage.ts';
import { databaseName } from './library-owner.ts';
import { RECENT_PLAYS_LIMIT, runRecentPlays } from './recent-plays.ts';
import type { RegistryCourseStages } from './registry-course-stages.ts';

/** The ID prefix of a course's row in Recent, apart from the row of the folder it was started from. */
export const RECENT_COURSE_ID_PREFIX = 'recent-course:';

const STORE_VERSION = DATABASES['be-music-recent-plays'].records;
const COURSE_KINDS: ReadonlySet<unknown> = new Set<CourseDefinition['kind']>(['grade', 'expert', 'nonstop']);

/** A course played lately. */
export interface RecentCourse {
  readonly playedAt: number;
  readonly definition: CourseDefinition;
  /** It came from a difficulty table on the Registry, which is asked for the stages the library misses. */
  readonly registry?: true;
}

/** What tells a course played lately from another: its kind, name, rules and stages, wherever it was listed. */
export function recentCourseKey(definition: CourseDefinition): string {
  const { kind, name, constraints, connections, stages } = definition;
  const refs = stages.map(({ sha256, md5, path }) => sha256 ?? md5 ?? path ?? '');
  return JSON.stringify([kind, name, constraints, connections ?? [], refs]);
}

/** `course`'s definition with the stage titles its row showed, where the course file names none. */
export function recentCourseDefinition(course: LibraryCourse): CourseDefinition {
  const { definition } = course;
  return {
    ...definition,
    stages: definition.stages.map((ref, index) => {
      const stage = course.stages[index]?.chart;
      return ref.title !== undefined || stage === undefined ? ref : { ...ref, title: stage.title };
    }),
  };
}

/** Whether Recent keeps `course`: one with fixed stages, not a bar that makes or draws one. */
export function isRecentCourse(course: LibraryCourse): boolean {
  return course.random === undefined && course.newCourse !== true && course.randomMix !== true;
}

/** Courses read back, newest first, once each; anything malformed is left out. */
export function parseRecentCourses(values: readonly unknown[]): RecentCourse[] {
  const courses = new Map<string, RecentCourse>();
  const parsed = values.flatMap((value) => parseRecentCourse(value) ?? []);
  for (const course of parsed.sort((a, b) => b.playedAt - a.playedAt)) {
    const key = recentCourseKey(course.definition);
    if (!courses.has(key)) courses.set(key, course);
  }
  return [...courses.values()].slice(0, RECENT_PLAYS_LIMIT);
}

function parseRecentCourse(value: unknown): RecentCourse | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { version, playedAt, definition, registry } = value as Record<string, unknown>;
  if (version !== STORE_VERSION || typeof playedAt !== 'number' || !Number.isFinite(playedAt)) return undefined;
  if (typeof definition !== 'object' || definition === null) return undefined;
  const { name, kind, stages, constraints, trophies, source } = definition as Partial<CourseDefinition>;
  if (typeof name !== 'string' || !COURSE_KINDS.has(kind) || !Array.isArray(stages) || stages.length === 0) {
    return undefined;
  }
  if (!stages.every(isStageRef) || typeof source !== 'object' || source === null) return undefined;
  return {
    playedAt,
    definition: {
      ...(definition as CourseDefinition),
      constraints: normalizeCourseConstraints(Array.isArray(constraints) ? constraints : []),
      trophies: Array.isArray(trophies) ? trophies : [],
    },
    ...(registry === true ? { registry } : {}),
  };
}

function isStageRef(value: unknown): value is CourseStageRef {
  if (typeof value !== 'object' || value === null) return false;
  const { sha256, md5, path } = value as CourseStageRef;
  return [sha256, md5, path].some((ref) => typeof ref === 'string');
}

/** The record `course` is stored as. */
export function serializeRecentCourse(course: RecentCourse): Record<string, unknown> {
  return { version: STORE_VERSION, ...course };
}

export interface RecentCourseStore {
  readAll(): Promise<RecentCourse[]>;
  /** Stores `course` and lets the courses keyed in `dropped` go. */
  save(course: RecentCourse, dropped: readonly string[]): Promise<void>;
}

export const indexedDBRecentCourseStore: RecentCourseStore = {
  async readAll() {
    if (typeof indexedDB === 'undefined' || !databaseName('be-music-recent-plays')) return [];
    return parseRecentCourses(await runRecentPlays<unknown[]>('courses', 'readonly', (store) => store.getAll()));
  },
  async save(course, dropped) {
    if (typeof indexedDB === 'undefined' || !databaseName('be-music-recent-plays')) return;
    await runRecentPlays('courses', 'readwrite', (store) => {
      for (const key of dropped) store.delete(key);
      return store.put(serializeRecentCourse(course), recentCourseKey(course.definition));
    });
  },
};

interface RecentCoursesDeps {
  readonly store: RecentCourseStore;
  /** Which courses the Registry is asked to complete. */
  readonly stages: Pick<RegistryCourseStages, 'has' | 'addCourses' | 'withReleases'>;
  readonly relist: () => unknown;
  readonly now: () => number;
  readonly warn: (message: string, error: unknown) => void;
}

/** The courses played lately, as Recent lists them. */
export class RecentCourses {
  private courses: RecentCourse[] = [];
  private rows: LibraryCourse[] = [];
  /** The rows of the courses a play link opened this session ({@link noteLinked}). */
  private readonly linkedIds = new Set<string>();
  private readonly deps: RecentCoursesDeps;
  /** Settles once the courses kept from earlier visits are read. */
  public readonly loaded: Promise<void>;

  public constructor(deps: Pick<RecentCoursesDeps, 'stages' | 'relist'> & Partial<RecentCoursesDeps>) {
    this.deps = {
      store: indexedDBRecentCourseStore,
      now: () => Date.now(),
      warn: (message, error) => console.warn(message, error),
      ...deps,
    };
    this.loaded = this.deps.store.readAll().then(
      (kept) => {
        if (kept.length === 0) return;
        this.deps.stages.addCourses(kept.flatMap(({ registry, definition }) => (registry ? [definition] : [])));
        // A course started while the kept ones were read stays first.
        const noted = new Set(this.courses.map(({ definition }) => recentCourseKey(definition)));
        this.courses = [...this.courses, ...kept.filter(({ definition }) => !noted.has(recentCourseKey(definition)))];
        this.deps.relist();
      },
      (error: unknown) => this.deps.warn('Recent courses: could not read them', error),
    );
  }

  /** Whether there is a course whose stages are found by hash. */
  public get hasCourses(): boolean {
    return this.courses.length > 0;
  }

  /** The courses as last matched to the library, newest first. */
  public list(): readonly LibraryCourse[] {
    return this.rows;
  }

  /**
   * The courses a play link opened this session, as last matched to the library: the LR2 and beatoraja screens, which
   * have no Recent, list them in the Registry folder.
   */
  public linked(): readonly LibraryCourse[] {
    return this.rows.filter(({ id }) => this.linkedIds.has(id));
  }

  /** Notes the Registry Course `definition` as opened now by its link, and returns the ID of its row. */
  public noteLinked(definition: CourseDefinition): string {
    this.deps.stages.addCourses([definition]);
    const id = `${RECENT_COURSE_ID_PREFIX}${recentCourseKey(definition)}`;
    this.linkedIds.add(id);
    this.note(resolveCourseEntry(id, definition, { bySHA256: () => undefined, byMD5: () => undefined }));
    return id;
  }

  /** Matches the courses to the library's charts again and returns them. */
  public resolve(lookup: CourseChartLookup<LibraryChart>): readonly LibraryCourse[] {
    this.rows = this.courses.map(({ definition }) =>
      this.deps.stages.withReleases(
        resolveCourseEntry(`${RECENT_COURSE_ID_PREFIX}${recentCourseKey(definition)}`, definition, lookup),
      ),
    );
    return this.rows;
  }

  /** Notes `course` as started now; a bar that makes or draws a course is not kept. */
  public note(course: LibraryCourse): void {
    if (!isRecentCourse(course)) return;
    const registry = this.deps.stages.has(course.definition);
    const definition = recentCourseDefinition(course);
    if (registry) this.deps.stages.addCourses([definition]);
    const key = recentCourseKey(definition);
    const noted: RecentCourse = { playedAt: this.deps.now(), definition, ...(registry ? { registry } : {}) };
    const next = [noted, ...this.courses.filter((other) => recentCourseKey(other.definition) !== key)];
    this.courses = next.slice(0, RECENT_PLAYS_LIMIT);
    const id = `${RECENT_COURSE_ID_PREFIX}${key}`;
    const { editable: _editable, ...row } = course;
    this.rows = [{ ...row, id, definition }, ...this.rows.filter((other) => other.id !== id)].slice(
      0,
      RECENT_PLAYS_LIMIT,
    );
    const dropped = next.slice(RECENT_PLAYS_LIMIT).map((other) => recentCourseKey(other.definition));
    this.deps.store
      .save(noted, dropped)
      .catch((error: unknown) => this.deps.warn('Recent courses: could not keep them', error));
  }
}
