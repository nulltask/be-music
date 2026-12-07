import { and, desc, eq } from 'drizzle-orm';
import { auditIfChangedStatement } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { jobs } from '../db/schema.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { loadDraftFor } from './drafts.ts';
import { jobView, type JobView } from './inventory.ts';

async function loadJobFor(c: AppContext, actor: Actor, jobId: string) {
  const job = await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  if (job === undefined) throw notFound('The job');
  try {
    const { draft } = await loadDraftFor(c, actor, job.draftId);
    return { job, draft };
  } catch {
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
  const [cancelled] = await c.env.DB.batch([
    c.env.DB.prepare(
      `update jobs set state = 'cancelled', lease_until = null, updated_at = ?2 where id = ?1 and state in ('queued', 'running')`,
    ).bind(jobId, now),
    auditIfChangedStatement(c, {
      actorSub: actor.sub,
      publisherId: draft.publisherId,
      action: 'job.cancel',
      targetId: jobId,
      detail: { draftId: draft.id, kind: job.kind },
    }),
    c.env.DB.prepare(
      `update drafts set state = 'CANCELLED', updated_at = ?3
       where id = ?1 and generation = ?2 and state in ('UPLOADED', 'SCANNING', 'PREPARING') and changes() > 0`,
    ).bind(draft.id, job.generation, now),
  ]);
  if (cancelled!.meta.changes === 0) throw new Problem(409, 'invalid-state', 'The job finished meanwhile.');
  return jobView((await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) }))!);
}

/**
 * Queues a failed or cancelled job again with fresh attempts. Only a job of the draft's current generation is retried;
 * an older one would describe files the draft no longer has.
 */
export async function retryJob(c: AppContext, actor: Actor, jobId: string): Promise<JobView> {
  const { job, draft } = await loadJobFor(c, actor, jobId);
  if (job.state !== 'failed' && job.state !== 'cancelled') {
    throw new Problem(409, 'invalid-state', `A ${job.state} job cannot be retried.`);
  }
  if (job.generation !== draft.generation) {
    throw new Problem(409, 'generation-mismatch', 'The draft changed since this job; start from the draft again.');
  }
  if (job.kind !== 'scan') throw new Problem(409, 'invalid-state', 'Only scans can be retried yet.');
  const now = c.get('deps').now();
  const [queued] = await c.env.DB.batch([
    c.env.DB.prepare(
      `update jobs set state = 'queued', attempts = 0, lease_until = null, progress_json = '{}', updated_at = ?2
       where id = ?1 and state in ('failed', 'cancelled')
         and generation = (select generation from drafts where id = ?3)`,
    ).bind(jobId, now, draft.id),
    auditIfChangedStatement(c, {
      actorSub: actor.sub,
      publisherId: draft.publisherId,
      action: 'job.retry',
      targetId: jobId,
      detail: { draftId: draft.id, kind: job.kind },
    }),
    c.env.DB.prepare(
      `update drafts set state = 'SCANNING', updated_at = ?3
       where id = ?1 and generation = ?2 and state in ('FAILED', 'CANCELLED') and changes() > 0`,
    ).bind(draft.id, job.generation, now),
  ]);
  if (queued!.meta.changes === 0) throw new Problem(409, 'invalid-state', 'The job changed meanwhile.');
  return jobView((await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) }))!);
}

/** The latest finished scan of the draft's current generation, with its report from staging. */
export async function loadScanReport(
  c: AppContext,
  actor: Actor,
  draftId: string,
): Promise<{ job: JobView; report: ScanReport }> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  const [job] = await c
    .get('db')
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.draftId, draftId),
        eq(jobs.generation, draft.generation),
        eq(jobs.kind, 'scan'),
        eq(jobs.state, 'succeeded'),
      ),
    )
    .orderBy(desc(jobs.updatedAt), desc(jobs.id))
    .limit(1);
  if (job === undefined || job.reportKey === null) throw notFound('A scan report of this generation');
  const object = await c.env.STAGING?.get(job.reportKey);
  if (object === undefined || object === null) throw notFound('A scan report of this generation');
  return { job: jobView(job), report: (await object.json()) as ScanReport };
}
