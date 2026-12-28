import { sha256Hex } from '@be-music/shared-utils/hash';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { archiveIndexKey, blobKey } from '../storage/blob-key.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { PREPARATION_GRACE_MS } from './collect.ts';
import { reportBlobGC } from './report.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
const url = '/v0/admin/gc/report';
const later = () => Date.now() + PREPARATION_GRACE_MS + 60000;
beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: 'mod' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60000);
afterAll(() => dispose());

test('only moderators can request an uncached report, which discloses no file names', async () => {
  expect((await registry.request(url, { as: 'author' })).status).toBe(404);
  const response = await registry.request(url, { as: 'mod' });
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toMatchObject({ dryRun: true, blobs: { candidates: { objects: 0, bytes: 0 } } });
});

test('paginates both prefixes, respects the grace boundary and never removes candidates', async () => {
  const bucket = env.ARTIFACTS!;
  const old = blobKey(sha256Hex('old'));
  const stored = await bucket.put(old, 'old');
  if (stored === null) throw new Error('Failed to store the test blob.');
  const archive = archiveIndexKey(sha256Hex('orphan'));
  await bucket.put(archive, '{}');
  await bucket.put('blobs/unknown', 'other');
  const paged = new Proxy(bucket, {
    get(target, name) {
      if (name === 'list') return (options: R2ListOptions) => target.list({ ...options, limit: 1 });
      throw new Error(`Unexpected R2 operation ${String(name)}`);
    },
  });
  const current = await reportBlobGC({ ...env, ARTIFACTS: paged }, stored.uploaded.getTime() + PREPARATION_GRACE_MS);
  expect(current.blobs.recent).toEqual({ objects: 1, bytes: 3 });
  expect(current.blobs.candidates.objects).toBe(0);
  const report = await reportBlobGC({ ...env, ARTIFACTS: paged }, later());
  expect(report.blobs.candidates).toEqual({ objects: 1, bytes: 3 });
  expect(report.blobs.unknown).toEqual({ objects: 1, bytes: 5 });
  expect(report.archives.candidates).toEqual({ objects: 1, bytes: 2 });
  expect(await (await bucket.get(old))!.text()).toBe('old');
  await bucket.delete([old, archive, 'blobs/unknown']);
});

test('protects a claimed file and its older bundle before preparation, even in an archived draft', async () => {
  const draft = await steps.scannedDraft('claimant');
  const bucket = env.ARTIFACTS!;
  const key = blobKey(sha256Hex('RIFF'));
  const bundle = sha256Hex('aRIFFb');
  await bucket.put(blobKey(bundle), 'aRIFFb');
  await bucket.put(key, '', { customMetadata: { bundle, bytes: '6', offset: '1', length: '4' } });
  await env.DB.prepare('update drafts set archived_at=1 where id=?').bind(draft.id).run();
  await env.DB.prepare("update upload_sessions set source='blob',sha256=? where draft_id=? and path='song/kick.wav'")
    .bind(sha256Hex('RIFF'), draft.id)
    .run();
  try {
    const changing = new Proxy(bucket, {
      get(target, name) {
        if (name === 'list')
          return async (options: R2ListOptions) => {
            await env.DB.prepare("update upload_sessions set state='aborted' where draft_id=?").bind(draft.id).run();
            return target.list(options);
          };
        throw new Error('Unexpected operation');
      },
    });
    await expect(reportBlobGC({ ...env, ARTIFACTS: changing }, later())).rejects.toMatchObject({
      code: 'invalid-state',
    });
    await env.DB.prepare("update upload_sessions set state='completed' where draft_id=?").bind(draft.id).run();
    const report = await reportBlobGC(env, later());
    expect(report.blobs.referenced).toEqual({ objects: 2, bytes: 6 });
    expect(report.blobs.candidates.objects).toBe(0);
    await bucket.delete(blobKey(bundle));
    await expect(reportBlobGC(env, later())).rejects.toMatchObject({ code: 'artifact-missing' });
  } finally {
    await env.DB.prepare("update upload_sessions set state='aborted' where draft_id=?").bind(draft.id).run();
    await bucket.delete([key, blobKey(bundle)]);
  }
});

test('follows a prepared ZIP, a legacy ZIP and a backfill even after publication and takedown', async () => {
  const as = 'publisher';
  const draft = await steps.readyDraft(as, {
    rights: { ...WEB_ONLY, originalDownload: true },
    files: { 'song/a.bms': TEST_CHART, 'song/kick.wav': 'RIFF-one', 'song/notes.txt': 'hello' },
  });
  const bucket = env.ARTIFACTS!;
  const { manifest } = await steps.json(await registry.request(`/v0/drafts/${draft.id}/prepared`, { as }));
  const archive = manifest.distributions.originalArchive;
  const prepared = await reportBlobGC(env, later());
  expect(prepared.archives.referenced.objects).toBe(1);
  expect(prepared.blobs.referenced.objects).toBe(3);
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'private' },
  });
  expect(response.status).toBe(201);
  const { id } = await steps.json(response);
  await env.DB.prepare("update releases set state='yanked',held_at=1 where id=?").bind(id).run();
  await env.DB.prepare("update drafts set state='YANKED' where id=?").bind(draft.id).run();
  const hash = sha256Hex('extra');
  const zip = sha256Hex('backfilled');
  await bucket.put(blobKey(hash), 'extra');
  await bucket.put(
    archiveIndexKey(zip),
    JSON.stringify({ version: 1, entries: [{ path: 'extra', sha256: hash, crc32: 0, size: 5 }] }),
  );
  await env.DB.prepare('insert into blobs(sha256,size,r2_key,created_at) values(?,100,?,1)')
    .bind(zip, archiveIndexKey(zip))
    .run();
  await env.DB.prepare(
    "insert into release_blobs(release_id,sha256,role,media_type) values(?,?,'original-archive','application/zip')",
  )
    .bind(id, zip)
    .run();
  await bucket.delete(archiveIndexKey(archive.sha256));
  await bucket.put(blobKey(archive.sha256), 'legacy');
  const result = await reportBlobGC(env, later());
  expect(result.blobs.referenced.objects).toBe(5);
  expect(result.blobs.candidates.objects).toBe(0);
  expect(result.archives.referenced.objects).toBe(1);
  await bucket.delete(blobKey(hash));
  await expect(reportBlobGC(env, later())).rejects.toMatchObject({ code: 'artifact-missing' });
  await bucket.put(blobKey(hash), 'extra');
});

test('retains originals that a release never offered for download and refuses incomplete scans', async () => {
  const as = 'no-download';
  const draft = await steps.readyDraft(as, {
    files: { 'song/a.bms': TEST_CHART, 'song/kick.wav': 'RIFF-two', 'song/private.txt': 'private' },
  });
  const release = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  expect(release.status).toBe(201);
  expect((await reportBlobGC(env, later())).blobs.candidates.objects).toBe(0);
  await env.DB.prepare("update jobs set state='running' where draft_id=?").bind(draft.id).run();
  await expect(reportBlobGC(env, later())).rejects.toMatchObject({ code: 'invalid-state' });
  await env.DB.prepare("update jobs set state='succeeded' where draft_id=?").bind(draft.id).run();
  const manifest = await env.DB.prepare('select manifest_key from releases where draft_id=?')
    .bind(draft.id)
    .first<string>('manifest_key');
  await env.ARTIFACTS!.delete(manifest!);
  await expect(reportBlobGC(env, later())).rejects.toMatchObject({ code: 'artifact-missing' });
});
