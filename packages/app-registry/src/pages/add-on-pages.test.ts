import { zipSync, unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { processOutbox } from '../catalogs/outbox.ts';
import { DEFAULT_TERMS_VERSION } from '../drafts/rights.ts';
import type { Env } from '../env.ts';
import { sweepAndDispatch } from '../jobs/dispatch.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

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

const main = 'add-on-main';
const guest = 'add-on-author';
const post = (path: string, as: string, data: Record<string, string>) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(data), redirect: 'manual' });

test('accepts chart-only add-ons on the track page and honors approval and automatic publication', async () => {
  // The publisher starts by refusing add-ons, then opens the track to them.
  const mainDraft = await steps.readyDraft(main, {
    config: { addOnPolicy: 'closed' },
    rights: WEB_ONLY,
    files: {
      'main/song.bms': `${TEST_CHART}\n#WAV02 snare.wav\n#00212:02`,
      'main/kick.wav': 'RIFFkick',
      'main/snare.wav': 'RIFFsnare',
    },
  });
  const published = await registry.request(`/v0/drafts/${mainDraft.id}/publish`, {
    method: 'POST',
    as: main,
    key: steps.key(),
    headers: { 'if-match': `"${mainDraft.generation}"` },
    json: { visibility: 'public' },
  });
  expect(published.status).toBe(201);
  const mainRelease = (await published.json()) as { id: string; manifestURL: string };
  await registry.runBackground();
  const readManifest = async (url: string) => {
    const { pathname, search } = new URL(url, 'http://localhost');
    const response = await registry.request(pathname + search);
    expect(response.status).toBe(200);
    return (await response.json()) as BMSReleaseManifestV0;
  };
  const mainManifest = await readManifest(mainRelease.manifestURL);
  const { trackId } = mainManifest;
  const trackPage = `/artists/${main}/tracks/${trackId}`;
  const policy = (name: string, as = main) => post(`/tracks/${trackId}/add-on-policy`, as, { policy: name });
  const guestPublisher = await registry.artistOf(guest);
  const start = () =>
    registry.request('/v0/registrations', {
      method: 'POST',
      as: guest,
      key: steps.key(),
      json: {
        publisherId: guestPublisher,
        addOnTrackId: trackId,
        declareAfterUpload: true,
        termsVersion: DEFAULT_TERMS_VERSION,
      },
    });
  expect((await start()).status).toBe(409);
  // A track that refuses add-ons has no add-on section, even for its publisher.
  expect(await (await registry.request(trackPage, { as: main })).text()).not.toContain('id="add-ons"');
  expect((await policy('open', guest)).status).toBe(404);
  expect((await policy('approval')).status).toBe(303);
  const invitation = await (await registry.request(trackPage + '?lang=ja')).text();
  expect(invitation).toContain('ログインして投稿する');
  expect(invitation).toContain('承認制');
  expect(invitation).toContain('data-release-id');
  expect(invitation.indexOf('id="add-ons"')).toBeGreaterThan(invitation.indexOf('data-release-id'));
  expect(await (await registry.request(trackPage, { as: guest })).text()).toContain(
    `data-add-on-track-id="${trackId}"`,
  );

  const register = async (title: string) => {
    const created = await start();
    expect(created.status).toBe(201);
    const { id, generation } = (await created.json()) as { id: string; generation: number };
    const zip = zipSync(
      { 'my-diff.bms': new TextEncoder().encode(`#TITLE ${title}\n#WAV01 kick.wav\n#00111:01`) },
      { level: 0 },
    );
    const uploaded = await registry.request(`/v0/drafts/${id}/upload-bundles`, {
      method: 'POST',
      as: guest,
      body: zip,
      headers: { 'content-type': 'application/zip', 'content-length': String(zip.length) },
    });
    expect(uploaded.status).toBe(201);
    const form = await (await registry.request(`/drafts/${id}`, { as: guest })).text();
    // The registration waits for the scan to read the chart's title and genre.
    expect(form).not.toContain('id="settings-dialog"');
    expect(form).not.toContain('name="sourceURL"');
    const settings = await registry.request(`/drafts/${id}/settings`, {
      method: 'POST',
      as: guest,
      body: new URLSearchParams([
        ['generation', String(generation)],
        ['intent', 'process'],
        ['termsVersion', DEFAULT_TERMS_VERSION],
        ['uses', 'webPlayback'],
        ['uses', 'originalDownload'],
        ['releaseVisibility', 'public'],
      ]),
      redirect: 'manual',
    });
    expect(settings.status).toBe(303);
    await registry.runBackground();
    return { id, generation };
  };
  const requested = await register('An add-on');
  const pending = await (await registry.request(`/drafts/${requested.id}`, { as: guest })).text();
  expect(pending).toContain('Waiting for the original track’s creator to approve this add-on chart.');
  expect(pending).not.toContain('Review and submit your registration');
  const reviewPath = `/tracks/${trackId}/add-ons/${requested.id}/review`;
  const reviewing = await (await registry.request(trackPage, { as: main })).text();
  expect(reviewing).toContain(reviewPath);
  const intake = env.DB.prepare(
    "insert or replace into registry_settings (key, value_json, updated_at, updated_by_sub) values ('intake', ?, 0, 'mod')",
  );
  await intake.bind(JSON.stringify({ paused: true })).run();
  try {
    expect(await (await registry.request(trackPage)).text()).not.toContain('id="add-ons"');
    const paused = await (await registry.request(trackPage, { as: main })).text();
    expect(paused).toContain(reviewPath);
    expect(paused).not.toContain('data-add-on-track-id');
  } finally {
    await intake.bind(JSON.stringify({ paused: false })).run();
  }
  // Approving and rejecting update the page in place; trying it opens a new tab, which the client leaves to the browser.
  expect(reviewing).toContain(`hx-post="${reviewPath}"`);
  const previewPath = `/tracks/${trackId}/add-ons/${requested.id}/try`;
  const ownerPreview = await post(previewPath, main, { generation: String(requested.generation) });
  expect(ownerPreview.status).toBe(303);
  expect(new URL(ownerPreview.headers.get('location')!).searchParams.get('release')).toContain('/preview/');
  expect((await post(previewPath, guest, { generation: String(requested.generation) })).status).toBe(404);
  expect(
    (await post(reviewPath, guest, { generation: String(requested.generation), decision: 'approved' })).status,
  ).toBe(404);
  expect((await post(reviewPath, main, { generation: '99', decision: 'approved' })).status).toBe(404);
  expect(
    (await post(reviewPath, main, { generation: String(requested.generation), decision: 'approved' })).status,
  ).toBe(303);
  await sweepAndDispatch(env, registry.scanRunner);
  await processOutbox({ env, now: registry.scanRunner.now });

  const approved = await env.DB.prepare('select id, distribution_id, revision from releases where draft_id = ?')
    .bind(requested.id)
    .first<{ id: string; distribution_id: string; revision: number }>();
  expect(approved).not.toBeNull();
  const manifest = await readManifest(
    `/v0/distributions/${approved!.distribution_id}/releases/${approved!.revision}/manifest`,
  );
  expect(manifest.trackId).toBe(trackId);
  expect(manifest.track).toEqual(mainManifest.track);
  expect(manifest.distributionId).not.toBe(mainManifest.distributionId);
  expect(manifest.charts[0]).toMatchObject({
    sourcePath: 'my-diff.bms',
    assetRefs: ['kick.wav'],
    resolutionComplete: true,
  });
  expect(manifest.sourceFiles.find(({ path }) => path === 'kick.wav')).not.toHaveProperty('url');
  const profile = manifest.profiles[0]!;
  const originalBundle = profile.bundles?.find(({ blob }) => blob.url.includes(mainRelease.id));
  expect(originalBundle).toBeDefined();
  const inherited = await registry.request(new URL(originalBundle!.blob.url, 'http://localhost').pathname);
  expect(inherited.status).toBe(200);
  const forbiddenCopy = await registry.request(`/releases/${approved!.id}/files/${originalBundle!.blob.sha256}`);
  expect(forbiddenCopy.status).toBe(404);
  const archiveURL = new URL(manifest.distributions!.originalArchive!.url, 'http://localhost').pathname;
  const archive = await registry.request(archiveURL);
  expect(Object.keys(unzipSync(new Uint8Array(await archive.arrayBuffer())))).toEqual(['my-diff.bms']);

  const rejected = await register('Rejected add-on');
  expect(
    (
      await post(`/tracks/${trackId}/add-ons/${rejected.id}/review`, main, {
        generation: String(rejected.generation),
        decision: 'rejected',
      })
    ).status,
  ).toBe(303);
  expect((await policy('open')).status).toBe(303);
  expect(await (await registry.request(trackPage)).text()).toContain('Automatic publishing');
  const automatic = await register('Automatic add-on');
  await sweepAndDispatch(env, registry.scanRunner);
  expect(await env.DB.prepare('select id from releases where draft_id = ?').bind(rejected.id).first()).toBeNull();
  expect(await env.DB.prepare('select id from releases where draft_id = ?').bind(automatic.id).first()).not.toBeNull();
  const track = (await (await registry.request(`/v0/tracks/${trackId}`)).json()) as {
    distributions: { release: { id: string } }[];
  };
  expect(track.distributions.map(({ release }) => release.id)).toEqual(
    expect.arrayContaining([mainRelease.id, approved!.id]),
  );

  await registry.request(`/v0/releases/${mainRelease.id}/yank`, { method: 'POST', as: main, json: {} });
  await registry.runBackground();
  expect((await registry.request(`/v0/releases/${approved!.id}/manifest`)).status).toBe(410);
  const catalog = (await (await registry.request(`/v0/catalogs/track/${trackId}`)).json()) as { entries: unknown[] };
  expect(catalog.entries).toEqual([]);
  // Nothing of the track is left to read, so the API does not name its add-ons either.
  expect((await registry.request(`/v0/tracks/${trackId}`)).status).toBe(404);
});

test('accepts add-ons after approval on a track whose registration chose no policy', async () => {
  const owner = 'add-on-policy-default-owner';
  const draft = await steps.readyDraft(owner);
  const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as: owner,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  expect(published.status).toBe(201);
  const row = await env.DB.prepare(
    `select t.add_on_policy from drafts d join distributions s on s.id = d.distribution_id
     join tracks t on t.id = s.track_id where d.id = ?`,
  )
    .bind(draft.id)
    .first<{ add_on_policy: string }>();
  expect(row?.add_on_policy).toBe('approval');
});

test("applies the registration's add-on policy to its track, and changes it from the published registration", async () => {
  const owner = 'add-on-policy-owner';
  const draft = await steps.readyDraft(owner, { config: { addOnPolicy: 'approval' } });
  const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as: owner,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  expect(published.status).toBe(201);
  const policyOf = async () =>
    (
      await env.DB.prepare(
        `select t.add_on_policy from drafts d join distributions s on s.id = d.distribution_id
         join tracks t on t.id = s.track_id where d.id = ?`,
      )
        .bind(draft.id)
        .first<{ add_on_policy: string }>()
    )?.add_on_policy;
  expect(await policyOf()).toBe('approval');

  const page = await (await registry.request(`/drafts/${draft.id}`, { as: owner })).text();
  expect(page).not.toContain(`action="/drafts/${draft.id}/add-on-policy"`);
  expect(page).toMatch(/data-visibility-control[^]*?name="addOnPolicy"[^]*?Save changes/);
  const { id: releaseId } = (await published.json()) as { id: string };
  const save = (fields: Record<string, string>, as = owner) =>
    post(`/drafts/${draft.id}/visibility`, as, {
      releaseId,
      editPublicSettings: 'yes',
      visibility: 'public',
      ...fields,
    });
  const settings = { publicPackageAllowed: 'yes', addOnPolicy: 'open' };
  expect((await save(settings, 'add-on-policy-other')).status).toBe(404);
  expect((await save({ visibility: 'private' })).status).toBe(303);
  expect((await save({ ...settings, addOnPolicy: 'invalid' })).status).toBe(422);
  const view = async () => (await registry.request(`/drafts/${draft.id}`, { as: owner })).text();
  expect(await view()).toMatch(/value="private" selected[^]*?data-public-settings disabled/);
  expect(await policyOf()).toBe('approval');
  expect((await save(settings)).status).toBe(303);
  expect(await view()).toMatch(
    /value="public" selected[^]*?name="publicPackageAllowed"[^>]*checked[^]*?value="open" selected/,
  );
  expect(await policyOf()).toBe('open');
  expect((await save({ visibility: 'unlisted' })).status).toBe(303);
  expect(await view()).toMatch(
    /data-public-settings disabled[^]*?name="publicPackageAllowed"[^>]*checked[^]*?value="open" selected/,
  );
  expect((await save({ addOnPolicy: 'approval' })).status).toBe(303);
  expect(await policyOf()).toBe('approval');
  expect(await view()).not.toMatch(/name="publicPackageAllowed"[^>]*checked/);
  // The published registration waits for nothing, so its dialog stays shut.
  expect(page).not.toContain('data-open-on-load');
  expect((await post(`/drafts/${draft.id}/add-on-policy`, 'add-on-policy-other', { addOnPolicy: 'open' })).status).toBe(
    404,
  );
  expect((await post(`/drafts/${draft.id}/add-on-policy`, owner, { addOnPolicy: 'open' })).status).toBe(303);
  expect(await policyOf()).toBe('open');
});
