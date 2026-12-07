import { sha256Hex } from '@be-music/shared-utils/hash';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { runPendingJobs } from './jobs/handlers.ts';
import { JOB_LEASE_MS as SCAN_LEASE_MS, MAX_JOB_ATTEMPTS as MAX_SCAN_ATTEMPTS } from './jobs/runner.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let keyCounter = 0;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const key = () => `scan-key-${(keyCounter += 1)}`;
const encode = (text: string) => new TextEncoder().encode(text);
const CHART = '#TITLE Song\n#WAV01 kick.wav\n#00111:01\n#00118:01';

/** A draft of `as` with `files` uploaded and committed; returns its ID and the queued scan job. */
async function committedDraft(as: string, files: Record<string, string>) {
  const publisherId = await registry.artistOf(as);
  const draft = await json(
    await registry.request('/v1/drafts', { method: 'POST', as, key: key(), json: { publisherId } }),
  );
  for (const [path, text] of Object.entries(files)) {
    const bytes = encode(text);
    const session = await json(
      await registry.request(`/v1/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path, size: bytes.length },
      }),
    );
    await registry.request(`/v1/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v1/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
  }
  const committed = await json(
    await registry.request(`/v1/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': '"1"' },
    }),
  );
  return { draftId: draft.id as string, jobId: committed.job.id as string };
}

const readDraft = async (as: string, id: string) => json(await registry.request(`/v1/drafts/${id}`, { as }));

describe('scan', () => {
  test('starts after the commit, hashes every file and reports the charts', async () => {
    const { draftId, jobId } = await committedDraft('scan-ann', {
      'song/7key.bms': CHART,
      'song/kick.wav': 'RIFF',
    });
    expect((await registry.request(`/v1/drafts/${draftId}/scan-report`, { as: 'scan-ann' })).status).toBe(404);
    await registry.runBackground();
    expect(await readDraft('scan-ann', draftId)).toMatchObject({
      state: 'SCANNED',
      latestJob: { id: jobId, state: 'succeeded' },
    });
    const { job, report } = await json(await registry.request(`/v1/drafts/${draftId}/scan-report`, { as: 'scan-ann' }));
    expect(job).toMatchObject({ id: jobId, state: 'succeeded', attempts: 1 });
    expect(report.summary).toEqual({ files: 2, bytes: CHART.length + 4, charts: 1, errors: 0, warnings: 0 });
    expect(report.files[1]).toEqual({
      path: 'song/kick.wav',
      size: 4,
      // SHA-256 of "RIFF", computed by the scan rather than taken from the client.
      sha256: sha256Hex('RIFF'),
      role: 'audio',
    });
    expect(report.charts[0]).toMatchObject({ title: 'Song', assetRefs: ['song/kick.wav'], resolutionComplete: true });
    expect((await registry.request(`/v1/drafts/${draftId}/scan-report`, { as: 'someone-else' })).status).toBe(404);
  });

  test('sends a draft with errors to NEEDS_FIX', async () => {
    const { draftId } = await committedDraft('scan-ben', { 'notes.txt': 'no charts here' });
    await registry.runBackground();
    expect((await readDraft('scan-ben', draftId)).state).toBe('NEEDS_FIX');
    const { report } = await json(await registry.request(`/v1/drafts/${draftId}/scan-report`, { as: 'scan-ben' }));
    expect(report.issues).toEqual([expect.objectContaining({ code: 'no-charts', severity: 'error' })]);
  });

  test('is cancelled, not applied, when the draft changed before it ran', async () => {
    const { draftId, jobId } = await committedDraft('scan-cid', { 'a.bms': '#TITLE A' });
    await registry.request(`/v1/drafts/${draftId}`, {
      method: 'PATCH',
      as: 'scan-cid',
      headers: { 'if-match': '"1"' },
      json: { track: { title: 'Changed' } },
    });
    await registry.runBackground();
    expect(await json(await registry.request(`/v1/jobs/${jobId}`, { as: 'scan-cid' }))).toMatchObject({
      state: 'cancelled',
      progress: { reason: 'superseded' },
    });
    expect((await readDraft('scan-cid', draftId)).state).toBe('UPLOADED');
  });

  test('can be cancelled and retried', async () => {
    const { draftId, jobId } = await committedDraft('scan-dee', { 'a.bms': '#TITLE A' });
    const cancelled = await registry.request(`/v1/jobs/${jobId}/cancel`, { method: 'POST', as: 'scan-dee' });
    expect(await json(cancelled)).toMatchObject({ state: 'cancelled', retryable: true });
    await registry.runBackground();
    expect((await readDraft('scan-dee', draftId)).state).toBe('CANCELLED');
    expect((await registry.request(`/v1/jobs/${jobId}/cancel`, { method: 'POST', as: 'scan-dee' })).status).toBe(409);
    const retried = await registry.request(`/v1/jobs/${jobId}/retry`, { method: 'POST', as: 'scan-dee' });
    expect(await json(retried)).toMatchObject({ state: 'queued', attempts: 0 });
    expect((await readDraft('scan-dee', draftId)).state).toBe('SCANNING');
    expect(await runPendingJobs(registry.scanRunner, 100)).toContain(jobId);
    expect((await readDraft('scan-dee', draftId)).state).toBe('SCANNED');
  });

  test('is taken over by the sweep when its Worker stopped, and fails after its attempts', async () => {
    const { draftId, jobId } = await committedDraft('scan-eli', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    // The last attempt's Worker claimed the job and died: its lease ran out with the job still running.
    await env.DB.prepare(`update jobs set state = 'running', attempts = ?, lease_until = ? where id = ?`)
      .bind(MAX_SCAN_ATTEMPTS, registry.state.clock, jobId)
      .run();
    registry.state.clock += SCAN_LEASE_MS + 1;
    await env.DB.prepare(`update drafts set state = 'SCANNING' where id = ?`).bind(draftId).run();
    await runPendingJobs(registry.scanRunner, 100);
    expect(await json(await registry.request(`/v1/jobs/${jobId}`, { as: 'scan-eli' }))).toMatchObject({
      state: 'failed',
      retryable: true,
      progress: { lastError: 'The job stopped before it finished.' },
    });
    expect((await readDraft('scan-eli', draftId)).state).toBe('FAILED');
  });

  test('retries a scan whose files are missing, then fails it', async () => {
    const { draftId, jobId } = await committedDraft('scan-fox', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    const listed = await env.STAGING!.list({ prefix: `drafts/${draftId}/uploads/` });
    for (const object of listed.objects) await env.STAGING!.delete(object.key);
    for (let attempt = 1; attempt <= MAX_SCAN_ATTEMPTS; attempt += 1) {
      await runPendingJobs(registry.scanRunner, 100);
    }
    const job = await json(await registry.request(`/v1/jobs/${jobId}`, { as: 'scan-fox' }));
    expect(job).toMatchObject({ state: 'failed', attempts: MAX_SCAN_ATTEMPTS });
    expect(job.progress.lastError).toContain('missing from staging');
    expect((await readDraft('scan-fox', draftId)).state).toBe('FAILED');
  });
});
