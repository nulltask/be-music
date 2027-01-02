import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { unzipSync } from 'fflate';
import { sha256Hex } from '@be-music/shared-utils/hash';
import { validateBMSReleaseManifest } from '@be-music/registry-schema';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import type { Env } from './env.ts';
import { draftSteps, RIGHTS_REPORT, WEB_ONLY, type TestUses } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

const MODERATOR = 'perm-moderator';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: MODERATOR };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => dispose());

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const DOWNLOAD = { ...WEB_ONLY, originalDownload: true };
const KICK = wavText(202, 'k');

/** A published Release of `as` whose kick is long enough for a conversion to replace it. */
async function published(as: string, rights: TestUses, sound = KICK) {
  const files = {
    'song/a.bms': `#TITLE ${as}\n#ARTIST Ann\n#WAV01 kick.wav\n#00111:01\n#00118:01`,
    'song/kick.wav': sound,
  };
  const draft = await steps.readyDraft(as, { rights, files });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  expect(response.status).toBe(201);
  await registry.runBackground();
  return { draftId: draft.id, release: await json(response) };
}

type Published = Awaited<ReturnType<typeof published>>;

const save = (as: string, { draftId, release }: Published, uses: readonly string[], terms = DEFAULT_TERMS_VERSION) =>
  registry.request(`/drafts/${draftId}/permissions`, {
    method: 'POST',
    as,
    body: new URLSearchParams([
      ['releaseId', release.id],
      ['termsVersion', terms],
      ...uses.map((use) => ['uses', use]),
    ]),
    redirect: 'manual',
  });

const view = async (releaseId: string) => json(await registry.request(`/v0/releases/${releaseId}`));
const manifestOf = async (releaseId: string) => json(await registry.request(`/v0/releases/${releaseId}/manifest`));
const page = async (as: string, draftId: string) => (await registry.request(`/drafts/${draftId}`, { as })).text();
const status = async (url: string) => {
  const { pathname } = new URL(url, 'http://localhost');
  return (await registry.request(pathname)).status;
};
const row = (releaseId: string) =>
  env.DB.prepare('select * from releases where id = ?').bind(releaseId).first<Record<string, any>>();
const declarations = async (draftId: string) =>
  (
    await env.DB.prepare(
      'select account_sub, role, uses_json, terms_version from rights_declarations where draft_id = ? order by declared_at',
    )
      .bind(draftId)
      .all<Record<string, string>>()
  ).results.map(({ uses_json, ...rest }) => ({ ...rest, uses: JSON.parse(uses_json!) }));
const permissionJobs = async (draftId: string) =>
  (
    await env.DB.prepare(
      `select id, state, progress_json from jobs where draft_id = ? and kind = 'permissions' order by created_at`,
    )
      .bind(draftId)
      .all<{ id: string; state: string; progress_json: string }>()
  ).results;

describe('ending a use of a published Release', () => {
  test('stops the downloads at once, in the same revision, and keeps the play', async () => {
    const as = 'perm-ann';
    const made = await published(as, DOWNLOAD);
    const { id } = made.release;
    const before = await manifestOf(id);
    const zip = before.distributions.originalArchive.url;
    expect(await status(zip)).toBe(200);

    expect((await save(as, made, [])).headers.get('location')).toBe(`/drafts/${made.draftId}?notice=saved`);
    expect(await status(zip)).toBe(404);
    const after = await manifestOf(id);
    expect(validateBMSReleaseManifest(after).ok).toBe(true);
    expect(after).toMatchObject({ revision: 1, releaseId: id, rights: WEB_ONLY, charts: before.charts });
    expect(after.distributions).toBeUndefined();
    expect(after.profiles[0].assets).toEqual(before.profiles[0].assets);
    expect(await status(after.profiles[0].assets[0].blob.url)).toBe(200);

    // The manifest and the row say the same, and every reader is sent to that manifest.
    const release = (await row(id))!;
    expect(JSON.parse(release.rights_json)).toEqual(after.rights);
    const detail = await view(id);
    expect(detail).toMatchObject({ revision: 1, manifestDigest: release.metadata_manifest_digest });
    expect(detail.originalArchive).toBeUndefined();
    const { pathname, search } = new URL(detail.manifestURL, 'http://localhost');
    expect(await json(await registry.request(pathname + search))).toEqual(after);
    // What was published stays readable where a catalog of then names it with its digest.
    expect((await json(await registry.request(pathname))).rights.originalDownload).toBe(true);

    expect(await declarations(made.draftId)).toEqual([
      { account_sub: as, role: 'author', terms_version: DEFAULT_TERMS_VERSION, uses: DOWNLOAD },
      { account_sub: as, role: 'author', terms_version: DEFAULT_TERMS_VERSION, uses: WEB_ONLY },
    ]);
    expect(await permissionJobs(made.draftId)).toEqual([]);
    // An update of the track starts from what is allowed now.
    const draft = await json(await registry.request(`/v0/drafts/${made.draftId}`, { as }));
    expect(draft.config.rights).toMatchObject({ webPlayback: true, originalDownload: false });
  });

  test('no longer serves the converted Release its originals, unless an add-on plays them', async () => {
    const rights = { ...DOWNLOAD, derivatives: true };
    for (const addOn of [false, true]) {
      const as = addOn ? 'perm-main' : 'perm-solo';
      const made = await published(as, rights);
      const { id } = made.release;
      const original = `/releases/${id}/files/${sha256Hex(KICK)}`;
      expect((await manifestOf(id)).profiles.map((profile: { id: string }) => profile.id)).toContain('native-original');
      expect(await status(original)).toBe(200);
      if (addOn) {
        const other = await published('perm-guest', WEB_ONLY);
        await env.DB.prepare('update drafts set add_on_release_id = ? where id = ?').bind(id, other.draftId).run();
      }
      await save(as, made, []);
      const after = await manifestOf(id);
      expect(after.profiles.map((profile: { id: string }) => profile.id)).not.toContain('native-original');
      for (const profile of after.profiles)
        for (const asset of profile.assets) if (asset.blob) expect(await status(asset.blob.url)).toBe(200);
      expect(await status(original)).toBe(addOn ? 200 : 404);
    }
  });
});

describe('allowing a use of a published Release', () => {
  test('makes the ZIP first and goes on as it was until then', async () => {
    const as = 'perm-bob';
    const made = await published(as, WEB_ONLY);
    const { id } = made.release;
    expect((await save(as, made, ['originalDownload'])).status).toBe(303);
    expect(await manifestOf(id)).toMatchObject({ rights: WEB_ONLY });
    const waiting = await page(as, made.draftId);
    expect(waiting).toContain('data-permissions-status="preparing"');
    expect(waiting).toContain('data-poll');

    await registry.runBackground();
    const after = await manifestOf(id);
    expect(validateBMSReleaseManifest(after).ok).toBe(true);
    expect(after).toMatchObject({ revision: 1, rights: DOWNLOAD });
    const { originalArchive } = await view(id);
    expect(originalArchive).toEqual(after.distributions.originalArchive);
    const download = await registry.request(originalArchive.url);
    const files = unzipSync(new Uint8Array(await download.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(['song/a.bms', 'song/kick.wav']);
    expect(new TextDecoder().decode(files['song/kick.wav'])).toBe(KICK);
    for (const file of after.sourceFiles) expect(await status(file.url)).toBe(200);
    expect(await permissionJobs(made.draftId)).toMatchObject([{ state: 'succeeded' }]);
    const draft = await json(await registry.request(`/v0/drafts/${made.draftId}`, { as }));
    expect(draft).toMatchObject({ state: 'PUBLISHED', config: { rights: { originalDownload: true } } });
    const done = await page(as, made.draftId);
    expect(done).not.toContain('data-permissions-status');
    expect(done).not.toContain('data-poll');
  });

  test('gives the ZIP the files of one prepared with the use, the compact one too', async () => {
    const converted = { ...WEB_ONLY, derivatives: true };
    const later = await published('perm-cid', converted);
    await save('perm-cid', later, ['originalDownload']);
    await registry.runBackground();
    const first = await published('perm-cod', { ...converted, originalDownload: true });
    const entries = async (releaseId: string) => {
      const { compactArchive } = await view(releaseId);
      return Object.keys(unzipSync(new Uint8Array(await (await registry.request(compactArchive.url)).arrayBuffer())));
    };
    expect(await entries(later.release.id)).toEqual(await entries(first.release.id));
  });

  test('exports for Bemuse, and ends it again', async () => {
    const as = 'perm-dee';
    const made = await published(as, { ...WEB_ONLY, derivatives: true });
    const { id } = made.release;
    await save(as, made, ['bemuseDistribution']);
    await registry.runBackground();
    const after = await manifestOf(id);
    const { manifestURL, chartIds } = after.distributions.bemuse;
    expect(chartIds).toEqual([after.charts[0].chartId]);
    expect((await json(await registry.request(manifestURL))).title).toBe(as);
    expect(await page(as, made.draftId)).toContain('Bemuse Server gets 1 chart.');

    await save(as, made, []);
    expect(await status(manifestURL)).toBe(404);
    expect((await row(id))!.bemuse_prefix).toBeNull();
    expect(await page(as, made.draftId)).not.toContain('data-bemuse-export');
  });

  test('says why Bemuse gets nothing when the sounds may not be converted', async () => {
    const as = 'perm-eve';
    const made = await published(as, WEB_ONLY);
    await save(as, made, ['bemuseDistribution']);
    await registry.runBackground();
    expect((await manifestOf(made.release.id)).rights.bemuseDistribution).toBe(true);
    expect((await row(made.release.id))!.bemuse_prefix).toBeNull();
    expect(await page(as, made.draftId)).toContain('their sounds have to be converted to Ogg');
  });

  test('is dropped when the publisher takes it back before it is ready', async () => {
    const as = 'perm-fay';
    const made = await published(as, WEB_ONLY);
    await save(as, made, ['originalDownload']);
    await save(as, made, []);
    await registry.runBackground();
    expect((await manifestOf(made.release.id)).rights).toEqual(WEB_ONLY);
    expect(await permissionJobs(made.draftId)).toMatchObject([{ state: 'cancelled' }]);
    expect(await declarations(made.draftId)).toHaveLength(3);
    // Saving the same again is no change.
    await save(as, made, []);
    expect(await declarations(made.draftId)).toHaveLength(3);
  });

  test('ends one use at once while another is prepared', async () => {
    const as = 'perm-gil';
    const made = await published(as, { ...DOWNLOAD, derivatives: true });
    await save(as, made, ['bemuseDistribution']);
    expect((await manifestOf(made.release.id)).rights).toMatchObject({
      originalDownload: false,
      bemuseDistribution: false,
    });
    await registry.runBackground();
    expect((await manifestOf(made.release.id)).rights).toMatchObject({
      originalDownload: false,
      bemuseDistribution: true,
    });
  });

  test('fails for good without a file, leaves the Release as it is and asks for an update', async () => {
    const as = 'perm-hal';
    const sound = wavText(202, 'only-hal-');
    const made = await published(as, WEB_ONLY, sound);
    await env.ARTIFACTS!.delete(`blobs/${sha256Hex(sound)}`);
    await save(as, made, ['originalDownload']);
    await registry.runBackground();
    const [job] = await permissionJobs(made.draftId);
    expect(job!.state).toBe('failed');
    expect(JSON.parse(job!.progress_json).details).toEqual(['files-missing', 'song/kick.wav']);
    expect((await manifestOf(made.release.id)).rights).toEqual(WEB_ONLY);
    const failed = await page(as, made.draftId);
    expect(failed).toContain('data-permissions-status="failed"');
    expect(failed).toContain('update the track with all of its files');
    expect(failed).not.toContain(`/jobs/${job!.id}/retry`);
    expect((await json(await registry.request(`/v0/drafts/${made.draftId}`, { as }))).state).toBe('PUBLISHED');
  });

  test('can be tried again after a passing failure', async () => {
    const as = 'perm-ida';
    const made = await published(as, WEB_ONLY);
    await save(as, made, ['originalDownload']);
    registry.state.background.splice(0);
    const [job] = await permissionJobs(made.draftId);
    await env.DB.prepare(`update jobs set state = 'failed' where id = ?`).bind(job!.id).run();
    expect(await page(as, made.draftId)).toContain(`/jobs/${job!.id}/retry`);
    const retried = await registry.request(`/jobs/${job!.id}/retry`, { method: 'POST', as, redirect: 'manual' });
    expect(retried.status).toBe(303);
    await registry.runBackground();
    expect((await manifestOf(made.release.id)).rights).toEqual(DOWNLOAD);
  });
});

describe('who may change the uses, and when', () => {
  test('refuses others, changed terms and a Release taken down', async () => {
    const as = 'perm-jon';
    const made = await published(as, DOWNLOAD);
    await registry.artistOf('perm-other');
    expect((await save('perm-other', made, [])).status).toBe(404);
    expect((await save(as, made, [], '2020-01-01')).headers.get('location')).toBe(
      `/drafts/${made.draftId}?notice=stale`,
    );
    expect((await manifestOf(made.release.id)).rights).toEqual(DOWNLOAD);
    await registry.request(`/v0/releases/${made.release.id}/yank`, { method: 'POST', as, json: {} });
    expect((await save(as, made, [])).status).toBe(409);
  });

  test('lets a Release on hold end a use, and not gain one', async () => {
    const as = 'perm-kim';
    const made = await published(as, DOWNLOAD);
    const filed = await registry.request('/v0/reports', {
      method: 'POST',
      as: 'perm-reporter',
      key: steps.key(),
      json: { releaseId: made.release.id, category: 'rights', details: 'Mine.', ...RIGHTS_REPORT },
    });
    expect(filed.status).toBe(201);
    const { id } = (await filed.json()) as { id: string };
    const held = await registry.request(`/v0/admin/reports/${id}/decision`, {
      method: 'POST',
      as: MODERATOR,
      json: { decision: 'hold' },
    });
    expect(held.status).toBe(200);
    expect((await save(as, made, ['originalDownload', 'bemuseDistribution'])).status).toBe(409);
    expect((await save(as, made, [])).status).toBe(303);
    expect(JSON.parse((await row(made.release.id))!.rights_json)).toEqual(WEB_ONLY);
  });

  test('offers what may change and says why the rest may not', async () => {
    const as = 'perm-lee';
    const made = await published(as, DOWNLOAD);
    const shown = await page(as, made.draftId);
    const form = /<form[^>]*data-permissions-form[^]*?<\/form>/.exec(shown.replaceAll('\n', ' '))![0];
    const box = (use: string) => new RegExp(`<input[^>]*value="${use}"[^>]*>`).exec(form)![0];
    expect(box('originalDownload')).toContain('checked');
    for (const use of ['originalDownload', 'bemuseDistribution']) expect(box(use)).not.toContain('disabled');
    for (const use of ['webPlayback', 'derivatives']) expect(box(use)).toContain('disabled');
    // The list of uses a registration is made with is not shown a second time.
    expect(shown.match(/value="originalDownload"/g)).toHaveLength(1);
    expect(shown).not.toContain('how you allow this track to be used');
    expect(form).toContain('To stop access, set the visibility to Private.');
    expect(form).toContain('Files people already downloaded stay with them.');
  });
});
