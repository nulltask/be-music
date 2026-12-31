import type { RegistryData } from '../context.ts';
import { openDatabase } from '../db/client.ts';
import { ADD_ON_MAY_PUBLISH } from '../drafts/add-ons.ts';
import type { StoredDraftConfig } from '../drafts/drafts.ts';
import { Problem } from '../http/problem.ts';
import type { JobRunner } from '../jobs/runner.ts';
import { commitRelease } from './publish.ts';

/** The SQL condition that a sent registration is to be published by itself, on the one draft of the statement. */
export const PUBLICATION_PENDING = `json_extract(config_json, '$.publication.generation') = generation
  and json_extract(config_json, '$.publication.blocked') is null`;

/**
 * Completes a prepared registration on behalf of the account that submitted it. `storedByJobId` names the preparation
 * that just finished in this run, whose objects the publication then takes as stored (`CommitOptions`).
 */
export async function publishRegistration(
  runner: JobRunner,
  draftId: string,
  generation: number,
  requestId: string,
  storedByJobId?: string,
): Promise<void> {
  const { env } = runner;
  const row = await env.DB.prepare(
    `select config_json from drafts d where id = ?1 and generation = ?2 and state = 'READY' and ${PUBLICATION_PENDING} and ${ADD_ON_MAY_PUBLISH}`,
  )
    .bind(draftId, generation)
    .first<{ config_json: string }>();
  if (row === null) return;
  const { publication, releaseVisibility } = JSON.parse(row.config_json) as StoredDraftConfig;
  if (publication === undefined || releaseVisibility === undefined) return;

  const data = { db: openDatabase(env.DB), deps: runner, requestId };
  const context: RegistryData = { env, get: (key) => data[key] };
  try {
    await commitRelease(
      context,
      { sub: publication.accountSub, anonymous: false },
      draftId,
      generation,
      releaseVisibility,
      { automatic: true, ...(storedByJobId === undefined ? {} : { storedByJobId }) },
    );
  } catch (error) {
    if (error instanceof Problem && error.status < 500 && error.code !== 'generation-mismatch') {
      await env.DB.prepare(
        `update drafts set config_json = json_set(config_json, '$.publication.blocked', ?3), updated_at = ?4
         where id = ?1 and generation = ?2 and state = 'READY' and ${PUBLICATION_PENDING}`,
      )
        .bind(draftId, generation, error.code, runner.now())
        .run();
      return;
    }
    if (!(error instanceof Problem && error.code === 'generation-mismatch'))
      console.error('Registration publication failed', draftId, error);
    // A transient failure or a competing publication leaves any eligible registration for the next sweep.
    await env.DB.prepare(
      `update drafts set updated_at = ?3 where id = ?1 and generation = ?2 and state = 'READY' and ${PUBLICATION_PENDING}`,
    )
      .bind(draftId, generation, runner.now())
      .run();
  }
}

/** Picks up registrations whose preparation finished before publication could complete. */
export async function publishWaitingRegistrations(runner: JobRunner, limit: number): Promise<void> {
  const { results } = await runner.env.DB.prepare(
    `select d.id, d.generation, (select j.id from jobs j where j.draft_id = d.id and j.generation = d.generation
        and j.kind = 'prepare' and j.state = 'succeeded' order by j.created_at desc, j.id desc limit 1) as job_id
     from drafts d where d.state = 'READY' and ${PUBLICATION_PENDING} and ${ADD_ON_MAY_PUBLISH}
     order by d.updated_at, d.id limit ?`,
  )
    .bind(limit)
    .all<{ id: string; generation: number; job_id: string }>();
  for (const { id, generation, job_id } of results) await publishRegistration(runner, id, generation, job_id);
}
