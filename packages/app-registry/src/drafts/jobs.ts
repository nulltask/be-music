import { and, desc, eq } from 'drizzle-orm';
import { auditRecord } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { NextChange, runChange } from '../db/change.ts';
import { jobs } from '../db/schema.ts';
import { RUNNING_DRAFT_STATE } from '../jobs/runner.ts';
import { freePrepareSlot, prepareSlotsOf } from '../prepare/slots.ts';
import { assertPrepareSlotFree } from '../prepare/start.ts';
import { notFound, Problem } from '../http/problem.ts';
import { assertIntakeOpen } from '../operations/intake.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { readScanReport } from '../scan/stored-report.ts';
import { loadDraftFor } from './drafts.ts';
import { jobView, type JobView } from './inventory.ts';

async function loadJobFor(c: AppContext, actor: Actor, jobId: string) {
  const job = await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  if (job === undefined) throw notFound('The job');
  try {
    const { draft } = await loadDraftFor(c, actor, job.draftId);
    return { job, draft };
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    throw notFound('The job');
  }
}

/**
 * Stops a queued or running job. The draft stays with its files and anything already made (CANCELLED); a running scan
 * that finishes later finds its job cancelled and changes nothing.
 */
export async function cancelJob(c: AppContext, actor: Actor, jobId: string): Promise<JobView> {
  const { job, draft } = await loadJobFor(c, actor, jobId);
  if (job.state !== 'queued' && job.state !== 'running') {
    throw new Problem(409, 'invalid-state', `A ${job.state} job cannot be cancelled.`);
  }
  const now = c.get('deps').now();
  const cancelled = await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `update jobs set state = 'cancelled', lease_until = null, updated_at = ?2 where id = ?1 and state in ('queued', 'running')`,
    ).bind(jobId, now),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'job.cancel',
        targetId: jobId,
        detail: { draftId: draft.id, kind: job.kind },
      }),
    ],
    next: new NextChange(
      c.env.DB,
      `update drafts set state = 'CANCELLED', updated_at = ?3
       where id = ?1 and generation = ?2 and state in ('UPLOADED', 'SCANNING', 'PREPARING')`,
      [draft.id, job.generation, now],
    ),
  });
  if (!cancelled) throw new Problem(409, 'invalid-state', 'The job finished meanwhile.');
  return jobView((await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) }))!);
}

/**
 * Queues a failed or cancelled job again with fresh attempts, or runs a job put off after a passing failure now
 * instead of at its `retryAt`. Only a job of the draft's current generation is retried; an older one would describe
 * files the draft no longer has.
 */
export async function retryJob(c: AppContext, actor: Actor, jobId: string): Promise<JobView> {
  const { job, draft } = await loadJobFor(c, actor, jobId);
  if (job.state === 'queued' && job.retryAt !== null) return runDeferredNow(c, actor, job, draft.publisherId);
  if (job.state !== 'failed' && job.state !== 'cancelled') {
    throw new Problem(409, 'invalid-state', `A ${job.state} job cannot be retried.`);
  }
  if (job.generation !== draft.generation) {
    throw new Problem(409, 'generation-mismatch', 'The draft changed since this job; start from the draft again.');
  }
  // A retry is new work, and the page starts it at once: a paused intake refuses it like any other job (section 9.3).
  await assertIntakeOpen(c);
  const now = c.get('deps').now();
  const running = RUNNING_DRAFT_STATE[job.kind];
  const queued = await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `update jobs set state = 'queued', attempts = 0, lease_until = null, progress_json = '{}', updated_at = ?2
       where id = ?1 and state in ('failed', 'cancelled')
         and generation = (select generation from drafts where id = ?3)
         and (kind != 'prepare' or (${freePrepareSlot('?4', prepareSlotsOf(c.env))}))`,
    ).bind(jobId, now, draft.id, draft.publisherId),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'job.retry',
        targetId: jobId,
        detail: { draftId: draft.id, kind: job.kind },
      }),
    ],
    ...(running === null
      ? {}
      : {
          next: new NextChange(
            c.env.DB,
            `update drafts set state = ?4, updated_at = ?3
             where id = ?1 and generation = ?2 and state in ('FAILED', 'CANCELLED')`,
            [draft.id, job.generation, now, running],
          ),
        }),
  });
  if (!queued) {
    if (job.kind === 'prepare') await assertPrepareSlotFree(c, draft.publisherId);
    throw new Problem(409, 'invalid-state', 'The job changed meanwhile.');
  }
  return jobView((await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) }))!);
}

/** A job put off until later runs now, a preparation only into a free slot (section 9.3). */
async function runDeferredNow(
  c: AppContext,
  actor: Actor,
  job: { id: string; draftId: string; kind: string },
  publisherId: string,
): Promise<JobView> {
  await assertIntakeOpen(c);
  const now = c.get('deps').now();
  const brought = await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `update jobs set retry_at = null, updated_at = ?2
       where id = ?1 and state = 'queued' and retry_at is not null
         and (kind != 'prepare' or (${freePrepareSlot('?3', prepareSlotsOf(c.env))}))`,
    ).bind(job.id, now, publisherId),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId,
        action: 'job.retry',
        targetId: job.id,
        detail: { draftId: job.draftId, kind: job.kind, deferred: true },
      }),
    ],
  });
  if (!brought) {
    if (job.kind === 'prepare') await assertPrepareSlotFree(c, publisherId);
    throw new Problem(409, 'invalid-state', 'The job changed meanwhile.');
  }
  return jobView((await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, job.id) }))!);
}

/** The latest finished scan of the draft's current generation, with its report from staging. */
export async function loadScanReport(
  c: AppContext,
  actor: Actor,
  draftId: string,
): Promise<{ job: JobView; report: ScanReport }> {
  await loadDraftFor(c, actor, draftId);
  return scanReportOf(c, draftId);
}

/** As `loadScanReport`, after the caller has authorized reading the draft. */
export async function scanReportOf(c: AppContext, draftId: string): Promise<{ job: JobView; report: ScanReport }> {
  // Committing new files always queues a newer scan, and editing the settings keeps the files: the latest scan
  // describes the current files whatever the generation, but only once it succeeded.
  const [job] = await c
    .get('db')
    .select()
    .from(jobs)
    .where(and(eq(jobs.draftId, draftId), eq(jobs.kind, 'scan')))
    .orderBy(desc(jobs.createdAt), desc(jobs.id))
    .limit(1);
  if (job === undefined || job.state !== 'succeeded' || job.reportKey === null) {
    throw notFound('A scan report of the current files');
  }
  const object = await c.env.STAGING?.get(job.reportKey);
  const report = object === undefined || object === null ? undefined : await readScanReport(object);
  if (report === undefined) throw notFound('A scan report of the current files');
  return { job: jobView(job), report };
}
