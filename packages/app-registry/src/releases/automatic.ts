import { loggableError } from '@be-music/service-auth-client/error-log';
import type { RegistryData } from '../context.ts';
import { openDatabase } from '../db/client.ts';
import { ADD_ON_MAY_PUBLISH } from '../drafts/add-ons.ts';
import type { StoredDraftConfig } from '../drafts/drafts.ts';
import { Problem, type ProblemCode } from '../http/problem.ts';
import type { JobRunner } from '../jobs/runner.ts';
import { runChange } from '../db/change.ts';
import { registrationNoticeOf } from '../notifications/notices.ts';
import { ReleaseHeld } from './holds.ts';
import { commitRelease } from './publish.ts';
import type { Row } from '../db/rows.ts';

/** The SQL condition that a sent registration is to be published by itself, on the one draft of the statement. */
export const PUBLICATION_PENDING = `json_extract(config_json, '$.publication.generation') = generation
  and json_extract(config_json, '$.publication.blocked') is null`;

/** A moderator has yet to decide on a Release that stopped the publication ({@link awaitDecision}). */
const AWAITS_DECISION = `exists (select 1 from json_each(d.config_json, '$.publication.heldBy') held
  join reports rp on rp.release_id = held.value where rp.status = 'open' and rp.held_at is not null)`;

/** A publication that waits for a decision is tried this often all the same, so its draft never counts as abandoned. */
const HELD_RETRY_MS = 24 * 60 * 60 * 1000;

/**
 * Keeps a publication waiting for a moderator's decision on the held Releases that stopped it. The sweep goes on with
 * it once their reports are dismissed; a takedown ends it ({@link publishRegistration}).
 */
export async function awaitDecision(
  db: D1Database,
  draftId: string,
  generation: number,
  held: ReleaseHeld,
  now: number,
): Promise<void> {
  await db
    .prepare(
      `update drafts set config_json = json_set(config_json, '$.publication.heldBy', json(?3)), updated_at = ?4
       where id = ?1 and generation = ?2 and state = 'READY' and ${PUBLICATION_PENDING}`,
    )
    .bind(draftId, generation, JSON.stringify(held.releaseIds), now)
    .run();
}

/** Whether a report on one of the Releases ended in a takedown. */
const tookDown = async (db: D1Database, releaseIds: readonly string[]) =>
  (await db
    .prepare(`select 1 from reports where status = 'resolved' and release_id in (select value from json_each(?))`)
    .bind(JSON.stringify(releaseIds))
    .first()) !== null;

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
    .first<Row<'drafts', 'config_json'>>();
  if (row === null) return;
  const { publication, releaseVisibility } = JSON.parse(row.config_json) as StoredDraftConfig;
  if (publication === undefined || releaseVisibility === undefined) return;

  const block = async (code: ProblemCode) =>
    runChange(env.DB, {
      change: env.DB.prepare(
        `update drafts set config_json = json_set(config_json, '$.publication.blocked', ?3), updated_at = ?4
         where id = ?1 and generation = ?2 and state = 'READY' and ${PUBLICATION_PENDING}`,
      ).bind(draftId, generation, code, runner.now()),
      notice: await registrationNoticeOf(env.DB, { id: draftId, generation }, 'blocked', runner.now()),
    });
  // The same work was judged to be taken down, so it does not come back by itself; its author has to send it again.
  if (publication.heldBy !== undefined && (await tookDown(env.DB, publication.heldBy))) {
    await block('release-taken-down');
    return;
  }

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
    if (error instanceof ReleaseHeld) {
      await awaitDecision(env.DB, draftId, generation, error, runner.now());
      return;
    }
    if (error instanceof Problem && error.status < 500 && error.code !== 'generation-mismatch') {
      await block(error.code);
      return;
    }
    if (!(error instanceof Problem && error.code === 'generation-mismatch'))
      console.error('Registration publication failed', draftId, loggableError(error));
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
       and (d.updated_at <= ?2 or not ${AWAITS_DECISION})
     order by d.updated_at, d.id limit ?1`,
  )
    .bind(limit, runner.now() - HELD_RETRY_MS)
    .all<Row<'drafts', 'id' | 'generation'> & { job_id: string }>();
  for (const { id, generation, job_id } of results) await publishRegistration(runner, id, generation, job_id);
}
