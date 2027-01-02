import * as v from 'valibot';
import { searchTextCondition, searchTotal } from '../browse/search-text.ts';
import { auditRecord, auditStatement } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { toStatement } from '../d1.ts';
import { runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import { COURSE_KINDS, COURSE_VISIBILITIES, type CourseKindName, type CourseState } from '../db/schema.ts';
import { publisherAllows, readerSub, readsStudioOf, requirePublisher, type StudioReader } from '../drafts/access.ts';
import { notFound, Problem } from '../http/problem.ts';
import { searchableSlug, teamSlugSchema } from '../publishers/teams.ts';
import { DEFAULT_PAGE_SIZE, isUniqueViolation, type SearchQuery } from '../publishers/publishers.ts';
import {
  courseDraftSchema,
  courseFingerprints,
  courseIssues,
  courseSearchText,
  emptyCourseDraft,
  normalizeCourseDraft,
  type CourseDraftDefinition,
  type PublishedCourseDefinition,
  type PublishedCourseStage,
} from './definition.ts';
import { resolveStageFingerprints } from './resolve.ts';

export const courseCreateSchema = v.strictObject({
  ownerPublisherId: v.pipe(v.string(), v.uuid()),
  /** Optional: the new Course's ID stands in for it. */
  slug: v.optional(teamSlugSchema),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
  kind: v.picklist(COURSE_KINDS),
  visibility: v.optional(v.picklist(COURSE_VISIBILITIES)),
});

type CourseRow = Row<
  'courses',
  | 'id'
  | 'owner_publisher_id'
  | 'slug'
  | 'name'
  | 'kind'
  | 'visibility'
  | 'state'
  | 'current_revision_id'
  | 'next_revision'
  | 'created_at'
  | 'updated_at'
> & {
  owner_kind: Cell<'publishers', 'kind'>;
  owner_slug: Cell<'publishers', 'slug'>;
  owner_name: Cell<'publishers', 'display_name'>;
  owner_status: Cell<'publishers', 'status'>;
  revision: Cell<'course_revisions', 'revision'> | null;
  course_fingerprint: Cell<'course_revisions', 'course_fingerprint'> | null;
  definition_json: Cell<'course_revisions', 'definition_json'> | null;
  published_at: Cell<'course_revisions', 'published_at'> | null;
};

export interface CourseRevisionView {
  id: string;
  revision: number;
  courseFingerprint: string;
  /** A NONSTOP course's fingerprint under the player's LR2 placement; the Course's own is `courseFingerprint`. */
  lr2CourseFingerprint?: string;
  definition: PublishedCourseDefinition;
  publishedAt: string;
}

export interface CourseView {
  id: string;
  slug: string;
  name: string;
  kind: CourseKindName;
  visibility: CourseDraftDefinition['visibility'];
  state: CourseState;
  owner: { id: string; kind: 'artist' | 'team'; slug: string; name: string };
  currentRevision: CourseRevisionView | null;
  createdAt: string;
  updatedAt: string;
}

const COURSE_SELECT = `select c.*, p.kind as owner_kind, p.slug as owner_slug, p.display_name as owner_name,
    p.status as owner_status, r.revision, r.course_fingerprint, r.definition_json, r.published_at
  from courses c join publishers p on p.id = c.owner_publisher_id
    left join course_revisions r on r.id = c.current_revision_id`;

async function loadCourseRow(c: AppContext, courseId: string): Promise<CourseRow | undefined> {
  return (await c.env.DB.prepare(`${COURSE_SELECT} where c.id = ?`).bind(courseId).first<CourseRow>()) ?? undefined;
}

/** Whether anyone may read the Course: published, by an active Publisher. */
const isPubliclyReadable = (row: CourseRow) =>
  row.state === 'published' && row.visibility !== 'private' && row.owner_status === 'active';

function courseView(row: CourseRow): CourseView {
  let currentRevision: CourseRevisionView | null = null;
  if (row.current_revision_id !== null) {
    const definition = JSON.parse(row.definition_json!) as PublishedCourseDefinition;
    const { lr2 } = courseFingerprints(definition);
    currentRevision = {
      id: row.current_revision_id,
      revision: row.revision!,
      courseFingerprint: row.course_fingerprint!,
      ...(lr2 === undefined ? {} : { lr2CourseFingerprint: lr2 }),
      definition,
      publishedAt: new Date(row.published_at!).toISOString(),
    };
  }
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    kind: row.kind,
    visibility: row.visibility,
    state: row.state,
    owner: { id: row.owner_publisher_id, kind: row.owner_kind, slug: row.owner_slug, name: row.owner_name },
    currentRevision,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/**
 * The Course, if the actor may `action` it (docs/registry-spec.md sections 3.4 and 3.7, as for Packages): every
 * member edits, owners, admins and the Artist publish and take down. 404 for a Course they cannot read, else 403.
 */
async function courseFor(c: AppContext, actor: Actor, courseId: string, action: 'author' | 'publish') {
  const row = await loadCourseRow(c, courseId);
  if (row === undefined) throw notFound('The Course');
  if ((await publisherAllows(c, actor, row.owner_publisher_id, action)) !== undefined) return row;
  if (!isPubliclyReadable(row) && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) === undefined) {
    throw notFound('The Course');
  }
  throw new Problem(403, 'forbidden', 'You cannot change this Course.');
}

/** Creates a Course with a draft of no stages; nothing is public until its first revision. */
export async function createCourse(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof courseCreateSchema>,
): Promise<CourseView> {
  const publisher = await requirePublisher(c, actor, input.ownerPublisherId, 'author');
  const id = newId(c);
  const slug = input.slug ?? id;
  const now = c.get('deps').now();
  const draft = emptyCourseDraft(input.kind, input.name, input.visibility ?? 'public');
  const DB = c.env.DB;
  try {
    await DB.batch([
      DB.prepare(
        `insert into courses (id, owner_publisher_id, slug, name, kind, visibility, state, current_revision_id,
           next_revision, search_text, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, 'draft', null, 1, ?, ?, ?)`,
      ).bind(
        id,
        publisher.id,
        slug,
        input.name,
        input.kind,
        draft.visibility,
        courseSearchText(searchableSlug(id, slug), input.name),
        now,
        now,
      ),
      DB.prepare(
        `insert into course_drafts (course_id, generation, definition_json, updated_by_account_sub, updated_at)
         values (?, 1, ?, ?, ?)`,
      ).bind(id, JSON.stringify(draft), actor.sub, now),
      toStatement(
        c,
        auditStatement(c, {
          actorSub: actor.sub,
          publisherId: publisher.id,
          action: 'course.create',
          targetId: id,
          detail: { slug, kind: input.kind },
        }),
      ),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw new Problem(409, 'slug-taken', 'Another Course already uses this slug.');
    throw error;
  }
  return courseView((await loadCourseRow(c, id))!);
}

/** A Course anyone may read, or that the actor may edit; 404 otherwise. */
export async function loadCourse(c: AppContext, actor: Actor | null, courseId: string): Promise<CourseView> {
  const row = await loadCourseRow(c, courseId);
  const visible =
    row !== undefined &&
    (isPubliclyReadable(row) ||
      (actor !== null && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) !== undefined));
  if (!visible) throw notFound('The Course');
  return courseView(row);
}

/** The latest revision of a Course anyone may read, for the exports and the public page; 404 otherwise. */
export async function loadPublishedCourse(c: AppContext, courseId: string) {
  const row = await loadCourseRow(c, courseId);
  if (row === undefined || !isPubliclyReadable(row) || row.current_revision_id === null) throw notFound('The Course');
  const view = courseView(row);
  return { course: view, revision: view.currentRevision! };
}

/**
 * A page of public, published Courses whose slug and name hold every word of `q`, newest first (IDs are UUID v7); `fingerprint` finds the Courses
 * whose latest revision has that course fingerprint, as the Scoreboard ranks them.
 */
export async function searchCourses(
  c: AppContext,
  query: SearchQuery & { fingerprint?: string; ownerPublisherId?: string },
  includeTotal = false,
) {
  const limit = query.limit ?? DEFAULT_PAGE_SIZE;
  const conditions = [`c.state = 'published'`, `c.visibility = 'public'`, `p.status = 'active'`];
  const params: string[] = [];
  const normalized = query.q === undefined ? '' : courseSearchText('', query.q).trim();
  if (normalized !== '') {
    const search = searchTextCondition('c', 'courses_search', normalized);
    conditions.push(search.sql);
    params.push(...search.params);
  }
  if (query.fingerprint !== undefined) {
    conditions.push('r.course_fingerprint = ?');
    params.push(query.fingerprint);
  }
  if (query.ownerPublisherId !== undefined) {
    conditions.push('c.owner_publisher_id = ?');
    params.push(query.ownerPublisherId);
  }
  if (query.cursor !== undefined) {
    conditions.push('c.id < ?');
    params.push(query.cursor);
  }
  const matches = `${COURSE_SELECT} where ${conditions.join(' and ')}`;
  const rows = await c.env.DB.prepare(`${matches} order by c.id desc limit ${limit + 1}`)
    .bind(...params)
    .all<CourseRow>();
  const items = rows.results.slice(0, limit);
  return {
    ...(includeTotal ? { total: await searchTotal(c.env.DB, matches, params, rows.results.length, limit) } : {}),
    items: items.map(courseView),
    nextCursor: rows.results.length > limit ? items.at(-1)!.id : null,
  };
}

export interface CourseDraftView {
  courseId: string;
  generation: number;
  definition: CourseDraftDefinition;
  updatedAt: string;
}

async function readDraft(c: AppContext, courseId: string): Promise<CourseDraftView> {
  const draft = await c.env.DB.prepare(
    'select generation, definition_json, updated_at from course_drafts where course_id = ?',
  )
    .bind(courseId)
    .first<Row<'course_drafts', 'generation' | 'definition_json' | 'updated_at'>>();
  if (draft === null) throw notFound('The Course draft');
  return {
    courseId,
    generation: draft.generation,
    definition: JSON.parse(draft.definition_json) as CourseDraftDefinition,
    updatedAt: new Date(draft.updated_at).toISOString(),
  };
}

/** The draft of a Course the actor may edit. */
export async function loadCourseDraft(c: AppContext, actor: Actor, courseId: string): Promise<CourseDraftView> {
  await courseFor(c, actor, courseId, 'author');
  return readDraft(c, courseId);
}

const draftChanged = () =>
  new Problem(409, 'generation-mismatch', 'The Course changed since you read it; read it again and retry.');

/** A draft edit: any of the definition's fields, replaced whole. */
export const courseDraftPatchSchema = v.partial(courseDraftSchema);
export type CourseDraftPatch = v.InferOutput<typeof courseDraftPatchSchema>;

/**
 * Replaces fields of a Course's draft against the generation in `If-Match`. The update applies only if the draft is
 * still at that generation, so of two edits racing only one applies.
 */
export async function updateCourseDraft(
  c: AppContext,
  actor: Actor,
  courseId: string,
  generation: number,
  patch: CourseDraftPatch,
): Promise<CourseDraftView> {
  const row = await courseFor(c, actor, courseId, 'author');
  const draft = await readDraft(c, courseId);
  if (draft.generation !== generation) throw draftChanged();
  const definition = normalizeCourseDraft({ ...draft.definition, ...patch });
  const DB = c.env.DB;
  const updated = await runChange(DB, {
    change: DB.prepare(
      `update course_drafts set generation = ?2 + 1, definition_json = ?3, updated_by_account_sub = ?4,
         updated_at = ?5 where course_id = ?1 and generation = ?2`,
    ).bind(courseId, generation, JSON.stringify(definition), actor.sub, c.get('deps').now()),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'course.draft.update',
        targetId: courseId,
        detail: { generation: generation + 1, fields: Object.keys(patch) },
      }),
    ],
  });
  if (!updated) throw draftChanged();
  return readDraft(c, courseId);
}

/**
 * Publishes the draft as the Course's next revision (section 3.7). Every stage's chart fingerprint must be found, in
 * the Registry or the Scoreboard; otherwise the Course stays a draft (409 `chart-not-found`). One D1 batch inserts
 * the revision only if the draft is still at the generation the author saw and the revision is still free.
 */
export async function publishCourse(
  c: AppContext,
  actor: Actor,
  courseId: string,
  generation: number,
): Promise<CourseView> {
  const row = await courseFor(c, actor, courseId, 'publish');
  const draft = await readDraft(c, courseId);
  if (draft.generation !== generation) throw draftChanged();
  const issues = courseIssues(draft.definition);
  if (issues.length > 0) {
    throw new Problem(
      409,
      'invalid-course',
      'The Course cannot be published as it is.',
      issues.map((message) => ({ path: 'definition', message })),
    );
  }
  const resolution = await resolveStageFingerprints(c.env, draft.definition.stages);
  if (resolution.issues.length > 0) {
    throw new Problem(
      409,
      'chart-not-found',
      'Some stages name charts the Registry does not know yet.',
      resolution.issues.map((message) => ({ path: 'definition', message })),
    );
  }
  const { visibility, ...rest } = draft.definition;
  const definition: PublishedCourseDefinition = {
    ...rest,
    stages: resolution.stages as PublishedCourseStage[],
  };
  const fingerprint = courseFingerprints(definition).intended;
  const revisionId = newId(c);
  const revision = row.next_revision;
  const now = c.get('deps').now();
  const DB = c.env.DB;
  const published = `exists (select 1 from course_revisions where id = ?1)`;
  const inserted = await runChange(DB, {
    change: DB.prepare(
      `insert into course_revisions (id, course_id, revision, course_fingerprint, definition_json,
         published_by_account_sub, published_at)
       select ?3, ?1, ?4, ?5, ?6, ?7, ?8
       where exists (select 1 from course_drafts where course_id = ?1 and generation = ?2)
         and exists (select 1 from courses where id = ?1 and next_revision = ?4)`,
    ).bind(courseId, generation, revisionId, revision, fingerprint, JSON.stringify(definition), actor.sub, now),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'course.publish',
        targetId: courseId,
        detail: { revisionId, revision, courseFingerprint: fingerprint },
      }),
    ],
    after: [
      DB.prepare(
        `update courses set state = 'published', current_revision_id = ?1, next_revision = ?3 + 1, name = ?4,
         kind = ?5, visibility = ?6, search_text = ?7, updated_at = ?8 where id = ?2 and ${published}`,
      ).bind(
        revisionId,
        courseId,
        revision,
        definition.name,
        definition.kind,
        visibility,
        courseSearchText(searchableSlug(row.id, row.slug), definition.name),
        now,
      ),
    ],
  });
  if (!inserted) throw draftChanged();
  return courseView((await loadCourseRow(c, courseId))!);
}

/** Takes a published Course down; publishing a new revision brings it back. Taking it down twice changes nothing. */
export async function yankCourse(c: AppContext, actor: Actor, courseId: string): Promise<CourseView> {
  const row = await courseFor(c, actor, courseId, 'publish');
  if (row.state !== 'published') return courseView(row);
  const DB = c.env.DB;
  await runChange(DB, {
    change: DB.prepare(
      `update courses set state = 'yanked', updated_at = ?2 where id = ?1 and state = 'published'`,
    ).bind(courseId, c.get('deps').now()),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'course.yank',
        targetId: courseId,
      }),
    ],
  });
  return courseView((await loadCourseRow(c, courseId))!);
}

/**
 * Changes who reaches a Course (section 3.3), published or not, and the visibility its next revision takes: public,
 * unlisted, or private to its owner's members. A difficulty table already published keeps the copy of the Course its
 * header holds; a table published later cannot list a private Course. Choosing the visibility it has changes nothing.
 */
export async function changeCourseVisibility(
  c: AppContext,
  actor: Actor,
  courseId: string,
  visibility: CourseDraftDefinition['visibility'],
): Promise<CourseView> {
  const row = await courseFor(c, actor, courseId, 'publish');
  if (row.visibility === visibility) return courseView(row);
  const DB = c.env.DB;
  await runChange(DB, {
    change: DB.prepare(`update courses set visibility = ?2, updated_at = ?3 where id = ?1 and visibility <> ?2`).bind(
      courseId,
      visibility,
      c.get('deps').now(),
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: row.owner_publisher_id,
        action: 'course.visibility',
        targetId: courseId,
        detail: { from: row.visibility, to: visibility },
      }),
    ],
    after: [
      // The draft's generation advances, so an edit form opened before the change cannot save its old visibility back.
      DB.prepare(
        `update course_drafts set generation = generation + 1,
         definition_json = json_set(definition_json, '$.visibility', ?2) where course_id = ?1`,
      ).bind(courseId, visibility),
    ],
  });
  return courseView((await loadCourseRow(c, courseId))!);
}

/**
 * The Courses the Account may author, newest first (the author pages). Those that were taken down are left out unless
 * `takenDown` asks for them; the answer's `takenDown` counts them either way.
 */
export async function listMyCourses(
  c: AppContext,
  reader: StudioReader,
  options: { publisherId?: string | undefined; takenDown?: boolean | undefined } = {},
): Promise<{ courses: CourseView[]; takenDown: number }> {
  const own = `p.status = 'active' and ${readsStudioOf('c.owner_publisher_id', '?1', '?2')}
    and (?2 is null or c.owner_publisher_id = ?2)`;
  const scope = [readerSub(reader), options.publisherId ?? null] as const;
  const [listed, counted] = (await c.env.DB.batch([
    c.env.DB.prepare(
      `${COURSE_SELECT} where ${own} and (c.state <> 'yanked' or ?3 = 1) order by c.created_at desc, c.id desc limit 200`,
    ).bind(...scope, options.takenDown === true ? 1 : 0),
    c.env.DB.prepare(
      `select count(*) as taken_down from courses c join publishers p on p.id = c.owner_publisher_id
       where ${own} and c.state = 'yanked'`,
    ).bind(...scope),
  ])) as [D1Result<CourseRow>, D1Result<{ taken_down: number }>];
  return { courses: listed.results.map(courseView), takenDown: counted.results[0]?.taken_down ?? 0 };
}

/** A Course by its slug, if anyone may read it or the actor may edit it; 404 otherwise. */
export async function loadCourseBySlug(c: AppContext, actor: Actor | null, slug: string) {
  const row = await c.env.DB.prepare(`${COURSE_SELECT} where c.slug = ?`).bind(slug).first<CourseRow>();
  const editable =
    row !== null && actor !== null && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) !== undefined;
  if (row === null || !(isPubliclyReadable(row) || editable)) throw notFound('The Course');
  return { course: courseView(row), editable };
}
