import { validateBMSLibraryCatalog } from '@be-music/registry-schema';
import { sha256Hex } from '@be-music/shared-utils/hash';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { advanceCatalogs, catalogSnapshotKey, type CatalogTarget } from './catalogs/build.ts';
import { outboxBackoffMs } from './catalogs/outbox.ts';
import type { Env } from './env.ts';
import { DEFAULT_TERMS_VERSION } from './drafts/rights.ts';
import { CATALOG_SNAPSHOT_GRACE_MS, collectGarbage, PREPARATION_GRACE_MS } from './gc/collect.ts';
import { sweepAndDispatch } from './jobs/dispatch.ts';
import { draftSteps, RIGHTS_REPORT, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: 'mod-one, mod-two' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const BEMUSE = { ...WEB_ONLY, derivatives: true, bemuseDistribution: true };
const KICK = sha256Hex('RIFF');

/** A published Release of `as`, after the outbox ran. */
async function published(as: string, options: Parameters<typeof steps.readyDraft>[1] = {}, visibility = 'public') {
  const draft = await steps.readyDraft(as, options);
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  await registry.runBackground();
  return { draft, release: await json(response) };
}

const titled = (title: string, rights = WEB_ONLY) => ({ rights, config: { track: { title, artist: 'Cat' } } });

describe('public reading contract', () => {
  test('serves the versioned schemas and the OpenAPI references', async () => {
    const spec = await json(await registry.request('/v0/openapi.json'));
    expect(spec.openapi).toBe('3.1.0');
    expect(
      spec.paths['/v0/releases/{id}'].get.responses['200'].content['application/json'].schema.properties,
    ).toHaveProperty('originalArchive');
    expect(spec.info.version).toBe('0.0.0');
    expect(spec.paths['/v0/pages/resolve'].get.responses).toHaveProperty('404');
    for (const format of ['release', 'catalog']) {
      const path = `/schemas/bms-${format}/0.0.0.json`;
      const response = await registry.request(path);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/schema+json');
      expect(response.headers.get('access-control-allow-origin')).toBe('*');
      const schema = await json(response);
      expect(new URL(schema.$id).pathname).toBe(path);
      if (format === 'catalog') {
        expect(schema.properties.entries.items.properties).toHaveProperty('charts');
      } else {
        expect(schema.properties.charts.items.properties).toHaveProperty('presentation');
        expect(schema.properties.profiles.items.properties).toHaveProperty('chartCapabilities');
      }
    }
  });

  test('redirects the BMS Package Manifest schema URL to the BMS Release Manifest schema', async () => {
    const response = await registry.request('/schemas/bms-package/0.0.0.json');
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('/schemas/bms-release/0.0.0.json');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('allows cross-origin conditional reads and exposes headers on 304 and errors', async () => {
    const { release } = await published('cat-cors');
    const manifestURL = new URL(release.manifestURL).pathname;
    const manifest = await json(await registry.request(manifestURL));
    const catalogURL = `/v0/catalogs/track/${manifest.trackId}`;
    for (const url of [catalogURL, manifestURL]) {
      const origin = 'https://client.example';
      const preflight = await registry.request(url, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'if-none-match' },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get('access-control-allow-headers')).toContain('if-none-match');
      const initial = await registry.request(url, { headers: { origin } });
      const next = await registry.request(url, { headers: { origin, 'if-none-match': initial.headers.get('etag')! } });
      expect(next.status).toBe(304);
      expect(next.headers.get('access-control-allow-origin')).toBe('*');
      expect(next.headers.get('access-control-expose-headers')).toContain('etag');
    }
    const missing = await registry.request('/v0/catalogs/track/not-an-id');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('access-control-allow-origin')).toBe('*');
  });
});

describe('native catalogs', () => {
  test("list an Artist's public Releases, validate, and follow publication changes", async () => {
    const publisherId = await registry.artistOf('cat-ann');
    expect(await json(await registry.request(`/v0/catalogs/artist/${publisherId}`))).toMatchObject({ entries: [] });
    const first = await published('cat-ann', titled('One'));
    await published('cat-ann', titled('Hidden'), 'unlisted');
    const second = await published('cat-ann', titled('Two'));
    const response = await registry.request(`/v0/catalogs/artist/${publisherId}`);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const catalog = await json(response);
    expect(validateBMSLibraryCatalog(catalog)).toMatchObject({ ok: true });
    expect(catalog.target).toEqual({ type: 'artist', id: publisherId, name: 'CAT-ANN' });
    expect(catalog.entries.map((entry: { releaseId: string }) => entry.releaseId)).toEqual([
      first.release.id,
      second.release.id,
    ]);
    expect(catalog.entries[0]).toMatchObject({ title: 'One', manifestDigest: first.release.manifestDigest });
    expect(catalog.entries[0].charts).toEqual([
      expect.objectContaining({
        format: 'bms',
        sourcePath: expect.stringMatching(/\.bms$/),
        mode: expect.any(String),
        bpm: expect.objectContaining({ initial: expect.any(Number) }),
        noteCount: { value: expect.any(Number), algorithm: 'be-music-unconditional-v0' },
      }),
    ]);
    const generation = catalog.revision;

    await registry.request(`/v0/releases/${first.release.id}/yank`, { method: 'POST', as: 'cat-ann', json: {} });
    await registry.runBackground();
    const after = await json(await registry.request(`/v0/catalogs/artist/${publisherId}`));
    expect(after.revision).toBe(generation + 1);
    expect(after.entries.map((entry: { releaseId: string }) => entry.releaseId)).toEqual([second.release.id]);
    // A walk that began on the earlier generation can finish while its snapshot is kept, then must start again.
    expect((await registry.request(`/v0/catalogs/artist/${publisherId}?cursor=${generation}.0`)).status).toBe(200);
    await env.ARTIFACTS!.delete(catalogSnapshotKey({ kind: 'artist', id: publisherId }, generation));
    const changed = await registry.request(`/v0/catalogs/artist/${publisherId}?cursor=${generation}.0`);
    expect(changed.status).toBe(409);
    expect((await json(changed)).code).toBe('catalog-changed');
    expect((await registry.request(`/v0/catalogs/package/${publisherId}`)).status).toBe(404);
    expect(
      (await registry.request(`/v0/catalogs/artist/${'0'.repeat(8)}-0000-7000-8000-${'0'.repeat(12)}`)).status,
    ).toBe(404);
  });

  test('publishes directly readable authored selection media when original downloads are disabled', async () => {
    const { release } = await published('cat-media', {
      files: {
        'song/a.bms': `${TEST_CHART}\n#PREVIEW demo.wav\n#BANNER banner.png`,
        'song/kick.wav': 'RIFFkick',
        'song/demo.wav': 'RIFFpreview',
        'song/banner.png': 'PNGbanner',
      },
    });
    const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
    const catalog = await json(await registry.request(`/v0/catalogs/track/${manifest.trackId}`));
    const media = catalog.entries[0].charts[0].presentation;
    expect(media).toEqual(manifest.charts[0].presentation);
    expect(media.preview).toMatchObject({ mediaType: 'audio/wav', sha256: sha256Hex('RIFFpreview') });
    expect(await (await registry.request(media.preview.url)).text()).toBe('RIFFpreview');
    expect(await (await registry.request(media.banner.url)).text()).toBe('PNGbanner');
  });

  test('lists the preview made for a chart that names none', async () => {
    const { release } = await published('cat-made-preview', {
      rights: { originalDownload: false, webPlayback: true, derivatives: true, bemuseDistribution: false },
    });
    const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
    const { preview } = manifest.presentation;
    expect(preview.mediaType).toBe('audio/ogg');
    const catalog = await json(await registry.request(`/v0/catalogs/track/${manifest.trackId}`));
    expect(catalog.entries[0].charts[0].presentation).toEqual({ preview });
    expect(await (await registry.request(preview.url)).text()).toMatch(/^preview-ogg-0:/);
  });

  test("list a Track's Releases", async () => {
    const { release } = await published('cat-ben', titled('Track Catalog'));
    const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
    const catalog = await json(await registry.request(`/v0/catalogs/track/${manifest.trackId}`));
    expect(catalog.target).toMatchObject({ type: 'track', name: 'Track Catalog' });
    expect(catalog.entries).toHaveLength(1);
  });
});

describe('a catalog snapshot another builder made', () => {
  /** Makes the current snapshot of `target` one another builder stored, saying `text`; its generation. */
  async function storedByAnother(target: CatalogTarget, text: string): Promise<number> {
    const row = await env.DB.prepare(
      'select generation from catalog_generations where target_kind = ? and target_id = ?',
    )
      .bind(target.kind, target.id)
      .first<{ generation: number }>();
    // As the Registry named every snapshot before the name said who made it.
    const key = `catalogs/${target.kind}/${target.id}/${row!.generation}.json`;
    await env.ARTIFACTS!.delete(catalogSnapshotKey(target, row!.generation));
    await env.ARTIFACTS!.put(key, text);
    await env.DB.prepare(
      'update catalog_generations set snapshot_key = ?, updated_at = 5 where target_kind = ? and target_id = ?',
    )
      .bind(key, target.kind, target.id)
      .run();
    return row!.generation;
  }

  test('is built again when it is next read, as a new generation, once', async () => {
    const { release } = await published('cat-builder', titled('Rebuilt', BEMUSE));
    const { id } = await json(await registry.request('/v0/me/artist', { as: 'cat-builder' }));
    const url = `/v0/catalogs/artist/${id}`;
    const target = { kind: 'artist' as const, id };
    const before = await registry.request(url);
    const catalog = await json(before);
    const generation = await storedByAnother(target, JSON.stringify({ ...catalog, entries: [] }));

    const headers = { 'if-none-match': before.headers.get('etag')! };
    const reads = await Promise.all([1, 2, 3].map(async () => registry.request(url, { headers })));
    expect(reads.map(({ status }) => status)).toEqual([200, 200, 200]);
    for (const response of reads) {
      expect(await json(response)).toMatchObject({ revision: generation + 1, entries: [{ releaseId: release.id }] });
    }
    // A walk through the other builder's snapshot starts again.
    expect((await registry.request(`${url}?cursor=${generation}.0`)).status).toBe(409);
    // Nothing was published, so an Account's summary counts no update (`updated_at`).
    const row = await env.DB.prepare(
      'select generation, snapshot_key as key, updated_at as updatedAt from catalog_generations where target_id = ?',
    )
      .bind(id)
      .first();
    expect(row).toEqual({
      generation: generation + 1,
      key: catalogSnapshotKey(target, generation + 1),
      updatedAt: 5,
    });

    const bemuse = { kind: 'bemuse-artist' as const, id };
    expect((await registry.request(`/bemuse/artists/${id}/index.json`)).status).toBe(200);
    await storedByAnother(bemuse, '{"songs":[]}');
    expect((await json(await registry.request(`/bemuse/artists/${id}/index.json`))).songs).toHaveLength(1);
  });
});

describe('Bemuse catalogs', () => {
  test('list Releases with a Bemuse export, per Artist and in all', async () => {
    const plain = await published('bcat-ann', titled('Native Only'));
    const exported = await published('bcat-ann', titled('Bemuse Song', BEMUSE));
    const publisherId = exported.draft.publisherId;
    const own = await json(await registry.request(`/bemuse/artists/${publisherId}/index.json`));
    expect(own.songOfTheDayEnabled).toBe(false);
    expect(own.songs).toEqual([
      expect.objectContaining({
        id: exported.release.distributionId,
        path: `/releases/${exported.release.id}/bemuse/`,
        title: 'Bemuse Song',
      }),
    ]);
    const all = await json(await registry.request('/bemuse/index.json'));
    const ids = all.songs.map((song: { id: string }) => song.id);
    expect(ids).toContain(exported.release.distributionId);
    expect(ids).not.toContain(plain.release.distributionId);
    const song = await registry.request(`${own.songs[0].path}bemuse-song.json`);
    expect(song.status).toBe(200);
  });
});

describe('visibility after publication', () => {
  test("a Release made private leaves its Publisher's catalog, and returns when made public", async () => {
    const { release } = await published('vis-cat');
    const publisherId = (await json(await registry.request('/v0/me/artist', { as: 'vis-cat' }))).id;
    const entries = async () => (await json(await registry.request(`/v0/catalogs/artist/${publisherId}`))).entries;
    const change = (visibility: string) =>
      registry.request(`/v0/releases/${release.id}/visibility`, { method: 'PUT', as: 'vis-cat', json: { visibility } });
    expect(await entries()).toHaveLength(1);
    await change('private');
    await registry.runBackground();
    expect(await entries()).toEqual([]);
    await change('public');
    await registry.runBackground();
    expect(await entries()).toHaveLength(1);
  });
});

describe('moderation', () => {
  test('a moderator holds a reported Release until the report is dismissed', async () => {
    const { draft, release } = await published('mod-ann');
    const report = (fields: Partial<Record<keyof typeof RIGHTS_REPORT, string>>) =>
      registry.request('/v0/reports', {
        method: 'POST',
        as: 'mod-reporter',
        key: steps.key(),
        json: { releaseId: release.id, category: 'rights', details: 'Mine.', ...fields },
      });
    expect((await report({ name: '' })).status).toBe(422);
    expect((await registry.request(new URL(release.manifestURL).pathname)).status).toBe(200);
    const filed = await json(await report(RIGHTS_REPORT));
    // The report alone changes nothing.
    await registry.runBackground();
    expect((await registry.request(new URL(release.manifestURL).pathname)).status).toBe(200);
    const hold = (as: string) =>
      registry.request(`/v0/admin/reports/${filed.id}/decision`, { method: 'POST', as, json: { decision: 'hold' } });
    expect((await hold('mod-reporter')).status).toBe(404);
    // A second hold of the same report changes nothing more.
    for (const as of ['mod-one', 'mod-two'])
      expect(await json(await hold(as))).toEqual({ id: filed.id, status: 'open' });
    const audited = await env.DB.prepare(
      `select actor_sub from audit_events where target_id = ? and action = 'moderation.report.hold'`,
    )
      .bind(filed.id)
      .all();
    expect(audited.results).toEqual([{ actor_sub: 'mod-one' }]);
    const held = await (await registry.request(`/drafts/${draft.id}`, { as: 'mod-ann' })).text();
    expect(held).toMatch(/Under review[^]*?lucide-triangle-exclamation-point[^]*?Distribution is paused/);
    expect(held).not.toContain('data-share');
    expect(held).not.toContain('data-open-links');
    await registry.runBackground();
    expect((await registry.request(new URL(release.manifestURL).pathname)).status).toBe(410);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(410);
    const publisherId = (await json(await registry.request('/v0/me/artist', { as: 'mod-ann' }))).id;
    expect((await json(await registry.request(`/v0/catalogs/artist/${publisherId}`))).entries).toEqual([]);

    expect((await registry.request('/v0/admin/reports', { as: 'mod-reporter' })).status).toBe(404);
    const queue = await json(await registry.request('/v0/admin/reports', { as: 'mod-one' }));
    expect(queue.items).toEqual([
      expect.objectContaining({ id: filed.id, details: 'Mine.', holding: true, ...RIGHTS_REPORT }),
    ]);
    const dismissed = await registry.request(`/v0/admin/reports/${filed.id}/decision`, {
      method: 'POST',
      as: 'mod-two',
      json: { decision: 'dismiss', note: 'Not theirs.' },
    });
    expect(await json(dismissed)).toEqual({ id: filed.id, status: 'dismissed' });
    await registry.runBackground();
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(200);
    expect((await json(await registry.request(`/v0/catalogs/artist/${publisherId}`))).entries).toHaveLength(1);
    const again = await registry.request(`/v0/admin/reports/${filed.id}/decision`, {
      method: 'POST',
      as: 'mod-one',
      json: { decision: 'takedown' },
    });
    expect(again.status).toBe(409);
  });

  test('of two decisions racing on one report, the first stands and the other changes nothing', async () => {
    const { release } = await published('mod-eve');
    const file = async () =>
      (
        await json(
          await registry.request('/v0/reports', {
            method: 'POST',
            as: 'mod-reporter',
            key: steps.key(),
            json: { releaseId: release.id, category: 'rights', details: 'Mine.', ...RIGHTS_REPORT },
          }),
        )
      ).id as string;
    const decide = (id: string, as: string, decision: string) =>
      registry.request(`/v0/admin/reports/${id}/decision`, { method: 'POST', as, json: { decision } });
    const audited = async (id: string) =>
      (
        await env.DB.prepare(`select action, actor_sub from audit_events where target_id = ? order by created_at, id`)
          .bind(id)
          .all()
      ).results.filter((event) => (event.action as string).startsWith('moderation.'));

    const id = await file();
    // Both moderators read the report as open. The dismissal is written first.
    const DB = env.DB;
    let raced: Response | undefined;
    env.DB = new Proxy(DB, {
      get(target, property) {
        const value = Reflect.get(target, property) as unknown;
        if (typeof value !== 'function') return value;
        if (property !== 'batch') return (value as (...args: unknown[]) => unknown).bind(target);
        return async (statements: D1PreparedStatement[]) => {
          env.DB = DB;
          raced = await decide(id, 'mod-two', 'dismiss');
          return target.batch(statements);
        };
      },
    });
    const late = await decide(id, 'mod-one', 'takedown').finally(() => void (env.DB = DB));
    expect(raced?.status).toBe(200);
    expect(late.status).toBe(409);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(200);
    expect(await audited(id)).toEqual([{ action: 'moderation.report.dismiss', actor_sub: 'mod-two' }]);
    expect(await audited(release.id)).toEqual([]);
  });

  test('the hold stays until every report the Release is held over is decided', async () => {
    const { release } = await published('mod-cat');
    const file = async (category: string) =>
      (
        await json(
          await registry.request('/v0/reports', {
            method: 'POST',
            as: 'mod-reporter',
            key: steps.key(),
            json: { releaseId: release.id, category, details: 'See this.', ...RIGHTS_REPORT },
          }),
        )
      ).id as string;
    const decide = (id: string, decision: string) =>
      registry.request(`/v0/admin/reports/${id}/decision`, { method: 'POST', as: 'mod-one', json: { decision } });
    const dismiss = (id: string) => decide(id, 'dismiss');
    const served = async () => (await registry.request(`/releases/${release.id}/files/${KICK}`)).status;
    const broken = await file('broken');
    const first = await file('rights');
    // Any category can hold, and a report nobody held the Release over keeps nothing held.
    const second = await file('abuse');
    await file('rights');
    expect(await served()).toBe(200);
    for (const id of [first, second]) expect((await decide(id, 'hold')).status).toBe(200);
    expect(await served()).toBe(410);
    expect((await dismiss(broken)).status).toBe(200);
    expect(await served()).toBe(410);
    expect((await dismiss(first)).status).toBe(200);
    expect(await served()).toBe(410);
    expect((await dismiss(second)).status).toBe(200);
    await registry.runBackground();
    expect(await served()).toBe(200);
  });

  test('moderators read what a rights report names, and a report filed before it had to name it', async () => {
    const { release } = await published('mod-dot');
    const file = async (details: string) =>
      json(
        await registry.request('/v0/reports', {
          method: 'POST',
          as: 'mod-reporter',
          key: steps.key(),
          json: { releaseId: release.id, category: 'rights', details, ...RIGHTS_REPORT },
        }),
      );
    const filed = await file('A new report.');
    const earlier = await file('An earlier report.');
    await env.ARTIFACTS!.put(
      `reports/${earlier.id}.json`,
      JSON.stringify({
        releaseId: release.id,
        category: 'rights',
        details: 'An earlier report.',
        contact: 'a@b.example',
      }),
    );
    const { items } = await json(await registry.request('/v0/admin/reports', { as: 'mod-one' }));
    const listed = (id: string) => items.find((item: { id: string }) => item.id === id);
    expect(listed(filed.id)).toMatchObject({ details: 'A new report.', ...RIGHTS_REPORT });
    expect(listed(earlier.id)).toMatchObject({
      details: 'An earlier report.',
      name: null,
      contact: 'a@b.example',
      work: null,
      basis: null,
    });
    const page = await (await registry.request('/admin', { as: 'mod-one' })).text();
    for (const text of [...Object.values(RIGHTS_REPORT), 'An earlier report.', 'a@b.example']) {
      expect(page).toContain(text);
    }
    for (const { id } of [filed, earlier]) {
      await registry.request(`/v0/admin/reports/${id}/decision`, {
        method: 'POST',
        as: 'mod-one',
        json: { decision: 'dismiss' },
      });
    }
  });

  test('a moderator takes a reported Release down, from the API or the admin page', async () => {
    const { release } = await published('mod-ben');
    const filed = await json(
      await registry.request('/v0/reports', {
        method: 'POST',
        as: 'mod-reporter',
        key: steps.key(),
        json: { releaseId: release.id, category: 'malware', details: 'Bad file.' },
      }),
    );
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(200);
    expect((await registry.request('/admin', { as: 'mod-reporter' })).status).toBe(404);
    const page = await registry.request('/admin', { as: 'mod-one' });
    expect(await page.text()).toContain('Bad file.');
    const form = new FormData();
    form.set('decision', 'takedown');
    const held = await registry.request(`/admin/reports/${filed.id}/decision`, {
      method: 'POST',
      as: 'mod-one',
      body: new URLSearchParams({ decision: 'hold' }),
      redirect: 'manual',
    });
    expect(held.headers.get('location')).toBe('/admin?notice=held');
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(410);
    const unconfirmed = await registry.request(`/admin/reports/${filed.id}/decision`, {
      method: 'POST',
      as: 'mod-one',
      body: form,
    });
    expect(unconfirmed.status).toBe(400);
    form.set('confirm', 'yes');
    const decided = await registry.request(`/admin/reports/${filed.id}/decision`, {
      method: 'POST',
      as: 'mod-one',
      body: form,
    });
    expect(decided.status).toBe(303);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(410);
    const distribution = await json(await registry.request(`/v0/distributions/${release.distributionId}`));
    expect(distribution.latest).toBeNull();
    const late = await json(
      await registry.request('/v0/reports', {
        method: 'POST',
        as: 'mod-reporter',
        key: steps.key(),
        json: { releaseId: release.id, category: 'malware', details: 'Again.' },
      }),
    );
    // What is taken down cannot be held.
    const refused = await registry.request(`/v0/admin/reports/${late.id}/decision`, {
      method: 'POST',
      as: 'mod-one',
      json: { decision: 'hold' },
    });
    expect(refused.status).toBe(409);

    const other = await published('mod-ben');
    const takedown = await registry.request(`/v0/admin/releases/${other.release.id}/takedown`, {
      method: 'POST',
      as: 'mod-two',
      json: { reason: 'Impersonation.' },
    });
    expect(await json(takedown)).toEqual({ id: other.release.id, state: 'yanked' });
  });
});

describe('author pages', () => {
  test('publish a prepared draft from its registration and take it down', async () => {
    const draft = await steps.readyDraft('page-ann');
    const view = await registry.request(`/drafts/${draft.id}`, { as: 'page-ann' });
    const ready = await view.text();
    expect(ready).not.toContain(`action="/drafts/${draft.id}/publish"`);
    expect(ready).toContain('Review and submit your registration');
    const { config, generation } = await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'page-ann' }));
    const registration = (visibility: string) => {
      const form = new FormData();
      form.set('generation', String(generation));
      form.set('intent', 'publish');
      for (const name of ['title', 'artist', 'genre'] as const) form.set(name, config.track?.[name] ?? '');
      form.set('role', 'author');
      form.set('uses', 'webPlayback');
      form.set('termsVersion', DEFAULT_TERMS_VERSION);
      form.set('releaseVisibility', visibility);
      return form;
    };
    // The visibility alone does not change what was prepared, so the release is made at once.
    const sent = await registry.request(`/drafts/${draft.id}/settings`, {
      method: 'POST',
      as: 'page-ann',
      body: registration('unlisted'),
      redirect: 'manual',
    });
    expect(sent.status).toBe(303);
    const published = await registry.request(`/drafts/${draft.id}`, { as: 'page-ann' });
    const text = await published.text();
    expect(text).toMatch(
      /Track registration complete[^]*?Only people with the link can play it[^]*?Revision 1[^]*?Unlisted \(link only\)/,
    );
    expect(text).toMatch(
      /<details class="min-w-0 text-sm">[^]*?Technical information[^]*?Manifest[^]*?data-release-id[^]*?<\/details>/,
    );
    const releaseId = /name="releaseId" value="([0-9a-f-]{36})"/.exec(text)?.[1];
    // Its visibility can change after publication, to private and back.
    const dialog = text.split('id="settings-dialog"')[1]!.split('</dialog>')[0]!;
    expect(dialog).toContain(`action="/drafts/${draft.id}/visibility"`);
    expect(dialog).toMatch(/data-visibility-control[^]*?value="unlisted" selected/);
    expect(dialog).not.toContain('name="releaseVisibility"');
    expect(text.match(/data-visibility-control/g)).toHaveLength(1);
    const visibility = new FormData();
    visibility.set('releaseId', releaseId ?? '');
    visibility.set('visibility', 'private');
    const changed = await registry.request(`/drafts/${draft.id}/visibility`, {
      method: 'POST',
      as: 'page-ann',
      body: visibility,
    });
    expect(changed.status).toBe(303);
    const privatePage = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-ann' })).text();
    expect(privatePage).toMatch(
      /Other players can’t access this track. You can change its visibility[^]*?Revision 1[^]*?lucide-lock[^]*?Private/,
    );
    expect(privatePage).not.toContain('data-share');
    expect(privatePage).not.toContain('data-open-links');
    expect(privatePage).toMatch(/data-visibility-control[^]*?value="private" selected/);
    const takeDown = new FormData();
    takeDown.set('releaseId', releaseId ?? '');
    const unconfirmed = await registry.request(`/drafts/${draft.id}/take-down`, {
      method: 'POST',
      as: 'page-ann',
      body: takeDown,
    });
    expect(unconfirmed.status).toBe(400);
    takeDown.set('confirm', 'yes');
    await registry.request(`/drafts/${draft.id}/take-down`, { method: 'POST', as: 'page-ann', body: takeDown });
    expect(await (await registry.request(`/drafts/${draft.id}`, { as: 'page-ann' })).text()).toMatch(
      /Taken down[^]*?This track was taken down on <be-music-local-time[^>]*precision="date"[^>]*><time/,
    );
  });
});

describe('publishing from the registration', () => {
  test('prepares again before publishing when the track information changed', async () => {
    const draft = await steps.readyDraft('page-bea');
    const { config, generation } = await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'page-bea' }));
    const form = new FormData();
    form.set('generation', String(generation));
    form.set('intent', 'publish');
    form.set('title', 'Renamed');
    form.set('artist', config.track?.artist ?? 'Bea');
    form.set('role', 'author');
    form.set('uses', 'webPlayback');
    form.set('termsVersion', DEFAULT_TERMS_VERSION);
    form.set('releaseVisibility', 'public');
    const sent = await registry.request(`/drafts/${draft.id}/settings`, {
      method: 'POST',
      as: 'page-bea',
      body: form,
      redirect: 'manual',
    });
    expect(sent.status).toBe(303);
    expect(await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'page-bea' }))).toMatchObject({
      generation: generation + 1,
    });
    await registry.runBackground();
    await sweepAndDispatch(env, registry.scanRunner);
    expect(await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'page-bea' }))).toMatchObject({
      state: 'PUBLISHED',
      config: { track: { title: 'Renamed' }, releaseVisibility: 'public' },
    });
  });
});

describe('garbage collection', () => {
  test('removes orphaned manifests, old catalog snapshots and unused preparations, and keeps the rest', async () => {
    const { release } = await published('gc-ann', titled('Kept', BEMUSE));
    const orphan = `releases/${'1'.repeat(8)}-1111-7111-8111-${'1'.repeat(12)}/manifest.json`;
    await env.ARTIFACTS!.put(orphan, '{}');
    const publisherId = (await json(await registry.request('/v0/me/artist', { as: 'gc-ann' }))).id;
    const target = { kind: 'artist' as const, id: publisherId };
    const current = (await json(await registry.request(`/v0/catalogs/artist/${publisherId}`))).revision as number;
    await env.ARTIFACTS!.put(catalogSnapshotKey(target, current - 1 || 1000), '{}');
    // A Package's snapshot from when Packages were Compilations: no catalog generation names its kind now.
    const legacy = `catalogs/compilation/${'2'.repeat(8)}-2222-7222-8222-${'2'.repeat(12)}/1.json`;
    await env.ARTIFACTS!.put(legacy, '{}');
    // A preparation of a draft that was prepared again since.
    const draft = await steps.readyDraft('gc-ben');
    await registry.request(`/v0/drafts/${draft.id}/prepare`, {
      method: 'POST',
      as: 'gc-ben',
      key: steps.key(),
      headers: { 'if-match': `"${draft.generation}"` },
    });
    await registry.runBackground();
    const prepared = await env.ARTIFACTS!.list({ prefix: `drafts/${draft.id}/prepared/` });
    expect(new Set(prepared.objects.map((object) => object.key.split('/')[4])).size).toBe(2);

    for (const object of prepared.objects) {
      const prefix = object.key.split('/').slice(0, 5).join('/');
      await env.ARTIFACTS!.put(`${prefix}/members/1/${'a'.repeat(64)}`, 'abandoned');
    }
    const result = await collectGarbage({ env, now: () => Date.now() + PREPARATION_GRACE_MS + 60_000 });
    expect(result.manifests).toBe(1);
    expect(await env.ARTIFACTS!.head(orphan)).toBeNull();
    expect(await env.ARTIFACTS!.head(`releases/${release.id}/manifest.json`)).not.toBeNull();
    expect(await env.ARTIFACTS!.head(catalogSnapshotKey(target, current))).not.toBeNull();
    expect(await env.ARTIFACTS!.head(legacy)).toBeNull();
    const left = await env.ARTIFACTS!.list({ prefix: `drafts/${draft.id}/prepared/` });
    expect(left.objects.some((object) => object.key.includes('/members/'))).toBe(false);
    expect(new Set(left.objects.map((object) => object.key.split('/')[4])).size).toBe(1);
    // The published Release's Bemuse export is served, so it stays.
    expect((await registry.request(`/releases/${release.id}/bemuse/bemuse-song.json`)).status).toBe(200);
  });

  test('keeps an old catalog snapshot for the grace after its generation was replaced', async () => {
    await published('gc-grace', titled('Grace'));
    const { id } = await json(await registry.request('/v0/me/artist', { as: 'gc-grace' }));
    const target = { kind: 'artist' as const, id };
    const first = (await json(await registry.request(`/v0/catalogs/artist/${id}`))).revision as number;
    const stored = async (generation: number) =>
      (await env.ARTIFACTS!.head(catalogSnapshotKey(target, generation))) !== null;
    expect(await stored(first)).toBe(true);
    // The snapshot was uploaded two hours ago and its generation replaced a minute ago: a reader may be mid-walk.
    const now = Date.now() + 2 * CATALOG_SNAPSHOT_GRACE_MS;
    await advanceCatalogs({ env, now: () => now - 60_000 }, [target]);
    await collectGarbage({ env, now: () => now });
    expect(await stored(first)).toBe(true);

    // Once its successor's own snapshot is past the grace, it goes, however recently the catalog changed again.
    await env.ARTIFACTS!.put(catalogSnapshotKey(target, first + 1), '{}');
    await advanceCatalogs({ env, now: () => now - 60_000 }, [target]);
    await collectGarbage({ env, now: () => now });
    expect([await stored(first), await stored(first + 1)]).toEqual([false, true]);

    // A quiet catalog leaves only its current generation.
    await collectGarbage({ env, now: () => now + CATALOG_SNAPSHOT_GRACE_MS });
    expect(await stored(first + 1)).toBe(false);
  });

  test('waits longer between outbox attempts', () => {
    expect([1, 2, 3].map(outboxBackoffMs)).toEqual([30_000, 60_000, 120_000]);
  });
});
