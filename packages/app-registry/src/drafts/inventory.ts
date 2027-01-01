import { and, eq, ne } from 'drizzle-orm';
import { assertIntakeOpen } from '../operations/intake.ts';
import { auditRecord } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { ChangeRecord, runChange } from '../db/change.ts';
import { drafts, jobs, uploadSessions, type JobState } from '../db/schema.ts';
import { notFound, Problem } from '../http/problem.ts';
import {
  checkDraftPackage,
  draftView,
  generationMismatch,
  loadDraftFor,
  type DraftConfig,
  type DraftView,
  type RegistrationSettings,
  type StoredDraftConfig,
} from './drafts.ts';
import { draftRightsRecords, makeRightsDeclaration } from './rights-model.ts';

export interface JobView {
  id: string;
  draftId: string;
  kind: string;
  state: JobState;
  generation: number;
  attempts: number;
  progress: unknown;
  /** Whether `POST /v0/jobs/:id/retry` can run it again (now, for a job put off until `retryAt`). */
  retryable: boolean;
  /** When a queued job put off after a passing failure runs again; null for any other job. */
  retryAt: string | null;
  createdAt: string;
  updatedAt: string;
}

type JobRow = typeof jobs.$inferSelect;

export function jobView(job: JobRow): JobView {
  return {
    id: job.id,
    draftId: job.draftId,
    kind: job.kind,
    state: job.state,
    generation: job.generation,
    attempts: job.attempts,
    progress: JSON.parse(job.progressJSON) as unknown,
    retryable: job.state === 'failed' || job.state === 'cancelled' || (job.state === 'queued' && job.retryAt !== null),
    retryAt: job.state === 'queued' && job.retryAt !== null ? new Date(job.retryAt).toISOString() : null,
    createdAt: new Date(job.createdAt).toISOString(),
    updatedAt: new Date(job.updatedAt).toISOString(),
  };
}

/**
 * Fixes the draft's files once every upload has completed and queues the scan of that generation
 * (docs/registry-spec.md sections 5 and 8). The draft must still be at the generation the client saw, so files
 * changed meanwhile are never committed unseen. The whole commit is one batch whose later statements run only if the
 * draft moved to UPLOADED, so a concurrent commit cannot queue a second scan.
 */
export async function commitInventory(
  c: AppContext,
  actor: Actor,
  draftId: string,
  expectedGeneration: number,
  settings?: RegistrationSettings,
): Promise<{ draft: DraftView; job: JobView }> {
  const { draft, publisher } = await loadDraftFor(c, actor, draftId);
  if (draft.generation !== expectedGeneration) throw generationMismatch();
  await assertIntakeOpen(c);
  if (draft.state !== 'UPLOADING') {
    throw new Problem(409, 'invalid-state', `Only a draft that is uploading can commit its files, not ${draft.state}.`);
  }
  const sessions = await c
    .get('db')
    .select({ state: uploadSessions.state, path: uploadSessions.path })
    .from(uploadSessions)
    .where(and(eq(uploadSessions.draftId, draftId), ne(uploadSessions.state, 'aborted')));
  const open = sessions.filter((session) => session.state === 'open');
  if (open.length > 0) {
    throw new Problem(
      409,
      'upload-incomplete',
      `${open.length} upload(s) have not completed.`,
      open.slice(0, 20).map((session) => ({ path: session.path, message: 'not completed' })),
    );
  }
  if (sessions.length === 0) throw new Problem(409, 'upload-incomplete', 'The draft has no files.');
  if (settings?.packageId != null)
    await checkDraftPackage(c, draft.publisherId, settings.packageId, settings.config.releaseVisibility);
  const declaration = settings === undefined ? undefined : makeRightsDeclaration(c, actor, draft, settings.declaration);
  const config: StoredDraftConfig | undefined =
    settings === undefined ? undefined : { ...(JSON.parse(draft.configJSON) as DraftConfig), ...settings.config };
  if (config !== undefined && settings?.publishAfterPrepare) {
    config.publication = { accountSub: actor.sub, generation: expectedGeneration };
  }
  const now = c.get('deps').now();
  const jobId = newId(c);
  const moved = await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `update drafts set state = 'UPLOADED', updated_at = ?3,
         config_json = coalesce(?4, config_json),
         package_id = case when ?4 is null then package_id else ?5 end
       where id = ?1 and generation = ?2 and state = 'UPLOADING'
         and exists (select 1 from upload_sessions where draft_id = ?1 and state = 'completed')
         and not exists (select 1 from upload_sessions where draft_id = ?1 and state = 'open')`,
    ).bind(
      draftId,
      expectedGeneration,
      now,
      config === undefined ? null : JSON.stringify(config),
      settings?.packageId ?? null,
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'draft.inventory.commit',
        targetId: draftId,
        detail: { generation: expectedGeneration, files: sessions.length, jobId },
      }),
      ...(declaration === undefined ? [] : draftRightsRecords(c, declaration)),
      ChangeRecord.insert(c.env.DB, jobs, {
        id: jobId,
        draftId,
        generation: expectedGeneration,
        kind: 'scan',
        createdAt: now,
        updatedAt: now,
      }),
    ],
    after: [
      c.env.DB.prepare(
        `insert into upload_inventory (draft_id, generation, path, session_id, expected_size)
       select draft_id, ?2, path, id, expected_size from upload_sessions
       where draft_id = ?1 and state = 'completed' and exists (select 1 from jobs where id = ?3)`,
      ).bind(draftId, expectedGeneration, jobId),
    ],
  });
  if (!moved) throw generationMismatch();
  const db = c.get('db');
  const [updated, job] = await Promise.all([
    db.query.drafts.findFirst({ where: eq(drafts.id, draftId) }),
    db.query.jobs.findFirst({ where: eq(jobs.id, jobId) }),
  ]);
  return { draft: await draftView(c, updated!, publisher), job: jobView(job!) };
}

/** A job, for those who may author under its draft's Publisher; 404 for anyone else. */
export async function loadJob(c: AppContext, actor: Actor, jobId: string): Promise<JobView> {
  const job = await c.get('db').query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  if (job === undefined) throw notFound('The job');
  try {
    await loadDraftFor(c, actor, job.draftId);
  } catch {
    throw notFound('The job');
  }
  return jobView(job);
}
