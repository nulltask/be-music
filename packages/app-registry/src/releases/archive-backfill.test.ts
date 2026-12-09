import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { blobKey } from '../prepare/run.ts';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { BACKFILL_ATTEMPTS, BACKFILL_LEASE_MS, sweepOriginalArchives } from './archive-backfill.ts';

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

/** A public Release that allows downloading the originals, made to look published before it got an archive. */
async function releaseWithoutArchive(as: string) {
  const draft = await steps.readyDraft(as, { rights: { ...WEB_ONLY, originalDownload: true } });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  const release = (await response.json()) as { id: string };
  const archive = await env.DB.prepare(
    `select sha256 from release_blobs where release_id = ? and role = 'original-archive'`,
  )
    .bind(release.id)
    .first<{ sha256: string }>();
  await env.DB.prepare(`delete from release_blobs where release_id = ? and role = 'original-archive'`)
    .bind(release.id)
    .run();
  await env.ARTIFACTS!.delete(blobKey(archive!.sha256));
  return { releaseId: release.id, sha256: archive!.sha256 };
}

const archiveOf = (releaseId: string) =>
  env.DB.prepare(`select sha256 from release_blobs where release_id = ? and role = 'original-archive'`)
    .bind(releaseId)
    .first<{ sha256: string }>();

const setState = (value: object) =>
  env.DB.prepare(
    `insert into registry_settings (key, value_json, updated_at, updated_by_sub) values ('original-archive-backfill', ?1, 0, 'system')
     on conflict (key) do update set value_json = ?1`,
  )
    .bind(JSON.stringify(value))
    .run();

describe('the original archive backfill', () => {
  test('gives a Release published without one the same archive a preparation makes, one Release a sweep', async () => {
    const first = await releaseWithoutArchive('backfill-ann');
    const second = await releaseWithoutArchive('backfill-bob');
    const now = Date.now();
    await sweepOriginalArchives(env, now);
    expect((await archiveOf(first.releaseId))?.sha256).toBe(first.sha256);
    expect(await archiveOf(second.releaseId)).toBeNull();
    const download = await registry.request(`/releases/${first.releaseId}/files/${first.sha256}`);
    expect(download.headers.get('content-disposition')).toContain('attachment');
    expect(Object.keys(unzipSync(new Uint8Array(await download.arrayBuffer()))).sort()).toEqual([
      'song/a.bms',
      'song/kick.wav',
    ]);

    await sweepOriginalArchives(env, now + 60_000);
    expect((await archiveOf(second.releaseId))?.sha256).toBe(second.sha256);
  });

  test('waits while a started backfill holds the lease, and passes over a Release it gave up on', async () => {
    const { releaseId } = await releaseWithoutArchive('backfill-cat');
    const now = Date.now();
    await setState({ releaseId, startedAt: now, attempts: { [releaseId]: 1 } });
    await sweepOriginalArchives(env, now + 60_000);
    expect(await archiveOf(releaseId)).toBeNull();

    await setState({ attempts: { [releaseId]: BACKFILL_ATTEMPTS } });
    await sweepOriginalArchives(env, now + 60_000);
    expect(await archiveOf(releaseId)).toBeNull();

    // A lease past its time is taken up again.
    await setState({ releaseId, startedAt: now, attempts: { [releaseId]: 1 } });
    await sweepOriginalArchives(env, now + BACKFILL_LEASE_MS + 1);
    expect(await archiveOf(releaseId)).not.toBeNull();
  });
});
