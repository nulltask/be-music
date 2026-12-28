import {
  type CourseConstraint,
  type CourseDefinition,
  type CourseKind,
  createCourseStageRef,
  type NonstopConnection,
  normalizeCourseConstraints,
} from './definition.ts';
import { LR2_NONSTOP_CONNECTIONS, parseLR2NonstopConnections } from './lr2crs.ts';

/** LR2's course maker takes at most five charts (OpenLR2 `LR2f.cpp` L12221-L12229: `count <= 4` before adding). */
export const LR2_COURSE_MAKER_MAX_STAGES = 5;

/** The connections LR2's select-screen buttons 240-248 edit, whatever the course's length: those after stages 1-9. */
const LR2_CONNECTION_SLOTS = 9;

/** The connections an LR2 course hash holds: those after stages 1-10. */
const LR2_HASH_CONNECTIONS = 10;

const LR2_COURSE_TYPES: Readonly<Record<CourseKind, number>> = { expert: 0, nonstop: 1, grade: 2 };

/** One chart picked into a course being made. */
export interface CourseDraftStage {
  /** The chart's MD5 (lowercase hex): LR2 keys a course's stages by it. */
  md5: string;
  /** The chart's key mode: every stage must match the first one's. */
  keyMode: number;
  title?: string;
  /** The chart's subtitle, which LR2's texts 160-164 show while the course is being made. */
  subtitle?: string;
  artist?: string;
}

/** A course being made on the select screen (LR2's `isMakingCourse` state). */
export interface CourseDraft {
  kind: CourseKind;
  name: string;
  stages: CourseDraftStage[];
  /** beatoraja's course constraints; absent, the course gets {@link defaultCourseMakerConstraints}. */
  constraints?: CourseConstraint[];
}

/**
 * The constraints a made course starts with: a GRADE course reads as an LR2 grade (no lane option, the LR2 gauge;
 * `grade`, `gauge_lr2`, as `parseLR2CourseFile` reads one), and the other kinds have none.
 */
export function defaultCourseMakerConstraints(kind: CourseKind): CourseConstraint[] {
  return kind === 'grade' ? ['grade', 'gauge_lr2'] : [];
}

/** A course with its constraints replaced (normalized: known names only, one per group). */
export function withCourseConstraints(
  course: CourseDefinition,
  constraints: readonly CourseConstraint[],
): CourseDefinition {
  return { ...course, constraints: normalizeCourseConstraints(constraints) };
}

/** Why a chart cannot join a course being made. */
export type CourseDraftAppendFailure = 'full' | 'key-mode' | 'no-md5';

/** An empty course of `kind`, named `name` (LR2 starts with a "type the course title" prompt, a host concern). */
export function createCourseDraft(kind: CourseKind, name = ''): CourseDraft {
  return { kind, name, stages: [] };
}

/**
 * Adds a chart to the end of a course being made, as LR2's decide on a chart bar does (OpenLR2 L12221-L12229): at most
 * {@link LR2_COURSE_MAKER_MAX_STAGES} charts, all in the first chart's key mode. The same chart may appear twice.
 */
export function appendCourseDraftStage(
  draft: CourseDraft,
  stage: CourseDraftStage,
): { ok: true; draft: CourseDraft } | { ok: false; reason: CourseDraftAppendFailure } {
  if (draft.stages.length >= LR2_COURSE_MAKER_MAX_STAGES) return { ok: false, reason: 'full' };
  const md5 = stage.md5.toLowerCase();
  if (!/^[0-9a-f]{32}$/u.test(md5)) return { ok: false, reason: 'no-md5' };
  const first = draft.stages[0];
  if (first !== undefined && first.keyMode !== stage.keyMode) return { ok: false, reason: 'key-mode' };
  return { ok: true, draft: { ...draft, stages: [...draft.stages, { ...stage, md5 }] } };
}

/** Drops the last chart of a course being made (LR2's right click, OpenLR2 L12265-L12269). */
export function removeLastCourseDraftStage(draft: CourseDraft): CourseDraft {
  return { ...draft, stages: draft.stages.slice(0, -1) };
}

/**
 * An LR2 course hash: a 32-character header, then each stage's MD5 (OpenLR2 `WriteCourse` L17580-L17621). The header
 * holds the connection after each of stages 1-10 (chars 0-9, `0`-`5`; `0` for a course that is not NONSTOP), the
 * course type (char 10: 0 EXPERT, 1 NONSTOP, 2 GRADE) and zeros. LR2 puts the first four characters of the player's
 * password MD5 at chars 28-31; a browser has no password, so they stay `0`.
 */
export function buildLR2CourseHash(course: {
  kind: CourseKind;
  stageMD5s: readonly string[];
  connections?: readonly NonstopConnection[];
}): string {
  const connections = course.kind === 'nonstop' ? course.connections : undefined;
  let hash = '';
  for (let index = 0; index < LR2_HASH_CONNECTIONS; index += 1) {
    const connection = connections?.[index];
    hash += connection === undefined ? 0 : Math.max(0, LR2_NONSTOP_CONNECTIONS.indexOf(connection));
  }
  hash += `${LR2_COURSE_TYPES[course.kind]}${'0'.repeat(21)}`;
  for (const md5 of course.stageMD5s) hash += md5.toLowerCase();
  return hash;
}

/**
 * The course definition of a set of stages, in the shape `parseLR2CourseFile` reads the same course back in, except
 * that a made course starts unranked (`release: false`): LR2 inserts it with `ir = 0` (OpenLR2 `WriteCourse`
 * L17588-L17603) and beatoraja's course editor starts a new course with `release = false`, so neither sends a made
 * course to IR until the player opts in.
 */
function lr2CourseDefinition(
  name: string,
  kind: CourseKind,
  stages: readonly { md5: string; title?: string; artist?: string }[],
  keyMode: number | undefined,
  connectionKeys: readonly NonstopConnection[],
): CourseDefinition {
  const hash = buildLR2CourseHash({ kind, stageMD5s: stages.map((stage) => stage.md5), connections: connectionKeys });
  const header = hash.slice(0, 32);
  const course: CourseDefinition = {
    name,
    kind,
    stages: stages.map((stage) =>
      createCourseStageRef({
        md5: stage.md5,
        ...(stage.title !== undefined ? { title: stage.title } : {}),
        ...(stage.artist !== undefined ? { artist: stage.artist } : {}),
      })!,
    ),
    constraints: defaultCourseMakerConstraints(kind),
    trophies: [],
    release: false,
    source: { format: 'lr2crs', type: LR2_COURSE_TYPES[kind], header, hash },
  };
  if (keyMode !== undefined) course.keyMode = keyMode;
  // Not read back from the header, which holds only the first of a long course's.
  if (kind === 'nonstop') course.connections = connectionKeys.slice(0, stages.length - 1);
  return course;
}

/**
 * Turns a course being made into a course, as LR2's finish (button 230) saves it: `undefined` for a course with no
 * chart. The course starts unranked (`release: false`), as LR2's and beatoraja's made courses do. A NONSTOP course gets
 * `defaultConnection` (LR2's `config.course.defaultconnection`, button 268) after each of stages 1-5, and after every
 * stage of a longer draft, which LR2's maker cannot make; the per-stage connections are edited afterwards
 * ({@link withNonstopConnection}).
 */
export function finishCourseDraft(
  draft: CourseDraft,
  options: { defaultConnection?: NonstopConnection } = {},
): CourseDefinition | undefined {
  if (draft.stages.length === 0) return undefined;
  const connection = options.defaultConnection ?? 'fade';
  const connected = Math.max(LR2_COURSE_MAKER_MAX_STAGES, draft.stages.length - 1);
  const keys: NonstopConnection[] = [];
  for (let index = 0; index < Math.max(LR2_HASH_CONNECTIONS, connected); index += 1) {
    keys.push(index < connected ? connection : 'fade');
  }
  const course = lr2CourseDefinition(draft.name, draft.kind, draft.stages, draft.stages[0]?.keyMode, keys);
  return draft.constraints !== undefined ? withCourseConstraints(course, draft.constraints) : course;
}

/**
 * The connection `delta` steps from `connection` in LR2's order (FADE, FADE+FIT, CUT, CUT+FIT, BLANK1, BLANK2),
 * wrapping around: LR2's buttons 240-248 and 268 step +1 on their right half and -1 on their left half.
 */
export function stepLR2NonstopConnection(connection: NonstopConnection, delta: number): NonstopConnection {
  const count = LR2_NONSTOP_CONNECTIONS.length;
  const index = LR2_NONSTOP_CONNECTIONS.indexOf(connection);
  return LR2_NONSTOP_CONNECTIONS[(((index + delta) % count) + count) % count]!;
}

/**
 * A made NONSTOP course with the connection after stage `index + 1` changed (LR2's buttons 240-248, OpenLR2
 * L11119-L11137). LR2 keeps a connection for each of stages 1-9 whatever the course's length, so `index` may pass the
 * last stage; a course of more than ten stages has every connection of its own as well. Returns the course unchanged
 * when it is not NONSTOP, is not an LR2 course, or `index` is outside both.
 */
export function withNonstopConnection(
  course: CourseDefinition,
  index: number,
  connection: NonstopConnection,
): CourseDefinition {
  if (course.kind !== 'nonstop' || course.source.format !== 'lr2crs') return course;
  const own = course.stages.length - 1;
  if (!Number.isInteger(index) || index < 0 || index >= Math.max(LR2_CONNECTION_SLOTS, own)) return course;
  // The course's own connections are what it is played with; the header adds those LR2 keeps past the last stage.
  const keys = parseLR2NonstopConnections(course.source.header);
  while (keys.length < own) keys.push('fade');
  for (const [slot, kept] of (course.connections ?? []).entries()) keys[slot] = kept;
  keys[index] = connection;
  const stages = course.stages.map((stage) => ({
    md5: stage.md5 ?? '',
    ...(stage.title !== undefined ? { title: stage.title } : {}),
    ...(stage.artist !== undefined ? { artist: stage.artist } : {}),
  }));
  const rebuilt = lr2CourseDefinition(course.name, course.kind, stages, course.keyMode, keys);
  // The hash holds the connections after stages 1-10 only.
  return { ...course, connections: keys.slice(0, own), source: rebuilt.source };
}

function escapeXML(text: string): string {
  return text.replace(/[<>&"']/gu, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * Writes LR2 courses as a `.lr2crs` file: a UTF-8 `<courselist>` that `parseLR2CourseFile` reads back into the same
 * courses. Courses that did not come from an LR2 hash (`source.format !== 'lr2crs'`) are rebuilt from their stage
 * MD5s, and skipped when a stage has none. The format has no room for constraints or `release`: LR2 reads a GRADE course
 * back with {@link defaultCourseMakerConstraints} and any other course with none, and every course back as released
 * (`serializeBeatorajaCourseFile` keeps both).
 *
 * `options.maxStages` writes each course's first that many stages only: a file for LR2, which plays the first five
 * (`LR2_MAX_PLAYED_STAGES`), is written with five. Without it every stage is written.
 */
export function serializeLR2CourseFile(
  courses: readonly CourseDefinition[],
  options: { maxStages?: number } = {},
): string {
  const maxStages = options.maxStages ?? Number.POSITIVE_INFINITY;
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<courselist>'];
  for (const course of courses) {
    let hash: string;
    if (course.source.format === 'lr2crs') {
      // The 32-character header, then one 32-character MD5 per stage.
      hash = Number.isFinite(maxStages) ? course.source.hash.slice(0, 32 * (maxStages + 1)) : course.source.hash;
    } else {
      const stages = course.stages.slice(0, maxStages);
      if (stages.some((stage) => stage.md5 === undefined)) continue;
      hash = buildLR2CourseHash({
        kind: course.kind,
        stageMD5s: stages.map((stage) => stage.md5!),
        ...(course.connections !== undefined ? { connections: course.connections } : {}),
      });
    }
    lines.push(
      '  <course>',
      `    <title>${escapeXML(course.name)}</title>`,
      `    <line>${course.keyMode ?? 7}</line>`,
      `    <type>${LR2_COURSE_TYPES[course.kind]}</type>`,
      `    <hash>${hash}</hash>`,
      '  </course>',
    );
  }
  lines.push('</courselist>', '');
  return lines.join('\n');
}
