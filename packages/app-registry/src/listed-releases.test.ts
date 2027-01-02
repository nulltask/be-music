import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { countPublicLists } from './browse/counts.ts';
import type { AppContext } from './context.ts';
import type { Env } from './env.ts';
import { chartEntries, chartTracks } from './library/scoreboard-reads.ts';
import { suggestReleases } from './packages/listing.ts';
import { listedReleases, releaseEntries } from './tables/tables.ts';
import { draftSteps, TEST_CHART } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => dispose());

const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function published(as: string, title: string) {
  const draft = await steps.readyDraft(as, {
    config: { track: { title, artist: as } },
    files: { 'a.bms': `${TEST_CHART}\n#TITLE ${title}`, 'kick.wav': 'RIFF' },
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  await registry.runBackground();
  const { id } = await json(response);
  const chart = await env.DB.prepare(
    `select cr.sha256, cr.md5, cr.chart_fingerprint as fingerprint, d.track_id as trackId, d.publisher_id as publisherId
     from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
       join releases r on r.id = rc.release_id join distributions d on d.id = r.distribution_id where r.id = ?`,
  )
    .bind(id)
    .first<{ sha256: string; md5: string; fingerprint: string; trackId: string; publisherId: string }>();
  return { id: id as string, ...chart! };
}

describe('a Release of a suspended Publisher', () => {
  test('is listed by none of the public reads, and by all of them again once the Publisher is active', async () => {
    const release = await published('listed-ann', 'Suspension');
    const context = { env, get: () => undefined } as unknown as AppContext;
    const body = async (path: string) => (await registry.request(path)).text();
    /** Whether each public read names the Release, its chart or its track. */
    const reads: Record<string, () => Promise<boolean>> = {
      'GET /v0/tracks': async () => (await body('/v0/tracks?q=Suspension')).includes(release.trackId),
      'GET /v0/tracks/:id': async () => (await registry.request(`/v0/tracks/${release.trackId}`)).status === 200,
      'GET /v0/charts/resolve': async () =>
        (await body(`/v0/charts/resolve?sha256=${release.sha256}`)).includes(release.id),
      'GET /tracks': async () => (await body('/tracks?q=Suspension')).includes(release.trackId),
      'the counts of the front page': async () => (await countPublicLists(env.DB)).tracks === 1,
      'the Releases a table links': async () => (await listedReleases(context, [release.id])).has(release.id),
      'the charts a table takes from a Release': () =>
        releaseEntries(context, release.id, '1').then(
          (entries) => entries.length === 1,
          () => false,
        ),
      'the Releases suggested to a Package': async () => (await suggestReleases(context, 'Suspension')).length === 1,
      'the tracks of a chart on the Scoreboard': async () =>
        release.fingerprint in (await chartTracks(env, [release.fingerprint])),
      'the catalog entry of a chart': async () =>
        release.fingerprint in (await chartEntries({ env, now: () => 0 }, [release.fingerprint])),
    };
    const answers = async () =>
      Object.fromEntries(await Promise.all(Object.entries(reads).map(async ([name, read]) => [name, await read()])));
    const all = (listed: boolean) => Object.fromEntries(Object.keys(reads).map((name) => [name, listed]));
    const setStatus = (status: string) =>
      env.DB.prepare('update publishers set status = ? where id = ?').bind(status, release.publisherId).run();

    expect(await answers()).toEqual(all(true));
    await setStatus('suspended');
    expect(await answers()).toEqual(all(false));
    await setStatus('active');
    expect(await answers()).toEqual(all(true));
  });
});
