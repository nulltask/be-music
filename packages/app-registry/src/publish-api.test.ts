import { computeManifestDigest } from '@be-music/registry-schema';
import { sha256Hex, sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { blobKey } from './prepare/run.ts';
import { archiveIndexKey } from './storage/blob-key.ts';
import { draftSteps, RIGHTS_REPORT, TEST_CHART, WEB_ONLY } from './test-support/drafts.ts';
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
    expect(page).not.toContain('data-download-menu');
    expect(page).toContain('Download the files exactly as published.');
    // The track list offers the same ZIP as an icon button beside the play button.
    const list = await (await registry.request('/tracks')).text();
    expect(list).toMatch(new RegExp(`href="[^"]*${archive.url}"[^>]*download[^>]*data-row-archive`));
    // Download comes first, then adding the track to the library, then Play, as in every list row.
    const row = list.slice(
      list.lastIndexOf('<li', list.indexOf(archive.url)),
      list.indexOf('</li>', list.indexOf(archive.url)),
    );
    expect(row.indexOf('data-row-archive')).toBeLessThan(row.indexOf('data-library="add"'));
    expect(row.indexOf('data-library="add"')).toBeLessThan(row.indexOf('data-play'));
    expect(row).toMatch(/href="https:\/\/play\.be-music\.app\/library\/add\?type=track&amp;id=[0-9a-f-]{36}"/);

    const { release: closed } = await published('pub-nozip');
    const closedManifest = await json(await registry.request(pathOf(closed.manifestURL)));
    expect(closedManifest.distributions?.originalArchive).toBeUndefined();
    expect((await json(await registry.request(`/v0/releases/${closed.id}`))).originalArchive).toBeUndefined();
    expect(await trackPage(closedManifest.trackId)).not.toContain('data-original-archive');
  });

  test("makes the ZIP of the files' blobs as it is read, whole or a byte range, and stores none", async () => {
    const { release } = await published('pub-zip-range', { rights: { ...WEB_ONLY, originalDownload: true } });
    const manifest = await json(await registry.request(pathOf(release.manifestURL)));
    const archive = manifest.distributions.originalArchive;
    expect(await env.ARTIFACTS!.head(blobKey(archive.sha256))).toBeNull();
    expect(await env.ARTIFACTS!.head(archiveIndexKey(archive.sha256))).not.toBeNull();
    const whole = await registry.request(archive.url);
    expect(whole.headers.get('content-length')).toBe(String(archive.size));
    expect(whole.headers.get('etag')).toBe(`"${archive.sha256}"`);
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    const zip = new Uint8Array(await whole.arrayBuffer());
    expect(zip.length).toBe(archive.size);
    expect(sha256HexOfBytes(zip)).toBe(archive.sha256);

    // A download resumes: any range is the same bytes, read from the stretches of the blobs it covers.
    const part = await registry.request(archive.url, { headers: { range: 'bytes=20-99' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 20-99/${archive.size}`);
    expect(part.headers.get('content-length')).toBe('80');
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(zip.subarray(20, 100));
    const tail = await registry.request(archive.url, { headers: { range: 'bytes=-22' } });
    expect(new Uint8Array(await tail.arrayBuffer())).toEqual(zip.subarray(zip.length - 22));
    const past = await registry.request(archive.url, { headers: { range: `bytes=${archive.size}-` } });
    expect(past.status).toBe(416);
    const head = await registry.request(archive.url, { method: 'HEAD' });
    expect(head.headers.get('content-length')).toBe(String(archive.size));
    expect(await head.text()).toBe('');
    expect((await registry.request(archive.url, { headers: { 'if-none-match': `"${archive.sha256}"` } })).status).toBe(
      304,
    );

    // A ZIP stored whole, as a Release prepared before the Registry kept indexes has it, is served as it was.
    await env.ARTIFACTS!.put(blobKey(archive.sha256), zip);
    const indexKey = archiveIndexKey(archive.sha256);
    const savedIndex = await (await env.ARTIFACTS!.get(indexKey))!.text();
    await env.ARTIFACTS!.delete(archiveIndexKey(archive.sha256));
    const stored = await registry.request(archive.url, { headers: { range: 'bytes=20-99' } });
    expect(stored.status).toBe(206);
    expect(new Uint8Array(await stored.arrayBuffer())).toEqual(zip.subarray(20, 100));

    // Either lookup of a legacy ZIP can race the switch to a verified index.
    for (const phase of ['head', 'get']) {
      const key = blobKey(archive.sha256);
      await env.ARTIFACTS!.put(key, zip);
      await env.ARTIFACTS!.delete(indexKey);
      const bucket = new Proxy(env.ARTIFACTS!, {
        get(target, name) {
          if (name !== 'head' && name !== 'get') throw new Error('Unexpected bucket method');
          return async (path: string, options?: R2GetOptions) => {
            if (name === phase && path === key) {
              await target.put(indexKey, savedIndex);
              await target.delete(key);
            }
            return name === 'head' ? target.head(path) : target.get(path, options);
          };
        },
      });
      const during = await createTestRegistry({ ...env, ARTIFACTS: bucket }).request(archive.url, {
        headers: { range: 'bytes=20-99' },
      });
      expect(during.status).toBe(206);
      expect(new Uint8Array(await during.arrayBuffer())).toEqual(zip.subarray(20, 100));
    }
  });

  test('answers 404 for a ZIP whose index is of another version, and serves it again once the index is written', async () => {
    const { release } = await published('pub-zip-version', { rights: { ...WEB_ONLY, originalDownload: true } });
    const { distributions } = await json(await registry.request(pathOf(release.manifestURL)));
    const { sha256, url } = distributions.originalArchive;
    const key = archiveIndexKey(sha256);
    const index = await (await env.ARTIFACTS!.get(key))!.json<Record<string, unknown>>();
    expect(index.version).toBe(0);
    await env.ARTIFACTS!.put(key, JSON.stringify({ ...index, version: 1 }));
    expect((await registry.request(url)).status).toBe(404);
    // The release itself stays readable: only the ZIP needs the index.
    expect((await registry.request(pathOf(release.manifestURL))).status).toBe(200);
    await env.ARTIFACTS!.put(key, JSON.stringify(index));
    expect((await registry.request(url)).status).toBe(200);
  });

  test('publishes a draft whose ZIP was stored whole, and refuses one whose ZIP has neither index nor blob', async () => {
    const rights = { ...WEB_ONLY, originalDownload: true };
    const files = { 'song/a.bms': TEST_CHART, 'song/kick.wav': wavText(202, 'legacy') };
    const draft = await steps.readyDraft('pub-zip-old', { rights, files });
    const { manifest } = await json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as: 'pub-zip-old' }));
    const archive = manifest.distributions.originalArchive;
    await env.ARTIFACTS!.delete(archiveIndexKey(archive.sha256));
    const refused = await publish('pub-zip-old', draft.id, draft.generation);
    expect(refused.status).toBe(409);
    expect((await json(refused)).code).toBe('artifact-missing');

    // The stored ZIP stands in for the index, when it is as long as the manifest says.
    await env.ARTIFACTS!.put(blobKey(archive.sha256), new Uint8Array(archive.size));
    expect((await publish('pub-zip-old', draft.id, draft.generation)).status).toBe(201);
    expect(await env.DB.prepare('select r2_key from blobs where sha256 = ?').bind(archive.sha256).first('r2_key')).toBe(
      blobKey(archive.sha256),
    );
  });

  test('refuses a missing compact ZIP member even when its profile delivers a bundle', async () => {
    const as = 'pub-zip-member';
    const draft = await steps.readyDraft(as, {
      rights: { ...WEB_ONLY, originalDownload: true, derivatives: true },
      files: {
        'song/a.bms': TEST_CHART + '\n#WAV02 snare.wav',
        'song/kick.wav': wavText(260, 'kick'),
        'song/snare.wav': wavText(280, 'snare'),
      },
    });
    const { manifest } = await json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as }));
    const profile = manifest.profiles.find((item: { id: string }) => item.id === 'native-web');
    const member = profile.assets[0].bundleSlice.sha256;
    const key = blobKey(member);
    const object = (await env.ARTIFACTS!.get(key))!;
    const bytes = await object.arrayBuffer();
    await env.ARTIFACTS!.delete(key);
    try {
      const refused = await publish(as, draft.id, draft.generation);
      expect(refused.status).toBe(409);
      expect((await json(refused)).code).toBe('artifact-missing');
    } finally {
      await env.ARTIFACTS!.put(key, bytes, { customMetadata: object.customMetadata ?? {} });
    }
  });

  test('delivers individual originals and ZIP ranges from a bundle without exposing adjacent bytes', async () => {
    const files = {
      'song/a.bms': TEST_CHART + '\n#WAV02 snare.wav\n#00211:02',
      'song/kick.wav': 'RIFF-start-member',
      'song/snare.wav': 'RIFF-end-member',
    };
    const { release, draft } = await published('pub-slices', {
      rights: { ...WEB_ONLY, originalDownload: true },
      files,
    });
    const manifest = await json(await registry.request(pathOf(release.manifestURL)));
    const file = manifest.sourceFiles.find((item: { path: string }) => item.path === 'song/snare.wav');
    const meta = await env.ARTIFACTS!.head(blobKey(file.sha256));
    expect(meta?.size).toBe(0);
    expect(meta?.customMetadata?.offset).toBe(String(files['song/kick.wav'].length));
    expect(
      (await env.ARTIFACTS!.list({ prefix: `drafts/${draft.id}/` })).objects.filter((o) => o.key.includes('/members/')),
    ).toEqual([]);
    const full = await registry.request(file.url);
    expect(full.headers.get('content-length')).toBe(String(file.size));
    expect(await full.text()).toBe(files['song/snare.wav']);
    const first = manifest.sourceFiles.find((item: { path: string }) => item.path === 'song/kick.wav');
    const part = await registry.request(first.url, { headers: { range: 'bytes=4-999' } });
    expect(part.status).toBe(206);
    expect(await part.text()).toBe(files['song/kick.wav'].slice(4));
    const archive = manifest.distributions.originalArchive;
    const zip = new Uint8Array(await (await registry.request(archive.url)).arrayBuffer());
    expect(sha256HexOfBytes(zip)).toBe(archive.sha256);
    const at = Buffer.from(zip).indexOf(files['song/snare.wav']);
    expect(at).toBeGreaterThan(0);
    expect(
      await (await registry.request(archive.url, { headers: { range: `bytes=${at + 5}-${at + 7}` } })).text(),
    ).toBe('end');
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
    expect(page).toContain('data-download-menu');
    expect(page).toContain('Compact ZIP technical details');
    expect(page.indexOf('data-library=')).toBeLessThan(page.indexOf('data-download-menu'));
    expect(page).toContain('You can play without adding this track');
    // With the original files on offer too, the track list's one download button takes those.
    const list = await (await registry.request('/tracks')).text();
    expect(list).toMatch(
      new RegExp(`href="[^"]*${manifest.distributions.originalArchive.url}"[^>]*download[^>]*data-row-archive`),
    );
    // Each action also has a tooltip.
    expect(list).toMatch(/data-row-archive[^>]*aria-label="([^"]+)"[^>]*data-tooltip="\1"/);
    expect(list).toMatch(/data-play\s[^>]*aria-label="([^"]+)"[^>]*data-tooltip="\1"/);
    expect(list).not.toMatch(new RegExp(`href="[^"]*${compact.url}"`));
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

describe('changing visibility', () => {
  test('makes a published Release private to its authors and public again', async () => {
    const { release } = await published('vis-ann');
    const change = (visibility: string, as = 'vis-ann') =>
      registry.request(`/v0/releases/${release.id}/visibility`, { method: 'PUT', as, json: { visibility } });
    expect((await registry.request(`/v0/releases/${release.id}`)).status).toBe(200);
    // Only who may publish for its Publisher changes it; anyone else finds no such Release.
    expect((await change('private', 'vis-other')).status).toBe(404);

    const hidden = await change('private');
    expect(hidden.status).toBe(200);
    expect(await json(hidden)).toMatchObject({ id: release.id, visibility: 'private' });
    expect((await registry.request(`/v0/releases/${release.id}`)).status).toBe(404);
    expect((await registry.request(pathOf(release.manifestURL))).status).toBe(404);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(404);
    expect((await registry.request(pathOf(release.manifestURL), { as: 'vis-ann' })).status).toBe(200);
    // Choosing the visibility it has changes nothing.
    expect((await change('private')).status).toBe(200);

    const shown = await change('public');
    expect(await json(shown)).toMatchObject({ visibility: 'public' });
    expect((await registry.request(`/v0/releases/${release.id}`)).status).toBe(200);
    expect((await registry.request(`/releases/${release.id}/files/${KICK}`)).status).toBe(200);
    expect((await change('secret')).status).toBe(422);
  });

  test('leaves a Release taken down as it is', async () => {
    const { release } = await published('vis-yank');
    await registry.request(`/v0/releases/${release.id}/yank`, { method: 'POST', as: 'vis-yank', json: {} });
    const refused = await registry.request(`/v0/releases/${release.id}/visibility`, {
      method: 'PUT',
      as: 'vis-yank',
      json: { visibility: 'public' },
    });
    expect(refused.status).toBe(409);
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

  test('keeps the chart ID at its path when a file sorted before it has its earlier bytes', async () => {
    const revision = async (files: Record<string, string>, distributionId?: string) => {
      const { release } = await published('upd-carry', {
        files: { ...files, 'song/kick.wav': 'RIFF' },
        ...(distributionId === undefined ? {} : { distributionId }),
      });
      const manifest = await json(await registry.request(pathOf(release.manifestURL)));
      const ids = Object.fromEntries(
        manifest.charts.map((chart: { sourcePath: string; chartId: string }) => [chart.sourcePath, chart.chartId]),
      ) as Record<string, string>;
      return { distributionId: release.distributionId as string, ids };
    };
    const first = await revision({ 'song/m.bms': TEST_CHART });
    const id = first.ids['song/m.bms'];
    // The chart is edited in place, and its earlier version stays beside it under another name.
    const second = await revision(
      { 'song/a-old.bms': TEST_CHART, 'song/m.bms': `${TEST_CHART}\n#00211:01` },
      first.distributionId,
    );
    expect(second.ids['song/m.bms']).toBe(id);
    expect(second.ids['song/a-old.bms']).not.toBe(id);
    // Renamed, the chart keeps its ID by its bytes, and then at its new path when another chart takes the old one.
    const third = await revision({ 'song/z.bms': `${TEST_CHART}\n#00211:01` }, first.distributionId);
    expect(third.ids['song/z.bms']).toBe(id);
    const fourth = await revision(
      { 'song/m.bms': `${TEST_CHART}\n#00311:01`, 'song/z.bms': `${TEST_CHART}\n#00211:01` },
      first.distributionId,
    );
    expect(fourth.ids['song/z.bms']).toBe(id);
    expect(fourth.ids['song/m.bms']).not.toBe(id);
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

  test('keeps when the chart files last changed, and lists tracks by it', async () => {
    const work = (title: string, dates: Record<string, string>) =>
      published('sort-ann', { dates, config: { track: { title: `Sortable ${title}`, artist: 'Sorter' } } });
    // The newest chart file counts, not a sound that was added later.
    const y2008 = await work('2008', {
      'song/a.bms': '2008-05-01T21:30:12+09:00',
      'song/kick.wav': '2020-01-01T00:00:00+00:00',
    });
    expect(y2008.release.filesModifiedAt).toBe('2008-05-01T12:30:12.000Z');
    const y2003 = await work('2003', { 'song/a.bms': '2003-02-01T00:00:00+00:00' });
    expect(y2003.release.filesModifiedAt).toBe('2003-02-01T00:00:00.000Z');
    // No time, the clocks' zero and a time after the publication say nothing; such a track stands at its publication.
    const undated = await work('undated', {});
    const zero = await work('zero', { 'song/a.bms': '1970-01-01T00:00:00+00:00' });
    const future = await work('future', { 'song/a.bms': '2999-01-01T00:00:00+00:00' });
    for (const { release } of [undated, zero, future]) expect(release.filesModifiedAt).toBeNull();

    const titles = async (sort: string) => {
      const found: string[] = [];
      let cursor: string | null = null;
      do {
        const page: Record<string, any> = await json(
          await registry.request(`/v0/tracks?q=sortable&limit=2${sort}${cursor === null ? '' : `&cursor=${cursor}`}`),
        );
        found.push(...page.items.map((item: { title: string }) => item.title.replace('Sortable ', '')));
        cursor = page.nextCursor;
      } while (cursor !== null);
      return found;
    };
    expect(await titles('')).toEqual(['future', 'zero', 'undated', '2003', '2008']);
    expect(await titles('&sort=modified-asc')).toEqual(['2003', '2008', 'undated', 'zero', 'future']);
    expect(await titles('&sort=modified')).toEqual(['future', 'zero', 'undated', '2008', '2003']);
    expect((await registry.request('/v0/tracks?sort=nope')).status).toBe(400);

    // The last publication reaches the Artist's catalog, which its page lists.
    await registry.runBackground();
    // The pages offer the same orders, and a search keeps the one chosen.
    const order = (page: string) => [...page.matchAll(/title="Sortable (\w+)"/g)].map((match) => match[1]);
    const list = await (await registry.request('/tracks?q=sortable&sort=modified-asc')).text();
    expect(order(list)).toEqual(['2003', '2008', 'undated', 'zero', 'future']);
    expect(list).toMatch(/<input type="hidden" name="sort" value="modified-asc"/);
    expect(list).toContain('2003-02-01T00:00:00.000Z');
    const artist = async (query: string) => (await registry.request(`/artists/sort-ann${query}`)).text();
    expect(order(await artist('?sort=modified-asc'))).toEqual(['2003', '2008', 'undated', 'zero', 'future']);
    expect(order(await artist('?sort=modified'))).toEqual(['future', 'zero', 'undated', '2008', '2003']);
    expect(order(await artist(''))).toEqual(['2008', '2003', 'undated', 'zero', 'future']);

    // An update carries the times of the files it keeps.
    const next = await published('sort-ann', {
      distributionId: y2003.release.distributionId,
      dates: { 'song/a.bms': '2004-02-01T00:00:00+00:00' },
      config: { track: { title: 'Sortable 2003', artist: 'Sorter' } },
    });
    expect(next.release).toMatchObject({ revision: 2, filesModifiedAt: '2004-02-01T00:00:00.000Z' });
  });

  test("lists each of a track's Distributions with its own charts, by path", async () => {
    const chart = (title: string) => `#TITLE ${title}\n#WAV01 kick.wav\n#00315:01`;
    const a = await published('dist-ann', { files: { 'z.bms': chart('Z'), 'a.bms': chart('A'), 'kick.wav': 'RIFF' } });
    const b = await published('dist-ann', { files: { 'b.bms': chart('B'), 'kick.wav': 'RIFF' } });
    const trackOf = (id: string) =>
      env.DB.prepare('select track_id from distributions where id = ?').bind(id).first<string>('track_id');
    const trackId = await trackOf(a.release.distributionId);
    await env.DB.prepare('update distributions set track_id = ? where id = ?')
      .bind(trackId, b.release.distributionId)
      .run();
    const track = await json(await registry.request(`/v0/tracks/${trackId}`));
    const paths = Object.fromEntries(
      track.distributions.map((entry: { release: { id: string }; charts: { sourcePath: string }[] }) => [
        entry.release.id,
        entry.charts.map(({ sourcePath }) => sourcePath),
      ]),
    );
    expect(paths).toEqual({ [a.release.id]: ['a.bms', 'z.bms'], [b.release.id]: ['b.bms'] });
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
      json: { releaseId: release.id, category: 'rights', details: 'This is my song.', ...RIGHTS_REPORT },
    });
    expect(filed.status).toBe(201);
    const report = await json(filed);
    expect(report).toMatchObject({ releaseId: release.id, status: 'open' });
    expect(await (await env.ARTIFACTS!.get(`reports/${report.id}.json`))!.json()).toMatchObject({
      details: 'This is my song.',
      ...RIGHTS_REPORT,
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
    // Whatever the host answers, a browser runs none of it (registry-spec section 9.1).
    for (const [url, init, status] of [
      [`${base}files/${KICK}`, {}, 200],
      [`${base}files/${KICK}`, { method: 'HEAD' }, 200],
      [`${base}files/${KICK}`, { headers: { range: 'bytes=9-' } }, 416],
      [`${base}files/${KICK}`, { method: 'OPTIONS' }, 204],
      [`${base}files/${'0'.repeat(64)}`, {}, 404],
      ['https://files.example/', {}, 404],
      ['https://files.example/', { method: 'OPTIONS' }, 404],
      ['https://files.example/compilations/x/index.json', {}, 404],
    ] as const) {
      const answer = await hosted.app.request(url, init, contentEnv);
      expect([url, answer.status]).toEqual([url, status]);
      expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
      expect(answer.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    }
    await bindings.dispose();
  }, 60_000);
});
