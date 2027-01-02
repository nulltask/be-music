import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  env.SHOW_COURSES_AND_TABLES = 'true';
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const post = (path: string, as: string, fields: Record<string, string> | URLSearchParams) =>
  registry.request(path, {
    method: 'POST',
    as,
    body: fields instanceof URLSearchParams ? fields : new URLSearchParams(fields),
    redirect: 'manual',
  });

const generationOn = (page: string) => /name="generation" value="(\d+)"/.exec(page)![1]!;

describe('Course pages', () => {
  test('create, fill, publish and show a Course, with what kept it a draft', async () => {
    const draft = await steps.readyDraft('course-page', { rights: WEB_ONLY, config: { track: { title: 'P' } } });
    const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as: 'course-page',
      key: 'course-page-publish',
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'public' },
    });
    expect(published.status).toBe(201);
    const { md5 } = (await env.DB.prepare('select md5 from chart_revisions limit 1').first<{ md5: string }>())!;

    const created = await post('/courses', 'course-page', {
      ownerPublisherId: draft.publisherId,
      slug: 'page-dan',
      name: 'Page Dan',
      kind: 'grade',
    });
    expect(created.status).toBe(303);
    const edit = created.headers.get('location')!;
    const id = /\/courses\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    expect(await (await registry.request('/studio/courses', { as: 'course-page' })).text()).toContain(
      `href="/courses/${id}/edit"`,
    );
    // The public list holds neither the author's draft Course nor the form that makes one.
    const publicList = await (await registry.request('/courses', { as: 'course-page' })).text();
    expect(publicList).not.toContain(`/courses/${id}/edit`);
    expect(publicList).not.toContain('method="post" action="/courses"');

    let page = await (await registry.request(edit, { as: 'course-page' })).text();
    // A difficulty table names a course by its ID, so the page shows it.
    expect(page).toContain(`<code data-course-id>${id}</code>`);
    const form = new URLSearchParams({
      generation: generationOn(page),
      name: 'Page Dan',
      kind: 'grade',
      visibility: 'public',
      stages: `${md5} Song\n${'f'.repeat(32)} Elsewhere`,
      trophies: 'Gold 5 80',
    });
    form.append('constraints', 'grade');
    form.append('constraints', 'gauge_lr2');
    expect((await post(`/courses/${id}/draft`, 'course-page', form)).headers.get('location')).toBe(
      `/courses/${id}/edit?notice=saved`,
    );

    page = await (await registry.request(edit, { as: 'course-page' })).text();
    expect(page).toContain(`${md5} Song`);
    const refused = await post(`/courses/${id}/publish`, 'course-page', { generation: generationOn(page) });
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain('Stage 2');

    form.set('generation', generationOn(page));
    form.set('stages', `${md5} Song`);
    await post(`/courses/${id}/draft`, 'course-page', form);
    page = await (await registry.request(edit, { as: 'course-page' })).text();
    const done = await post(`/courses/${id}/publish`, 'course-page', { generation: generationOn(page) });
    expect(done.headers.get('location')).toBe(`/courses/${id}/edit?notice=saved`);

    expect(await (await registry.request('/users/course-page')).text()).toContain('href="/courses/page-dan"');
    // Its edit page changes its visibility at once, to private and back.
    expect(await (await registry.request(`/courses/${id}/edit`, { as: 'course-page' })).text()).toContain(
      `action="/courses/${id}/visibility"`,
    );
    expect((await post(`/courses/${id}/visibility`, 'course-page', { visibility: 'private' })).status).toBe(303);
    expect((await registry.request('/courses/page-dan')).status).toBe(404);
    expect((await post(`/courses/${id}/visibility`, 'course-page', { visibility: 'public' })).status).toBe(303);
    const table = await post('/tables', 'course-page', {
      ownerPublisherId: draft.publisherId,
      slug: 'dan-table',
      name: 'Dan table',
      symbol: '★',
    });
    const search = table.headers.get('location')!.replace('/edit', '/course-suggestions?q=Page');
    expect(await (await registry.request(search, { as: 'course-page' })).json()).toMatchObject({ items: [{ id }] });
    const publicPage = await (await registry.request('/courses/page-dan')).text();
    expect(publicPage).not.toContain('noindex');
    expect(publicPage).toMatch(/og:url" content="[^"]+\/courses\/page-dan"/);
    expect(publicPage).toContain('Page Dan');
    expect(publicPage).toContain('bmcourse0:');
    expect(publicPage).toContain(`/v0/courses/${id}/export?format=lr2crs`);
    expect(publicPage).toContain(`<code data-course-id>${id}</code>`);
    expect(publicPage).toMatch(new RegExp(`/library/add\\?type=course&amp;id=${id}"[^>]*>[\\s\\S]*?Add the course`));
    expect(publicPage).toMatch(new RegExp(`href="https://play[^"]*\\?course=${id}"\\s+data-play`));
    // The Course list offers its exports in a Download menu, then the buttons that add and play it.
    const courseList = await (await registry.request('/courses?q=page%20dan')).text();
    const menu = courseList.indexOf(`popovertarget="download-course-${id}"`);
    expect(menu).toBeGreaterThan(-1);
    expect(courseList).toMatch(
      new RegExp(`href="/v0/courses/${id}/export\\?format=lr2crs"\\s+download\\s*>Lunatic Rave 2 \\(LR2\\)<`),
    );
    expect(courseList).toContain(`href="/v0/courses/${id}/export?format=beatoraja"`);
    const add = courseList.indexOf(`/library/add?type=course&amp;id=${id}`);
    expect(add).toBeGreaterThan(menu);
    expect(courseList.indexOf(`?course=${id}"`)).toBeGreaterThan(add);
    // A stage the Registry hosts links to its track and can be tried; one it does not host is only named.
    expect(publicPage).toMatch(
      /data-row-link\s+href="\/tracks\/[0-9a-f-]+"\s*>(?:(?!<\/a>)[\s\S])*?data-entity="track"(?:(?!<\/a>)[\s\S])*?Song/,
    );
    expect(publicPage.match(/data-try/g)).toHaveLength(1);
    expect(publicPage).toMatch(/href="\/artists\/[^"]+"\s*><span[^>]*data-entity="artist"/);
    // Its link preview has a picture of its own, which says its name and how much is in it.
    expect(publicPage).toMatch(new RegExp(`og:image" content="http://localhost/cards/courses/${id}\\?`));
    expect((await registry.request(`/cards/courses/${id}?lang=en`)).status).toBe(200);
    const { card } = registry.state.cards.at(-1)!;
    expect(card).toMatchObject({
      title: 'Page Dan',
      facts: expect.arrayContaining([expect.objectContaining({ value: '1' })]),
    });
    // The Course's ID leads to the same page.
    const byId = await registry.request(`/courses/${id}`, { redirect: 'manual' });
    expect([byId.status, byId.headers.get('location')]).toEqual([302, '/courses/page-dan']);

    // Anyone finds the published Course in the list; only its author sees the link that edits it.
    const listed = await (await registry.request('/courses?q=page')).text();
    expect(listed).toContain('href="/courses/page-dan"');
    expect(listed).not.toContain(`href="/courses/${id}/edit"`);
    expect(await (await registry.request('/courses?q=nothing-like-it')).text()).not.toContain('page-dan');
  });

  test('refuse an edit form opened before the visibility changed, which would change it back', async () => {
    const as = 'course-stale';
    const created = await post('/courses', as, {
      ownerPublisherId: await registry.artistOf(as),
      name: 'Stale Course',
      kind: 'grade',
    });
    const edit = created.headers.get('location')!;
    const id = /\/courses\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    const form = {
      generation: generationOn(await (await registry.request(edit, { as })).text()),
      name: 'Stale Course, renamed',
      kind: 'grade',
      visibility: 'public',
      stages: '',
    };
    expect((await post(`/courses/${id}/visibility`, as, { visibility: 'private' })).status).toBe(303);
    expect((await post(`/courses/${id}/draft`, as, form)).headers.get('location')).toBe(`${edit}?notice=stale`);
    const draft = await env.DB.prepare(
      `select json_extract(definition_json, '$.visibility') as visibility from course_drafts where course_id = ?`,
    )
      .bind(id)
      .first();
    expect(draft).toEqual({ visibility: 'private' });
  });

  test('saving another kind drops the lane options a dan certification started with', async () => {
    const draft = await steps.readyDraft('course-kind', { rights: WEB_ONLY, config: { track: { title: 'K' } } });
    const created = await post('/courses', 'course-kind', {
      ownerPublisherId: draft.publisherId,
      slug: 'kind-switch',
      name: 'Kind Switch',
      kind: 'grade',
    });
    const edit = created.headers.get('location')!;
    const id = /\/courses\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    const constraintsOf = async () =>
      (
        (await (await registry.request(`/v0/courses/${id}/draft`, { as: 'course-kind' })).json()) as {
          definition: { constraints: string[] };
        }
      ).definition.constraints;
    expect(await constraintsOf()).toEqual(['grade', 'gauge_lr2']);

    const page = await (await registry.request(edit, { as: 'course-kind' })).text();
    const form = new URLSearchParams({
      generation: generationOn(page),
      name: 'Kind Switch',
      kind: 'expert',
      visibility: 'public',
      stages: '',
      trophies: '',
    });
    form.append('constraints', 'grade');
    form.append('constraints', 'gauge_lr2');
    await post(`/courses/${id}/draft`, 'course-kind', form);
    expect(await constraintsOf()).toEqual(['gauge_lr2']);

    form.set('generation', String(Number(form.get('generation')) + 1));
    form.set('kind', 'grade');
    form.delete('constraints');
    await post(`/courses/${id}/draft`, 'course-kind', form);
    expect(await constraintsOf()).toEqual(['grade']);
  });

  test('add stages from chart files the Registry does not host', async () => {
    const ownerPublisherId = await registry.artistOf('course-files-page');
    const created = await post('/courses', 'course-files-page', {
      ownerPublisherId,
      slug: 'files-dan',
      name: 'Files Dan',
      kind: 'expert',
    });
    const edit = created.headers.get('location')!;
    const id = /\/courses\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    let page = await (await registry.request(edit, { as: 'course-files-page' })).text();
    expect(page).toContain(`action="/courses/${id}/stage-files"`);

    const form = new FormData();
    form.set('generation', generationOn(page));
    form.append('files', new File(['#TITLE Outside\n#ARTIST Bea\n#00111:01'], 'outside.bms'));
    const added = await registry.request(`/courses/${id}/stage-files`, {
      method: 'POST',
      as: 'course-files-page',
      body: form,
      redirect: 'manual',
    });
    expect(added.headers.get('location')).toBe(`/courses/${id}/edit?notice=saved`);
    page = await (await registry.request(edit, { as: 'course-files-page' })).text();
    expect(page).toMatch(/[0-9a-f]{32} [0-9a-f]{64} Outside/);

    const wrong = new FormData();
    wrong.set('generation', generationOn(page));
    wrong.append('files', new File(['RIFF'], 'kick.wav'));
    const refused = await registry.request(`/courses/${id}/stage-files`, {
      method: 'POST',
      as: 'course-files-page',
      body: wrong,
      redirect: 'manual',
    });
    expect(refused.status).toBe(422);
    expect(await refused.text()).toContain('kick.wav');
  });
});
