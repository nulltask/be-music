import { validateBMSLibraryCatalog } from '@be-music/registry-schema';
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
const BEMUSE = { ...WEB_ONLY, derivatives: true, bemuseDistribution: true };
let keys = 0;
const key = () => `compilation-${(keys += 1)}`;

/** A published Release of `as` titled `title`, after the outbox ran. */
async function published(
  as: string,
  title: string,
  options: {
    visibility?: string;
    rights?: typeof WEB_ONLY;
    files?: Record<string, string>;
    distributionId?: string;
    compilationId?: string;
  } = {},
) {
  const draft = await steps.readyDraft(as, {
    ...(options.compilationId === undefined ? {} : { compilationId: options.compilationId }),
    rights: options.rights ?? WEB_ONLY,
    config: { track: { title, artist: as } },
    ...(options.files === undefined ? {} : { files: options.files }),
    ...(options.distributionId === undefined ? {} : { distributionId: options.distributionId }),
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: options.visibility ?? 'public' },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  await registry.runBackground();
  return json(response);
}

async function createCompilation(as: string, slug: string, extra: object = {}) {
  const response = await registry.request('/v0/compilations', {
    method: 'POST',
    as,
    key: key(),
    json: { ownerPublisherId: await registry.artistOf(as), slug, title: `${slug} title`, ...extra },
  });
  if (response.status !== 201) throw new Error(`create: ${response.status} ${await response.text()}`);
  return json(response);
}

const editDraft = (as: string, id: string, generation: number, patch: object) =>
  registry.request(`/v0/compilations/${id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': `"${generation}"` },
    json: patch,
  });

const publishEdition = async (as: string, id: string, generation: number) => {
  const response = await registry.request(`/v0/compilations/${id}/publish`, {
    method: 'POST',
    as,
    key: key(),
    headers: { 'if-match': `"${generation}"` },
  });
  await registry.runBackground();
  return response;
};

const entriesOf = (catalog: Record<string, any>) =>
  catalog.entries.map((entry: { releaseId: string; position: number }) => [entry.position, entry.releaseId]);

describe('Compilations', () => {
  test('an Edition fixes its entries, and takedowns and revoked permissions hide them', async () => {
    const own = await published('comp-ann', 'Own One');
    const hidden = await published('comp-ann', 'Own Hidden', { visibility: 'unlisted' });
    const theirs = await published('comp-ben', 'Theirs');
    const compilation = await createCompilation('comp-ann', 'starter-pack');
    expect(compilation).toMatchObject({ state: 'draft', currentEdition: null, catalogURL: null });
    // Nothing is listed before the first Edition, and only editors see the draft.
    expect((await registry.request(`/v0/compilations/${compilation.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/catalogs/compilation/${compilation.id}`)).status).toBe(404);
    const draft = await registry.request(`/v0/compilations/${compilation.id}/draft`, { as: 'comp-ann' });
    expect(draft.headers.get('etag')).toBe('"1"');
    expect(await json(draft)).toMatchObject({ generation: 1, entries: [], visibility: 'public' });

    // Another Publisher's Release needs its permission, and an unlisted one stays out of a public Compilation.
    const refused = await editDraft('comp-ann', compilation.id, 1, {
      entries: [{ releaseId: own.id }, { releaseId: theirs.id }, { releaseId: hidden.id }],
    });
    expect(refused.status).toBe(409);
    expect(await json(refused)).toMatchObject({
      code: 'entry-not-allowed',
      issues: [{ path: '/entries/1/releaseId' }, { path: '/entries/2/releaseId' }],
    });
    const notTheirs = await registry.request(`/v0/releases/${theirs.id}/compilation-grants/${compilation.id}`, {
      method: 'PUT',
      as: 'comp-ann',
    });
    expect(notTheirs.status).toBe(404);
    const granted = await registry.request(`/v0/releases/${theirs.id}/compilation-grants/${compilation.id}`, {
      method: 'PUT',
      as: 'comp-ben',
    });
    expect(await json(granted)).toMatchObject({ scope: 'specific_compilation', compilationId: compilation.id });
    await registry.runBackground();
    const grants = await json(
      await registry.request(`/v0/releases/${theirs.id}/compilation-grants`, { as: 'comp-ben' }),
    );
    expect(grants.items).toHaveLength(1);

    const edited = await editDraft('comp-ann', compilation.id, 1, {
      title: 'Starter Pack',
      entries: [{ releaseId: theirs.id }, { releaseId: own.id }],
    });
    expect(edited.status).toBe(200);
    expect(edited.headers.get('etag')).toBe('"2"');
    // An edit from an older read is refused.
    expect((await editDraft('comp-ann', compilation.id, 1, { title: 'Stale' })).status).toBe(409);
    // Only owners, admins and the Artist publish; a non-member cannot even see the draft.
    expect((await publishEdition('comp-ben', compilation.id, 2)).status).toBe(404);

    const publishing = await publishEdition('comp-ann', compilation.id, 2);
    expect(publishing.status).toBe(201);
    const first = await json(publishing);
    expect(first).toMatchObject({ state: 'published', title: 'Starter Pack', currentEdition: { revision: 1 } });
    const catalogResponse = await registry.request(`/v0/catalogs/compilation/${compilation.id}`);
    const catalog = await json(catalogResponse);
    expect(validateBMSLibraryCatalog(catalog)).toMatchObject({ ok: true });
    expect(catalog).toMatchObject({
      target: { type: 'compilation', id: compilation.id, name: 'Starter Pack' },
      revision: 1,
      editionId: first.currentEdition.id,
    });
    expect(entriesOf(catalog)).toEqual([
      [0, theirs.id],
      [1, own.id],
    ]);
    const search = await json(await registry.request('/v0/compilations?q=STARTER'));
    expect(search.items.map((item: { id: string }) => item.id)).toEqual([compilation.id]);

    // A later Release of the same Distribution does not replace the entry: the Edition stays fixed.
    const later = await published('comp-ann', 'Own Two', { distributionId: own.distributionId });
    expect(later.revision).toBe(2);
    expect(entriesOf(await json(await registry.request(`/v0/catalogs/compilation/${compilation.id}`)))).toEqual([
      [0, theirs.id],
      [1, own.id],
    ]);
    const edition = await registry.request(`/v0/compilations/${compilation.id}/editions/1`);
    const editionETag = edition.headers.get('etag')!;
    expect((await json(edition)).entries.every((entry: { available: boolean }) => entry.available)).toBe(true);

    // Revoking the permission hides the entry from the catalog and the Edition, without changing the Edition.
    const revoked = await registry.request(`/v0/releases/${theirs.id}/compilation-grants/${compilation.id}`, {
      method: 'DELETE',
      as: 'comp-ben',
    });
    expect(revoked.status).toBe(204);
    await registry.runBackground();
    const afterRevoke = await json(await registry.request(`/v0/catalogs/compilation/${compilation.id}`));
    expect(entriesOf(afterRevoke)).toEqual([[1, own.id]]);
    expect(afterRevoke.revision).toBe(1);
    const revokedEdition = await registry.request(`/v0/compilations/${compilation.id}/editions/1`);
    expect(revokedEdition.headers.get('etag')).not.toBe(editionETag);
    const revokedBody = await json(revokedEdition);
    expect(revokedBody.digest).toBe(first.currentEdition.digest);
    expect(revokedBody.entries[0]).toEqual({ position: 0, releaseId: theirs.id, chartIds: null, available: false });

    // A takedown hides the Release as well.
    await registry.request(`/v0/releases/${own.id}/yank`, { method: 'POST', as: 'comp-ann', json: {} });
    await registry.runBackground();
    expect((await json(await registry.request(`/v0/catalogs/compilation/${compilation.id}`))).entries).toEqual([]);

    // A new Edition leaves the earlier one readable.
    const second = await editDraft('comp-ann', compilation.id, 2, { entries: [{ releaseId: later.id }] });
    expect(second.status).toBe(200);
    expect((await publishEdition('comp-ann', compilation.id, 3)).status).toBe(201);
    const latest = await json(await registry.request(`/v0/catalogs/compilation/${compilation.id}`));
    expect(latest.revision).toBe(2);
    expect(entriesOf(latest)).toEqual([[0, later.id]]);
    expect((await registry.request(`/v0/compilations/${compilation.id}/editions/1`)).status).toBe(200);

    // Taking the Compilation down removes its catalogs and Editions, not its Releases.
    const yanked = await registry.request(`/v0/compilations/${compilation.id}/yank`, {
      method: 'POST',
      as: 'comp-ann',
    });
    expect(await json(yanked)).toMatchObject({ state: 'yanked' });
    await registry.runBackground();
    expect((await registry.request(`/v0/catalogs/compilation/${compilation.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/compilations/${compilation.id}/editions/2`)).status).toBe(404);
    expect((await registry.request(new URL(later.manifestURL).pathname)).status).toBe(200);
  });

  test('a permission for all public Compilations, and unlisted Compilations', async () => {
    const theirs = await published('pub-ben', 'Shared');
    const own = await published('pub-ann', 'Own Unlisted', { visibility: 'unlisted' });
    await registry.request(`/v0/releases/${theirs.id}/compilation-grants/public`, { method: 'PUT', as: 'pub-ben' });
    const listed = await createCompilation('pub-ann', 'public-list');
    expect((await editDraft('pub-ann', listed.id, 1, { entries: [{ releaseId: theirs.id }] })).status).toBe(200);
    // The permission covers public Compilations only, and an unlisted Compilation may list its owner's unlisted Release.
    const unlisted = await createCompilation('pub-ann', 'unlisted-list', { visibility: 'unlisted' });
    const refused = await editDraft('pub-ann', unlisted.id, 1, { entries: [{ releaseId: theirs.id }] });
    expect(refused.status).toBe(409);
    expect((await editDraft('pub-ann', unlisted.id, 1, { entries: [{ releaseId: own.id }] })).status).toBe(200);
    expect((await publishEdition('pub-ann', unlisted.id, 2)).status).toBe(201);
    expect((await json(await registry.request(`/v0/catalogs/compilation/${unlisted.id}`))).entries).toHaveLength(1);
    expect((await json(await registry.request('/v0/compilations?q=unlisted-list'))).items).toEqual([]);
    // Making the listing Compilation unlisted would drop the shared Release.
    const toUnlisted = await editDraft('pub-ann', listed.id, 2, { visibility: 'unlisted' });
    expect(toUnlisted.status).toBe(409);
  });

  test('a Bemuse catalog keeps the selected charts', async () => {
    const second = TEST_CHART.replace('#TITLE Song', '#TITLE Song [Another]');
    const release = await published('bcomp-ann', 'Two Charts', {
      rights: BEMUSE,
      files: { 'song/a.bms': TEST_CHART, 'song/b.bms': second, 'song/kick.wav': 'RIFF' },
    });
    const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
    const chart = manifest.charts.find((entry: { sourcePath: string }) => entry.sourcePath.endsWith('b.bms'));
    const compilation = await createCompilation('bcomp-ann', 'bemuse-pick');
    const edited = await editDraft('bcomp-ann', compilation.id, 1, {
      entries: [{ releaseId: release.id, chartIds: [chart.chartId] }],
    });
    expect(edited.status).toBe(200);
    const unknown = await editDraft('bcomp-ann', compilation.id, 2, {
      entries: [{ releaseId: release.id, chartIds: [release.id] }],
    });
    expect(await json(unknown)).toMatchObject({ issues: [{ path: '/entries/0/chartIds/0' }] });
    expect((await publishEdition('bcomp-ann', compilation.id, 2)).status).toBe(201);
    const native = await json(await registry.request(`/v0/catalogs/compilation/${compilation.id}`));
    expect(native.entries[0].chartIds).toEqual([chart.chartId]);
    expect(native.entries[0].charts).toEqual([expect.objectContaining({ chartId: chart.chartId })]);
    const bemuse = await json(await registry.request(`/bemuse/compilations/${compilation.id}/index.json`));
    expect(bemuse.songs).toHaveLength(1);
    expect(bemuse.songs[0].charts.map((entry: { md5: string }) => entry.md5)).toEqual([chart.md5]);
  });
});

describe('registering for a Compilation', () => {
  test('a draft started from a Compilation joins its draft once published', async () => {
    const compilation = await createCompilation('reg-org', 'reg-pack', { visibility: 'public' });
    const read = async () =>
      json(await registry.request(`/v0/compilations/${compilation.id}/draft`, { as: 'reg-org' }));
    const before = await read();

    const first = await published('reg-org', 'Joined One', { compilationId: compilation.id });
    const second = await published('reg-org', 'Joined Two', { compilationId: compilation.id });
    // A private Release is in no Compilation, and an unlisted one stays out of a public Compilation.
    await published('reg-org', 'Private', { compilationId: compilation.id, visibility: 'private' });
    await published('reg-org', 'Unlisted', { compilationId: compilation.id, visibility: 'unlisted' });
    const after = await read();
    expect(after.entries.map((entry: { releaseId: string }) => entry.releaseId)).toEqual([first.id, second.id]);
    expect(after.generation).toBe(before.generation + 2);

    const started = await steps.scannedDraft('reg-org', { compilationId: compilation.id });
    const draft = await json(await registry.request(`/v0/drafts/${started.id}`, { as: 'reg-org' }));
    expect(draft.compilation).toEqual({ id: compilation.id, slug: 'reg-pack', title: 'reg-pack title' });
  });

  test("a draft cannot join another Publisher's Compilation", async () => {
    const compilation = await createCompilation('reg-owner', 'reg-other');
    const response = await registry.request('/v0/drafts', {
      method: 'POST',
      as: 'reg-stranger',
      key: key(),
      json: { publisherId: await registry.artistOf('reg-stranger'), compilationId: compilation.id },
    });
    expect(response.status).toBe(404);
  });
});

describe('subscriptions', () => {
  test('subscribe idempotently, list and unsubscribe', async () => {
    const artistId = await registry.artistOf('sub-ann');
    const path = `/v0/me/subscriptions/artist/${artistId}`;
    expect((await registry.request(path, { method: 'PUT' })).status).toBe(401);
    expect(
      (await registry.request(path, { method: 'PUT', as: 'sub-ben', headers: { 'x-test-guest': '1' } })).status,
    ).toBe(403);
    const first = await registry.request(path, { method: 'PUT', as: 'sub-ben' });
    expect(first.status).toBe(201);
    expect(await json(first)).toMatchObject({ type: 'artist', id: artistId, name: 'SUB-ANN' });
    expect((await registry.request(path, { method: 'PUT', as: 'sub-ben' })).status).toBe(200);
    const unlisted = await createCompilation('sub-ann', 'sub-unlisted', { visibility: 'unlisted' });
    expect(
      (await registry.request(`/v0/me/subscriptions/compilation/${unlisted.id}`, { method: 'PUT', as: 'sub-ben' }))
        .status,
    ).toBe(404);
    expect(
      (await registry.request(`/v0/me/subscriptions/user/${artistId}`, { method: 'PUT', as: 'sub-ben' })).status,
    ).toBe(404);
    const list = await json(await registry.request('/v0/me/subscriptions', { as: 'sub-ben' }));
    expect(list.items).toEqual([expect.objectContaining({ type: 'artist', id: artistId })]);
    expect(list.items[0].catalogURL).toMatch(new RegExp(`/v0/catalogs/artist/${artistId}$`));
    expect((await registry.request(path, { method: 'DELETE', as: 'sub-ben' })).status).toBe(204);
    expect((await registry.request(path, { method: 'DELETE', as: 'sub-ben' })).status).toBe(204);
    expect((await json(await registry.request('/v0/me/subscriptions', { as: 'sub-ben' }))).items).toEqual([]);
  });
});
