import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { zipSync } from 'fflate';
import type { Env } from './env.ts';
import { draftSteps, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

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
const chart = (title: string) => `#TITLE ${title}\n#ARTIST Ann\n#WAV01 kick.wav\n#00111:01\n#00118:01`;
const FILES = {
  'song/n.bms': chart('Rain [NORMAL]'),
  'song/h.bms': chart('Rain [HYPER]'),
  'song/kick.wav': wavText(202, 'k'),
};

async function published(as: string, visibility: 'public' | 'unlisted' | 'private' = 'public') {
  const draft = await steps.readyDraft(as, { rights: WEB_ONLY, files: FILES });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  expect(response.status).toBe(201);
  await registry.runBackground();
  return { draftId: draft.id, release: await json(response) };
}

async function startUpdate(as: string, draftId: string): Promise<string> {
  const response = await registry.request(`/drafts/${draftId}/update`, { method: 'POST', as, redirect: 'manual' });
  expect(response.status).toBe(303);
  return response.headers.get('location')!.split('/').at(-1)!;
}

const draftOf = async (as: string, id: string) => json(await registry.request(`/v0/drafts/${id}`, { as }));
const uploadsOf = async (as: string, id: string) =>
  (await json(await registry.request(`/v0/drafts/${id}/uploads`, { as }))).items as Record<string, any>[];
const page = async (as: string, id: string) => (await registry.request(`/drafts/${id}`, { as })).text();
const post = (as: string, path: string, body: Record<string, string> = {}) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(body), redirect: 'manual' });
const remove = (as: string, id: string, uploads: unknown) =>
  registry.request(`/v0/drafts/${id}/upload-removals`, { method: 'POST', as, json: { uploads } });

async function send(as: string, id: string, files: Record<string, string>) {
  const body = zipSync(
    Object.fromEntries(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)])),
    { level: 0 },
  );
  const response = await registry.request(`/v0/drafts/${id}/upload-bundles`, {
    method: 'POST',
    as,
    headers: { 'content-length': String(body.length) },
    body,
  });
  expect(response.status).toBe(201);
}

async function check(as: string, id: string) {
  const { generation } = await draftOf(as, id);
  expect((await post(as, `/drafts/${id}/commit`, { generation: String(generation) })).status).toBe(303);
  await registry.runBackground();
}

describe('the files of an update', () => {
  test('start as those of the published release, and only what changed is sent', async () => {
    const { draftId, release } = await published('carry-ann');
    const before = await uploadsOf('carry-ann', draftId);
    const id = await startUpdate('carry-ann', draftId);
    const uploads = await uploadsOf('carry-ann', id);
    expect(uploads.map((upload) => [upload.path, upload.state])).toEqual([
      ['song/h.bms', 'completed'],
      ['song/kick.wav', 'completed'],
      ['song/n.bms', 'completed'],
    ]);
    // The browser tells a file that changed since its first upload by that upload's time.
    expect(uploads.map((upload) => upload.createdAt)).toEqual(before.map((upload) => upload.createdAt));
    expect(await draftOf('carry-ann', id)).toMatchObject({ state: 'UPLOADING', generation: 1 });
    expect(await page('carry-ann', id)).toContain('Nothing has changed yet.');
    // Starting again resumes the draft and adds nothing twice.
    expect(await startUpdate('carry-ann', draftId)).toBe(id);
    expect(await uploadsOf('carry-ann', id)).toHaveLength(3);

    await send('carry-ann', id, { 'song/h.bms': chart('Rain [HYPER] fixed') });
    await check('carry-ann', id);
    expect(await draftOf('carry-ann', id)).toMatchObject({ state: 'SCANNED' });
    const { report } = await json(await registry.request(`/v0/drafts/${id}/scan-report`, { as: 'carry-ann' }));
    expect(report.charts).toHaveLength(2);
    expect(report.charts.every((entry: any) => entry.resolutionComplete)).toBe(true);
    const html = await page('carry-ann', id);
    expect(html).toContain('data-update-changes');
    expect(html).toContain('2 → 2');
    expect(html).not.toContain('data-removed-charts');
    // The role is asked for again, beside the one chosen before.
    expect(html).toContain('For revision 1, you chose “I created this track”.');
    expect(html).not.toMatch(/name="role"[^>]*\schecked/);

    // The published release is as it was.
    const manifest = await json(await registry.request(`/v0/releases/${release.id}/manifest`));
    expect(manifest.revision).toBe(1);
  });

  test('leaving files out removes them together and warns about the charts', async () => {
    const { draftId } = await published('carry-bob');
    const id = await startUpdate('carry-bob', draftId);
    const uploads = await uploadsOf('carry-bob', id);
    const gone = uploads.find((upload) => upload.path === 'song/h.bms')!.id;
    const foreign = (await uploadsOf('carry-bob', draftId))[0]!.id;

    expect((await remove('carry-bob', id, [gone, foreign])).status).toBe(404);
    expect((await remove('carry-stranger', id, [gone])).status).toBe(404);
    expect((await remove('carry-bob', id, [])).status).toBe(422);
    expect(await uploadsOf('carry-bob', id)).toHaveLength(3);
    expect((await remove('carry-bob', draftId, [foreign])).status).toBe(409);

    expect((await remove('carry-bob', id, [gone])).status).toBe(204);
    // A retry finds it gone already.
    expect((await remove('carry-bob', id, [gone])).status).toBe(204);
    expect(await uploadsOf('carry-bob', id)).toHaveLength(2);
    await check('carry-bob', id);
    const html = await page('carry-bob', id);
    expect(html).toContain('1 chart from revision 1 won’t be in this update');
    expect(html).toContain('Rain [HYPER]');
    expect(html).toContain('2 → 1');
  });

  test('an update without files offers those of the release', async () => {
    const { draftId } = await published('carry-cat');
    const id = await startUpdate('carry-cat', draftId);
    await remove(
      'carry-cat',
      id,
      (await uploadsOf('carry-cat', id)).map((upload) => upload.id),
    );
    expect(await draftOf('carry-cat', id)).toMatchObject({ state: 'DRAFT' });
    expect(await page('carry-cat', id)).toContain(`/drafts/${id}/files/carry`);
    expect((await post('carry-stranger', `/drafts/${id}/files/carry`)).status).toBe(404);
    expect((await post('carry-cat', `/drafts/${id}/files/carry`)).status).toBe(303);
    expect(await uploadsOf('carry-cat', id)).toHaveLength(3);
    // A draft with files keeps them.
    expect((await post('carry-cat', `/drafts/${id}/files/carry`)).status).toBe(303);
    expect(await uploadsOf('carry-cat', id)).toHaveLength(3);
  });
});

describe('the publication settings of an update', () => {
  const checkedVisibility = (html: string) =>
    [...html.matchAll(/<input(?=[^>]*name="releaseVisibility")(?=[^>]*\schecked)[^>]*value="(\w+)"/g)].map(
      ([, value]) => value,
    );
  const packageAllowed = (html: string) => /<input(?=[^>]*name="publicPackageAllowed")[^>]*\schecked/.test(html);
  /** The registration of an update with one changed chart. */
  async function changedUpdate(as: string, draftId: string) {
    const id = await startUpdate(as, draftId);
    await send(as, id, { 'song/h.bms': chart('Rain [HYPER] fixed') });
    await check(as, id);
    expect(await draftOf(as, id)).toMatchObject({ state: 'SCANNED' });
    return id;
  }

  test.each(['private', 'unlisted', 'public'] as const)('start from a %s release', async (visibility) => {
    const as = `settings-${visibility}`;
    const { draftId } = await published(as, visibility);
    const id = await changedUpdate(as, draftId);
    expect(checkedVisibility(await page(as, id))).toEqual([visibility]);
    // Only a registration the author sent holds a visibility: the sweeps prepare and keep a draft by it.
    expect((await draftOf(as, id)).config).not.toHaveProperty('releaseVisibility');
  });

  test('follow a change made to the release after the update began, until the author sends their own', async () => {
    const as = 'settings-later';
    const { draftId, release } = await published(as);
    const id = await changedUpdate(as, draftId);
    const changed = await registry.request(`/v0/releases/${release.id}/visibility`, {
      method: 'PUT',
      as,
      json: { visibility: 'private' },
    });
    expect(changed.status).toBe(200);
    expect(checkedVisibility(await page(as, id))).toEqual(['private']);

    const { generation, rights } = await draftOf(as, id);
    const sent = await post(as, `/drafts/${id}/settings`, {
      generation: String(generation),
      intent: 'save',
      role: 'author',
      uses: 'webPlayback',
      termsVersion: rights.termsVersion,
      releaseVisibility: 'unlisted',
    });
    expect(sent.status).toBe(303);
    expect(checkedVisibility(await page(as, id))).toEqual(['unlisted']);
  });

  test('stay as they were when the release was taken down', async () => {
    const as = 'settings-down';
    const { draftId, release } = await published(as, 'private');
    const id = await changedUpdate(as, draftId);
    const down = await post(as, `/drafts/${draftId}/take-down`, { releaseId: release.id, confirm: 'yes' });
    expect(down.status).toBe(303);
    expect(checkedVisibility(await page(as, id))).toEqual(['private']);
  });

  test('keep the permission for public Packages and the add-on policy', async () => {
    const as = 'settings-options';
    const { draftId, release } = await published(as);
    const before = await changedUpdate(as, draftId);
    expect(packageAllowed(await page(as, before))).toBe(false);
    const changed = await post(as, `/drafts/${draftId}/visibility`, {
      releaseId: release.id,
      visibility: 'public',
      editPublicSettings: 'yes',
      publicPackageAllowed: 'yes',
      addOnPolicy: 'closed',
    });
    expect(changed.status).toBe(303);
    const html = await page(as, before);
    expect(packageAllowed(html)).toBe(true);
    expect(html).toMatch(/name="addOnPolicy"[^]*?value="closed" selected/);
    const grants = await json(await registry.request(`/v0/releases/${release.id}/package-grants`, { as }));
    expect(grants.items).toHaveLength(1);
  });

  test('a first registration starts as public, without the permission for Packages', async () => {
    const as = 'settings-first';
    const draft = await steps.readyDraft(as, { rights: WEB_ONLY, files: FILES });
    const html = await page(as, draft.id);
    expect(checkedVisibility(html)).toEqual(['public']);
    expect(packageAllowed(html)).toBe(false);
  });
});
