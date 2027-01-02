import { validateBMSLibraryCatalog } from '@be-music/registry-schema';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings, wavText } from './test-support/support.ts';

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
const key = () => `package-${(keys += 1)}`;

/** A published Release of `as` titled `title`, after the outbox ran. */
async function published(
  as: string,
  title: string,
  options: {
    visibility?: string;
    rights?: typeof WEB_ONLY;
    files?: Record<string, string>;
    distributionId?: string;
    packageId?: string;
  } = {},
) {
  const draft = await steps.readyDraft(as, {
    ...(options.packageId === undefined ? {} : { packageId: options.packageId }),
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

async function createPackage(as: string, slug: string, extra: object = {}) {
  const response = await registry.request('/v0/packages', {
    method: 'POST',
    as,
    key: key(),
    json: { ownerPublisherId: await registry.artistOf(as), slug, title: `${slug} title`, ...extra },
  });
  if (response.status !== 201) throw new Error(`create: ${response.status} ${await response.text()}`);
  return json(response);
}

const editDraft = (as: string, id: string, generation: number, patch: object) =>
  registry.request(`/v0/packages/${id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': `"${generation}"` },
    json: patch,
  });

const publishEdition = async (as: string, id: string, generation: number) => {
  const response = await registry.request(`/v0/packages/${id}/publish`, {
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

describe('Packages', () => {
  test('an Edition fixes its entries, and takedowns and revoked permissions hide them', async () => {
    const own = await published('comp-ann', 'Own One');
    const hidden = await published('comp-ann', 'Own Hidden', { visibility: 'unlisted' });
    const theirs = await published('comp-ben', 'Theirs');
    const pkg = await createPackage('comp-ann', 'starter-pack');
    expect(pkg).toMatchObject({ state: 'draft', currentEdition: null, catalogURL: null });
    // Nothing is listed before the first Edition, and only editors see the draft.
    expect((await registry.request(`/v0/packages/${pkg.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/catalogs/package/${pkg.id}`)).status).toBe(404);
    const draft = await registry.request(`/v0/packages/${pkg.id}/draft`, { as: 'comp-ann' });
    expect(draft.headers.get('etag')).toBe('"1"');
    expect(await json(draft)).toMatchObject({ generation: 1, entries: [], visibility: 'public' });

    // Another Publisher's Release needs its permission, and an unlisted one stays out of a public Package.
    const refused = await editDraft('comp-ann', pkg.id, 1, {
      entries: [{ releaseId: own.id }, { releaseId: theirs.id }, { releaseId: hidden.id }],
    });
    expect(refused.status).toBe(409);
    expect(await json(refused)).toMatchObject({
      code: 'entry-not-allowed',
      issues: [{ path: '/entries/1/releaseId' }, { path: '/entries/2/releaseId' }],
    });
    const notTheirs = await registry.request(`/v0/releases/${theirs.id}/package-grants/${pkg.id}`, {
      method: 'PUT',
      as: 'comp-ann',
    });
    expect(notTheirs.status).toBe(404);
    const granted = await registry.request(`/v0/releases/${theirs.id}/package-grants/${pkg.id}`, {
      method: 'PUT',
      as: 'comp-ben',
    });
    expect(await json(granted)).toMatchObject({ scope: 'specific_package', packageId: pkg.id });
    await registry.runBackground();
    const grants = await json(await registry.request(`/v0/releases/${theirs.id}/package-grants`, { as: 'comp-ben' }));
    expect(grants.items).toHaveLength(1);

    const edited = await editDraft('comp-ann', pkg.id, 1, {
      title: 'Starter Pack',
      entries: [{ releaseId: theirs.id }, { releaseId: own.id }],
    });
    expect(edited.status).toBe(200);
    expect(edited.headers.get('etag')).toBe('"2"');
    // An edit from an older read is refused.
    expect((await editDraft('comp-ann', pkg.id, 1, { title: 'Stale' })).status).toBe(409);
    // Only owners, admins and the Artist publish; a non-member cannot even see the draft.
    expect((await publishEdition('comp-ben', pkg.id, 2)).status).toBe(404);

    const publishing = await publishEdition('comp-ann', pkg.id, 2);
    expect(publishing.status).toBe(201);
    const first = await json(publishing);
    expect(first).toMatchObject({ state: 'published', title: 'Starter Pack', currentEdition: { revision: 1 } });
    const catalogResponse = await registry.request(`/v0/catalogs/package/${pkg.id}`);
    const catalog = await json(catalogResponse);
    expect(validateBMSLibraryCatalog(catalog)).toMatchObject({ ok: true });
    expect(catalog).toMatchObject({
      target: { type: 'package', id: pkg.id, name: 'Starter Pack' },
      revision: 1,
      editionId: first.currentEdition.id,
    });
    expect(entriesOf(catalog)).toEqual([
      [0, theirs.id],
      [1, own.id],
    ]);
    const search = await json(await registry.request('/v0/packages?q=STARTER'));
    expect(search.items.map((item: { id: string }) => item.id)).toEqual([pkg.id]);

    // A later Release of the same Distribution does not replace the entry: the Edition stays fixed.
    const later = await published('comp-ann', 'Own Two', { distributionId: own.distributionId });
    expect(later.revision).toBe(2);
    expect(entriesOf(await json(await registry.request(`/v0/catalogs/package/${pkg.id}`)))).toEqual([
      [0, theirs.id],
      [1, own.id],
    ]);
    const edition = await registry.request(`/v0/packages/${pkg.id}/editions/1`);
    const editionETag = edition.headers.get('etag')!;
    expect((await json(edition)).entries.every((entry: { available: boolean }) => entry.available)).toBe(true);

    // Revoking the permission hides the entry from the catalog and the Edition, without changing the Edition.
    const revoked = await registry.request(`/v0/releases/${theirs.id}/package-grants/${pkg.id}`, {
      method: 'DELETE',
      as: 'comp-ben',
    });
    expect(revoked.status).toBe(204);
    await registry.runBackground();
    const afterRevoke = await json(await registry.request(`/v0/catalogs/package/${pkg.id}`));
    expect(entriesOf(afterRevoke)).toEqual([[1, own.id]]);
    expect(afterRevoke.revision).toBe(1);
    const revokedEdition = await registry.request(`/v0/packages/${pkg.id}/editions/1`);
    expect(revokedEdition.headers.get('etag')).not.toBe(editionETag);
    const revokedBody = await json(revokedEdition);
    expect(revokedBody.digest).toBe(first.currentEdition.digest);
    expect(revokedBody.entries[0]).toEqual({ position: 0, releaseId: theirs.id, chartIds: null, available: false });

    // A takedown hides the Release as well.
    await registry.request(`/v0/releases/${own.id}/yank`, { method: 'POST', as: 'comp-ann', json: {} });
    await registry.runBackground();
    expect((await json(await registry.request(`/v0/catalogs/package/${pkg.id}`))).entries).toEqual([]);

    // A new Edition leaves the earlier one readable.
    const second = await editDraft('comp-ann', pkg.id, 2, { entries: [{ releaseId: later.id }] });
    expect(second.status).toBe(200);
    expect((await publishEdition('comp-ann', pkg.id, 3)).status).toBe(201);
    const latest = await json(await registry.request(`/v0/catalogs/package/${pkg.id}`));
    expect(latest.revision).toBe(2);
    expect(entriesOf(latest)).toEqual([[0, later.id]]);
    expect((await registry.request(`/v0/packages/${pkg.id}/editions/1`)).status).toBe(200);

    // Made private, it keeps its Editions to its members until it is made public again.
    const visibility = (value: string, as = 'comp-ann') =>
      registry.request(`/v0/packages/${pkg.id}/visibility`, { method: 'PUT', as, json: { visibility: value } });
    expect((await visibility('private', 'comp-ben')).status).toBe(403);
    expect(await json(await visibility('private'))).toMatchObject({ visibility: 'private', state: 'published' });
    await registry.runBackground();
    expect((await registry.request(`/v0/catalogs/package/${pkg.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/packages/${pkg.id}/editions/2`)).status).toBe(404);
    expect((await registry.request(`/v0/packages/${pkg.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/packages/${pkg.id}`, { as: 'comp-ann' })).status).toBe(200);
    expect((await visibility('secret')).status).toBe(422);
    expect(await json(await visibility('public'))).toMatchObject({ visibility: 'public' });
    await registry.runBackground();
    expect(entriesOf(await json(await registry.request(`/v0/catalogs/package/${pkg.id}`)))).toEqual([[0, later.id]]);

    // Taking the Package down removes its catalogs and Editions, not its Releases.
    const yanked = await registry.request(`/v0/packages/${pkg.id}/yank`, {
      method: 'POST',
      as: 'comp-ann',
    });
    expect(await json(yanked)).toMatchObject({ state: 'yanked' });
    await registry.runBackground();
    expect((await registry.request(`/v0/catalogs/package/${pkg.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/packages/${pkg.id}/editions/2`)).status).toBe(404);
    expect((await registry.request(new URL(later.manifestURL).pathname)).status).toBe(200);
  });

  test('a permission for all public Packages, and unlisted Packages', async () => {
    const theirs = await published('pub-ben', 'Shared');
    const own = await published('pub-ann', 'Own Unlisted', { visibility: 'unlisted' });
    await registry.request(`/v0/releases/${theirs.id}/package-grants/public`, { method: 'PUT', as: 'pub-ben' });
    const listed = await createPackage('pub-ann', 'public-list');
    expect((await editDraft('pub-ann', listed.id, 1, { entries: [{ releaseId: theirs.id }] })).status).toBe(200);
    // The permission covers public Packages only, and an unlisted Package may list its owner's unlisted Release.
    const unlisted = await createPackage('pub-ann', 'unlisted-list', { visibility: 'unlisted' });
    const refused = await editDraft('pub-ann', unlisted.id, 1, { entries: [{ releaseId: theirs.id }] });
    expect(refused.status).toBe(409);
    expect((await editDraft('pub-ann', unlisted.id, 1, { entries: [{ releaseId: own.id }] })).status).toBe(200);
    expect((await publishEdition('pub-ann', unlisted.id, 2)).status).toBe(201);
    expect((await json(await registry.request(`/v0/catalogs/package/${unlisted.id}`))).entries).toHaveLength(1);
    expect((await json(await registry.request('/v0/packages?q=unlisted-list'))).items).toEqual([]);
    // Making the listing Package unlisted would drop the shared Release.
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
    const pkg = await createPackage('bcomp-ann', 'bemuse-pick');
    const edited = await editDraft('bcomp-ann', pkg.id, 1, {
      entries: [{ releaseId: release.id, chartIds: [chart.chartId] }],
    });
    expect(edited.status).toBe(200);
    const unknown = await editDraft('bcomp-ann', pkg.id, 2, {
      entries: [{ releaseId: release.id, chartIds: [release.id] }],
    });
    expect(await json(unknown)).toMatchObject({ issues: [{ path: '/entries/0/chartIds/0' }] });
    expect((await publishEdition('bcomp-ann', pkg.id, 2)).status).toBe(201);
    const native = await json(await registry.request(`/v0/catalogs/package/${pkg.id}`));
    expect(native.entries[0].chartIds).toEqual([chart.chartId]);
    expect(native.entries[0].charts).toEqual([expect.objectContaining({ chartId: chart.chartId })]);
    // The page's Play link opens on the chart picked, not on the Release's first.
    const page = await (await registry.request('/packages/bemuse-pick')).text();
    expect(page).toContain(`?release=${release.id}&amp;chart=${chart.chartId}&amp;from=package%3A${pkg.id}"`);
    const bemuse = await json(await registry.request(`/bemuse/packages/${pkg.id}/index.json`));
    expect(bemuse.songs).toHaveLength(1);
    expect(bemuse.songs[0].charts.map((entry: { md5: string }) => entry.md5)).toEqual([chart.md5]);
  });
});

describe('registering for a Package', () => {
  test('a draft started from a Package joins its draft once published', async () => {
    const pkg = await createPackage('reg-org', 'reg-pack', { visibility: 'public' });
    const read = async () => json(await registry.request(`/v0/packages/${pkg.id}/draft`, { as: 'reg-org' }));
    const before = await read();

    const first = await published('reg-org', 'Joined One', { packageId: pkg.id });
    const second = await published('reg-org', 'Joined Two', { packageId: pkg.id });
    // A private Release is in no Package, and an unlisted one stays out of a public Package.
    await published('reg-org', 'Private', { packageId: pkg.id, visibility: 'private' });
    await published('reg-org', 'Unlisted', { packageId: pkg.id, visibility: 'unlisted' });
    const after = await read();
    expect(after.entries.map((entry: { releaseId: string }) => entry.releaseId)).toEqual([first.id, second.id]);
    expect(after.generation).toBe(before.generation + 2);

    const started = await steps.scannedDraft('reg-org', { packageId: pkg.id });
    const draft = await json(await registry.request(`/v0/drafts/${started.id}`, { as: 'reg-org' }));
    expect(draft.package).toEqual({ id: pkg.id, slug: 'reg-pack', title: 'reg-pack title' });
  });

  test("a draft cannot join another Publisher's Package", async () => {
    const pkg = await createPackage('reg-owner', 'reg-other');
    const response = await registry.request('/v0/drafts', {
      method: 'POST',
      as: 'reg-stranger',
      key: key(),
      json: { publisherId: await registry.artistOf('reg-stranger'), packageId: pkg.id },
    });
    expect(response.status).toBe(404);
  });
});

describe('subscriptions', () => {
  test('rejects stale writes across devices and accepts duplicate delivery', async () => {
    const path = '/v0/me/subscriptions/artist/' + (await registry.artistOf('sub-ann'));
    const read = async () => (await json(await registry.request(path, { as: 'sub-device' }))).revision;
    const write = async (method: 'PUT' | 'DELETE', revision: string) =>
      (
        await registry.request(path, {
          method,
          as: 'sub-device',
          headers: { 'be-music-subscription-revision': revision },
        })
      ).status;
    expect(await read()).toBe(0);
    expect(await write('PUT', '0')).toBe(201);
    expect(await write('PUT', '0')).toBe(200);
    expect(await read()).toBe(1);
    expect(await write('DELETE', '1')).toBe(204);
    expect(await write('PUT', '0')).toBe(409);
    expect(await write('PUT', '-1')).toBe(400);
    expect(await read()).toBe(2);
    expect(await write('PUT', '2')).toBe(201);
    expect(await write('DELETE', '1')).toBe(409);
  });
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
    const unlisted = await createPackage('sub-ann', 'sub-unlisted', { visibility: 'unlisted' });
    expect(
      (await registry.request(`/v0/me/subscriptions/package/${unlisted.id}`, { method: 'PUT', as: 'sub-ben' })).status,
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

  test('are listed with the name of each target, whatever its kind, and none for one that is gone', async () => {
    const release = await published('name-ann', 'Named Track');
    const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
    const pkg = await createPackage('name-ann', 'name-pack');
    await editDraft('name-ann', pkg.id, 1, { entries: [{ releaseId: release.id }] });
    expect((await publishEdition('name-ann', pkg.id, 2)).status).toBe(201);
    const targets = [
      ['track', manifest.trackId, 'Named Track'],
      ['package', pkg.id, 'name-pack title'],
      ['artist', await registry.artistOf('name-ann'), 'NAME-ANN'],
      ['chart', manifest.charts[0].chartId, 'Named Track'],
    ];
    for (const [type, id] of targets) {
      const put = await registry.request(`/v0/me/subscriptions/${type}/${id}`, { method: 'PUT', as: 'name-ben' });
      expect(put.status).toBe(201);
    }
    const names = async () => {
      const { items } = await json(await registry.request('/v0/me/subscriptions', { as: 'name-ben' }));
      return Object.fromEntries(items.map((item: { type: string; name: string | null }) => [item.type, item.name]));
    };
    expect(await names()).toEqual(Object.fromEntries(targets.map(([type, , name]) => [type, name])));
    await env.DB.prepare(`update packages set state = 'yanked' where id = ?`).bind(pkg.id).run();
    expect(await names()).toMatchObject({ package: null, track: 'Named Track' });
  });
});

describe('chart subscriptions', () => {
  test('list one chart, follow its Distribution and say why it is in the library', async () => {
    const second = TEST_CHART.replace('#TITLE Song', '#TITLE Song [Another]');
    const release = await published('chsub-ann', 'Chart Pick', {
      files: { 'song/a.bms': TEST_CHART, 'song/b.bms': second, 'song/kick.wav': 'RIFF' },
    });
    const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
    const chartOf = (name: string) =>
      manifest.charts.find((entry: { sourcePath: string }) => entry.sourcePath.endsWith(name)).chartId as string;
    const [a, b] = [chartOf('a.bms'), chartOf('b.bms')];
    const contains = async (id: string) =>
      (await json(await registry.request(`/v0/me/library/contains?type=chart&id=${id}`, { as: 'chsub-ben' }))).reasons;
    expect(await contains(b)).toEqual([]);

    const put = await registry.request(`/v0/me/subscriptions/chart/${b}`, { method: 'PUT', as: 'chsub-ben' });
    expect(put.status).toBe(201);
    expect(await json(put)).toMatchObject({ type: 'chart', id: b, name: 'Chart Pick' });
    const catalog = await json(await registry.request(`/v0/catalogs/chart/${b}`));
    expect(validateBMSLibraryCatalog(catalog).ok).toBe(true);
    expect(catalog.target).toEqual({ type: 'chart', id: b, name: 'Chart Pick' });
    expect(catalog.entries).toEqual([expect.objectContaining({ releaseId: release.id, chartIds: [b] })]);
    expect(catalog.entries[0].charts.map((chart: { chartId: string }) => chart.chartId)).toEqual([b]);

    const artistId = await registry.artistOf('chsub-ann');
    await registry.request(`/v0/me/subscriptions/artist/${artistId}`, { method: 'PUT', as: 'chsub-ben' });
    const pkg = await createPackage('chsub-ann', 'chsub-pick');
    await editDraft('chsub-ann', pkg.id, 1, { entries: [{ releaseId: release.id, chartIds: [a] }] });
    expect((await publishEdition('chsub-ann', pkg.id, 2)).status).toBe(201);
    await registry.request(`/v0/me/subscriptions/package/${pkg.id}`, { method: 'PUT', as: 'chsub-ben' });
    expect(await contains(b)).toEqual([
      { kind: 'chart', id: b, name: 'Chart Pick' },
      { kind: 'artist', id: artistId, name: 'CHSUB-ANN' },
    ]);
    expect((await contains(a)).map((reason: { kind: string }) => reason.kind)).toEqual(['artist', 'package']);
    expect((await registry.request(`/v0/me/library/contains?type=chart&id=nope`, { as: 'chsub-ben' })).status).toBe(
      400,
    );
    expect((await registry.request(`/v0/me/library/contains?type=chart&id=${b}`)).status).toBe(401);

    // An update that drops the chart empties its catalog; the subscription stays and lists nothing.
    await published('chsub-ann', 'Chart Pick', {
      distributionId: release.distributionId,
      files: { 'song/a.bms': TEST_CHART, 'song/kick.wav': 'RIFF' },
    });
    expect((await json(await registry.request(`/v0/catalogs/chart/${b}`))).entries).toEqual([]);
    expect((await registry.request(`/v0/me/subscriptions/chart/${a}`, { method: 'PUT', as: 'chsub-ben' })).status).toBe(
      201,
    );
    // A chart no listed Release delivers any more cannot be subscribed to anew.
    expect((await registry.request(`/v0/me/subscriptions/chart/${b}`, { method: 'PUT', as: 'chsub-cat' })).status).toBe(
      404,
    );
  });
});

describe('the ZIP of a Package', () => {
  const DOWNLOAD = { ...WEB_ONLY, originalDownload: true };
  const unzipped = async (response: Response) =>
    Object.fromEntries(
      Object.entries(unzipSync(new Uint8Array(await response.arrayBuffer()))).map(([path, bytes]) => [
        path,
        new TextDecoder().decode(bytes),
      ]),
    );

  test('holds the tracks that allow downloads, resumes, and follows takedowns', async () => {
    const files = (title: string) => ({ 'song/a.bms': TEST_CHART.replace('Song', title), 'song/kick.wav': 'RIFF' });
    const one = await published('zip-ann', 'One', { rights: DOWNLOAD, files: files('One') });
    const closed = await published('zip-ann', 'Closed', { files: files('Closed') });
    const two = await published('zip-ann', 'Two?', {
      rights: { ...DOWNLOAD, derivatives: true },
      files: { ...files('Two'), 'song/kick.wav': wavText(202) },
    });
    const pkg = await createPackage('zip-ann', 'zip-pack');
    const url = `/releases/packages/${pkg.id}/original.zip`;
    expect((await registry.request(url)).status).toBe(404);
    await editDraft('zip-ann', pkg.id, 1, {
      entries: [{ releaseId: two.id }, { releaseId: closed.id }, { releaseId: one.id }],
    });
    expect((await publishEdition('zip-ann', pkg.id, 2)).status).toBe(201);

    const response = await registry.request(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toContain('filename="zip-pack title.zip"');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const etag = response.headers.get('etag')!;
    const bytes = new Uint8Array(await response.clone().arrayBuffer());
    expect(response.headers.get('content-length')).toBe(String(bytes.length));
    expect(await unzipped(response)).toEqual({
      '[zip-ann] Two_/a.bms': TEST_CHART.replace('Song', 'Two'),
      '[zip-ann] Two_/kick.wav': wavText(202),
      '[zip-ann] One/a.bms': TEST_CHART.replace('Song', 'One'),
      '[zip-ann] One/kick.wav': 'RIFF',
    });
    // The compact version takes the converted files of the one track that has them.
    const compact = await registry.request(`/releases/packages/${pkg.id}/compact.zip`);
    expect(compact.headers.get('content-disposition')).toContain('(compact).zip');
    expect(Object.keys(await unzipped(compact))).toEqual([
      '[zip-ann] Two_/a.bms',
      '[zip-ann] Two_/kick.ogg',
      '[zip-ann] One/a.bms',
      '[zip-ann] One/kick.wav',
    ]);
    expect((await registry.request(`/releases/packages/${pkg.id}/other.zip`)).status).toBe(404);

    // Inside a header: Miniflare cannot read part of a file this way, which archive.test.ts covers.
    const resume = (ifRange: string) => registry.request(url, { headers: { range: 'bytes=10-', 'if-range': ifRange } });
    const rest = await resume(etag);
    expect(rest.status).toBe(206);
    expect(new Uint8Array(await rest.arrayBuffer())).toEqual(bytes.subarray(10));

    const page = await (await registry.request('/packages/zip-pack')).text();
    expect(page).toContain(url);
    expect(page).toContain('data-package-archive-partial');
    const list = await (await registry.request('/packages?q=zip-pack')).text();
    expect(list).toContain('data-package-archive');

    // A track taken down leaves the ZIP at once, and a download begun before starts over.
    const yanked = await registry.request(`/v0/releases/${two.id}/yank`, {
      method: 'POST',
      as: 'zip-ann',
      key: key(),
      json: { reason: 'test' },
    });
    expect(yanked.status).toBeLessThan(300);
    const restarted = await resume(etag);
    expect(restarted.status).toBe(200);
    expect(Object.keys(await unzipped(restarted))).toEqual(['[zip-ann] One/a.bms', '[zip-ann] One/kick.wav']);
  });

  test('of a private Package is not served', async () => {
    const own = await published('zip-ben', 'Mine', { rights: DOWNLOAD });
    const pkg = await createPackage('zip-ben', 'zip-private', { visibility: 'private' });
    await editDraft('zip-ben', pkg.id, 1, { entries: [{ releaseId: own.id }] });
    expect((await publishEdition('zip-ben', pkg.id, 2)).status).toBe(201);
    const response = await registry.request(`/releases/packages/${pkg.id}/original.zip`, { as: 'zip-ben' });
    expect(response.status).toBe(404);
  });
});
