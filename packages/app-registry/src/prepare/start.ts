import { and, desc, eq } from 'drizzle-orm';
import type { BMSPackageManifestV1 } from '@be-music/registry-schema';
import { auditIfChangedStatement } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { jobs } from '../db/schema.ts';
import { generationMismatch, loadDraftFor, type DraftConfig } from '../drafts/drafts.ts';
import { jobView, type JobView } from '../drafts/inventory.ts';
import { latestRightsDeclaration, missingRightsUses } from '../drafts/rights-model.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { PrepareSummary } from './run.ts';

/**
 * Queues the preparation of a scanned draft (docs/registry-spec.md section 5): SCANNED, or READY again after a
 * preparation, at the generation the author saw. The rights its settings ask for must be declared first, so a
 * preparation never starts that could only fail.
 */
export async function startPrepare(c: AppContext, actor: Actor, draftId: string, generation: number): Promise<JobView> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  if (draft.generation !== generation) throw generationMismatch();
  if (draft.state !== 'SCANNED' && draft.state !== 'READY') {
    throw new Problem(409, 'invalid-state', `Only a scanned draft can be prepared, not ${draft.state}.`);
  }
  const config = JSON.parse(draft.configJSON) as DraftConfig;
  const declaration = await latestRightsDeclaration(c, draftId);
  const missing = missingRightsUses(declaration, config.rights);
  if (declaration === null || missing.length > 0) {
    throw new Problem(
      409,
      'rights-undeclared',
      declaration === null ? 'Declare the rights first.' : `Declare these uses first: ${missing.join(', ')}.`,
    );
  }
  if (config.rights?.webPlayback !== true) {
    throw new Problem(409, 'rights-undeclared', 'Allow playing in the browser: a release without it plays nowhere.');
  }
  const now = c.get('deps').now();
  const jobId = newId(c);
  const [moved] = await c.env.DB.batch([
    c.env.DB.prepare(
      `update drafts set state = 'PREPARING', updated_at = ?3
       where id = ?1 and generation = ?2 and state in ('SCANNED', 'READY')`,
    ).bind(draftId, generation, now),
    auditIfChangedStatement(c, {
      actorSub: actor.sub,
      publisherId: draft.publisherId,
      action: 'draft.prepare',
      targetId: draftId,
      detail: { generation, jobId },
    }),
    c.env.DB.prepare(
      `insert into jobs (id, draft_id, generation, kind, state, attempts, progress_json, created_at, updated_at)
       select ?1, ?2, ?3, 'prepare', 'queued', 0, '{}', ?4, ?4 where changes() > 0`,
    ).bind(jobId, draftId, generation, now),
  ]);
  if (moved!.meta.changes === 0) throw generationMismatch();
  return jobView((await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) }))!);
}

/** The latest finished preparation of the draft's current generation and the manifest it wrote. */
export async function loadPrepared(
  c: AppContext,
  actor: Actor,
  draftId: string,
): Promise<{ job: JobView; manifest: BMSPackageManifestV1; summary: PrepareSummary }> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  const job = await latestPrepareJob(c, draftId, draft.generation);
  const object = job?.reportKey === null || job === undefined ? null : await c.env.ARTIFACTS?.get(job.reportKey);
  if (job === undefined || object === null || object === undefined) {
    throw notFound('A preparation of this generation');
  }
  return {
    job: jobView(job),
    manifest: (await object.json()) as BMSPackageManifestV1,
    summary: JSON.parse(job.progressJSON) as PrepareSummary,
  };
}

/** The draft's latest succeeded preparation at `generation`, if any. */
export async function latestPrepareJob(c: AppContext, draftId: string, generation: number) {
  const [job] = await c
    .get('db')
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.draftId, draftId),
        eq(jobs.generation, generation),
        eq(jobs.kind, 'prepare'),
        eq(jobs.state, 'succeeded'),
      ),
    )
    .orderBy(desc(jobs.updatedAt), desc(jobs.id))
    .limit(1);
  return job;
}
