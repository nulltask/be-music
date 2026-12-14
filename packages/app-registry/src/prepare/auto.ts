import { createUUIDv7, UUID_V7_RANDOM_BYTES } from '@be-music/registry-schema';
import type { DraftConfig } from '../drafts/drafts.ts';
import { missingRightsUses, type RightsUse } from '../drafts/rights-model.ts';
import { systemAudit, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { readIntake } from '../operations/intake.ts';
import { PREPARING_FOR_PUBLISHER } from './start.ts';

/**
 * Whether a scanned draft can go on to its preparation without the author: the rights its settings ask for are
 * declared, and it may play in the browser (a release without that plays nowhere, so `startPrepare` refuses it too).
 */
export function preparesAfterScan(config: DraftConfig, declaredUses: Record<RightsUse, boolean> | null): boolean {
  if (declaredUses === null || config.rights?.webPlayback !== true) return false;
  return missingRightsUses({ uses: declaredUses }, config.rights).length === 0;
}

/**
 * Queues the preparation of the draft a scan just finished (docs/registry-spec.md section 3.1), so an upload goes on
 * to a release that can be tried without another step. It is the system's `startPrepare`: the same guards in the same
 * batch, by the scan job instead of an Account. Nothing is queued when the rights are not declared, the intake is
 * paused or the Publisher is preparing another draft; the draft stays SCANNED and its page offers the preparation.
 * Returns the queued job's ID.
 */
export async function queuePrepareAfterScan(
  runner: JobRunner,
  scan: Pick<ClaimedJob, 'id' | 'draft_id' | 'generation' | 'kind'>,
  publisherId: string,
  config: DraftConfig,
): Promise<string | undefined> {
  const { DB } = runner.env;
  const declaration = await DB.prepare(
    `select uses_json from rights_declarations where draft_id = ? order by declared_at desc, id desc limit 1`,
  )
    .bind(scan.draft_id)
    .first<{ uses_json: string }>();
  const uses = declaration === null ? null : (JSON.parse(declaration.uses_json) as Record<RightsUse, boolean>);
  if (!preparesAfterScan(config, uses)) return undefined;
  if ((await readIntake(DB)).paused) return undefined;
  const now = runner.now();
  const jobId = createUUIDv7(now, runner.randomBytes(UUID_V7_RANDOM_BYTES));
  const [moved] = await DB.batch([
    DB.prepare(
      `update drafts set state = 'PREPARING', updated_at = ?3
       where id = ?1 and generation = ?2 and state = 'SCANNED' and not exists (${PREPARING_FOR_PUBLISHER})`,
    ).bind(scan.draft_id, scan.generation, now, publisherId),
    systemAudit(runner, scan, 'draft.prepare', { generation: scan.generation, jobId }),
    DB.prepare(
      `insert into jobs (id, draft_id, generation, kind, state, attempts, progress_json, created_at, updated_at)
       select ?1, ?2, ?3, 'prepare', 'queued', 0, '{}', ?4, ?4
       where exists (select 1 from drafts where id = ?2 and generation = ?3 and state = 'PREPARING')
         and not exists (select 1 from jobs where draft_id = ?2 and generation = ?3 and kind = 'prepare'
                         and state in ('queued', 'running'))`,
    ).bind(jobId, scan.draft_id, scan.generation, now),
  ]);
  return moved!.meta.changes === 0 ? undefined : jobId;
}

/**
 * Queues the preparations of submitted registrations that were still waiting for their Publisher's preparation slot,
 * oldest first, and returns the queued jobs' IDs. With `publisherId`, only that Publisher's.
 */
export async function queueWaitingRegistrations(
  runner: JobRunner,
  limit: number,
  publisherId?: string,
): Promise<string[]> {
  const rows = await runner.env.DB.prepare(
    `select registration.id as draft_id, registration.publisher_id, registration.generation, registration.config_json,
       (select j.id from jobs j where j.draft_id = registration.id and j.kind = 'scan' and j.state = 'succeeded'
        order by j.generation desc, j.id desc limit 1) as scan_id
     from drafts registration join publishers p on p.id = registration.publisher_id
     where registration.state = 'SCANNED' and p.status = 'active'
       and (?2 is null or registration.publisher_id = ?2)
       and json_extract(registration.config_json, '$.releaseVisibility') is not null
       and json_extract(registration.config_json, '$.rights.webPlayback') = 1
       and not exists (${PREPARING_FOR_PUBLISHER.replace('?4', 'registration.publisher_id')})
     order by registration.updated_at, registration.id limit ?1`,
  )
    .bind(limit, publisherId ?? null)
    .all<{ draft_id: string; publisher_id: string; generation: number; config_json: string; scan_id: string | null }>();
  const queued: string[] = [];
  for (const row of rows.results) {
    if (row.scan_id === null) continue;
    const jobId = await queuePrepareAfterScan(
      runner,
      { id: row.scan_id, draft_id: row.draft_id, generation: row.generation, kind: 'scan' },
      row.publisher_id,
      JSON.parse(row.config_json) as DraftConfig,
    );
    if (jobId !== undefined) queued.push(jobId);
  }
  return queued;
}

/**
 * Hands the Publisher's preparation slot to its next waiting registration once a preparation of `draftId` has ended,
 * so a batch of registrations is prepared one after another instead of one per Cron sweep. Started now where the
 * runner can; a start that fails leaves the job queued for the sweep.
 */
export async function prepareNextRegistration(runner: JobRunner, draftId: string): Promise<void> {
  const draft = await runner.env.DB.prepare(`select publisher_id from drafts where id = ?`)
    .bind(draftId)
    .first<{ publisher_id: string }>();
  if (draft === null) return;
  for (const jobId of await queueWaitingRegistrations(runner, 1, draft.publisher_id)) {
    await runner.startJob?.(jobId).catch(() => undefined);
  }
}
