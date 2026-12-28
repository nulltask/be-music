import { parseTableHeaderCourses, resolveTableHeaderURL } from '@be-music/player-engine/course';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = bindings.env;
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
let keys = 0;
const key = () => `table-${(keys += 1)}`;

async function publishedRelease(as: string, chart: string, visibility = 'public') {
  const draft = await steps.readyDraft(as, {
    rights: WEB_ONLY,
    config: { track: { title: `Song ${keys}`, artist: as } },
    files: { 'song/a.bms': chart, 'song/kick.wav': 'RIFF' },
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  const release = await json(response);
  const chartRow = (await env.DB.prepare(
    `select cr.md5, cr.sha256 from chart_revisions cr join release_charts rc on rc.chart_revision_id = cr.id
     where rc.release_id = ?`,
  )
    .bind(release.id)
    .first<{ md5: string; sha256: string }>())!;
  const track = (await env.DB.prepare(
    'select d.track_id from releases r join distributions d on d.id = r.distribution_id where r.id = ?',
  )
    .bind(release.id)
    .first<{ track_id: string }>())!;
  return { id: release.id as string, ...chartRow, trackId: track.track_id };
}

async function draftOf(as: string, id: string) {
  return json(await registry.request(`/v0/tables/${id}/draft`, { as }));
}

async function edit(as: string, id: string, patch: object) {
  const draft = await draftOf(as, id);
  return registry.request(`/v0/tables/${id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': `"${draft.generation}"` },
    json: patch,
  });
}

async function publish(as: string, id: string) {
  const draft = await draftOf(as, id);
  return registry.request(`/v0/tables/${id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
}

/** A published dan certification over `md5`, by `as`. */
async function publishedCourse(as: string, slug: string, md5: string, kind = 'grade') {
  const created = await json(
    await registry.request('/v0/courses', {
      method: 'POST',
      as,
      key: key(),
      json: { ownerPublisherId: await registry.artistOf(as), slug, name: `${slug} name`, kind },
    }),
  );
  let draft = await json(await registry.request(`/v0/courses/${created.id}/draft`, { as }));
  await registry.request(`/v0/courses/${created.id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': `"${draft.generation}"` },
    json: { stages: [{ md5, title: 'Stage' }], ...(kind === 'grade' ? {} : { constraints: [] }) },
  });
  draft = await json(await registry.request(`/v0/courses/${created.id}/draft`, { as }));
  const published = await registry.request(`/v0/courses/${created.id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
  if (published.status !== 201) throw new Error(`course: ${published.status} ${await published.text()}`);
  return created.id as string;
}

describe('Difficulty tables', () => {
  test('publish a table and serve it in the table format, leaving out Releases taken down', async () => {
    const as = 'table-author';
    const listed = await publishedRelease(as, TEST_CHART);
    const later = await publishedRelease(as, `${TEST_CHART}\n#00211:01`);
    const unlisted = await publishedRelease(as, `${TEST_CHART}\n#00311:01`, 'unlisted');
    const courseId = await publishedCourse(as, 'table-dan', listed.md5);
    const nonstopId = await publishedCourse(as, 'table-nonstop', listed.md5, 'nonstop');

    const created = await registry.request('/v0/tables', {
      method: 'POST',
      as,
      key: key(),
      json: { ownerPublisherId: await registry.artistOf(as), slug: 'insane', name: 'Insane', symbol: '★' },
    });
    expect(created.status).toBe(201);
    const table = await json(created);
    expect(table).toMatchObject({ state: 'draft', tableURL: null });
    expect((await registry.request('/tables/insane/header.json')).status).toBe(404);

    const external = { md5: 'e'.repeat(32), level: '2', title: 'Elsewhere', url: 'https://example.com/song' };
    expect((await edit(as, table.id, { entries: [{ ...external, url: 'http://example.com/' }] })).status).toBe(422);
    const notListed = await edit(as, table.id, {
      entries: [{ md5: unlisted.md5, level: '1', releaseId: unlisted.id }],
    });
    expect(notListed.status).toBe(409);
    expect(await json(notListed)).toMatchObject({ code: 'entry-not-allowed' });
    expect((await edit(as, table.id, { courseIds: [nonstopId] })).status).toBe(409);

    const saved = await edit(as, table.id, {
      levelOrder: ['2', '1'],
      courseIds: [courseId],
      entries: [
        { md5: listed.md5, level: '1', title: 'Listed', releaseId: listed.id },
        { md5: later.md5, level: '1', releaseId: later.id },
        external,
      ],
    });
    expect(saved.status).toBe(200);
    const draft = await json(saved);
    // A Release's chart gets its hashes and its chart fingerprint; its Track page waits for publishing.
    expect(draft.entries[0]).toMatchObject({
      sha256: listed.sha256,
      chartFingerprint: expect.stringMatching(/^bmfp0:/),
    });
    expect(draft.entries[0]).not.toHaveProperty('url');

    const published = await publish(as, table.id);
    expect(published.status).toBe(201);
    expect(await json(published)).toMatchObject({
      state: 'published',
      tableURL: 'http://localhost/tables/insane/',
      currentRevision: { revision: 1, entries: 3 },
    });

    expect((await registry.request('/tables/insane/')).status).toBe(404);
    const withPages = createTestRegistry({ ...env, SHOW_COURSES_AND_TABLES: 'true' });
    expect((await withPages.request('/tables/insane')).headers.get('location')).toBe('/tables/insane/');
    const page = await withPages.request('/tables/insane/');
    expect(page.headers.get('access-control-allow-origin')).toBe('*');
    const html = await page.text();
    expect(resolveTableHeaderURL('http://localhost/tables/insane/', html)).toBe(
      'http://localhost/tables/insane/header.json',
    );
    expect(html).toContain('Elsewhere');

    const header = await json(await registry.request('/tables/insane/header.json'));
    expect(header).toMatchObject({ name: 'Insane', symbol: '★', data_url: 'data.json', level_order: ['2', '1'] });
    expect(parseTableHeaderCourses(header)).toMatchObject([[{ name: 'table-dan name', kind: 'grade' }]]);
    let data = (await (await registry.request('/tables/insane/data.json')).json()) as Record<string, unknown>[];
    expect(data.map((entry) => entry.md5)).toEqual([listed.md5, later.md5, external.md5]);
    expect(data[0]).not.toHaveProperty('releaseId');
    expect(data[0]).toMatchObject({ sha256: listed.sha256, url: `http://localhost/tracks/${listed.trackId}` });
    expect(data[2]).toEqual(external);

    // A Release taken down leaves the table at once, and the next revision.
    expect(
      (await registry.request(`/v0/releases/${later.id}/yank`, { method: 'POST', as, json: { reason: 'test' } }))
        .status,
    ).toBe(200);
    data = (await (await registry.request('/tables/insane/data.json')).json()) as Record<string, unknown>[];
    expect(data.map((entry) => entry.md5)).toEqual([listed.md5, external.md5]);
    const refused = await publish(as, table.id);
    expect(refused.status).toBe(409);

    await edit(as, table.id, { entries: [external] });
    expect((await publish(as, table.id)).status).toBe(201);
    const revisions = await json(await registry.request(`/v0/tables/${table.id}/revisions`));
    expect(revisions.items.map((item: any) => [item.revision, item.entries])).toEqual([
      [2, 1],
      [1, 3],
    ]);
    const first = (await (await registry.request(`/v0/tables/${table.id}/revisions/1/data.json`)).json()) as unknown[];
    expect(first).toHaveLength(2);
    expect((await json(await registry.request('/v0/tables?q=insane'))).items.map((item: any) => item.id)).toEqual([
      table.id,
    ]);

    // Made private, its URL stops answering until it is made public again.
    const visibility = (value: string) =>
      registry.request(`/v0/tables/${table.id}/visibility`, { method: 'PUT', as, json: { visibility: value } });
    expect(await json(await visibility('private'))).toMatchObject({ visibility: 'private', tableURL: null });
    expect((await registry.request('/tables/insane/data.json')).status).toBe(404);
    expect((await registry.request(`/v0/tables/${table.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/tables/${table.id}`, { as })).status).toBe(200);
    expect((await json(await registry.request('/v0/tables?q=insane'))).items).toEqual([]);
    await visibility('public');
    expect((await registry.request('/tables/insane/data.json')).status).toBe(200);

    expect((await registry.request(`/v0/tables/${table.id}/yank`, { method: 'POST', as })).status).toBe(200);
    expect((await registry.request('/tables/insane/data.json')).status).toBe(404);
  });
});
