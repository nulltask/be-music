import { scoreboardOrigin } from '../http/scoreboard-origin.ts';
import { scoreboardChartSummaries } from '../scoreboard/lookups.ts';
import type { Hono } from 'hono';
import { COURSE_VISIBILITIES } from '../db/schema.ts';
import { currentActor, type AppContext, type AppEnv } from '../context.ts';
import {
  courseCreateSchema,
  courseDraftPatchSchema,
  createCourse,
  listMyCourses,
  loadCourse,
  loadCourseBySlug,
  loadCourseDraft,
  publishCourse,
  searchCourses,
  updateCourseDraft,
  yankCourse,
  changeCourseVisibility,
} from '../courses/courses.ts';
import { formFiles, identifyChartFiles } from '../charts/identify.ts';
import { playCourseURL } from '../browse/browse.ts';
import { listedChartLinks } from '../browse/chart-links.ts';
import { constraintsForKind } from '../courses/definition.ts';
import { parseStageLines, parseTrophyLines } from '../courses/form.ts';
import { Problem } from '../http/problem.ts';
import { courseListBody } from './browse-pages.ts';
import { courseRowItems, libraryAddURL, listState, parseList, slugParam, visitor } from './browse-routes.ts';
import { browseText } from './browse-text.ts';
import { courseCard } from './link-cards.ts';
import { previewFacts } from './link-preview.ts';
import { STUDIO_PATH } from './layout.ts';
import { courseEditBody, coursePublicBody, coursesBody, type CourseEditInput } from './course-pages.ts';
import { TAKEN_DOWN_PARAM } from './taken-down.ts';
import { courseText } from './course-text.ts';
import {
  authorOrSignIn,
  confirmTakeDown,
  visibilityOf,
  frameFor,
  generationOf,
  idParam,
  listFrame,
  page,
  publicFrame,
  parse,
  seeOther,
  text,
  UUID,
} from './page-kit.ts';

async function editPage(
  c: AppContext,
  actor: NonNullable<Awaited<ReturnType<typeof currentActor>>>,
  id: string,
  extra: Pick<CourseEditInput, 'notice' | 'issues'> = {},
  status = 200,
) {
  const [course, draft] = await Promise.all([loadCourse(c, actor, id), loadCourseDraft(c, actor, id)]);
  const frame = await frameFor(c, actor);
  return page(
    c,
    frame,
    draft.definition.name,
    courseEditBody(frame.locale, { issuer: c.env.AUTH_ISSUER, course, draft, ...extra }),
    status,
  );
}

/** The draft fields of the edit form, as the API's draft patch. */
function draftPatch(form: FormData) {
  const keyMode = text(form, 'keyMode');
  const patch = parse(courseDraftPatchSchema, {
    name: text(form, 'name') ?? '',
    kind: text(form, 'kind') ?? '',
    visibility: text(form, 'visibility') ?? '',
    stages: parseStageLines(text(form, 'stages') ?? ''),
    constraints: form.getAll('constraints').filter((value) => typeof value === 'string'),
    trophies: parseTrophyLines(text(form, 'trophies') ?? ''),
    ...(keyMode === undefined ? {} : { keyMode: Number(keyMode) }),
  });
  if (patch.kind !== undefined && patch.constraints !== undefined) {
    patch.constraints = constraintsForKind(patch.kind, patch.constraints);
  }
  return patch;
}

/** Runs a form's change and returns to the Course; one that changed meanwhile says so instead of failing. */
async function courseForm(c: AppContext, id: string, change: () => Promise<unknown>): Promise<Response> {
  try {
    await change();
  } catch (error) {
    if (error instanceof Problem && error.code === 'generation-mismatch') {
      return seeOther(c, `/courses/${id}/edit?notice=stale`);
    }
    throw error;
  }
  return seeOther(c, `/courses/${id}/edit?notice=saved`);
}

/**
 * The Course pages (docs/registry-spec.md section 3.7), on the same operations as the API: the public list, the
 * author pages with the signed-in Account's own list, and a Course's public page.
 */
export function mountCoursePages(pages: Hono<AppEnv>): void {
  pages.get('/courses', async (c) => {
    const frame = await frameFor(c, await visitor(c));
    const result = await searchCourses(c, parseList(c));
    return page(
      c,
      listFrame(c, frame, '/courses', browseText(frame.locale).coursesLead),
      courseText(frame.locale).courses,
      courseListBody(frame.locale, {
        ...listState(c, result.nextCursor),
        items: courseRowItems(c, result.items),
      }),
    );
  });

  // The author's own list, apart from the public one: what the Publisher they act as registered, and the form to add.
  pages.get(`${STUDIO_PATH}/courses`, async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    const takenDown = c.req.query(TAKEN_DOWN_PARAM) === '1';
    return page(
      c,
      frame,
      browseText(frame.locale).mine.courses,
      coursesBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        context: frame.context,
        list: await listMyCourses(c, author.actor, { publisherId: frame.context?.current.id, takenDown }),
        takenDown,
      }),
    );
  });

  pages.post('/courses', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const form = await c.req.formData();
    const input = parse(courseCreateSchema, {
      ownerPublisherId: text(form, 'ownerPublisherId') ?? '',
      slug: text(form, 'slug'),
      name: text(form, 'name') ?? '',
      kind: text(form, 'kind') ?? '',
    });
    const course = await createCourse(c, author.actor, input);
    return seeOther(c, `/courses/${course.id}/edit`);
  });

  pages.get('/courses/:id/edit', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const notice = c.req.query('notice');
    return editPage(c, author.actor, idParam(c), notice === 'saved' || notice === 'stale' ? { notice } : {});
  });

  pages.post('/courses/:id/draft', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    const patch = draftPatch(form);
    return courseForm(c, id, () => updateCourseDraft(c, author.actor, id, generationOf(form), patch));
  });

  // Stages from chart files the Registry does not host: each file is identified and becomes a stage.
  pages.post('/courses/:id/stage-files', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    try {
      const draft = await loadCourseDraft(c, author.actor, id);
      const identities = await identifyChartFiles(c, author.actor, formFiles(form));
      const stages = [
        ...draft.definition.stages,
        ...identities.map(({ md5, sha256, title, artist }) => ({
          md5,
          sha256,
          title,
          ...(artist === undefined ? {} : { artist }),
        })),
      ];
      const patch = parse(courseDraftPatchSchema, { stages });
      return await courseForm(c, id, () => updateCourseDraft(c, author.actor, id, generationOf(form), patch));
    } catch (error) {
      if (!(error instanceof Problem) || error.code !== 'invalid-body') throw error;
      const issues = error.issues?.map((issue) => issue.message) ?? [error.message];
      return editPage(c, author.actor, id, { issues }, error.status);
    }
  });

  pages.post('/courses/:id/publish', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const form = await c.req.formData();
    try {
      return await courseForm(c, id, () => publishCourse(c, author.actor, id, generationOf(form)));
    } catch (error) {
      // What kept the Course a draft, shown on its page.
      if (error instanceof Problem && (error.code === 'chart-not-found' || error.code === 'invalid-course')) {
        const issues = error.issues?.map((issue) => issue.message) ?? [error.message];
        return editPage(c, author.actor, id, { issues }, 409);
      }
      throw error;
    }
  });

  pages.post('/courses/:id/visibility', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    const visibility = visibilityOf(await c.req.formData(), COURSE_VISIBILITIES);
    return courseForm(c, id, () => changeCourseVisibility(c, author.actor, id, visibility));
  });

  pages.post('/courses/:id/take-down', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const id = idParam(c);
    confirmTakeDown(await c.req.formData());
    return courseForm(c, id, () => yankCourse(c, author.actor, id));
  });

  pages.get('/courses/:slug', async (c) => {
    const actor = await visitor(c);
    const slug = slugParam(c);
    const { course } = await loadCourseBySlug(c, actor, slug).catch(async (error: unknown) => {
      // The Course's ID leads to its page too.
      if (!UUID.test(slug)) throw error;
      return { course: await loadCourse(c, actor, slug) };
    });
    if (course.slug !== slug) return c.redirect(`/courses/${course.slug}`, 302);
    if (course.state !== 'published' || course.currentRevision === null) {
      // An editor reaches an unpublished Course's page; send them to where it can be published.
      return seeOther(c, `/courses/${course.id}/edit`);
    }
    const stages = course.currentRevision.definition.stages;
    const [frame, chartLinks, summaries] = await Promise.all([
      frameFor(c, actor),
      listedChartLinks(c, stages),
      scoreboardChartSummaries(
        c.env,
        stages.map((stage) => stage.chartFingerprint),
      ),
    ]);
    return page(
      c,
      publicFrame(c, frame, {
        path: `/courses/${course.slug}`,
        description: previewFacts([
          courseText(frame.locale).kinds[course.kind],
          browseText(frame.locale).count.stages(stages.length),
          course.owner.name,
        ]),
        listed: course.visibility === 'public',
        card: courseCard(course, stages.length)(frame.locale),
      }),
      course.name,
      coursePublicBody(frame.locale, {
        issuer: c.env.AUTH_ISSUER,
        course,
        addURL: libraryAddURL(c, 'course', course.id),
        playURL: playCourseURL(c, course.id),
        chartLinks,
        scoreboardOrigin: scoreboardOrigin(c.env, c.req.url),
        rankedCharts: new Set(summaries.keys()),
      }),
    );
  });
}
