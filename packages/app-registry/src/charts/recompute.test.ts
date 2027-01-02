import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { computeManifestDigest, type BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { courseFingerprints } from '../courses/definition.ts';
import type { Env } from '../env.ts';
import { MAX_CHART_BYTES } from '../scan/analyze.ts';
import { blobKey } from '../storage/blob-key.ts';
import { draftSteps, TEST_CHART } from '../test-support/drafts.ts';
import { createTestRegistry, ORIGIN, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: 'mod' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;

/** What the fingerprints read before the rules changed: one no chart has. */
const OLD = `bmfp0:${'0'.repeat(64)}`;

/** A bmson chart of one note, that differs by its `title`. */
const bmson = (title: string) =>
  JSON.stringify({
    version: '1.0.0',
    info: { title, artist: 'Ann', init_bpm: 120, level: 1, judge_rank: 60, total: 100, resolution: 240 },
    sound_channels: [{ name: 'kick.wav', notes: [{ x: 1, y: 240 * title.length, l: 0, c: false }] }],
  });

const post = (path: string, body: object, as: string) =>
  registry.request(path, { method: 'POST', as, key: steps.key(), json: body });
const recompute = async (body: object) => {
  const response = await post('/v0/admin/fingerprints/recompute', body, 'mod');
  if (response.status !== 200) throw new Error(`recompute: ${response.status} ${await response.text()}`);
  return json(response);
};
/** The page of one Release, found by the ID just before its own. */
const recomputeRelease = async (releaseId: string, body: object = {}) => {
  const before = await env.DB.prepare('select max(id) as id from releases where id < ?')
    .bind(releaseId)
    .first<{ id: string | null }>();
  const page = await recompute({ kind: 'releases', ...(before?.id == null ? {} : { after: before.id }), ...body });
  expect(page.releaseId).toBe(releaseId);
  return page;
};

const manifestOf = async (key: string) => (await env.ARTIFACTS!.get(key))!.json<BMSReleaseManifestV0>();

/** A Release of `as`, published with these files; its bmson charts are stored as before the rules changed. */
async function oldRelease(as: string, charts: Record<string, string>, visibility = 'public') {
  const draft = await steps.readyDraft(as, {
    files: { ...charts, 'song/kick.wav': 'RIFF' },
    config: { track: { title: `Track of ${as}`, artist: as } },
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  const release = await json(response);
  await registry.runBackground();
  const row = (await env.DB.prepare('select manifest_key, catalog_charts_json from releases where id = ?')
    .bind(release.id)
    .first<{ manifest_key: string; catalog_charts_json: string }>())!;
  const published = await manifestOf(row.manifest_key);
  const age = <Chart extends { format: string; chartFingerprint: string }>(chart: Chart): Chart =>
    chart.format === 'bmson' ? { ...chart, chartFingerprint: OLD } : chart;
  const manifest = { ...published, charts: published.charts.map(age) };
  const digest = computeManifestDigest(manifest);
  await env.ARTIFACTS!.put(row.manifest_key, JSON.stringify(manifest));
  await env.DB.batch([
    env.DB.prepare('update releases set manifest_digest = ?2, catalog_charts_json = ?3 where id = ?1').bind(
      release.id,
      digest,
      JSON.stringify(JSON.parse(row.catalog_charts_json).map(age)),
    ),
    env.DB.prepare(
      `update chart_revisions set chart_fingerprint = ?2 where format = 'bmson'
       and id in (select chart_revision_id from release_charts where release_id = ?1)`,
    ).bind(release.id, OLD),
  ]);
  const chartsOf = new Map(published.charts.map((chart) => [chart.sourcePath, chart]));
  return { id: release.id as string, trackId: published.trackId, key: row.manifest_key, digest, charts: chartsOf };
}

const storedFingerprints = async (releaseId: string) =>
  Object.fromEntries(
    (
      await env.DB.prepare(
        `select rc.source_path, cr.chart_fingerprint from release_charts rc
           join chart_revisions cr on cr.id = rc.chart_revision_id where rc.release_id = ?`,
      )
        .bind(releaseId)
        .all<{ source_path: string; chart_fingerprint: string }>()
    ).results.map((row) => [row.source_path, row.chart_fingerprint]),
  );

const resolved = async (fingerprint: string) =>
  (await registry.request(`/v0/charts/resolve?fingerprint=${encodeURIComponent(fingerprint)}`)).json() as Promise<any>;

const publishCourse = async (as: string, slug: string, stages: object[]) => {
  const course = await json(
    await post('/v0/courses', { ownerPublisherId: await registry.artistOf(as), slug, name: slug, kind: 'grade' }, as),
  );
  const draft = await registry.request(`/v0/courses/${course.id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': '"1"' },
    json: { stages },
  });
  const published = await registry.request(`/v0/courses/${course.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${(await json(draft)).generation}"` },
  });
  if (published.status !== 201) throw new Error(`course: ${published.status} ${await published.text()}`);
  return json(published);
};
/** Every page of the Courses, and what they found of one. */
const recomputeCourse = async (courseId: string, apply = false) => {
  const page = await recompute({ kind: 'courses', apply });
  expect(page.next).toBeNull();
  return {
    changed: page.changed.find((course: any) => course.courseId === courseId),
    unresolved: page.unresolved.find((course: any) => course.courseId === courseId),
  };
};
const courseRevision = async (courseId: string) =>
  (await json(await registry.request(`/v0/courses/${courseId}`))).currentRevision;

const identify = async (as: string, name: string, text: string) => {
  const form = new FormData();
  form.append('files', new File([text], name));
  const response = await registry.request('/v0/chart-identities', { method: 'POST', as, body: form });
  return (await json(response)).identities[0] as { sha256: string; md5: string; chartFingerprint: string };
};
const identified = (sha256: string) =>
  env.DB.prepare('select chart_fingerprint, title, outdated from chart_identities where sha256 = ?')
    .bind(sha256)
    .first();
/** What the moderators did to a Release or a Course, oldest first. */
const audited = async (targetId: string) =>
  (
    await env.DB.prepare(
      `select actor_sub, action, detail_json from audit_events
       where target_id = ? and action like '%.recompute-fingerprints' order by created_at, id`,
    )
      .bind(targetId)
      .all<{ actor_sub: string; action: string; detail_json: string }>()
  ).results.map((row) => ({ ...row, detail_json: JSON.parse(row.detail_json) as unknown }));
/** The part of the migration that finds the stored rows, which the tests' own database had none of when it ran. */
const outdateBmson = async () => {
  const sql = await readFile(join(import.meta.dirname, '../../migrations/0024_chart_identity_outdated.sql'), 'utf8');
  await env.DB.prepare(sql.split('--> statement-breakpoint')[1]!).run();
};

describe('computing the stored fingerprints of a Release again', () => {
  test('is for moderators only', async () => {
    expect((await post('/v0/admin/fingerprints/recompute', { kind: 'releases' }, 'someone')).status).toBe(404);
    expect((await post('/v0/admin/fingerprints/recompute', { kind: 'files' }, 'mod')).status).toBe(422);
    // A Course is not read by the format of its charts.
    expect((await post('/v0/admin/fingerprints/recompute', { kind: 'courses', format: 'bmson' }, 'mod')).status).toBe(
      422,
    );
  });

  test('reports first, then renews the rows, the catalogs and a copy of the manifest', async () => {
    const release = await oldRelease('recompute-ann', { 'song/a.bms': TEST_CHART, 'song/b.bmson': bmson('B') });
    const current = release.charts.get('song/b.bmson')!.chartFingerprint;
    const bms = release.charts.get('song/a.bms')!.chartFingerprint;
    const changed = [{ path: 'song/b.bmson', from: OLD, to: current }];

    expect(await recomputeRelease(release.id)).toEqual({
      kind: 'releases',
      dryRun: true,
      releaseId: release.id,
      charts: 2,
      changed,
      problems: [],
      next: null,
    });
    expect(await storedFingerprints(release.id)).toEqual({ 'song/a.bms': bms, 'song/b.bmson': OLD });
    expect((await resolved(OLD)).items).toHaveLength(1);

    expect(await recomputeRelease(release.id, { apply: true })).toMatchObject({ dryRun: false, changed });
    await registry.runBackground();
    expect(await storedFingerprints(release.id)).toEqual({ 'song/a.bms': bms, 'song/b.bmson': current });
    expect((await resolved(OLD)).items).toEqual([]);
    const [candidate] = (await resolved(current)).items;

    // Everyone is handed the copy; the published manifest stays under its own URL and digest.
    const { manifestURL } = candidate.release;
    const copy = await registry.request(manifestURL.slice(ORIGIN.length));
    expect(copy.status).toBe(200);
    const manifest = (await copy.json()) as BMSReleaseManifestV0;
    expect(manifest.charts.map((chart) => chart.chartFingerprint).sort()).toEqual([bms, current].sort());
    const detail = await json(await registry.request(`/v0/releases/${release.id}`));
    expect(detail).toMatchObject({ manifestURL, manifestDigest: computeManifestDigest(manifest) });
    expect(detail.manifestDigest).not.toBe(release.digest);
    const byId = await registry.request(`/v0/releases/${release.id}/manifest`);
    expect(byId.headers.get('x-manifest-digest')).toBe(detail.manifestDigest);
    expect((await registry.request(`/v0/releases/${release.id}/manifest?metadata=${'0'.repeat(64)}`)).status).toBe(404);
    const original = await registry.request(new URL(manifestURL).pathname);
    expect(original.headers.get('x-manifest-digest')).toBe(release.digest);

    const catalog = await json(await registry.request(`/v0/catalogs/track/${release.trackId}`));
    expect(catalog.entries[0]).toMatchObject({
      manifestDigest: detail.manifestDigest,
      charts: expect.arrayContaining([expect.objectContaining({ format: 'bmson', chartFingerprint: current })]),
    });

    expect(await recomputeRelease(release.id, { apply: true })).toMatchObject({ charts: 2, changed: [], problems: [] });
    expect(await audited(release.id)).toEqual([
      { actor_sub: 'mod', action: 'release.recompute-fingerprints', detail_json: { charts: changed } },
    ]);
  });

  test('has the Container read a chart too large for the Worker', async () => {
    const title = 'L';
    const large = `${bmson(title)}${' '.repeat(MAX_CHART_BYTES)}`;
    const release = await oldRelease('recompute-lou', { 'song/a.bms': TEST_CHART, 'song/b.bmson': large });
    const current = release.charts.get('song/b.bmson')!.chartFingerprint;
    const before = registry.state.largeCharts.length;
    expect(await recomputeRelease(release.id)).toMatchObject({
      changed: [{ path: 'song/b.bmson', from: OLD, to: current }],
      problems: [],
    });
    expect(registry.state.largeCharts.slice(before)).toEqual(['song/b.bmson']);
  });

  test('reads only the Releases and charts of the format asked for, one Release a page', async () => {
    const first = await oldRelease('recompute-bob', { 'song/a.bms': TEST_CHART, 'song/b.bmson': bmson('Bo') });
    await oldRelease('recompute-cat', { 'song/a.bms': `${TEST_CHART}\n#00211:01` });
    const last = await oldRelease('recompute-dan', { 'song/d.bmson': bmson('Dan') }, 'unlisted');
    const page = await recomputeRelease(first.id, { format: 'bmson' });
    expect(page).toMatchObject({ charts: 1, next: first.id });
    expect(await recompute({ kind: 'releases', format: 'bmson', after: page.next })).toMatchObject({
      releaseId: last.id,
      changed: [{ path: 'song/d.bmson' }],
      next: null,
    });
    expect(await recompute({ kind: 'releases', after: last.id })).toMatchObject({ releaseId: null, charts: 0 });
  });

  test('keeps a chart whose file is gone or altered as it is, and renews the others', async () => {
    const release = await oldRelease('recompute-eve', {
      'song/e.bmson': bmson('Eve1'),
      'song/f.bmson': bmson('Eve12'),
      'song/g.bmson': bmson('Eve123'),
    });
    const chart = (path: string) => release.charts.get(path)!;
    await env.ARTIFACTS!.delete(blobKey(chart('song/e.bmson').sha256));
    await env.ARTIFACTS!.put(blobKey(chart('song/f.bmson').sha256), bmson('Other'));
    const page = await recomputeRelease(release.id, { apply: true });
    expect(page.changed.map(({ path }: { path: string }) => path)).toEqual(['song/g.bmson']);
    expect(page.problems).toEqual([
      { path: 'song/e.bmson', message: expect.stringContaining('not stored') },
      { path: 'song/f.bmson', message: expect.stringContaining('SHA-256') },
    ]);
    expect(await storedFingerprints(release.id)).toEqual({
      'song/e.bmson': OLD,
      'song/f.bmson': OLD,
      'song/g.bmson': chart('song/g.bmson').chartFingerprint,
    });
  });

  test('renews the rows of a Release whose manifest another version wrote, and leaves the manifest', async () => {
    const release = await oldRelease('recompute-fay', { 'song/f.bmson': bmson('Fay') });
    const other = { ...(await manifestOf(release.key)), schemaVersion: '1.0.0' };
    await env.ARTIFACTS!.put(release.key, JSON.stringify(other));
    const page = await recomputeRelease(release.id, { apply: true });
    expect(page).toMatchObject({ changed: [{ path: 'song/f.bmson' }], problems: [{ message: expect.any(String) }] });
    expect(await storedFingerprints(release.id)).toEqual({
      'song/f.bmson': release.charts.get('song/f.bmson')!.chartFingerprint,
    });
    expect(await manifestOf(release.key)).toEqual(other);
    const row = await env.DB.prepare('select metadata_manifest_digest, catalog_charts_json from releases where id = ?')
      .bind(release.id)
      .first<{ metadata_manifest_digest: string | null; catalog_charts_json: string }>();
    expect(row!.metadata_manifest_digest).toBeNull();
    expect(row!.catalog_charts_json).toContain(OLD);
  });
});

describe('computing the stored fingerprints of a Course again', () => {
  test('follows the Releases of its stages, private ones too, under the same revision', async () => {
    const release = await oldRelease('recompute-gus', { 'song/g.bmson': bmson('Gustav') });
    const { sha256, md5, chartFingerprint } = release.charts.get('song/g.bmson')!;
    const course = await publishCourse('recompute-gus', 'recompute-gus', [{ sha256 }, { md5 }]);
    const before = course.currentRevision;
    expect(before.definition.stages.map((stage: any) => stage.chartFingerprint)).toEqual([OLD, OLD]);
    // The charts come first: until they are renewed, the Course agrees with them.
    expect(await recomputeCourse(course.id, true)).toEqual({ changed: undefined, unresolved: undefined });

    await env.DB.prepare(`update releases set visibility = 'private' where id = ?`).bind(release.id).run();
    await recomputeRelease(release.id, { apply: true });
    const stages = before.definition.stages.map((stage: object) => ({ ...stage, chartFingerprint }));
    const definition = { ...before.definition, stages };
    const expected = {
      changed: { courseId: course.id, from: before.courseFingerprint, to: courseFingerprints(definition).intended },
      unresolved: undefined,
    };
    expect(await recomputeCourse(course.id)).toEqual(expected);
    expect(await courseRevision(course.id)).toEqual(before);
    expect(await recomputeCourse(course.id, true)).toEqual(expected);
    expect(await courseRevision(course.id)).toEqual({
      ...before,
      courseFingerprint: expected.changed.to,
      definition,
    });
    expect(await recomputeCourse(course.id, true)).toEqual({ changed: undefined, unresolved: undefined });
    expect(await audited(course.id)).toMatchObject([
      { actor_sub: 'mod', action: 'course.recompute-fingerprints', detail_json: { to: expected.changed.to } },
    ]);
  });

  test('names the stages whose file has to be identified again, and leaves the Course as it is', async () => {
    const text = bmson('Hosted elsewhere');
    const file = await identify('recompute-hal', 'elsewhere.bmson', text);
    const bms = await identify('recompute-hal', 'elsewhere.bms', `${TEST_CHART}\n#00311:01`);
    await env.DB.prepare('update chart_identities set chart_fingerprint = ?2 where sha256 = ?1')
      .bind(file.sha256, OLD)
      .run();
    const stages = [{ md5: bms.md5 }, { sha256: file.sha256, md5: file.md5 }];
    const course = await publishCourse('recompute-hal', 'recompute-hal', stages);
    await outdateBmson();
    expect(await identified(file.sha256)).toEqual({ chart_fingerprint: OLD, title: 'Hosted elsewhere', outdated: 1 });
    expect(await identified(bms.sha256)).toMatchObject({ chart_fingerprint: bms.chartFingerprint, outdated: 0 });

    expect(await recomputeCourse(course.id, true)).toEqual({
      changed: undefined,
      unresolved: { courseId: course.id, stages: [2] },
    });
    expect(await courseRevision(course.id)).toEqual(course.currentRevision);
    await expect(publishCourse('recompute-hal', 'recompute-hal-2', stages)).rejects.toThrow('Stage 2');

    // Identified again, by anyone, the file is known and the Course follows.
    await identify('recompute-ivy', 'renamed.bmson', text);
    expect(await identified(file.sha256)).toMatchObject({ chart_fingerprint: file.chartFingerprint, outdated: 0 });
    expect((await recomputeCourse(course.id, true)).changed).toMatchObject({ courseId: course.id });
    expect((await courseRevision(course.id)).definition.stages[1].chartFingerprint).toBe(file.chartFingerprint);
  });
});

test('a chart file identified already keeps what it was first identified as', async () => {
  const text = `${TEST_CHART}\n#00411:01`;
  const first = await identify('recompute-joe', 'first.bms', text);
  await env.DB.prepare(`update chart_identities set title = 'Kept' where sha256 = ?`).bind(first.sha256).run();
  await identify('recompute-kim', 'second.pms', text);
  expect(await identified(first.sha256)).toMatchObject({ chart_fingerprint: first.chartFingerprint, title: 'Kept' });
});
