// The player's own courses (made on the select screen) kept across reloads in IndexedDB, as LR2 keeps them in its
// database: the courses as `.lr2crs` text plus what that format has no room for (the stage titles, the constraints,
// whether each course is flagged for IR (`release`, LR2's `ir` column) and which are a folder's last RANDOM MIX), the default NONSTOP connection and the
// RANDOM MIX settings (LR2's `config.xml` `<course>`) and the conditions the RANDOM MIX dialog last confirmed. Every
// stage of a course is kept, past the five LR2 plays (a saved RANDOM MIX may have up to 99), and a NONSTOP course's
// connections past the ten an LR2 course hash holds.

import {
  DEFAULT_RANDOM_MIX_CONDITIONS,
  LR2_NONSTOP_CONNECTIONS,
  normalizeCourseConstraints,
  parseLR2CourseFile,
  serializeLR2CourseFile,
  DEFAULT_LR2_RANDOM_MIX_SETTINGS,
  normalizeLR2RandomMixSettings,
  normalizeRandomMixConditions,
  type CourseDefinition,
  type LR2RandomMixSettings,
  type NonstopConnection,
  type RandomMixConditions,
  withNonstopConnection,
} from '@be-music/player-engine/course';

/**
 * The stored record's revision. `0` while the shape is still being defined: it may change incompatibly without the
 * number moving. Any other stamp is unreadable. IndexedDB's database version stays {@link DB_VERSION}: `open` cannot
 * be 0.
 */
const STORE_VERSION = 0;
const DB_NAME = 'be-music';
const DB_VERSION = 1;
const STORE_NAME = 'courses';
const RECORD_KEY = 'made';

/** What the course maker keeps across reloads. */
export interface MadeCourses {
  /** Newest first. */
  courses: CourseDefinition[];
  defaultConnection: NonstopConnection;
  randomMixSettings: LR2RandomMixSettings;
  /** The conditions the RANDOM MIX dialog last confirmed (absent before it was ever confirmed). */
  randomMixConditions?: RandomMixConditions;
  /** Those of `courses` that are their folder's last RANDOM MIX, which the next draw there replaces. */
  randomMixes: CourseDefinition[];
}

interface StoredMadeCourses {
  version: number;
  lr2crs: string;
  /** Each course's stage titles, by course and stage index. */
  titles: string[][];
  /** Each course's constraints, which `.lr2crs` has no room for (absent in records saved before they were kept). */
  constraints?: string[][];
  /**
   * Each course's IR flag (`release`), which `.lr2crs` has no room for either. An absent flag (the whole array in records
   * saved before it was kept, or a course's entry) reads back as not flagged, so a course is only ever read-only after
   * the player flagged it.
   */
  release?: boolean[];
  /**
   * Each NONSTOP course's connections, which the LR2 hash holds for stages 1-10 only (absent in records saved before
   * they were kept, and for a course that is not NONSTOP: the hash's are read).
   */
  connections?: (string[] | null)[];
  /** Whether each course is its folder's last RANDOM MIX (absent in records saved before RANDOM MIX). */
  randomMix?: boolean[];
  defaultConnection: string;
  /** The RANDOM MIX settings (absent in records saved before RANDOM MIX: LR2's defaults). */
  randomMixSettings?: Record<string, unknown>;
  /** The RANDOM MIX dialog's conditions (absent before the dialog was confirmed: the dialog's defaults). */
  randomMixConditions?: Record<string, unknown>;
}

/** The stored record of `made`. */
export function serializeMadeCourses(made: MadeCourses): StoredMadeCourses {
  return {
    version: STORE_VERSION,
    lr2crs: serializeLR2CourseFile(made.courses),
    titles: made.courses.map((course) => course.stages.map((stage) => stage.title ?? '')),
    constraints: made.courses.map((course) => [...course.constraints]),
    release: made.courses.map((course) => course.release),
    connections: made.courses.map((course) =>
      course.kind === 'nonstop' && course.connections !== undefined ? [...course.connections] : null,
    ),
    randomMix: made.courses.map((course) => made.randomMixes.includes(course)),
    defaultConnection: made.defaultConnection,
    randomMixSettings: { ...made.randomMixSettings },
    ...(made.randomMixConditions !== undefined
      ? {
          randomMixConditions: {
            ...made.randomMixConditions,
            difficulties: [...made.randomMixConditions.difficulties],
          },
        }
      : {}),
  };
}

/** A NONSTOP course's kept connections, `count` of them: an unknown or missing one reads as FADE, LR2's default. */
function readConnections(values: readonly unknown[], count: number): NonstopConnection[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) =>
    LR2_NONSTOP_CONNECTIONS.includes(values[index] as NonstopConnection)
      ? (values[index] as NonstopConnection)
      : 'fade',
  );
}

/**
 * `course` with its kept connections, in its hash as well: a RANDOM MIX was once saved with FADE there after stage 6
 * and later, whatever it was drawn with.
 */
function withConnections(course: CourseDefinition, connections: NonstopConnection[]): CourseDefinition {
  const [first] = connections;
  return first === undefined ? course : withNonstopConnection({ ...course, connections }, 0, first);
}

/** Reads a stored record back; anything unreadable gives no course, the FADE default and LR2's RANDOM MIX defaults. */
export function parseMadeCourses(value: unknown): MadeCourses {
  const empty: MadeCourses = {
    courses: [],
    defaultConnection: 'fade',
    randomMixSettings: { ...DEFAULT_LR2_RANDOM_MIX_SETTINGS },
    randomMixes: [],
  };
  if (typeof value !== 'object' || value === null) return empty;
  const stored = value as Partial<StoredMadeCourses>;
  if (stored.version !== STORE_VERSION || typeof stored.lr2crs !== 'string') return empty;
  const defaultConnection = LR2_NONSTOP_CONNECTIONS.includes(stored.defaultConnection as NonstopConnection)
    ? (stored.defaultConnection as NonstopConnection)
    : 'fade';
  const titles = Array.isArray(stored.titles) ? stored.titles : [];
  const constraints = Array.isArray(stored.constraints) ? stored.constraints : [];
  const releases: unknown[] = Array.isArray(stored.release) ? stored.release : [];
  const connections: unknown[] = Array.isArray(stored.connections) ? stored.connections : [];
  // The player's own courses are read whole, not cut to the five stages LR2 plays.
  const courses = parseLR2CourseFile(stored.lr2crs, { maxStages: Number.POSITIVE_INFINITY }).map((course, index) => {
    const names = titles[index];
    const kept = constraints[index];
    const release = releases[index];
    const keptConnections = connections[index];
    return {
      ...(course.kind === 'nonstop' && Array.isArray(keptConnections)
        ? withConnections(course, readConnections(keptConnections, course.stages.length - 1))
        : course),
      ...(Array.isArray(kept) ? { constraints: normalizeCourseConstraints(kept) } : {}),
      // `parseLR2CourseFile` reads every course released (LR2.exe imports with `ir = 1`); a made course is not.
      release: release === true,
      stages: course.stages.map((stage, stageIndex) => {
        const title = Array.isArray(names) ? names[stageIndex] : undefined;
        return typeof title === 'string' && title.length > 0 ? { ...stage, title } : stage;
      }),
    };
  });
  const flags: unknown[] = Array.isArray(stored.randomMix) ? stored.randomMix : [];
  const randomMixSettings = normalizeLR2RandomMixSettings(
    typeof stored.randomMixSettings === 'object' && stored.randomMixSettings !== null ? stored.randomMixSettings : {},
  );
  return {
    courses,
    defaultConnection,
    randomMixSettings,
    ...(typeof stored.randomMixConditions === 'object' && stored.randomMixConditions !== null
      ? { randomMixConditions: normalizeRandomMixConditions(stored.randomMixConditions) }
      : {}),
    randomMixes: courses.filter((_, index) => flags[index] === true),
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      const db = request.result;
      void migrateLegacyCourses(db).then(
        () => resolve(db),
        (error) => {
          db.close();
          reject(error);
        },
      );
    };
    request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
  });
}

/** Move the old database's course record without overwriting courses already saved under the current name. */
async function migrateLegacyCourses(db: IDBDatabase): Promise<void> {
  const previous = await new Promise<IDBDatabase | undefined>((resolve, reject) => {
    const request = indexedDB.open('be-music-demo');
    let missing = false;
    request.onupgradeneeded = () => {
      missing = true;
      request.transaction?.abort();
    };
    request.onerror = () => (missing ? resolve(undefined) : reject(request.error));
    request.onsuccess = () => resolve(request.result);
  });
  if (!previous) return;
  try {
    if (!previous.objectStoreNames.contains(STORE_NAME)) return;
    const value = await new Promise<unknown>((resolve, reject) => {
      const transaction = previous.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(RECORD_KEY);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
    if (value === undefined) return;
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(RECORD_KEY);
      request.onsuccess = () => {
        if (request.result === undefined) store.put(value, RECORD_KEY);
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    // Remove the source only after the destination transaction commits, so clearing courses cannot resurrect it.
    await new Promise<void>((resolve, reject) => {
      const transaction = previous.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(RECORD_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    previous.close();
  }
}

/** What makes a made course itself: two tabs hold their own objects of one course. */
function courseIdentity(course: CourseDefinition, randomMix: boolean): string {
  const { name, kind, keyMode, stages, constraints, release, connections, source } = course;
  return JSON.stringify([
    name,
    kind,
    keyMode ?? 7,
    stages.map(({ md5, title }) => [md5?.toLowerCase(), title ?? '']),
    constraints,
    release,
    kind === 'nonstop' ? (connections ?? null) : null,
    source.format === 'lr2crs' ? source.hash : '',
    randomMix,
  ]);
}

/** `made`'s courses by {@link courseIdentity} as the store reads them back; a course saved twice counts its copies. */
function coursesByIdentity(made: MadeCourses): Map<string, CourseDefinition> {
  const copies = new Map<string, number>();
  const courses = new Map<string, CourseDefinition>();
  for (const course of made.courses) {
    const randomMix = made.randomMixes.includes(course);
    const [stored = course] = parseMadeCourses(serializeMadeCourses({ ...made, courses: [course] })).courses;
    const identity = courseIdentity(stored, randomMix);
    const copy = copies.get(identity) ?? 0;
    copies.set(identity, copy + 1);
    courses.set(`${copy}:${identity}`, course);
  }
  return courses;
}

/**
 * `mine`, this tab's courses, with what another tab changed from `base`, the courses both started from, to `theirs`: the
 * courses it made join them and the ones it deleted go. A course edited in a tab counts as one deleted and one made. The
 * courses come in `theirs`' order while none changed here; otherwise in `mine`'s, the other tab's after the ones just made
 * here, since a folder's newest course is listed first. A setting changed here stays; the others are `theirs`. The
 * courses of `mine` that stay are the same objects.
 */
export function mergeMadeCourses(base: MadeCourses, mine: MadeCourses, theirs: MadeCourses): MadeCourses {
  const before = coursesByIdentity(base);
  const here = coursesByIdentity(mine);
  const there = coursesByIdentity(theirs);
  let courses: CourseDefinition[];
  if (here.size === before.size && [...here.keys()].every((identity) => before.has(identity))) {
    courses = [...there].map(([identity, course]) => here.get(identity) ?? course);
  } else {
    const kept = [...here].filter(([identity]) => there.has(identity) || !before.has(identity));
    const older = kept.findIndex(([identity]) => before.has(identity));
    const added = [...there].filter(([identity]) => !before.has(identity) && !here.has(identity));
    kept.splice(older < 0 ? kept.length : older, 0, ...added);
    courses = kept.map(([, course]) => course);
  }
  const pick = <T>(read: (made: MadeCourses) => T): T =>
    JSON.stringify(read(mine)) === JSON.stringify(read(base)) ? read(theirs) : read(mine);
  return {
    courses,
    defaultConnection: pick((made) => made.defaultConnection),
    randomMixSettings: pick((made) => normalizeLR2RandomMixSettings(made.randomMixSettings)),
    randomMixConditions: pick((made) =>
      normalizeRandomMixConditions(made.randomMixConditions ?? DEFAULT_RANDOM_MIX_CONDITIONS),
    ),
    randomMixes: courses.filter((course) => mine.randomMixes.includes(course) || theirs.randomMixes.includes(course)),
  };
}

/** The saved courses, which every open tab writes: what this one last read or wrote tells what another changed since. */
export class MadeCourseStore {
  private known: MadeCourses = parseMadeCourses(undefined);
  /** The stored record {@link known} is, as text; `undefined` before one was read. */
  private knownRecord: string | undefined;

  /** The saved courses, or none when IndexedDB is unavailable (a private window, blocked storage). */
  public async load(): Promise<MadeCourses> {
    try {
      const record = await inStore('readonly', (store, done) => {
        const request = store.get(RECORD_KEY);
        request.onsuccess = () => done(request.result as unknown);
      });
      this.known = parseMadeCourses(record);
      this.knownRecord = JSON.stringify(record);
    } catch {
      // As before anything was saved.
    }
    return this.known;
  }

  /**
   * Saves the courses, with what another tab saved since ({@link mergeMadeCourses}), and answers what was saved: `made`
   * itself when no other tab saved any. A failure is reported to the caller, which keeps them for this session.
   */
  public async save(made: MadeCourses): Promise<MadeCourses> {
    const saved = await inStore<{ made: MadeCourses; record: string }>('readwrite', (store, done) => {
      const request = store.get(RECORD_KEY);
      request.onsuccess = () => {
        const current = request.result as Partial<StoredMadeCourses> | undefined;
        // A record of another revision holds nothing this one reads. One that is gone was cleared with its courses.
        const merges =
          JSON.stringify(current) !== this.knownRecord && (current === undefined || current.version === STORE_VERSION);
        const next = merges ? mergeMadeCourses(this.known, made, parseMadeCourses(current)) : made;
        const record = serializeMadeCourses(next);
        store.put(record, RECORD_KEY);
        done({ made: next, record: JSON.stringify(record) });
      };
    });
    this.known = saved.made;
    this.knownRecord = saved.record;
    return saved.made;
  }
}

/** Runs one transaction over the store: `action` hands its answer to `done`, which counts once the transaction is in. */
function inStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  return openDatabase().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, mode);
        let answer: T;
        action(transaction.objectStore(STORE_NAME), (value) => {
          answer = value;
        });
        transaction.oncomplete = () => {
          resolve(answer);
          db.close();
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error('indexedDB transaction failed'));
          db.close();
        };
      }),
  );
}
