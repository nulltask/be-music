// What a Registry Course holds (docs/registry-spec.md section 3.7), and its exports. A Course refers to charts by chart
// fingerprint and file hashes only; the formats it is written as are the ones Be-Music Play reads back as the same
// `CourseDefinition` (`@be-music/player-engine/course`).
import {
  isClassCourseConstraints,
  normalizeCourseConstraints,
  serializeBeatorajaCourseFile,
  serializeLR2CourseFile,
  type CourseConstraint,
  type CourseDefinition,
  type NonstopConnection,
} from '@be-music/player-engine/course';
import { computeCourseFingerprint } from '@be-music/player-engine/replay';
import * as v from 'valibot';
import { COURSE_KINDS, COURSE_VISIBILITIES, type CourseKindName } from '../db/schema.ts';

/** The most stages a Course holds. LR2 plays the first five; beatoraja and Be-Music Play play them all. */
export const MAX_COURSE_STAGES = 32;
export const MAX_COURSE_TROPHIES = 8;

const CONSTRAINTS = [
  'grade',
  'grade_mirror',
  'grade_random',
  'no_speed',
  'no_good',
  'no_great',
  'gauge_lr2',
  'gauge_5k',
  'gauge_7k',
  'gauge_9k',
  'gauge_24k',
  'ln',
  'cn',
  'hcn',
] as const satisfies readonly CourseConstraint[];

const CONNECTIONS = [
  'fade',
  'fade-fit',
  'cut',
  'cut-fit',
  'blank1',
  'blank2',
] as const satisfies readonly NonstopConnection[];

const text = (max: number) => v.pipe(v.string(), v.trim(), v.maxLength(max));
const hex = (length: number) => v.pipe(v.string(), v.toLowerCase(), v.regex(new RegExp(`^[0-9a-f]{${length}}$`)));
const rate = v.pipe(v.number(), v.minValue(0), v.maxValue(100));

const stageSchema = v.pipe(
  v.strictObject({
    md5: v.optional(hex(32)),
    sha256: v.optional(hex(64)),
    title: v.optional(text(200)),
    artist: v.optional(text(200)),
  }),
  v.check((stage) => stage.md5 !== undefined || stage.sha256 !== undefined, 'A stage needs an md5 or a sha256.'),
);

/** A Course draft as authors edit it: no chart fingerprints yet, those are found when it is published. */
export const courseDraftSchema = v.strictObject({
  name: v.pipe(text(200), v.minLength(1)),
  kind: v.picklist(COURSE_KINDS),
  visibility: v.picklist(COURSE_VISIBILITIES),
  stages: v.pipe(v.array(stageSchema), v.maxLength(MAX_COURSE_STAGES)),
  constraints: v.pipe(v.array(v.picklist(CONSTRAINTS)), v.maxLength(CONSTRAINTS.length)),
  trophies: v.pipe(
    v.array(v.strictObject({ name: v.pipe(text(100), v.minLength(1)), missRate: rate, scoreRate: rate })),
    v.maxLength(MAX_COURSE_TROPHIES),
  ),
  keyMode: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(48))),
  /** A NONSTOP course's connection after each stage but the last; a seam left out is `fade`. */
  connections: v.optional(v.pipe(v.array(v.picklist(CONNECTIONS)), v.maxLength(MAX_COURSE_STAGES - 1))),
});

export type CourseDraftDefinition = v.InferOutput<typeof courseDraftSchema>;
export type CourseDraftStage = CourseDraftDefinition['stages'][number];

/** A stage as published: the chart fingerprint the Registry or the Scoreboard knows its chart by. */
export interface PublishedCourseStage extends CourseDraftStage {
  chartFingerprint: string;
}

/** What a revision keeps: the draft as it was published, with every stage's chart fingerprint. */
export interface PublishedCourseDefinition extends Omit<CourseDraftDefinition, 'stages' | 'visibility'> {
  stages: PublishedCourseStage[];
}

/** A new Course's draft: the given kind and name, no stages, and the constraints a dan certification starts with. */
export function emptyCourseDraft(
  kind: CourseKindName,
  name: string,
  visibility: CourseDraftDefinition['visibility'],
): CourseDraftDefinition {
  return {
    name,
    kind,
    visibility,
    stages: [],
    constraints: kind === 'grade' ? ['grade', 'gauge_lr2'] : [],
    trophies: [],
  };
}

const GRADE_CONSTRAINTS: readonly CourseConstraint[] = ['grade', 'grade_mirror', 'grade_random'];

/**
 * Constraints that agree with the kind, as the edit form saves them: a course other than a dan certification drops
 * its lane options, and a dan certification without one takes `grade`. The kind is the form's own choice; the lane
 * options only follow it, so switching a dan certification to EXPERT does not leave a constraint that blocks publishing.
 */
export function constraintsForKind(kind: CourseKindName, constraints: readonly CourseConstraint[]): CourseConstraint[] {
  if (kind !== 'grade') return constraints.filter((constraint) => !GRADE_CONSTRAINTS.includes(constraint));
  if (isClassCourseConstraints(constraints)) return [...constraints];
  return ['grade', ...constraints];
}

/**
 * The draft as it is kept: constraints normalised as beatoraja keeps them (one per group, first wins), and
 * connections only for a NONSTOP course, at most one per seam.
 */
export function normalizeCourseDraft(draft: CourseDraftDefinition): CourseDraftDefinition {
  const { connections, ...rest } = draft;
  const normalized: CourseDraftDefinition = { ...rest, constraints: normalizeCourseConstraints(draft.constraints) };
  if (draft.kind === 'nonstop' && connections !== undefined) {
    normalized.connections = connections.slice(0, Math.max(0, draft.stages.length - 1));
  }
  return normalized;
}

/**
 * The course fingerprints of a published definition (`bmcourse0:…`), as the Scoreboard keys its rankings. A NONSTOP
 * course is stitched by the player's placement option, so it has one per placement; `intended` is the Course's own.
 */
export function courseFingerprints(definition: PublishedCourseDefinition): {
  intended: string;
  lr2?: string;
} {
  const of = (placement: 'intended' | 'lr2') =>
    computeCourseFingerprint({
      kind: definition.kind,
      constraints: definition.constraints,
      stageChartFingerprints: definition.stages.map((stage) => stage.chartFingerprint),
      ...(definition.kind === 'nonstop' ? { nonstop: { connections: definition.connections ?? [], placement } } : {}),
    });
  return definition.kind === 'nonstop' ? { intended: of('intended'), lr2: of('lr2') } : { intended: of('intended') };
}

/** The published definition as Be-Music Play's course model, for the exports. */
export function toCourseDefinition(definition: PublishedCourseDefinition): CourseDefinition {
  const course: CourseDefinition = {
    name: definition.name,
    kind: definition.kind,
    stages: definition.stages.map((stage) => ({
      ...(stage.md5 === undefined ? {} : { md5: stage.md5 }),
      ...(stage.sha256 === undefined ? {} : { sha256: stage.sha256 }),
      ...(stage.title === undefined ? {} : { title: stage.title }),
      ...(stage.artist === undefined ? {} : { artist: stage.artist }),
    })),
    constraints: [...definition.constraints],
    trophies: definition.trophies.map((trophy) => ({ ...trophy })),
    release: true,
    source: { format: 'beatoraja-json' },
  };
  if (definition.keyMode !== undefined) course.keyMode = definition.keyMode;
  if (definition.kind === 'nonstop') course.connections = [...(definition.connections ?? [])];
  return course;
}

/** The formats a Course is exported as (section 7). */
export const COURSE_EXPORT_FORMATS = ['lr2crs', 'beatoraja'] as const;
export type CourseExportFormat = (typeof COURSE_EXPORT_FORMATS)[number];

export class CourseExportError extends Error {}

/**
 * A Course written as an LR2 `.lr2crs` or a beatoraja `course/*.json` file. LR2 names a stage by MD5 only, and
 * beatoraja has no NONSTOP course: a Course a format cannot hold throws {@link CourseExportError}.
 */
export function exportCourse(
  definition: PublishedCourseDefinition,
  format: CourseExportFormat,
): { body: string; contentType: string; extension: string } {
  const course = toCourseDefinition(definition);
  if (format === 'lr2crs') {
    if (course.stages.some((stage) => stage.md5 === undefined)) {
      throw new CourseExportError('LR2 needs the MD5 of every stage.');
    }
    return {
      body: serializeLR2CourseFile([course]),
      contentType: 'application/xml; charset=utf-8',
      extension: 'lr2crs',
    };
  }
  if (course.kind === 'nonstop') throw new CourseExportError('beatoraja has no NONSTOP course.');
  return {
    body: serializeBeatorajaCourseFile([course]),
    contentType: 'application/json; charset=utf-8',
    extension: 'json',
  };
}

/**
 * A difficulty table header's `course` entry for the Course, in the `charts` form `parseTableHeaderCourses` and
 * beatoraja read (each stage's hashes, title and artist), with `md5` beside it for tools that read only that. A table
 * header has no NONSTOP course.
 */
export function tableHeaderCourse(definition: PublishedCourseDefinition): Record<string, unknown> | undefined {
  if (definition.kind === 'nonstop') return undefined;
  return {
    name: definition.name,
    charts: definition.stages.map((stage) => ({
      ...(stage.md5 === undefined ? {} : { md5: stage.md5 }),
      ...(stage.sha256 === undefined ? {} : { sha256: stage.sha256 }),
      ...(stage.title === undefined ? {} : { title: stage.title }),
      ...(stage.artist === undefined ? {} : { artist: stage.artist }),
    })),
    md5: definition.stages.map((stage) => stage.md5 ?? ''),
    constraint: [...definition.constraints],
    trophy: definition.trophies.map((trophy) => ({
      name: trophy.name,
      missrate: trophy.missRate,
      scorerate: trophy.scoreRate,
    })),
  };
}

/**
 * Why a draft cannot be published as it is, so every format reads it back as the same course: it has stages, its
 * kind agrees with its constraints (beatoraja and difficulty tables tell a dan certification by a lane-option
 * constraint), and its trophies are ones beatoraja keeps (a positive miss rate, a score rate below 100).
 */
export function courseIssues(draft: CourseDraftDefinition): string[] {
  const issues: string[] = [];
  if (draft.stages.length === 0) issues.push('Add at least one stage.');
  const classCourse = isClassCourseConstraints(draft.constraints);
  if (draft.kind === 'grade' && !classCourse) {
    issues.push('A dan certification needs a grade constraint (grade, grade_mirror or grade_random).');
  }
  if (draft.kind !== 'grade' && classCourse) issues.push('Only a dan certification takes a grade constraint.');
  for (const trophy of draft.trophies) {
    if (!(trophy.missRate > 0 && trophy.scoreRate < 100)) {
      issues.push(`The trophy "${trophy.name}" needs a miss rate above 0 and a score rate below 100.`);
    }
  }
  return issues;
}

/** The normalised text a Course is searched by: its slug and name. */
export const courseSearchText = (slug: string, name: string) => `${slug} ${name}`.normalize('NFKC').toLowerCase();
