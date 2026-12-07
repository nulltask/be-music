import { sha256HexOfBytes } from '@be-music/shared-utils/hash';
import { createUUIDv7, UUID_V7_RANDOM_BYTES } from '@be-music/registry-schema';
import type { Env } from '../env.ts';
import { analyzeDraftFiles, fileRoleOf, MAX_CHART_BYTES, type ScanFileInput, type ScanReport } from './analyze.ts';

/** A scan that has not finished this long after it was claimed is claimed again. */
export const SCAN_LEASE_MS = 10 * 60 * 1000;

/** Attempts before a scan fails for good. */
export const MAX_SCAN_ATTEMPTS = 3;

/** Scans one scheduled run claims at most. */
export const SCANS_PER_RUN = 4;

export interface ScanRunner {
  env: Env;
  now: () => number;
  randomBytes: (length: number) => Uint8Array;
}

interface JobRow {
  id: string;
  draft_id: string;
  generation: number;
  attempts: number;
}

/** The R2 key of a scan job's report. */
export const scanReportKey = (draftId: string, generation: number, jobId: string) =>
  `drafts/${draftId}/scans/${generation}/${jobId}.json`;

/**
 * Claims a queued scan, or a running one whose lease ran out, for this run. The claim is one conditional update, so
 * two runs never scan the same job at once; a job that used up its attempts is left to `failExhausted`.
 */
async function claim(runner: ScanRunner, jobId: string): Promise<JobRow | undefined> {
  const now = runner.now();
  return (
    (await runner.env.DB.prepare(
      `update jobs set state = 'running', attempts = attempts + 1, lease_until = ?2, updated_at = ?3
       where id = ?1 and kind = 'scan' and attempts < ?4
         and (state = 'queued' or (state = 'running' and lease_until < ?3))
       returning id, draft_id, generation, attempts`,
    )
      .bind(jobId, now + SCAN_LEASE_MS, now, MAX_SCAN_ATTEMPTS)
      .first<JobRow>()) ?? undefined
  );
}

/** SHA-256 of an R2 object, streamed through `crypto.DigestStream` in Workers, read whole elsewhere (tests). */
async function sha256OfObject(object: R2ObjectBody): Promise<string> {
  const DigestStream = (
    crypto as {
      DigestStream?: new (algorithm: string) => WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> };
    }
  ).DigestStream;
  if (DigestStream === undefined) return sha256HexOfBytes(new Uint8Array(await object.arrayBuffer()));
  const stream = new DigestStream('SHA-256');
  await object.body.pipeTo(stream);
  return [...new Uint8Array(await stream.digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Reads a generation's files from staging: every file's SHA-256 (the server's, §5.1) and every chart's bytes. */
async function readInventory(runner: ScanRunner, draftId: string, generation: number) {
  const staging = runner.env.STAGING;
  if (staging === undefined) throw new Error('Upload storage is not configured.');
  const rows = await runner.env.DB.prepare(
    `select i.path as path, s.r2_key as r2_key, s.expected_size as size
     from upload_inventory i join upload_sessions s on s.id = i.session_id
     where i.draft_id = ? and i.generation = ? order by i.path`,
  )
    .bind(draftId, generation)
    .all<{ path: string; r2_key: string; size: number }>();
  const files: ScanFileInput[] = [];
  const chartBytes = new Map<string, Uint8Array>();
  for (const row of rows.results) {
    const object = await staging.get(row.r2_key);
    if (object === null) throw new Error(`The uploaded file ${row.path} is missing from staging.`);
    if (object.size !== row.size)
      throw new Error(`The uploaded file ${row.path} is ${object.size} bytes, not ${row.size}.`);
    if (fileRoleOf(row.path) === 'chart' && row.size <= MAX_CHART_BYTES) {
      const bytes = new Uint8Array(await object.arrayBuffer());
      chartBytes.set(row.path, bytes);
      files.push({ path: row.path, size: row.size, sha256: sha256HexOfBytes(bytes) });
    } else {
      files.push({ path: row.path, size: row.size, sha256: await sha256OfObject(object) });
    }
  }
  return { files, chartBytes };
}

function auditInsert(runner: ScanRunner, job: JobRow, action: string, detail: Record<string, unknown>) {
  return runner.env.DB.prepare(
    `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
     select ?, 'system:scan', publisher_id, ?, ?, ?, ?, ? from drafts where id = ? and changes() > 0`,
  ).bind(
    createUUIDv7(runner.now(), runner.randomBytes(UUID_V7_RANDOM_BYTES)),
    action,
    job.id,
    job.id,
    runner.now(),
    JSON.stringify(detail),
    job.draft_id,
  );
}

/**
 * Runs one claimed scan. The draft must still be at the job's generation: a draft edited meanwhile cancels the job,
 * since its result would describe files the draft no longer has. The result lands in one batch whose draft update is
 * guarded by the generation and the job still running, so a cancelled or superseded job never moves the draft.
 */
export async function runScanJob(
  runner: ScanRunner,
  job: JobRow,
): Promise<'succeeded' | 'superseded' | 'retry' | 'failed'> {
  const { DB } = runner.env;
  const now = runner.now();
  const started = await DB.prepare(
    `update drafts set state = 'SCANNING', updated_at = ?3
     where id = ?1 and generation = ?2 and state in ('UPLOADED', 'SCANNING', 'FAILED', 'CANCELLED')`,
  )
    .bind(job.draft_id, job.generation, now)
    .run();
  if (started.meta.changes === 0) {
    await DB.prepare(
      `update jobs set state = 'cancelled', lease_until = null, updated_at = ?2, progress_json = '{"reason":"superseded"}'
       where id = ?1 and state = 'running'`,
    )
      .bind(job.id, now)
      .run();
    return 'superseded';
  }
  let report: ScanReport;
  try {
    const { files, chartBytes } = await readInventory(runner, job.draft_id, job.generation);
    report = analyzeDraftFiles({ generation: job.generation, files, chartBytes });
  } catch (error) {
    return failAttempt(runner, job, error);
  }
  const key = scanReportKey(job.draft_id, job.generation, job.id);
  await runner.env.STAGING!.put(key, JSON.stringify(report), {
    httpMetadata: { contentType: 'application/json' },
  });
  const finished = runner.now();
  const nextState = report.summary.errors > 0 ? 'NEEDS_FIX' : 'SCANNED';
  await DB.batch([
    DB.prepare(
      `update jobs set state = 'succeeded', report_key = ?2, progress_json = ?3, lease_until = null, updated_at = ?4
       where id = ?1 and state = 'running'`,
    ).bind(job.id, key, JSON.stringify(report.summary), finished),
    DB.prepare(
      `update drafts set state = ?3, updated_at = ?4
       where id = ?1 and generation = ?2 and state = 'SCANNING' and changes() > 0`,
    ).bind(job.draft_id, job.generation, nextState, finished),
    auditInsert(runner, job, 'draft.scan.finish', { generation: job.generation, state: nextState, ...report.summary }),
  ]);
  return 'succeeded';
}

async function failAttempt(runner: ScanRunner, job: JobRow, error: unknown): Promise<'retry' | 'failed'> {
  const { DB } = runner.env;
  const message = error instanceof Error ? error.message.slice(0, 500) : 'The scan failed.';
  const now = runner.now();
  if (job.attempts < MAX_SCAN_ATTEMPTS) {
    await DB.prepare(
      `update jobs set state = 'queued', lease_until = null, updated_at = ?2, progress_json = ?3
       where id = ?1 and state = 'running'`,
    )
      .bind(job.id, now, JSON.stringify({ lastError: message }))
      .run();
    return 'retry';
  }
  await DB.batch([
    DB.prepare(
      `update jobs set state = 'failed', lease_until = null, updated_at = ?2, progress_json = ?3
       where id = ?1 and state = 'running'`,
    ).bind(job.id, now, JSON.stringify({ lastError: message })),
    DB.prepare(
      `update drafts set state = 'FAILED', updated_at = ?3
       where id = ?1 and generation = ?2 and state = 'SCANNING' and changes() > 0`,
    ).bind(job.draft_id, job.generation, now),
    auditInsert(runner, job, 'draft.scan.fail', { generation: job.generation, error: message }),
  ]);
  return 'failed';
}

/** Claims and runs one scan job by ID, if it can be claimed now. */
export async function runScan(runner: ScanRunner, jobId: string) {
  const job = await claim(runner, jobId);
  return job === undefined ? 'not-claimed' : runScanJob(runner, job);
}

/**
 * The scheduled sweep: scans that are queued or whose lease ran out, oldest first, and a failure for jobs that used up
 * their attempts while their lease ran out (a Worker that died mid-scan).
 */
export async function runQueuedScans(runner: ScanRunner, limit = SCANS_PER_RUN): Promise<string[]> {
  const now = runner.now();
  const { DB } = runner.env;
  const exhausted = await DB.prepare(
    `select id, draft_id, generation, attempts from jobs
     where kind = 'scan' and state = 'running' and lease_until < ? and attempts >= ?`,
  )
    .bind(now, MAX_SCAN_ATTEMPTS)
    .all<JobRow>();
  for (const job of exhausted.results) {
    await failAttempt(runner, job, new Error('The scan stopped before it finished.'));
  }
  const candidates = await DB.prepare(
    `select id from jobs
     where kind = 'scan' and (state = 'queued' or (state = 'running' and lease_until < ?)) and attempts < ?
     order by created_at, id limit ?`,
  )
    .bind(now, MAX_SCAN_ATTEMPTS, limit)
    .all<{ id: string }>();
  const ran: string[] = [];
  for (const { id } of candidates.results) {
    if ((await runScan(runner, id)) !== 'not-claimed') ran.push(id);
  }
  return ran;
}
