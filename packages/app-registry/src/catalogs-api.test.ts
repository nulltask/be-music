import {
  computeManifestDigest,
  validateBMSLibraryCatalog,
  validateBMSReleaseManifest,
  type BMSReleaseManifestV0,
} from '@be-music/registry-schema';
import { sha256Hex } from '@be-music/shared-utils/hash';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { advanceCatalogs, catalogSnapshotKey } from './catalogs/build.ts';
import { sweepCatalogMetadata } from './catalogs/metadata-backfill.ts';
import { outboxBackoffMs, processOutbox } from './catalogs/outbox.ts';
import { releaseManifestKey } from './releases/manifest-path.ts';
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
        noteCount: { value: expect.any(Number), algorithm: 'be-music-unconditional-v1' },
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
    expect(await (await registry.request(preview.url)).text()).toMatch(/^preview-ogg-1:/);
  });

  test('fills catalog summaries for releases published before the summary was stored', async () => {
    const { release } = await published('cat-old', titled('Older release'));
    const before = await registry.request(new URL(release.manifestURL).pathname);
    const manifest = await json(before);
    await env.DB.prepare('update releases set catalog_charts_json = null where id = ?').bind(release.id).run();
    await advanceCatalogs({ env, now: Date.now }, [{ kind: 'track', id: manifest.trackId }]);
    const catalog = await json(await registry.request(`/v0/catalogs/track/${manifest.trackId}`));
    expect(catalog.entries[0].charts).toEqual([expect.objectContaining({ chartId: manifest.charts[0].chartId })]);
    const stored = await env.DB.prepare('select catalog_charts_json from releases where id = ?')
      .bind(release.id)
      .first<{ catalog_charts_json: string }>();
    expect(JSON.parse(stored!.catalog_charts_json)).toEqual(catalog.entries[0].charts);
    const after = await registry.request(new URL(release.manifestURL).pathname);
    expect(after.headers.get('etag')).toEqual(before.headers.get('etag'));
  });

  test('recalculates legacy chart metadata and links an immutable enriched manifest without replacing the release', async () => {
    const { release } = await published('cat-backfill', {
      files: {
        'song/a.bms': `${TEST_CHART}\n#PLAYLEVEL 7\n#DIFFICULTY 3\n#BPM 168\n#00211:01`,
        'song/kick.wav': 'RIFFkick',
      },
    });
    const originalPath = new URL(release.manifestURL).pathname;
    const publishedManifest = (await (await registry.request(originalPath)).json()) as BMSReleaseManifestV0;
    const legacy = {
      ...publishedManifest,
      charts: publishedManifest.charts.map(
        ({ bpm: _bpm, durationMs: _duration, noteCount: _notes, level: _level, difficulty: _difficulty, ...chart }) =>
          chart,
      ),
    };
    const legacyDigest = computeManifestDigest(legacy);
    await env.ARTIFACTS!.put(releaseManifestKey(release.id), JSON.stringify(legacy));
    await env.DB.prepare(
      'update releases set manifest_digest = ?, catalog_charts_json = ?, catalog_metadata_due_at = 0 where id = ?',
    )
      .bind(legacyDigest, JSON.stringify(legacy.charts), release.id)
      .run();

    const target = { kind: 'track', id: legacy.trackId } as const;
    const ctx = { env, now: registry.scanRunner.now };
    const catalogPath = `/v0/catalogs/track/${legacy.trackId}`;
    await advanceCatalogs(ctx, [target]);
    const before = await registry.request(catalogPath);
    const priorETag = before.headers.get('etag')!;
    expect((await json(before)).entries[0].charts[0]).not.toHaveProperty('noteCount');

    await sweepCatalogMetadata(env, ctx.now());
    await processOutbox(ctx);
    const response = await registry.request(catalogPath, { headers: { 'if-none-match': priorETag } });
    expect(response.status).toBe(200);
    const entry = (await json(response)).entries[0];
    const { bpm, durationMs, noteCount, level, difficulty } = publishedManifest.charts[0]!;
    expect(entry.charts[0]).toMatchObject({
      chartId: legacy.charts[0]!.chartId,
      bpm,
      durationMs,
      noteCount,
      level,
      difficulty,
    });
    expect(entry.releaseId).toBe(release.id);
    expect((await json(await registry.request(`/v0/catalogs/artist/${legacy.publisher.id}`))).entries[0]).toEqual(
      entry,
    );
    const regeneratedPath = new URL(entry.manifestURL, release.manifestURL);
    expect(regeneratedPath.searchParams.get('metadata')).toBe(entry.manifestDigest);
    const regenerated = await registry.request(regeneratedPath.pathname + regeneratedPath.search);
    const newManifest = (await regenerated.json()) as BMSReleaseManifestV0;
    expect(validateBMSReleaseManifest(newManifest).ok).toBe(true);
    expect(newManifest).toEqual(publishedManifest);
    expect(regenerated.headers.get('x-manifest-digest')).toBe(computeManifestDigest(newManifest));
    expect(await json(await registry.request(`/v0/releases/${release.id}`))).toMatchObject({
      id: release.id,
      revision: release.revision,
      manifestURL: regeneratedPath.href,
      manifestDigest: entry.manifestDigest,
    });

    const original = await registry.request(originalPath);
    expect(original.headers.get('x-manifest-digest')).toBe(legacyDigest);
    expect(await original.json()).toEqual(legacy);
    expect((await registry.request(`${originalPath}?metadata=${legacyDigest}`)).status).toBe(404);
    await sweepCatalogMetadata(env, ctx.now());
    expect(await processOutbox(ctx)).toBe(0);

    await registry.request(`/v0/releases/${release.id}/yank`, { method: 'POST', as: 'cat-backfill', json: {} });
    expect((await registry.request(regeneratedPath.pathname + regeneratedPath.search)).status).toBe(410);
    expect((await registry.request(originalPath)).status).toBe(410);
    await registry.runBackground();
  });

  test("list a Track's Releases", async () => {
    const { release } = await published('cat-ben', titled('Track Catalog'));
    const manifest = await json(await registry.request(new URL(release.manifestURL).pathname));
    const catalog = await json(await registry.request(`/v0/catalogs/track/${manifest.trackId}`));
    expect(catalog.target).toMatchObject({ type: 'track', name: 'Track Catalog' });
    expect(catalog.entries).toHaveLength(1);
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
  test('a rights report holds the Release until a moderator dismisses it', async () => {
    const { release } = await published('mod-ann');
    const report = (fields: Partial<typeof RIGHTS_REPORT>) =>
      registry.request('/v0/reports', {
        method: 'POST',
        as: 'mod-reporter',
        key: steps.key(),
        json: { releaseId: release.id, category: 'rights', details: 'Mine.', ...fields },
      });
    for (const field of ['name', 'contact', 'work', 'basis'] as const) {
      const { [field]: _left, ...others } = RIGHTS_REPORT;
      const refused = await report(others);
      expect(refused.status).toBe(400);
      expect((await json(refused)).issues).toEqual([{ path: field, message: expect.any(String) }]);
    }
    expect((await json(await report({}))).issues).toHaveLength(4);
    expect((await registry.request(new URL(release.manifestURL).pathname)).status).toBe(200);
    const filed = await json(await report(RIGHTS_REPORT));
    await registry.runBackground();
    expect((await registry.request(new URL(release.manifestURL).pathname)).status).toBe(410);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(410);
    const publisherId = (await json(await registry.request('/v0/me/artist', { as: 'mod-ann' }))).id;
    expect((await json(await registry.request(`/v0/catalogs/artist/${publisherId}`))).entries).toEqual([]);

    expect((await registry.request('/v0/admin/reports', { as: 'mod-reporter' })).status).toBe(404);
    const queue = await json(await registry.request('/v0/admin/reports', { as: 'mod-one' }));
    expect(queue.items).toEqual([expect.objectContaining({ id: filed.id, details: 'Mine.', ...RIGHTS_REPORT })]);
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

  test('the hold stays until every rights report on the Release is decided', async () => {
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
    const dismiss = (id: string) =>
      registry.request(`/v0/admin/reports/${id}/decision`, {
        method: 'POST',
        as: 'mod-one',
        json: { decision: 'dismiss' },
      });
    const served = async () => (await registry.request(`/releases/${release.id}/files/${KICK}`)).status;
    const broken = await file('broken');
    const first = await file('rights');
    const second = await file('rights');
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
    // A report that is not about rights does not hold the Release.
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(200);
    expect((await registry.request('/admin', { as: 'mod-reporter' })).status).toBe(404);
    const page = await registry.request('/admin', { as: 'mod-one' });
    expect(await page.text()).toContain('Bad file.');
    const form = new FormData();
    form.set('decision', 'takedown');
    const decided = await registry.request(`/admin/reports/${filed.id}/decision`, {
      method: 'POST',
      as: 'mod-one',
      body: form,
    });
    expect(decided.status).toBe(303);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(410);
    const distribution = await json(await registry.request(`/v0/distributions/${release.distributionId}`));
    expect(distribution.latest).toBeNull();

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
    expect(ready).toContain('Send the registration to publish it');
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
    expect(text).toContain('Published as revision 1 (Unlisted (link only)).');
    const releaseId = /name="releaseId" value="([0-9a-f-]{36})"/.exec(text)?.[1];
    // Its visibility can change after publication, to private and back.
    expect(text).toContain(`action="/drafts/${draft.id}/visibility"`);
    const visibility = new FormData();
    visibility.set('releaseId', releaseId ?? '');
    visibility.set('visibility', 'private');
    const changed = await registry.request(`/drafts/${draft.id}/visibility`, {
      method: 'POST',
      as: 'page-ann',
      body: visibility,
    });
    expect(changed.status).toBe(303);
    expect(await (await registry.request(`/drafts/${draft.id}`, { as: 'page-ann' })).text()).toContain(
      'Published as revision 1 (Private).',
    );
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
    expect(await (await registry.request(`/drafts/${draft.id}`, { as: 'page-ann' })).text()).toContain('Taken down');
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
