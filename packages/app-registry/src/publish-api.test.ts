import { computeManifestDigest } from '@be-music/registry-schema';
import { sha256Hex } from '@be-music/shared-utils/hash';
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
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const KICK = sha256Hex('RIFF');

const publish = (as: string, id: string, generation: number, visibility = 'public', key = steps.key()) =>
  registry.request(`/v0/drafts/${id}/publish`, {
    method: 'POST',
    as,
    key,
    headers: { 'if-match': `"${generation}"` },
    json: { visibility },
  });

/** A published Release of `as`: the response body. */
async function published(as: string, options: Parameters<typeof steps.readyDraft>[1] = {}, visibility = 'public') {
  const draft = await steps.readyDraft(as, options);
  const response = await publish(as, draft.id, draft.generation, visibility);
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  return { draft, release: await json(response) };
}

const pathOf = (url: string) => new URL(url, 'http://localhost').pathname;

describe('publish', () => {
  test('makes a READY draft revision 1 of a new Distribution, with a manifest whose digest is its ETag', async () => {
    const draft = await steps.readyDraft('pub-ann');
    expect((await registry.request(`/v0/drafts/${draft.id}/publish`, { method: 'POST', as: 'pub-ann' })).status).toBe(
      428,
    );
    const response = await publish('pub-ann', draft.id, draft.generation);
    expect(response.status).toBe(201);
    const release = await json(response);
    expect(release).toMatchObject({ revision: 1, state: 'published', visibility: 'public', yankedAt: null });
    const after = await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'pub-ann' }));
    expect(after).toMatchObject({ state: 'PUBLISHED', distributionId: release.distributionId });

    const served = await registry.request(pathOf(release.manifestURL));
    expect(served.status).toBe(200);
    expect(served.headers.get('etag')).toBe(`"${release.manifestDigest}"`);
    expect(served.headers.get('access-control-allow-origin')).toBe('*');
    const manifest = await json(served);
    expect(computeManifestDigest(manifest)).toBe(release.manifestDigest);
    expect(manifest).toMatchObject({ releaseId: release.id, distributionId: release.distributionId, revision: 1 });
    const chart = manifest.sourceFiles.find((file: { path: string }) => file.path === 'song/a.bms');
    expect(chart.url).toBe(`/releases/${release.id}/files/${sha256Hex(TEST_CHART)}`);
    const revalidated = await registry.request(pathOf(release.manifestURL), {
      headers: { 'if-none-match': `"${release.manifestDigest}"` },
    });
    expect(revalidated.status).toBe(304);

    // The same manifest by the Release's ID alone, as Be-Music Play's embed reads it (`?release=<id>`).
    const byId = await registry.request(`/v0/releases/${release.id}/manifest`);
    expect(byId.status).toBe(200);
    expect(byId.headers.get('etag')).toBe(`"${release.manifestDigest}"`);
    expect(byId.headers.get('access-control-allow-origin')).toBe('*');
    expect(computeManifestDigest(await json(byId))).toBe(release.manifestDigest);
    expect(
      (await registry.request(`/v0/releases/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}/manifest`)).status,
    ).toBe(404);
  });

  test('is refused once published, after an edit, and to anyone who may not publish', async () => {
    const draft = await steps.readyDraft('pub-ben');
    expect((await publish('pub-stranger', draft.id, draft.generation)).status).toBe(404);
    expect((await json(await publish('pub-ben', draft.id, draft.generation + 1))).code).toBe('generation-mismatch');
    const key = steps.key();
    const first = await json(await publish('pub-ben', draft.id, draft.generation, 'public', key));
    // The same request again replays the answer; a new one finds the draft published.
    expect(await json(await publish('pub-ben', draft.id, draft.generation, 'public', key))).toEqual(first);
    const again = await publish('pub-ben', draft.id, draft.generation);
    expect(again.status).toBe(409);
    expect((await json(again)).code).toBe('invalid-state');
  });

  test('serves the listed files with ranges, HEAD and revalidation, and nothing else', async () => {
    const { release } = await published('pub-cid');
    const base = `/releases/${release.id}/files/`;
    const whole = await registry.request(`${base}${KICK}`);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('etag')).toBe(`"${KICK}"`);
    expect(whole.headers.get('access-control-allow-origin')).toBe('*');
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    expect(await whole.text()).toBe('RIFF');
    const part = await registry.request(`${base}${KICK}`, { headers: { range: 'bytes=1-2' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 1-2/4');
    expect(await part.text()).toBe('IF');
    const suffix = await registry.request(`${base}${KICK}`, { headers: { range: 'bytes=-1' } });
    expect(await suffix.text()).toBe('F');
    const past = await registry.request(`${base}${KICK}`, { headers: { range: 'bytes=9-' } });
    expect(past.status).toBe(416);
    expect(past.headers.get('content-range')).toBe('bytes */4');
    const head = await registry.request(`${base}${KICK}`, { method: 'HEAD' });
    expect(head.headers.get('content-length')).toBe('4');
    expect(await head.text()).toBe('');
    expect((await registry.request(`${base}${KICK}`, { headers: { 'if-none-match': `"${KICK}"` } })).status).toBe(304);
    // A blob stored for another Release is not this one's.
    expect((await registry.request(`${base}${'0'.repeat(64)}`)).status).toBe(404);
  });

  test('serves the originals as a ZIP named after the track, linked from the track page', async () => {
    const { release } = await published('pub-zip', { rights: { ...WEB_ONLY, originalDownload: true } });
    const manifest = await json(await registry.request(pathOf(release.manifestURL)));
    const archive = manifest.distributions.originalArchive;
    expect(archive.url).toBe(`/releases/${release.id}/files/${archive.sha256}`);
    const detail = await registry.request(`/v0/releases/${release.id}`);
    expect(detail.headers.get('access-control-allow-origin')).toBe('*');
    expect(await json(detail)).toMatchObject({ manifestDigest: release.manifestDigest, originalArchive: archive });
    const download = await registry.request(archive.url);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/zip');
    expect(download.headers.get('content-disposition')).toBe(
      `attachment; filename="Song.zip"; filename*=UTF-8''Song.zip`,
    );
    expect(Object.keys(unzipSync(new Uint8Array(await download.arrayBuffer()))).sort()).toEqual([
      'song/a.bms',
      'song/kick.wav',
    ]);
    // Any other file is read by a player, not saved.
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).headers.get('content-disposition')).toBe(
      null,
    );

    const trackPage = async (trackId: string) => {
      const moved = await registry.request(`/tracks/${trackId}`, { redirect: 'manual' });
      return (await registry.request(moved.headers.get('location')!)).text();
    };
    const page = await trackPage(manifest.trackId);
    expect(page).toMatch(new RegExp(`href="[^"]*${archive.url}"[^>]*download`));
    expect(page).toContain('data-original-archive');

    const { release: closed } = await published('pub-nozip');
    const closedManifest = await json(await registry.request(pathOf(closed.manifestURL)));
    expect(closedManifest.distributions?.originalArchive).toBeUndefined();
    expect((await json(await registry.request(`/v0/releases/${closed.id}`))).originalArchive).toBeUndefined();
    expect(await trackPage(closedManifest.trackId)).not.toContain('data-original-archive');
  });

  test('serves the compact version as a ZIP named after the track, linked from the track page', async () => {
    const { release } = await published('pub-compact', {
      rights: { ...WEB_ONLY, originalDownload: true, derivatives: true },
      files: { 'song/a.bms': TEST_CHART, 'song/kick.wav': wavText(202, 'c') },
    });
    const manifest = await json(await registry.request(pathOf(release.manifestURL)));
    const compact = manifest.distributions.compactArchive;
    expect(compact.url).toBe(`/releases/${release.id}/files/${compact.sha256}`);
    expect(await json(await registry.request(`/v0/releases/${release.id}`))).toMatchObject({ compactArchive: compact });
    const download = await registry.request(compact.url);
    expect(download.headers.get('content-type')).toBe('application/zip');
    expect(download.headers.get('content-disposition')).toBe(
      `attachment; filename="Song (compact).zip"; filename*=UTF-8''Song%20%28compact%29.zip`,
    );
    expect(Object.keys(unzipSync(new Uint8Array(await download.arrayBuffer()))).sort()).toEqual([
      'song/a.bms',
      'song/kick.ogg',
    ]);
    const moved = await registry.request(`/tracks/${manifest.trackId}`, { redirect: 'manual' });
    const page = await (await registry.request(moved.headers.get('location')!)).text();
    expect(page).toMatch(new RegExp(`href="[^"]*${compact.url}"[^>]*download`));
    expect(page).toContain('data-compact-archive');
  });

  test('keeps a private Release to its authors', async () => {
    const { release } = await published('pub-dee', {}, 'private');
    expect((await registry.request(pathOf(release.manifestURL))).status).toBe(404);
    expect((await registry.request(`/v0/releases/${release.id}`)).status).toBe(404);
    expect((await registry.request(`/v0/releases/${release.id}/manifest`)).status).toBe(404);
    const own = await registry.request(pathOf(release.manifestURL), { as: 'pub-dee' });
    expect(own.status).toBe(200);
    expect(own.headers.get('cache-control')).toBe('private, no-store');
    expect((await registry.request(`/v0/distributions/${release.distributionId}`)).status).toBe(404);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(404);
    expect(
      (await json(await registry.request(`/v0/charts/resolve?sha256=${sha256Hex(TEST_CHART)}`))).items,
    ).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ release: expect.objectContaining({ id: release.id }) })]),
    );
  });
});

describe('updates and takedowns', () => {
  test('publishes revision 2 of a Distribution, keeping the chart ID', async () => {
    const first = await published('upd-ann');
    const v1 = await json(await registry.request(pathOf(first.release.manifestURL)));
    const second = await published('upd-ann', {
      distributionId: first.release.distributionId,
      files: { 'song/a.bms': `${TEST_CHART}\n#GENRE Two`, 'song/kick.wav': 'RIFF' },
    });
    expect(second.release).toMatchObject({ distributionId: first.release.distributionId, revision: 2 });
    const v2 = await json(await registry.request(pathOf(second.release.manifestURL)));
    expect(v2.charts[0].chartId).toBe(v1.charts[0].chartId);
    expect(v2.trackId).toBe(v1.trackId);
    const distribution = await json(await registry.request(`/v0/distributions/${first.release.distributionId}`));
    expect(distribution.latest).toMatchObject({ id: second.release.id, revision: 2 });
    expect(distribution.releases.map((release: { revision: number }) => release.revision)).toEqual([2, 1]);
    // Another Publisher cannot draft an update of it.
    const publisherId = await registry.artistOf('upd-other');
    const refused = await registry.request('/v0/drafts', {
      method: 'POST',
      as: 'upd-other',
      key: steps.key(),
      json: { publisherId, distributionId: first.release.distributionId },
    });
    expect(refused.status).toBe(404);
  });

  test('takes a Release down: its manifest and files are gone and the Distribution has no latest', async () => {
    const { draft, release } = await published('yank-ann');
    expect(
      (await registry.request(`/v0/releases/${release.id}/yank`, { method: 'POST', as: 'yank-bob', json: {} })).status,
    ).toBe(404);
    const yank = await registry.request(`/v0/releases/${release.id}/yank`, {
      method: 'POST',
      as: 'yank-ann',
      json: { reason: 'wrong files' },
    });
    expect(yank.status).toBe(200);
    const yanked = await json(yank);
    expect(yanked).toMatchObject({ state: 'yanked' });
    expect((await registry.request(pathOf(release.manifestURL))).status).toBe(410);
    expect((await registry.request(`/v0/releases/${release.id}/manifest`)).status).toBe(410);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(410);
    const distribution = await json(await registry.request(`/v0/distributions/${release.distributionId}`));
    expect(distribution.latest).toBeNull();
    expect(distribution.releases[0]).toMatchObject({ state: 'yanked', manifestURL: null });
    expect((await json(await registry.request(`/v0/drafts/${draft.id}`, { as: 'yank-ann' }))).state).toBe('YANKED');
    // Again, it changes nothing.
    const twice = await registry.request(`/v0/releases/${release.id}/yank`, {
      method: 'POST',
      as: 'yank-ann',
      json: {},
    });
    expect(await json(twice)).toMatchObject({ state: 'yanked', yankedAt: yanked.yankedAt });
  });
});

describe('search, resolution and reports', () => {
  test('finds public tracks by part of a name, page by page', async () => {
    const titled = (title: string) => ({ config: { track: { title, artist: 'Searcher' } } });
    const a = await published('find-ann', titled('Ｆｕｌｌｗｉｄｔｈ Alpha'));
    const b = await published('find-ann', titled('fullwidth beta'));
    await published('find-ann', titled('fullwidth hidden'), 'unlisted');
    const first = await json(await registry.request('/v0/tracks?q=FULLWIDTH&limit=1'));
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({ title: 'fullwidth beta', distributionId: b.release.distributionId });
    const next = await json(await registry.request(`/v0/tracks?q=FULLWIDTH&limit=1&cursor=${first.nextCursor}`));
    expect(next.items[0]).toMatchObject({ distributionId: a.release.distributionId });
    expect(next.nextCursor).toBeNull();
    const track = await json(await registry.request(`/v0/tracks/${first.items[0].id}`));
    expect(track.distributions[0].charts[0]).toMatchObject({ sourcePath: 'song/a.bms', title: 'Song' });
    expect((await registry.request('/v0/tracks?cursor=nope')).status).toBe(400);
  });

  test('resolves a chart by SHA-256, MD5 or fingerprint to every public Release delivering it', async () => {
    const chart = '#TITLE Resolve\n#WAV01 kick.wav\n#00111:01';
    const { release } = await published('res-ann', { files: { 'r.bms': chart, 'kick.wav': 'RIFF' } });
    const manifest = await json(await registry.request(pathOf(release.manifestURL)));
    const { md5, chartFingerprint } = manifest.charts[0];
    for (const query of [
      `sha256=${sha256Hex(chart)}`,
      `md5=${md5}`,
      `fingerprint=${encodeURIComponent(chartFingerprint)}`,
    ]) {
      const found = await json(await registry.request(`/v0/charts/resolve?${query}`));
      expect(found.items).toEqual([
        expect.objectContaining({
          chartId: manifest.charts[0].chartId,
          release: expect.objectContaining({ id: release.id }),
        }),
      ]);
    }
    expect((await registry.request(`/v0/charts/resolve?sha256=${sha256Hex(chart)}&md5=${md5}`)).status).toBe(400);
  });

  test('takes reports about Releases the reporter can see', async () => {
    const { release } = await published('rep-ann');
    const filed = await registry.request('/v0/reports', {
      method: 'POST',
      as: 'rep-bob',
      key: steps.key(),
      json: { releaseId: release.id, category: 'rights', details: 'This is my song.', contact: 'ann@example.com' },
    });
    expect(filed.status).toBe(201);
    const report = await json(filed);
    expect(report).toMatchObject({ releaseId: release.id, status: 'open' });
    expect(await (await env.ARTIFACTS!.get(`reports/${report.id}.json`))!.json()).toMatchObject({
      details: 'This is my song.',
      reporterSub: 'rep-bob',
    });
    const hidden = await published('rep-cid', {}, 'private');
    const refused = await registry.request('/v0/reports', {
      method: 'POST',
      as: 'rep-bob',
      key: steps.key(),
      json: { releaseId: hidden.release.id, category: 'abuse', details: 'x' },
    });
    expect(refused.status).toBe(404);
  });
});

describe('the content host', () => {
  test('serves the files under absolute URLs and nothing else, and the Registry host stops serving them', async () => {
    // Its own database: a second test Registry counts its IDs from the start again.
    const bindings = await startTestBindings();
    const contentEnv: Env = { ...bindings.env, USER_CONTENT_ORIGIN: 'https://files.example' };
    const hosted = createTestRegistry(contentEnv);
    const hostedSteps = draftSteps(hosted);
    const draft = await hostedSteps.readyDraft('host-ann', {
      rights: { ...WEB_ONLY, derivatives: true, bemuseDistribution: true },
    });
    const release = await json(
      await hosted.request(`/v0/drafts/${draft.id}/publish`, {
        method: 'POST',
        as: 'host-ann',
        key: hostedSteps.key(),
        headers: { 'if-match': `"${draft.generation}"` },
        json: { visibility: 'public' },
      }),
    );
    const manifest = await json(await hosted.request(pathOf(release.manifestURL)));
    const base = `https://files.example/releases/${release.id}/`;
    expect(manifest.profiles[0].assets[0].blob.url).toMatch(new RegExp(`^${base}files/[0-9a-f]{64}$`));
    expect(manifest.distributions.bemuse.manifestURL).toBe(`${base}bemuse/bemuse-song.json`);
    const file = await hosted.app.request(`${base}files/${KICK}`, {}, contentEnv);
    expect(await file.text()).toBe('RIFF');
    const song = await hosted.app.request(`${base}bemuse/bemuse-song.json`, {}, contentEnv);
    expect(song.status).toBe(200);
    expect(song.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect((await hosted.app.request(`${base}bemuse/../manifest.json`, {}, contentEnv)).status).toBe(404);
    // The content host answers a miss in one line of plain text, not a Registry page.
    for (const url of ['https://files.example/', 'https://files.example/v0/tracks', `${base}files/${'0'.repeat(64)}`]) {
      const missing = await hosted.app.request(url, {}, contentEnv);
      expect(missing.status).toBe(404);
      expect(missing.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(await missing.text()).toMatch(/^No such (resource|file)\.\n$/);
    }
    expect((await hosted.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(404);
    await bindings.dispose();
  }, 60_000);
});
