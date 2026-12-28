import { sha256Hex } from '@be-music/shared-utils/hash';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { archiveStream, readArchiveIndex } from '../prepare/archive-run.ts';
import { archiveIndexKey, blobKey } from '../storage/blob-key.ts';
import { readBlob, sliceOf } from '../storage/blob-read.ts';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings, wavText } from '../test-support/support.ts';
import { reportBlobGC, storageManifest } from './report.ts';

let bindings: Awaited<ReturnType<typeof startTestBindings>>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
beforeAll(async () => {
  bindings = await startTestBindings();
  registry = createTestRegistry({ ...bindings.env, MODERATOR_SUBS: 'mod' });
  steps = draftSteps(registry);
}, 60000);
afterAll(() => bindings.dispose());

const migrate = (json: object, as = 'mod') =>
  registry.request('/v0/admin/storage/migrate', { method: 'POST', as, json });
const pause = (paused: boolean) => registry.request('/v0/admin/intake', { method: 'PUT', as: 'mod', json: { paused } });
const files = {
  'song/a.bms': '#TITLE Song\n#ARTIST Ann\n#WAV01 kick.wav\n#WAV02 snare.wav\n#00111:01\n#00118:02',
  'song/kick.wav': 'RIFFkick',
  'song/snare.wav': 'RIFFsnare',
};

test('validates old drafts as 0.0.0 on read without relabeling stored objects or releases', async () => {
  const env = bindings.env;
  const bucket = env.ARTIFACTS!;
  const draft = await steps.readyDraft('old', { files });
  const key = (await env.DB.prepare("select report_key from jobs where draft_id=? and kind='prepare'")
    .bind(draft.id)
    .first<string>('report_key'))!;
  const manifest = await (await bucket.get(key))!.json<Record<string, unknown>>();
  expect(manifest.schemaVersion).toBe('0.0.0');
  const legacy = { ...manifest, schemaVersion: '1.0.0' };
  try {
    await bucket.put(key, JSON.stringify(legacy));
    expect((await reportBlobGC(env, Date.now())).blobs.referenced.objects).toBeGreaterThan(0);
    const prepared = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as: 'old' }));
    expect(prepared.manifest.schemaVersion).toBe('0.0.0');
    const preview = await steps.json(
      await registry.request(`/v0/drafts/${draft.id}/previews`, { method: 'POST', as: 'old' }),
    );
    expect(await steps.json(await registry.request(new URL(preview.manifestURL).pathname))).toMatchObject({
      schemaVersion: '0.0.0',
    });
    expect(await (await bucket.get(key))!.json()).toEqual(legacy);
    await expect(storageManifest(bucket, key, false)).rejects.toMatchObject({ code: 'artifact-missing' });
    for (const invalid of [
      { ...legacy, profiles: null },
      { ...legacy, schemaVersion: '1.0.1' },
    ]) {
      await bucket.put(key, JSON.stringify(invalid));
      await expect(reportBlobGC(env, Date.now())).rejects.toMatchObject({ code: 'artifact-missing' });
    }
    await bucket.put(key, JSON.stringify(legacy));
    const published = await registry.request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as: 'old',
      key: steps.key(),
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'private' },
    });
    expect(published.status).toBe(201);
    const releaseKey = (await env.DB.prepare('select manifest_key from releases where draft_id=?')
      .bind(draft.id)
      .first<string>('manifest_key'))!;
    expect(await (await bucket.get(releaseKey))!.json()).toMatchObject({ schemaVersion: '0.0.0' });
  } finally {
    await bucket.put(key, JSON.stringify(manifest));
  }
});

test('checks legacy ZIPs and duplicate members before switching, resumes and preserves delivery bytes', async () => {
  const { DB, ARTIFACTS } = bindings.env;
  const bucket = ARTIFACTS!;
  const as = 'author';
  const draft = await steps.readyDraft(as, { files, rights: { ...WEB_ONLY, originalDownload: true } });
  const { manifest } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as }));
  const hash = manifest.distributions.originalArchive.sha256 as string;
  const key = blobKey(hash);
  const indexKey = archiveIndexKey(hash);
  const index = (await readArchiveIndex(bucket, hash))!;
  const zip = await new Response(archiveStream(bucket, blobKey, index)).arrayBuffer();
  const publish = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'private' },
  });
  expect(publish.status).toBe(201);
  const { id } = await steps.json(publish);
  // Before backfills were part of the manifest, only release_blobs linked a ZIP to its release.
  const releaseKey = (await DB.prepare('select manifest_key from releases where id=?')
    .bind(id)
    .first<string>('manifest_key'))!;
  const released = await (await bucket.get(releaseKey))!.json<Record<string, unknown>>();
  await bucket.put(releaseKey, JSON.stringify({ ...released, distributions: undefined }));
  await DB.prepare('update blobs set r2_key=? where sha256=?').bind(key, hash).run();
  await bucket.delete(indexKey);
  await bucket.put(key, zip);
  const kick = blobKey(sha256Hex('RIFFkick'));
  const snare = blobKey(sha256Hex('RIFFsnare'));
  await bucket.put(kick, 'RIFFkick');
  await bucket.put(snare, 'RIFFsnare');
  expect((await migrate({ kind: 'files' }, as)).status).toBe(404);
  expect((await migrate({ kind: 'files', apply: true })).status).toBe(409);
  expect(await steps.json(await migrate({ kind: 'files' }))).toMatchObject({
    dryRun: true,
    objects: 2,
    bytesSaved: 17,
    next: null,
  });
  expect(await steps.json(await migrate({ kind: 'archives' }))).toMatchObject({ dryRun: true, objects: 1, next: null });
  expect(await bucket.head(indexKey)).toBeNull();
  expect((await bucket.head(kick))?.size).toBe(8);
  expect((await pause(true)).status).toBe(200);
  try {
    await bucket.put(snare, 'RIFFwrong');
    expect((await migrate({ kind: 'files', apply: true })).status).toBe(409);
    expect((await bucket.head(snare))?.size).toBe(9);
    await bucket.put(snare, 'RIFFsnare');
    expect(await steps.json(await migrate({ kind: 'files', apply: true }))).toMatchObject({
      objects: 2,
      dryRun: false,
    });
    expect(sliceOf((await bucket.head(snare))!)).toMatchObject({ offset: 8, size: 9 });
    expect(await new Response((await readBlob(bucket, kick))!.body).text()).toBe('RIFFkick');
    expect(await steps.json(await migrate({ kind: 'files', apply: true }))).toMatchObject({ objects: 0 });
    await bucket.put(key, new Uint8Array(zip.byteLength));
    expect((await migrate({ kind: 'archives', apply: true })).status).toBe(409);
    expect(await bucket.head(indexKey)).toBeNull();
    expect(await bucket.head(key)).not.toBeNull();
    await bucket.put(key, zip);
    await bucket.put(indexKey, JSON.stringify({ ...index, entries: [] }));
    expect((await migrate({ kind: 'archives', apply: true })).status).toBe(409);
    expect(await bucket.head(key)).not.toBeNull();
    await bucket.delete(indexKey);
    expect(await steps.json(await migrate({ kind: 'archives', apply: true }))).toMatchObject({
      objects: 1,
      dryRun: false,
    });
    expect(await bucket.head(key)).toBeNull();
    expect(await DB.prepare('select r2_key from blobs where sha256=?').bind(hash).first('r2_key')).toBe(indexKey);
    const rebuilt = (await readArchiveIndex(bucket, hash))!;
    expect(await new Response(archiveStream(bucket, blobKey, rebuilt)).arrayBuffer()).toEqual(zip);
    await bucket.put(key, zip);
    expect(await steps.json(await migrate({ kind: 'archives', apply: true }))).toMatchObject({
      objects: 1,
      bytesSaved: zip.byteLength,
    });
    expect(await steps.json(await migrate({ kind: 'archives', apply: true }))).toMatchObject({ objects: 0 });
    expect((await reportBlobGC(bindings.env, Date.now())).archives.referenced.objects).toBe(1);
  } finally {
    await pause(false);
  }
}, 30000);

test('paginates legacy draft ZIPs and preserves a ZIP claimed by another draft', async () => {
  const { DB, ARTIFACTS } = bindings.env;
  const bucket = ARTIFACTS!;
  const as = 'compact';
  const draft = await steps.readyDraft(as, {
    files: { ...files, 'song/kick.wav': wavText(202, 'x'), 'song/snare.wav': wavText(202, 'y') },
    rights: { ...WEB_ONLY, originalDownload: true, derivatives: true },
  });
  const { manifest } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as }));
  const hashes: string[] = [
    manifest.distributions.originalArchive.sha256,
    manifest.distributions.compactArchive.sha256,
  ];
  hashes.sort();
  for (const hash of hashes) {
    const index = (await readArchiveIndex(bucket, hash))!;
    const body = await new Response(archiveStream(bucket, blobKey, index)).arrayBuffer();
    await bucket.put(blobKey(hash), body);
    await bucket.delete(archiveIndexKey(hash));
  }
  const first = await steps.json(await migrate({ kind: 'archives' }));
  expect(first).toMatchObject({ objects: 1, next: hashes[0] });
  expect(await steps.json(await migrate({ kind: 'archives', after: first.next }))).toMatchObject({
    objects: 1,
    next: null,
  });
  const claim = await steps.scannedDraft('holder');
  await DB.prepare("update upload_sessions set source='blob',sha256=? where draft_id=? and path='song/kick.wav'")
    .bind(hashes[0]!, claim.id)
    .run();
  await pause(true);
  try {
    expect(await steps.json(await migrate({ kind: 'archives', apply: true }))).toMatchObject({
      objects: 1,
      next: null,
    });
    expect(await bucket.head(blobKey(hashes[0]!))).not.toBeNull();
    expect(await bucket.head(blobKey(hashes[1]!))).toBeNull();
  } finally {
    await pause(false);
  }
}, 30000);

test('resolves a range when a whole member becomes a slice between HEAD and GET', async () => {
  const bucket = bindings.env.ARTIFACTS!;
  const hash = sha256Hex('race');
  const key = blobKey(hash);
  const bundle = sha256Hex('--race--');
  await bucket.put(blobKey(bundle), '--race--');
  await bucket.put(key, 'race');
  const changing = new Proxy(bucket, {
    get(target, name) {
      if (name === 'head')
        return async () => {
          const before = await target.head(key);
          await target.put(key, '', { customMetadata: { bundle, bytes: '8', offset: '2', length: '4' } });
          return before;
        };
      if (name === 'get') return target.get.bind(target);
      throw new Error('Unexpected bucket method');
    },
  });
  const part = await readBlob(changing, key, { offset: 1, length: 2 });
  expect(await new Response(part?.body).text()).toBe('ac');
});
