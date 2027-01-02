import { sha256Hex } from '@be-music/shared-utils/hash';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import type { Env } from './env.ts';
import { runPendingJobs } from './jobs/handlers.ts';
import {
  failJobAttempt,
  JOB_LEASE_MS as SCAN_LEASE_MS,
  MAX_JOB_ATTEMPTS as MAX_SCAN_ATTEMPTS,
  MAX_JOB_DEFERRALS,
  runJob,
} from './jobs/runner.ts';
import { MAX_CHART_BYTES } from './scan/analyze.ts';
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
    await registry.request('/v0/drafts', { method: 'POST', as, key: key(), json: { publisherId } }),
  );
  for (const [path, text] of Object.entries(files)) {
    const bytes = encode(text);
    const session = await json(
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path, size: bytes.length },
      }),
    );
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
  }
  const committed = await json(
    await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': '"1"' },
    }),
  );
  return { draftId: draft.id as string, jobId: committed.job.id as string };
}

const readDraft = async (as: string, id: string) => json(await registry.request(`/v0/drafts/${id}`, { as }));

describe('scan', () => {
  test('starts after the commit, hashes every file and reports the charts', async () => {
    const { draftId, jobId } = await committedDraft('scan-ann', {
      'song/7key.bms': CHART,
      'song/kick.wav': 'RIFF',
    });
    expect((await registry.request(`/v0/drafts/${draftId}/scan-report`, { as: 'scan-ann' })).status).toBe(404);
    await registry.runBackground();
    expect(await readDraft('scan-ann', draftId)).toMatchObject({
      state: 'SCANNED',
      latestJob: { id: jobId, state: 'succeeded' },
    });
    const { job, report } = await json(await registry.request(`/v0/drafts/${draftId}/scan-report`, { as: 'scan-ann' }));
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
    expect((await registry.request(`/v0/drafts/${draftId}/scan-report`, { as: 'someone-else' })).status).toBe(404);
  });

  test('has the Container analyze a chart too large for the Worker', async () => {
    const large = `${CHART}\n${';'.repeat(MAX_CHART_BYTES)}`;
    const { draftId } = await committedDraft('scan-lou', { 'a.bms': large, 'b.bms': CHART, 'kick.wav': 'RIFF' });
    await registry.runBackground();
    expect(registry.state.largeCharts).toEqual(['a.bms']);
    expect((await readDraft('scan-lou', draftId)).state).toBe('SCANNED');
    const { report } = await json(await registry.request(`/v0/drafts/${draftId}/scan-report`, { as: 'scan-lou' }));
    expect(report.issues).toEqual([]);
    expect(report.charts).toMatchObject([
      { path: 'a.bms', sha256: sha256Hex(large), assetRefs: ['kick.wav'] },
      { path: 'b.bms', assetRefs: ['kick.wav'] },
    ]);
    // What a player plays is the same, whichever of the two read the file.
    expect(report.charts[0].chartFingerprint).toBe(report.charts[1].chartFingerprint);
  });

  test('sends a draft with errors to NEEDS_FIX', async () => {
    const { draftId } = await committedDraft('scan-ben', { 'notes.txt': 'no charts here' });
    await registry.runBackground();
    expect((await readDraft('scan-ben', draftId)).state).toBe('NEEDS_FIX');
    const { report } = await json(await registry.request(`/v0/drafts/${draftId}/scan-report`, { as: 'scan-ben' }));
    expect(report.issues).toEqual([expect.objectContaining({ code: 'no-charts', severity: 'error' })]);
  });

  test('is cancelled, not applied, when the files changed before it ran', async () => {
    const { draftId, jobId } = await committedDraft('scan-cid', { 'a.bms': '#TITLE A' });
    const added = await registry.request(`/v0/drafts/${draftId}/uploads`, {
      method: 'POST',
      as: 'scan-cid',
      key: key(),
      json: { path: 'b.bms', size: 8 },
    });
    expect(added.status).toBe(201);
    await registry.runBackground();
    expect(await json(await registry.request(`/v0/jobs/${jobId}`, { as: 'scan-cid' }))).toMatchObject({
      state: 'cancelled',
      progress: { reason: 'superseded' },
    });
    expect(await readDraft('scan-cid', draftId)).toMatchObject({ state: 'UPLOADING', generation: 2 });
  });

  test('takes the settings while it is queued or running, at the same generation, and keeps them', async () => {
    const { draftId } = await committedDraft('scan-gus', { 'a.bms': '#TITLE A\n#ARTIST Gus' });
    const edit = (generation: number, title: string) =>
      registry.request(`/v0/drafts/${draftId}`, {
        method: 'PATCH',
        as: 'scan-gus',
        headers: { 'if-match': `"${generation}"` },
        json: { track: { title } },
      });
    expect(await json(await edit(1, 'Changed'))).toMatchObject({ state: 'UPLOADED', generation: 1 });
    await registry.runBackground();
    // The scan fills in what was left empty and keeps the title saved while it ran.
    expect(await readDraft('scan-gus', draftId)).toMatchObject({
      state: 'SCANNED',
      generation: 1,
      config: { track: { title: 'Changed', artist: 'Gus' } },
    });
    expect(await json(await edit(1, 'Again'))).toMatchObject({ state: 'SCANNED', generation: 2 });
  });

  test('does not overwrite settings saved while its result was on its way', async () => {
    const { draftId, jobId } = await committedDraft('scan-kay', { 'a.bms': '#TITLE A\n#ARTIST Kay' });
    registry.state.background.splice(0);
    // Another request saves the settings as the scan finishes: the first write of its result finds them changed.
    const db = registry.scanRunner.env.DB;
    let saved = false;
    const racing = new Proxy(db, {
      get(target, property) {
        if (property === 'batch') {
          return async (statements: D1PreparedStatement[]) => {
            if (!saved && statements.length === 3) {
              saved = true;
              await target
                .prepare(`update drafts set config_json = json_set(config_json, '$.track.title', 'Saved') where id = ?`)
                .bind(draftId)
                .run();
            }
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, property) as unknown;
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });
    const runner = { ...registry.scanRunner, env: { ...registry.scanRunner.env, DB: racing } };
    expect(await runPendingJobs(runner, 100)).toContain(jobId);
    expect(saved).toBe(true);
    expect(await readDraft('scan-kay', draftId)).toMatchObject({
      state: 'SCANNED',
      config: { track: { title: 'Saved', artist: 'Kay' } },
    });
  });

  test('stays retryable when the settings change after it was cancelled', async () => {
    const { draftId, jobId } = await committedDraft('scan-hal', { 'a.bms': '#TITLE A' });
    await registry.request(`/v0/jobs/${jobId}/cancel`, { method: 'POST', as: 'scan-hal' });
    await registry.runBackground();
    const edited = await registry.request(`/v0/drafts/${draftId}`, {
      method: 'PATCH',
      as: 'scan-hal',
      headers: { 'if-match': '"1"' },
      json: { track: { title: 'Changed' } },
    });
    expect(await json(edited)).toMatchObject({ state: 'CANCELLED', generation: 2 });
    const retried = await registry.request(`/v0/jobs/${jobId}/retry`, { method: 'POST', as: 'scan-hal' });
    expect(await json(retried)).toMatchObject({ state: 'queued', generation: 2 });
    expect(await runPendingJobs(registry.scanRunner, 100)).toContain(jobId);
    expect(await readDraft('scan-hal', draftId)).toMatchObject({ state: 'SCANNED', generation: 2 });
    const { report } = await json(await registry.request(`/v0/drafts/${draftId}/scan-report`, { as: 'scan-hal' }));
    expect(report).toMatchObject({ generation: 2, summary: { files: 1, charts: 1 } });
  });

  test('ignores a run whose lease ran out once another run claimed the job', async () => {
    const { draftId, jobId } = await committedDraft('scan-ian', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    const stale = { id: jobId, draft_id: draftId, generation: 1, attempts: 1, kind: 'scan' as const };
    // A second run holds the job: the first run's failure must not queue it again under that run.
    await env.DB.prepare(`update jobs set state = 'running', attempts = 2, lease_until = ? where id = ?`)
      .bind(registry.state.clock + SCAN_LEASE_MS, jobId)
      .run();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await failJobAttempt(registry.scanRunner, stale, new Error('The job was cancelled or claimed again.'));
    expect(await json(await registry.request(`/v0/jobs/${jobId}`, { as: 'scan-ian' }))).toMatchObject({
      state: 'running',
      attempts: 2,
    });
    await failJobAttempt(registry.scanRunner, { ...stale, attempts: 2 }, new Error('It failed.'));
    expect(await json(await registry.request(`/v0/jobs/${jobId}`, { as: 'scan-ian' }))).toMatchObject({
      state: 'queued',
      progress: { lastError: 'It failed.' },
    });
    // Text alone while the job runs again: a log that holds the error would become a Workers Issue.
    expect(warn).toHaveBeenLastCalledWith(`The scan job ${jobId} failed attempt 2 and runs again: It failed.`);
    expect(error).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  test('can be cancelled and retried', async () => {
    const { draftId, jobId } = await committedDraft('scan-dee', { 'a.bms': '#TITLE A' });
    const cancelled = await registry.request(`/v0/jobs/${jobId}/cancel`, { method: 'POST', as: 'scan-dee' });
    expect(await json(cancelled)).toMatchObject({ state: 'cancelled', retryable: true });
    await registry.runBackground();
    expect((await readDraft('scan-dee', draftId)).state).toBe('CANCELLED');
    expect((await registry.request(`/v0/jobs/${jobId}/cancel`, { method: 'POST', as: 'scan-dee' })).status).toBe(409);
    const retried = await registry.request(`/v0/jobs/${jobId}/retry`, { method: 'POST', as: 'scan-dee' });
    expect(await json(retried)).toMatchObject({ state: 'queued', attempts: 0 });
    expect((await readDraft('scan-dee', draftId)).state).toBe('SCANNING');
    expect(await runPendingJobs(registry.scanRunner, 100)).toContain(jobId);
    expect((await readDraft('scan-dee', draftId)).state).toBe('SCANNED');
  });

  test('is taken over by the sweep when its Worker stopped, put off once its attempts are used, then run again', async () => {
    const { draftId, jobId } = await committedDraft('scan-eli', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    // The last attempt's Worker claimed the job and died: its lease ran out with the job still running.
    await env.DB.prepare(`update jobs set state = 'running', attempts = ?, lease_until = ? where id = ?`)
      .bind(MAX_SCAN_ATTEMPTS, registry.state.clock, jobId)
      .run();
    registry.state.clock += SCAN_LEASE_MS + 1;
    await env.DB.prepare(`update drafts set state = 'SCANNING' where id = ?`).bind(draftId).run();
    // A Worker that stops says nothing about the files: the scan waits and runs again instead of failing.
    expect(await runPendingJobs(registry.scanRunner, 100)).not.toContain(jobId);
    const deferred = await json(await registry.request(`/v0/jobs/${jobId}`, { as: 'scan-eli' }));
    expect(deferred).toMatchObject({
      state: 'queued',
      attempts: 0,
      retryable: true,
      progress: { lastError: 'The job stopped before it finished.' },
    });
    expect(Date.parse(deferred.retryAt as string)).toBeGreaterThan(registry.state.clock);
    expect((await readDraft('scan-eli', draftId)).state).toBe('SCANNING');
    // Not before its time.
    expect(await runPendingJobs(registry.scanRunner, 100)).not.toContain(jobId);
    registry.state.clock = Date.parse(deferred.retryAt as string);
    expect(await runPendingJobs(registry.scanRunner, 100)).toContain(jobId);
    expect((await readDraft('scan-eli', draftId)).state).toBe('SCANNED');
  });

  test('fails a stopped job for good once it was put off MAX_JOB_DEFERRALS times', async () => {
    const { draftId, jobId } = await committedDraft('scan-fay', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    await env.DB.prepare(`update jobs set state = 'running', attempts = ?, lease_until = ?, deferrals = ? where id = ?`)
      .bind(MAX_SCAN_ATTEMPTS, registry.state.clock, MAX_JOB_DEFERRALS, jobId)
      .run();
    registry.state.clock += SCAN_LEASE_MS + 1;
    await env.DB.prepare(`update drafts set state = 'SCANNING' where id = ?`).bind(draftId).run();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await runPendingJobs(registry.scanRunner, 100);
    expect(error).toHaveBeenCalledWith(`The scan job ${jobId} failed`, expect.any(Error));
    error.mockRestore();
    expect(await json(await registry.request(`/v0/jobs/${jobId}`, { as: 'scan-fay' }))).toMatchObject({
      state: 'failed',
      retryable: true,
      retryAt: null,
      progress: { lastError: 'The job stopped before it finished.' },
    });
    expect((await readDraft('scan-fay', draftId)).state).toBe('FAILED');
  });

  test('runs a job put off at once when retried', async () => {
    const { draftId, jobId } = await committedDraft('scan-gil', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    await env.DB.prepare(`update jobs set retry_at = ?, deferrals = 1 where id = ?`)
      .bind(registry.state.clock + 3_600_000, jobId)
      .run();
    expect(await runPendingJobs(registry.scanRunner, 100)).not.toContain(jobId);
    const retried = await registry.request(`/v0/jobs/${jobId}/retry`, { method: 'POST', as: 'scan-gil' });
    expect(await json(retried)).toMatchObject({ state: 'queued', retryAt: null, retryable: false });
    expect(await runPendingJobs(registry.scanRunner, 100)).toContain(jobId);
    expect((await readDraft('scan-gil', draftId)).state).toBe('SCANNED');
  });

  test('fails the attempt of a handler that throws, without waiting for the lease', async () => {
    const { jobId } = await committedDraft('scan-hal', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    const throwing = async () => {
      throw new Error('D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.');
    };
    expect(await runJob(registry.scanRunner, { scan: throwing, prepare: throwing, permissions: throwing }, jobId)).toBe(
      'retry',
    );
    expect(await json(await registry.request(`/v0/jobs/${jobId}`, { as: 'scan-hal' }))).toMatchObject({
      state: 'queued',
      attempts: 1,
      retryAt: null,
      progress: { lastError: expect.stringContaining('D1 DB is overloaded') },
    });
  });

  test('retries a scan whose files are missing, then fails it', async () => {
    const { draftId, jobId } = await committedDraft('scan-fox', { 'a.bms': '#TITLE A' });
    registry.state.background.splice(0);
    const listed = await env.STAGING!.list({ prefix: `drafts/${draftId}/uploads/` });
    for (const object of listed.objects) await env.STAGING!.delete(object.key);
    for (let attempt = 1; attempt <= MAX_SCAN_ATTEMPTS; attempt += 1) {
      await runPendingJobs(registry.scanRunner, 100);
    }
    const job = await json(await registry.request(`/v0/jobs/${jobId}`, { as: 'scan-fox' }));
    expect(job).toMatchObject({ state: 'failed', attempts: MAX_SCAN_ATTEMPTS });
    expect(job.progress.lastError).toContain('missing from staging');
    expect((await readDraft('scan-fox', draftId)).state).toBe('FAILED');
  });
});
