import type { Hono } from 'hono';
import * as v from 'valibot';
import { currentActor, requireAccount, type AppEnv } from '../context.ts';
import {
  courseCreateSchema,
  courseDraftPatchSchema,
  createCourse,
  loadCourse,
  loadCourseDraft,
  loadPublishedCourse,
  publishCourse,
  searchCourses,
  updateCourseDraft,
  yankCourse,
  changeCourseVisibility,
} from '../courses/courses.ts';
import { formFiles, identifyChartFiles } from '../charts/identify.ts';
import { COURSE_EXPORT_FORMATS, CourseExportError, exportCourse } from '../courses/definition.ts';
import { draftETag, requireIfMatch } from '../drafts/drafts.ts';
import { readJSONBody } from '../http/body.ts';
import { visibilitySchema } from '../http/visibility.ts';
import { COURSE_VISIBILITIES } from '../db/schema.ts';
import { runIdempotent } from '../http/idempotency.ts';
import { Problem } from '../http/problem.ts';
import { parseSearchQuery } from '../publishers/publishers.ts';
import { privateJSON, uuidParam } from './v0.ts';

const COURSE_FINGERPRINT = /^bmcourse0:[0-9a-f]{64}$/;

/** Courses and dan certifications (docs/registry-spec.md sections 3.7 and 7). */
export function mountCourseRoutes(v0: Hono<AppEnv>): void {
  v0.get('/courses', async (c) => {
    const fingerprint = c.req.query('fingerprint');
    if (fingerprint !== undefined && !COURSE_FINGERPRINT.test(fingerprint)) {
      throw new Problem(400, 'invalid-request', 'fingerprint must be a course fingerprint (bmcourse0:…).');
    }
    c.header('cache-control', 'public, max-age=60');
    c.header('access-control-allow-origin', '*');
    return c.json(
      await searchCourses(c, {
        ...parseSearchQuery(c.req.query()),
        ...(fingerprint === undefined ? {} : { fingerprint }),
      }),
    );
  });

  // Chart files the Registry does not host, identified for Course stages and table entries (section 3.7).
  v0.post('/chart-identities', async (c) => {
    const actor = await requireAccount(c);
    const form = await c.req.formData().catch(() => {
      throw new Problem(415, 'unsupported-media-type', 'Send the chart files as multipart/form-data.');
    });
    return c.json({ identities: await identifyChartFiles(c, actor, formFiles(form)) });
  });

  v0.post('/courses', async (c) => {
    const actor = await requireAccount(c);
    const input = await readJSONBody(c.req.raw, courseCreateSchema);
    return runIdempotent(c, actor, 'course.create', input, async () => ({
      status: 201,
      body: await createCourse(c, actor, input),
    }));
  });

  v0.get('/courses/:id', async (c) => {
    // A draft is shown to its editors, so the answer depends on who asks. Another origin reads it without credentials
    // (Be-Music Play's add link), so it sees only what anyone may.
    c.header('access-control-allow-origin', '*');
    return privateJSON(c, await loadCourse(c, await currentActor(c), uuidParam(c, 'id')));
  });

  v0.get('/courses/:id/draft', async (c) => {
    const draft = await loadCourseDraft(c, await requireAccount(c), uuidParam(c, 'id'));
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.patch('/courses/:id/draft', async (c) => {
    const actor = await requireAccount(c);
    const generation = requireIfMatch(c.req.header('if-match'));
    const patch = await readJSONBody(c.req.raw, courseDraftPatchSchema);
    const draft = await updateCourseDraft(c, actor, uuidParam(c, 'id'), generation, patch);
    c.header('etag', draftETag(draft.generation));
    return privateJSON(c, draft);
  });

  v0.post('/courses/:id/publish', async (c) => {
    const actor = await requireAccount(c);
    const courseId = uuidParam(c, 'id');
    const generation = requireIfMatch(c.req.header('if-match'));
    return runIdempotent(c, actor, 'course.publish', { courseId, generation }, async () => ({
      status: 201,
      body: await publishCourse(c, actor, courseId, generation),
    }));
  });

  v0.put('/courses/:id/visibility', async (c) => {
    const actor = await requireAccount(c);
    const { visibility } = await readJSONBody(c.req.raw, visibilitySchema(COURSE_VISIBILITIES));
    return privateJSON(c, await changeCourseVisibility(c, actor, uuidParam(c, 'id'), visibility));
  });

  v0.post('/courses/:id/yank', async (c) => {
    return privateJSON(c, await yankCourse(c, await requireAccount(c), uuidParam(c, 'id')));
  });

  v0.get('/courses/:id/export', async (c) => {
    const format = v.safeParse(v.picklist(COURSE_EXPORT_FORMATS), c.req.query('format'));
    if (!format.success) throw new Problem(400, 'invalid-request', 'format must be lr2crs or beatoraja.');
    const { course, revision } = await loadPublishedCourse(c, uuidParam(c, 'id'));
    let file;
    try {
      file = exportCourse(revision.definition, format.output);
    } catch (error) {
      if (error instanceof CourseExportError) throw new Problem(409, 'invalid-state', error.message);
      throw error;
    }
    return c.body(file.body, 200, {
      'content-type': file.contentType,
      'content-disposition': `attachment; filename="${course.slug}.${file.extension}"`,
      'cache-control': 'public, max-age=60',
      'access-control-allow-origin': '*',
    });
  });
}
