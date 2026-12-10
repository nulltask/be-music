import type { RelayedStore } from '../storage/relay.ts';
import { createUUIDv7, UUID_V7_RANDOM_BYTES } from '@be-music/registry-schema';
import type { Converter, VideoConverter } from '../convert/converter.ts';
import type { Env } from '../env.ts';

/** A job that has not finished this long after it was claimed is claimed again. */
export const JOB_LEASE_MS = 10 * 60 * 1000;

/** Attempts before a job fails for good. */
export const MAX_JOB_ATTEMPTS = 3;

/** Jobs one scheduled run claims at most. */
export const JOBS_PER_RUN = 4;

/**
 * R2 calls a job keeps in flight at once while it reads or copies a draft's files: a Worker has six connections
 * waiting for response headers at a time, and queues the rest, so more would only wait.
 */
export const R2_CONCURRENCY = 6;

/**
 * Runs tasks at most `limit` at a time, in the order they ask: for R2 calls made from more places at once than
 * `R2_CONCURRENCY` lets run.
 */
export function concurrencyLimit(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (task) => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next === undefined) running -= 1;
      else next();
    }
  };
}

export type JobKind = 'scan' | 'prepare';

export interface JobRunner {
  env: Env;
  now: () => number;
  randomBytes: (length: number) => Uint8Array;
  /** The conversion Container, where one is bound; a job that needs it and has none skips what needs converting. */
  converter?: Converter;
  /** The video Container, where one is bound; without it videos are delivered as they are. */
  videoConverter?: VideoConverter;
  /** The relays of R2 calls, where they are bound: a job then spreads its small reads and writes over them. */
  relay?: RelayedStore;
  /**
   * Starts a job this run queued (the preparation after a scan) without waiting for the sweep. Without it the sweep
   * starts the job within its interval.
   */
  startJob?: (jobId: string) => Promise<unknown>;
}

export interface ClaimedJob {
  id: string;
  draft_id: string;
  generation: number;
  attempts: number;
  kind: JobKind;
}

export type JobOutcome = 'succeeded' | 'superseded' | 'retry' | 'failed';

/** The draft state a running job of each kind holds, and leaves for FAILED when it fails for good. */
export const RUNNING_DRAFT_STATE: Record<JobKind, 'SCANNING' | 'PREPARING'> = {
  scan: 'SCANNING',
  prepare: 'PREPARING',
};

/** Input the job can never succeed on: it fails at once instead of being retried (section 5.4). */
export class PermanentJobError extends Error {
  readonly details: readonly string[];
  constructor(message: string, details: readonly string[] = []) {
    super(message);
    this.details = details;
  }
}

/**
 * Claims a queued job, or a running one whose lease ran out, for this run. The claim is one conditional update, so
 * two runs never work on the same job at once; a job that used up its attempts is left to the sweep.
 */
export async function claimJob(runner: JobRunner, jobId: string): Promise<ClaimedJob | undefined> {
  const now = runner.now();
  return (
    (await runner.env.DB.prepare(
      `update jobs set state = 'running', attempts = attempts + 1, lease_until = ?2, updated_at = ?3
       where id = ?1 and attempts < ?4
         and (state = 'queued' or (state = 'running' and lease_until < ?3))
       returning id, draft_id, generation, attempts, kind`,
    )
      .bind(jobId, now + JOB_LEASE_MS, now, MAX_JOB_ATTEMPTS)
      .first<ClaimedJob>()) ?? undefined
  );
}

/** An audit event by the system, written only if the statement before it in the batch changed a row. */
export function systemAudit(
  runner: JobRunner,
  job: Pick<ClaimedJob, 'id' | 'draft_id' | 'kind'>,
  action: string,
  detail: Record<string, unknown>,
) {
  return runner.env.DB.prepare(
    `insert into audit_events (id, actor_sub, publisher_id, action, target_id, request_id, created_at, detail_json)
     select ?, ?, publisher_id, ?, ?, ?, ?, ? from drafts where id = ? and changes() > 0`,
  ).bind(
    createUUIDv7(runner.now(), runner.randomBytes(UUID_V7_RANDOM_BYTES)),
    `system:${job.kind}`,
    action,
    job.id,
    job.id,
    runner.now(),
    JSON.stringify(detail),
    job.draft_id,
  );
}

/**
 * Extends the lease of a job that is still running this attempt, so a long job (many conversions) is not claimed
 * again while it makes progress. False when the job is no longer this attempt's: it was cancelled or claimed again.
 */
export async function extendLease(runner: JobRunner, job: ClaimedJob): Promise<boolean> {
  const now = runner.now();
  const extended = await runner.env.DB.prepare(
    `update jobs set lease_until = ?2, updated_at = ?3 where id = ?1 and state = 'running' and attempts = ?4`,
  )
    .bind(job.id, now + JOB_LEASE_MS, now, job.attempts)
    .run();
  return extended.meta.changes > 0;
}

/**
 * A lease renewer for a job's long loops: called once per item, it renews the lease when a third of it has passed, so
 * a job that reads or copies thousands of files is not claimed again while it makes progress. Throws when the job is
 * no longer this attempt's, which stops a run that was cancelled or claimed again. Items handled at once share one
 * renewal.
 */
export function leaseKeeper(runner: JobRunner, job: ClaimedJob): () => Promise<void> {
  let renewed = runner.now();
  let renewing: Promise<void> | undefined;
  const renew = async () => {
    if (!(await extendLease(runner, job))) throw new Error('The job was cancelled or claimed again.');
    renewed = runner.now();
  };
  return async () => {
    if (renewing !== undefined) return renewing;
    if (runner.now() - renewed < JOB_LEASE_MS / 3) return;
    renewing = renew().finally(() => {
      renewing = undefined;
    });
    return renewing;
  };
}

/**
 * Moves the draft into the job's running state, if it is still at the job's generation. A draft edited meanwhile
 * cancels the job, since its result would describe files or settings the draft no longer has.
 */
export async function startJobOnDraft(
  runner: JobRunner,
  job: ClaimedJob,
  fromStates: readonly string[],
): Promise<boolean> {
  const { DB } = runner.env;
  const now = runner.now();
  const placeholders = fromStates.map((_, index) => `?${index + 5}`).join(', ');
  const started = await DB.prepare(
    `update drafts set state = ?4, updated_at = ?3
     where id = ?1 and generation = ?2 and state in (${placeholders})`,
  )
    .bind(job.draft_id, job.generation, now, RUNNING_DRAFT_STATE[job.kind], ...fromStates)
    .run();
  if (started.meta.changes > 0) return true;
  await DB.prepare(
    `update jobs set state = 'cancelled', lease_until = null, updated_at = ?2, progress_json = '{"reason":"superseded"}'
     where id = ?1 and state = 'running' and attempts = ?3`,
  )
    .bind(job.id, now, job.attempts)
    .run();
  return false;
}

/**
 * One attempt failed: the job is queued again while attempts remain, otherwise it fails with its draft. A
 * `PermanentJobError` fails at once. Only the attempt that still holds the job changes it: a run whose lease ran out
 * and whose job was claimed again must not queue or fail the job under the run that has it now.
 */
export async function failJobAttempt(runner: JobRunner, job: ClaimedJob, error: unknown): Promise<'retry' | 'failed'> {
  const { DB } = runner.env;
  const message = error instanceof Error ? error.message.slice(0, 500) : 'The job failed.';
  const details = error instanceof PermanentJobError ? error.details.slice(0, 50) : undefined;
  const progress = JSON.stringify({ lastError: message, ...(details === undefined ? {} : { details }) });
  const now = runner.now();
  if (job.attempts < MAX_JOB_ATTEMPTS && !(error instanceof PermanentJobError)) {
    await DB.prepare(
      `update jobs set state = 'queued', lease_until = null, updated_at = ?2, progress_json = ?3
       where id = ?1 and state = 'running' and attempts = ?4`,
    )
      .bind(job.id, now, progress, job.attempts)
      .run();
    return 'retry';
  }
  await DB.batch([
    DB.prepare(
      `update jobs set state = 'failed', lease_until = null, updated_at = ?2, progress_json = ?3
       where id = ?1 and state = 'running' and attempts = ?4`,
    ).bind(job.id, now, progress, job.attempts),
    DB.prepare(
      `update drafts set state = 'FAILED', updated_at = ?3
       where id = ?1 and generation = ?2 and state = ?4 and changes() > 0`,
    ).bind(job.draft_id, job.generation, now, RUNNING_DRAFT_STATE[job.kind]),
    systemAudit(runner, job, `draft.${job.kind}.fail`, { generation: job.generation, error: message }),
  ]);
  return 'failed';
}

export type JobHandlers = Record<JobKind, (runner: JobRunner, job: ClaimedJob) => Promise<JobOutcome>>;

/** Claims and runs one job by ID, if it can be claimed now. */
export async function runJob(runner: JobRunner, handlers: JobHandlers, jobId: string) {
  const job = await claimJob(runner, jobId);
  return job === undefined ? 'not-claimed' : handlers[job.kind](runner, job);
}

/**
 * The scheduled sweep: fails the jobs that used up their attempts while their lease ran out (a Worker that died
 * mid-job), and returns the jobs to run, queued or with a lease that ran out, oldest first.
 */
export async function sweepJobs(runner: JobRunner, limit = JOBS_PER_RUN): Promise<string[]> {
  const now = runner.now();
  const { DB } = runner.env;
  const exhausted = await DB.prepare(
    `select id, draft_id, generation, attempts, kind from jobs
     where state = 'running' and lease_until < ? and attempts >= ?`,
  )
    .bind(now, MAX_JOB_ATTEMPTS)
    .all<ClaimedJob>();
  for (const job of exhausted.results) {
    await failJobAttempt(runner, job, new Error('The job stopped before it finished.'));
  }
  const candidates = await DB.prepare(
    `select id from jobs
     where (state = 'queued' or (state = 'running' and lease_until < ?)) and attempts < ?
     order by created_at, id limit ?`,
  )
    .bind(now, MAX_JOB_ATTEMPTS, limit)
    .all<{ id: string }>();
  return candidates.results.map(({ id }) => id);
}

/** Sweeps and runs the due jobs here, one after another; returns those it ran. */
export async function runQueuedJobs(runner: JobRunner, handlers: JobHandlers, limit = JOBS_PER_RUN): Promise<string[]> {
  const ran: string[] = [];
  for (const id of await sweepJobs(runner, limit)) {
    if ((await runJob(runner, handlers, id)) !== 'not-claimed') ran.push(id);
  }
  return ran;
}
