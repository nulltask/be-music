import { parseBeatorajaCourseFile, parseLR2CourseFile } from '@be-music/player-engine/course';
import { computeCourseFingerprint } from '@be-music/player-engine/replay';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { chartFiles, type ChartHash } from './courses/resolve.ts';
import type { Env } from './env.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';
import { md5HexOfBytes } from '@be-music/shared-utils/hash';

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
const key = () => `course-${(keys += 1)}`;

/** A Release of `as` delivering one chart of `chart`'s text, published with `visibility`; its chart's hashes. */
async function publishedChart(as: string, chart: string, visibility = 'public') {
  const draft = await steps.readyDraft(as, {
    rights: WEB_ONLY,
    config: { track: { title: `${as} ${keys}`, artist: as } },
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
  const row = await env.DB.prepare(
    `select cr.sha256, cr.md5, cr.chart_fingerprint from chart_revisions cr
       join release_charts rc on rc.chart_revision_id = cr.id where rc.release_id = ?`,
  )
    .bind(release.id)
    .first<{ sha256: string; md5: string; chart_fingerprint: string }>();
  return row!;
}

async function createCourse(as: string, slug: string, kind = 'grade') {
  const response = await registry.request('/v0/courses', {
    method: 'POST',
    as,
    key: key(),
    json: { ownerPublisherId: await registry.artistOf(as), slug, name: `${slug} name`, kind },
  });
  if (response.status !== 201) throw new Error(`create: ${response.status} ${await response.text()}`);
  return json(response);
}

async function editDraft(as: string, id: string, patch: object, client = registry) {
  const draft = await json(await client.request(`/v0/courses/${id}/draft`, { as }));
  return client.request(`/v0/courses/${id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': `"${draft.generation}"` },
    json: patch,
  });
}

async function publish(as: string, id: string, client = registry) {
  const draft = await json(await client.request(`/v0/courses/${id}/draft`, { as }));
  return client.request(`/v0/courses/${id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
}

describe('Courses', () => {
  test('publish a dan certification over Registry charts, with the Scoreboard course fingerprint and exports', async () => {
    const first = await publishedChart('course-author', TEST_CHART);
    const second = await publishedChart('course-author', `${TEST_CHART}\n#00211:01`);
    const course = await createCourse('course-author', 'dan-1');
    expect(course).toMatchObject({ kind: 'grade', state: 'draft', currentRevision: null });
    const draft = await json(await registry.request(`/v0/courses/${course.id}/draft`, { as: 'course-author' }));
    expect(draft.definition.constraints).toEqual(['grade', 'gauge_lr2']);

    // Nothing to publish yet, and nobody else sees the draft.
    expect((await publish('course-author', course.id)).status).toBe(409);
    expect((await registry.request(`/v0/courses/${course.id}`)).status).toBe(404);

    const stages = [
      { md5: first.md5, title: 'First' },
      { sha256: second.sha256, md5: second.md5, title: 'Second' },
    ];
    expect((await editDraft('course-author', course.id, { stages: [...stages, { md5: 'f'.repeat(32) }] })).status).toBe(
      200,
    );
    const unknown = await publish('course-author', course.id);
    expect(unknown.status).toBe(409);
    expect(await json(unknown)).toMatchObject({
      code: 'chart-not-found',
      issues: [{ message: expect.stringContaining('Stage 3') }],
    });

    const trophies = [{ name: 'Gold', missRate: 5, scoreRate: 80 }];
    expect((await editDraft('course-author', course.id, { stages, trophies })).status).toBe(200);
    const published = await publish('course-author', course.id);
    expect(published.status).toBe(201);
    const view = await json(published);
    const expected = computeCourseFingerprint({
      kind: 'grade',
      constraints: ['grade', 'gauge_lr2'],
      stageChartFingerprints: [first.chart_fingerprint, second.chart_fingerprint],
    });
    expect(view).toMatchObject({ state: 'published', currentRevision: { revision: 1, courseFingerprint: expected } });
    expect(view.currentRevision.definition.stages.map((stage: any) => stage.chartFingerprint)).toEqual([
      first.chart_fingerprint,
      second.chart_fingerprint,
    ]);

    const search = await json(await registry.request(`/v0/courses?fingerprint=${encodeURIComponent(expected)}`));
    expect(search.items.map((item: any) => item.id)).toEqual([course.id]);
    expect((await json(await registry.request('/v0/courses?q=DAN-1'))).items.map((item: any) => item.id)).toContain(
      course.id,
    );

    const lr2 = await registry.request(`/v0/courses/${course.id}/export?format=lr2crs`);
    expect(lr2.headers.get('content-disposition')).toBe('attachment; filename="dan-1.lr2crs"');
    const [fromLR2] = parseLR2CourseFile(await lr2.text());
    expect(fromLR2).toMatchObject({
      name: 'dan-1 name',
      kind: 'grade',
      constraints: ['grade', 'gauge_lr2'],
      stages: [{ md5: first.md5 }, { md5: second.md5 }],
    });
    const beatoraja = await registry.request(`/v0/courses/${course.id}/export?format=beatoraja`);
    const [fromBeatoraja] = parseBeatorajaCourseFile(await beatoraja.text());
    expect(fromBeatoraja).toMatchObject({
      name: 'dan-1 name',
      kind: 'grade',
      constraints: ['grade', 'gauge_lr2'],
      trophies,
      stages: [
        { md5: first.md5, title: 'First' },
        { md5: second.md5, sha256: second.sha256, title: 'Second' },
      ],
    });

    // Made private, it is read and exported by its members only, until it is made public again.
    const visibility = (value: string) =>
      registry.request(`/v0/courses/${course.id}/visibility`, {
        method: 'PUT',
        as: 'course-author',
        json: { visibility: value },
      });
    expect(await json(await visibility('private'))).toMatchObject({ visibility: 'private', state: 'published' });
    expect((await registry.request(`/v0/courses/${course.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/courses/${course.id}`, { as: 'course-author' })).status).toBe(200);
    expect((await registry.request(`/v0/courses/${course.id}/export?format=lr2crs`)).status).toBe(404);
    expect((await json(await registry.request('/v0/courses?q=DAN-1'))).items.map((item: any) => item.id)).not.toContain(
      course.id,
    );
    await visibility('public');
    expect((await registry.request(`/v0/courses/${course.id}/export?format=lr2crs`)).status).toBe(200);

    // Taken down, it is no longer read or exported; a new revision brings it back.
    expect(
      (await registry.request(`/v0/courses/${course.id}/yank`, { method: 'POST', as: 'course-author' })).status,
    ).toBe(200);
    expect((await registry.request(`/v0/courses/${course.id}/export?format=lr2crs`)).status).toBe(404);
    expect((await publish('course-author', course.id)).status).toBe(201);
    const read = await registry.request(`/v0/courses/${course.id}`);
    expect(read.headers.get('access-control-allow-origin')).toBe('*');
    expect((await json(read)).currentRevision.revision).toBe(2);
  });

  test('refuses an edit against a stale generation and a dan certification without a grade constraint', async () => {
    const chart = await publishedChart('course-checker', `${TEST_CHART}\n#00311:01`);
    const course = await createCourse('course-checker', 'checks');
    const stale = await registry.request(`/v0/courses/${course.id}/draft`, {
      method: 'PATCH',
      as: 'course-checker',
      headers: { 'if-match': '"9"' },
      json: { name: 'Stale' },
    });
    expect(stale.status).toBe(409);
    expect(
      (await editDraft('course-checker', course.id, { stages: [{ md5: chart.md5 }], constraints: [] })).status,
    ).toBe(200);
    const invalid = await publish('course-checker', course.id);
    expect(await json(invalid)).toMatchObject({ code: 'invalid-course' });
    // Someone else cannot read or edit the draft.
    expect((await registry.request(`/v0/courses/${course.id}/draft`, { as: 'course-stranger' })).status).toBe(404);
  });

  test("finds a stage's chart in the Scoreboard, but never in a private Release", async () => {
    const hidden = await publishedChart('course-private', `${TEST_CHART}\n#00411:01`, 'private');
    const asked: ChartHash[][] = [];
    const withScoreboard = createTestRegistry({
      ...env,
      SCOREBOARD: {
        async chartFingerprints(hashes) {
          asked.push(hashes);
          return { [`md5:${'e'.repeat(32)}`]: [`bmfp0:${'1'.repeat(64)}`] };
        },
      },
    });
    const course = await createCourse('course-private', 'outside', 'expert');
    await editDraft('course-private', course.id, { stages: [{ md5: hidden.md5 }] }, withScoreboard);
    const refused = await publish('course-private', course.id, withScoreboard);
    expect(await json(refused)).toMatchObject({ code: 'chart-not-found' });
    expect(asked.at(-1)).toEqual([{ kind: 'md5', hash: hidden.md5 }]);
    expect(await chartFiles(env, [{ kind: 'md5', hash: hidden.md5 }])).toEqual({});

    await editDraft('course-private', course.id, { stages: [{ md5: 'e'.repeat(32) }] }, withScoreboard);
    const published = await publish('course-private', course.id, withScoreboard);
    expect(published.status).toBe(201);
    expect((await json(published)).currentRevision.definition.stages[0].chartFingerprint).toBe(
      `bmfp0:${'1'.repeat(64)}`,
    );
  });

  test('finds a stage by a chart file identified for it, and records nothing from a file that is not a chart', async () => {
    const chart = `${TEST_CHART}\n#00511:01`;
    const identify = (files: Record<string, string>) => {
      const form = new FormData();
      for (const [name, text] of Object.entries(files)) form.append('files', new File([text], name));
      return registry.request('/v0/chart-identities', { method: 'POST', as: 'course-files', body: form });
    };
    const refused = await identify({ 'elsewhere.bms': chart, 'kick.wav': 'RIFF' });
    expect(refused.status).toBe(422);
    expect((await json(refused)).issues).toEqual([{ path: '/files/1', message: expect.stringContaining('kick.wav') }]);
    const md5 = md5HexOfBytes(new TextEncoder().encode(chart));
    expect(await env.DB.prepare('select count(*) as n from chart_identities where md5 = ?').bind(md5).first('n')).toBe(
      0,
    );

    const identified = await identify({ 'elsewhere.bms': chart });
    expect(identified.status).toBe(200);
    const [identity] = (await json(identified)).identities;
    expect(identity).toMatchObject({ md5, format: 'bms', title: 'Song', artist: 'Ann' });

    // The Scoreboard is told of the files the Registry has read, delivered or identified, and of no other.
    const delivered = await publishedChart('course-files', `${TEST_CHART}\n#00611:01`);
    const hashes = [md5, delivered.md5, 'f'.repeat(32), 'not hex'].map((hash) => ({ kind: 'md5', hash }));
    expect(await chartFiles(env, [...hashes, { kind: 'sha256', hash: identity.sha256 }])).toEqual({
      [`md5:${md5}`]: [identity.chartFingerprint],
      [`md5:${delivered.md5}`]: [delivered.chart_fingerprint],
      [`sha256:${identity.sha256}`]: [identity.chartFingerprint],
    });

    const course = await createCourse('course-files', 'identified', 'expert');
    await editDraft('course-files', course.id, { stages: [{ md5 }] });
    const published = await publish('course-files', course.id);
    expect(published.status).toBe(201);
    expect((await json(published)).currentRevision.definition.stages[0].chartFingerprint).toBe(
      identity.chartFingerprint,
    );
  });
});
