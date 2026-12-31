import { validateCatalogEntries, type ScoreboardChartsAPI } from '@be-music/registry-schema';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import {
  chartEntries,
  chartTracks,
  coursesByFingerprint,
  publishedTables,
  TABLE_FILE_PATH,
} from './library/scoreboard-reads.ts';
import { issuerOf } from './prepare/run.ts';
import { CHARTSET_RECHECK_MS, sameWork, sweepTrackChartsets } from './scoreboard/chartsets.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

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

afterEach(() => {
  delete env.SCOREBOARD;
  delete env.SCOREBOARD_ORIGIN;
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
let keys = 0;
const key = () => `interop-${(keys += 1)}`;

/** A published Release of `as` over `chart`: its ID, its track's, and its chart's hashes and fingerprint. */
async function publishedRelease(as: string, title: string, chart: string, visibility = 'public') {
  const draft = await steps.readyDraft(as, {
    rights: WEB_ONLY,
    config: { track: { title, artist: as } },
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
  await registry.runBackground();
  const release = await json(response);
  const row = (await env.DB.prepare(
    `select cr.md5, cr.chart_fingerprint, d.track_id from chart_revisions cr
       join release_charts rc on rc.chart_revision_id = cr.id join releases r on r.id = rc.release_id
       join distributions d on d.id = r.distribution_id where r.id = ?`,
  )
    .bind(release.id)
    .first<{ md5: string; chart_fingerprint: string; track_id: string }>())!;
  return { id: release.id as string, md5: row.md5, fingerprint: row.chart_fingerprint, trackId: row.track_id };
}

/** A published dan certification over `md5`, by `as`: its slug and course fingerprint. */
async function publishedCourse(as: string, slug: string, md5: string) {
  const created = await json(
    await registry.request('/v0/courses', {
      method: 'POST',
      as,
      key: key(),
      json: { ownerPublisherId: await registry.artistOf(as), slug, name: `${slug} name`, kind: 'grade' },
    }),
  );
  let draft = await json(await registry.request(`/v0/courses/${created.id}/draft`, { as }));
  await registry.request(`/v0/courses/${created.id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': `"${draft.generation}"` },
    json: { stages: [{ md5, title: 'Stage' }] },
  });
  draft = await json(await registry.request(`/v0/courses/${created.id}/draft`, { as }));
  const published = await registry.request(`/v0/courses/${created.id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
  });
  if (published.status !== 201) throw new Error(`course: ${published.status} ${await published.text()}`);
  const course = await json(published);
  return { id: created.id as string, courseFingerprint: course.currentRevision.courseFingerprint as string };
}

/** A fake Scoreboard that files every chart under one work and counts two players for each. */
function fakeScoreboard(): ScoreboardChartsAPI {
  return {
    chartFingerprints: async () => ({}),
    chartsets: async (fingerprints) =>
      Object.fromEntries(fingerprints.map((fingerprint) => [fingerprint, { id: '77', title: 'The Work' }])),
    chartSummaries: async (fingerprints) =>
      Object.fromEntries(fingerprints.map((fingerprint) => [fingerprint, { players: 2, plays: 5, clears: 3 }])),
  };
}

describe('What the Scoreboard reads from the Registry', () => {
  test('names the public tracks that deliver a chart, and nothing of an unlisted or taken-down Release', async () => {
    const as = 'interop-ann';
    const listed = await publishedRelease(as, 'Interop Listed', TEST_CHART);
    const unlisted = await publishedRelease(as, 'Interop Unlisted', `${TEST_CHART}\n#00211:01`, 'unlisted');
    const yanked = await publishedRelease(as, 'Interop Yanked', `${TEST_CHART}\n#00311:01`);
    await registry.request(`/v0/releases/${yanked.id}/yank`, { method: 'POST', as, json: { reason: 'test' } });

    const found = await chartTracks(env, [listed.fingerprint, unlisted.fingerprint, yanked.fingerprint, 'nope']);
    expect(Object.keys(found)).toEqual([listed.fingerprint]);
    expect(found[listed.fingerprint]).toEqual([
      {
        trackId: listed.trackId,
        title: 'Interop Listed',
        artist: as,
        publisher: as.toUpperCase(),
        chartTitle: 'Song',
        chartSubtitle: null,
      },
    ]);
    expect(await chartTracks(env, 'not an array')).toEqual({});
  });

  test('gives the newest public Release of a chart as a catalog entry of that chart alone', async () => {
    const as = 'interop-gil';
    const chart = `${TEST_CHART}\n#00811:01`;
    const older = await publishedRelease(as, 'Interop Entry Older', chart);
    const newer = await publishedRelease(as, 'Interop Entry Newer', chart);
    const unlisted = await publishedRelease(as, 'Interop Entry Unlisted', `${TEST_CHART}\n#00911:01`, 'unlisted');
    expect(newer.fingerprint).toBe(older.fingerprint);
    await env.DB.prepare('update releases set published_at = published_at + 1000 where id = ?').bind(newer.id).run();

    const ctx = { env, now: Date.now };
    const found = await chartEntries(ctx, [older.fingerprint, unlisted.fingerprint, 'nope']);
    expect(Object.keys(found)).toEqual([older.fingerprint]);
    const { issuer, entry } = found[older.fingerprint]!;
    expect(issuer).toBe(issuerOf(env.PUBLIC_ORIGIN));
    expect(entry).toMatchObject({ releaseId: newer.id, trackId: newer.trackId, title: 'Interop Entry Newer' });
    expect(entry.charts?.map(({ chartFingerprint }) => chartFingerprint)).toEqual([older.fingerprint]);
    // What the web player checks an entry with before it lists it.
    expect(validateCatalogEntries([entry])).toMatchObject({ ok: true });

    // Taking the newest down leaves the one before it.
    await registry.request(`/v0/releases/${newer.id}/yank`, { method: 'POST', as, json: { reason: 'test' } });
    expect((await chartEntries(ctx, [older.fingerprint]))[older.fingerprint]?.entry.releaseId).toBe(older.id);
    expect(await chartEntries(ctx, 'not an array')).toEqual({});
  });

  test('names the published Courses with a course fingerprint', async () => {
    const as = 'interop-ben';
    const release = await publishedRelease(as, 'Interop Course Stage', `${TEST_CHART}\n#00411:01`);
    const course = await publishedCourse(as, 'interop-dan', release.md5);
    expect(await coursesByFingerprint(env, course.courseFingerprint)).toEqual([
      { slug: 'interop-dan', name: 'interop-dan name', publisher: as.toUpperCase() },
    ]);
    expect(await coursesByFingerprint(env, 'bmcourse0:none')).toEqual([]);
    expect(await coursesByFingerprint(env, 42)).toEqual([]);

    // The Course's page links its ranking, and each stage's chart once the Scoreboard has a page for it.
    env.SCOREBOARD_ORIGIN = 'https://scoreboard.example.test/';
    const stageURL = `href="https://scoreboard.example.test/charts/${encodeURIComponent(release.fingerprint)}"`;
    let page = await (await registry.request('/courses/interop-dan')).text();
    expect(page).toContain(
      `href="https://scoreboard.example.test/courses/${encodeURIComponent(course.courseFingerprint)}"`,
    );
    expect(page).not.toContain(stageURL);
    env.SCOREBOARD = fakeScoreboard();
    page = await (await registry.request('/courses/interop-dan')).text();
    expect(page).toContain(stageURL);
  });

  test('lists the published tables, and serves only their files through the binding', async () => {
    const as = 'interop-cat';
    const created = await json(
      await registry.request('/v0/tables', {
        method: 'POST',
        as,
        key: key(),
        json: { ownerPublisherId: await registry.artistOf(as), slug: 'interop-table', name: 'Interop', symbol: 'i' },
      }),
    );
    expect(await publishedTables(env)).not.toContainEqual(expect.objectContaining({ slug: 'interop-table' }));
    const draft = await json(await registry.request(`/v0/tables/${created.id}/draft`, { as }));
    await registry.request(`/v0/tables/${created.id}/draft`, {
      method: 'PATCH',
      as,
      headers: { 'if-match': `"${draft.generation}"` },
      json: { entries: [{ md5: 'e'.repeat(32), level: '1', title: 'Elsewhere' }] },
    });
    const edited = await json(await registry.request(`/v0/tables/${created.id}/draft`, { as }));
    const published = await registry.request(`/v0/tables/${created.id}/publish`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': `"${edited.generation}"` },
    });
    expect(published.status).toBe(201);
    expect(await publishedTables(env)).toContainEqual({ slug: 'interop-table', name: 'Interop' });

    expect(TABLE_FILE_PATH.test('/tables/interop-table/')).toBe(true);
    expect(TABLE_FILE_PATH.test('/tables/interop-table/header.json')).toBe(true);
    expect(TABLE_FILE_PATH.test('/tables/interop-table/data.json')).toBe(true);
    expect(TABLE_FILE_PATH.test('/v0/drafts')).toBe(false);
    expect(TABLE_FILE_PATH.test('/tables/interop-table/../../v0/me')).toBe(false);
  });
});

describe('Scoreboard links on the Registry pages', () => {
  test('a track links each chart to its ranking, with play counts and the work when the Scoreboard says', async () => {
    const as = 'interop-dee';
    const release = await publishedRelease(as, 'Interop Track', `${TEST_CHART}\n#00511:01`);
    const path = `/artists/${as}/tracks/${release.trackId}`;
    const chartURL = `https://scoreboard.be-music.app/charts/${encodeURIComponent(release.fingerprint)}`;

    // Without the binding the links follow the host, and no chart links a ranking the Scoreboard may not have.
    let page = await (await registry.request(path)).text();
    expect(page).not.toContain(`href="${chartURL}"`);
    expect(page).toContain(`href="https://scoreboard.be-music.app/creators/track/${release.trackId}"`);
    expect(page).not.toContain('2 players');
    expect(page).not.toContain('data-chartset');

    env.SCOREBOARD = fakeScoreboard();
    env.SCOREBOARD_ORIGIN = 'https://scoreboard.example.test';
    page = await (await registry.request(path)).text();
    expect(page).toContain(`href="https://scoreboard.example.test/charts/${encodeURIComponent(release.fingerprint)}"`);
    expect(page).toContain('2 players');
    expect(page).toContain('href="https://scoreboard.example.test/chartsets/77"');
    expect(page).toContain('The Work');

    // A Scoreboard that fails leaves the page as it is without one.
    env.SCOREBOARD = {
      chartFingerprints: async () => ({}),
      chartsets: () => Promise.reject(new Error('down')),
      chartSummaries: () => Promise.reject(new Error('down')),
    };
    const response = await registry.request(path);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain('2 players');
  });
});

describe('Tracks of the same work', () => {
  test('records the work each track is filed under, and suggests the others to a draft of the same charts', async () => {
    const as = 'interop-eve';
    const chart = `${TEST_CHART}\n#00611:01`;
    const first = await publishedRelease(as, 'Interop Work One', chart);
    const other = await publishedRelease('interop-fay', 'Interop Work Two', `${chart}\n#00711:01`);
    const asked: string[][] = [];
    const work = (fingerprints: string[]) => {
      asked.push(fingerprints);
      return Object.fromEntries(
        fingerprints
          .filter((fingerprint) => fingerprint === first.fingerprint || fingerprint === other.fingerprint)
          .map((fingerprint) => [fingerprint, { id: '91', title: 'Shared Work' }]),
      );
    };
    const chartsetOf = async (trackId: string) =>
      (await env.DB.prepare('select chartset_id, chartset_checked_at from tracks where id = ?')
        .bind(trackId)
        .first<{ chartset_id: string | null; chartset_checked_at: number | null }>())!;

    // Without the Scoreboard nothing is asked or recorded.
    expect(await sweepTrackChartsets(env, 1_000)).toBe(0);

    // A Scoreboard that fails leaves every track to be asked again.
    env.SCOREBOARD = { chartFingerprints: async () => ({}), chartsets: () => Promise.reject(new Error('down')) };
    expect(await sweepTrackChartsets(env, 1_000)).toBe(0);
    expect(await chartsetOf(first.trackId)).toEqual({ chartset_id: null, chartset_checked_at: null });

    env.SCOREBOARD = { chartFingerprints: async () => ({}), chartsets: async (fingerprints) => work(fingerprints) };
    let swept = 0;
    for (let run = 0; run < 10; run += 1) swept += await sweepTrackChartsets(env, 2_000);
    expect(swept).toBeGreaterThanOrEqual(2);
    expect(await chartsetOf(first.trackId)).toEqual({ chartset_id: '91', chartset_checked_at: 2_000 });
    expect(await chartsetOf(other.trackId)).toEqual({ chartset_id: '91', chartset_checked_at: 2_000 });
    // Every track was asked about at once; none is due again until the recheck interval passes.
    asked.length = 0;
    expect(await sweepTrackChartsets(env, 2_000 + CHARTSET_RECHECK_MS - 1)).toBe(0);
    expect(asked).toEqual([]);

    // A draft of the same charts is shown the other track of the work, not its own.
    const suggested = await sameWork(env, [first.fingerprint], first.trackId);
    expect(suggested).toEqual({
      chartset: { id: '91', title: 'Shared Work' },
      tracks: [
        {
          title: 'Interop Work Two',
          artist: 'interop-fay',
          publisher: 'INTEROP-FAY',
          href: `/artists/interop-fay/tracks/${other.trackId}`,
        },
      ],
    });
    expect(await sameWork(env, ['bmfp0:unknown'], null)).toBeUndefined();

    const draft = await steps.scannedDraft(as, { files: { 'song/a.bms': chart, 'song/kick.wav': 'RIFF' } });
    const page = await (await registry.request(`/drafts/${draft.id}`, { as })).text();
    expect(page).toContain('data-same-work');
    expect(page).toContain('Shared Work');
    expect(page).toContain(`/artists/interop-fay/tracks/${other.trackId}`);
    expect(page).toContain('Tracks from this work are already on the Registry.');

    // Once published, the page lists the other tracks without asking to check for a duplicate.
    await env.DB.prepare("update drafts set state = 'PUBLISHED' where id = ?").bind(draft.id).run();
    const published = await (await registry.request(`/drafts/${draft.id}`, { as })).text();
    expect(published).toContain('Other tracks from this work on the Registry.');
    expect(published).not.toContain('Tracks from this work are already on the Registry.');
  });
});
