import { createUUIDv7, UUID_V7_RANDOM_BYTES } from '@be-music/registry-schema';
import { runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import type { DraftConfig } from '../drafts/drafts.ts';
import { missingRightsUses, rightsDeclared, type RightsUse } from '../drafts/rights-model.ts';
import { systemAudit, type ClaimedJob, type JobRunner } from '../jobs/runner.ts';
import { readIntake } from '../operations/intake.ts';
import { allPreparations, freePrepareSlot, prepareSlotsOf, publisherPreparations } from './slots.ts';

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
 * paused or no preparation slot is free (`prepareSlotsOf`); the draft stays SCANNED and waits its turn.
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
    .first<Row<'rights_declarations', 'uses_json'>>();
  const uses = declaration === null ? null : (JSON.parse(declaration.uses_json) as Record<RightsUse, boolean>);
  if (!preparesAfterScan(config, uses)) return undefined;
  if ((await readIntake(DB)).paused) return undefined;
  const now = runner.now();
  const jobId = createUUIDv7(now, runner.randomBytes(UUID_V7_RANDOM_BYTES));
  const moved = await runChange(DB, {
    change: DB.prepare(
      `update drafts set state = 'PREPARING', updated_at = ?3
       where id = ?1 and generation = ?2 and state = 'SCANNED' and ${freePrepareSlot('?4', prepareSlotsOf(runner.env))}`,
    ).bind(scan.draft_id, scan.generation, now, publisherId),
    records: [systemAudit(runner, scan, 'draft.prepare', { generation: scan.generation, jobId })],
    after: [
      DB.prepare(
        `insert into jobs (id, draft_id, generation, kind, state, attempts, progress_json, created_at, updated_at)
       select ?1, ?2, ?3, 'prepare', 'queued', 0, '{}', ?4, ?4
       where exists (select 1 from drafts where id = ?2 and generation = ?3 and state = 'PREPARING')
         and not exists (select 1 from jobs where draft_id = ?2 and generation = ?3 and kind = 'prepare'
                         and state in ('queued', 'running'))`,
      ).bind(jobId, scan.draft_id, scan.generation, now),
    ],
  });
  return moved ? jobId : undefined;
}

/**
 * The SQL condition that the draft the alias `draft` names is a submitted registration whose preparation needs only a
 * free slot and an open intake: nothing is left for its author to do.
 */
export const waitsForPreparation = (draft: string) => `${draft}.state = 'SCANNED'
  and json_extract(${draft}.config_json, '$.releaseVisibility') is not null
  and json_extract(${draft}.config_json, '$.rights.webPlayback') = 1 and ${rightsDeclared(draft)}`;

/**
 * Queues the preparations of submitted registrations that wait for a slot (section 9.3) and returns the queued jobs'
 * IDs: as many as the free slots allow, at most `limit`. The slots go round the Publishers: each Publisher's oldest
 * waiting registration first, the Publishers with the fewest preparations under way before the others, so that one
 * Publisher's batch does not hold back the rest.
 */
export async function queueWaitingRegistrations(runner: JobRunner, limit: number): Promise<string[]> {
  const slots = prepareSlotsOf(runner.env);
  const under = await runner.env.DB.prepare(`select ${allPreparations} as count`).first<{ count: number }>();
  const free = Math.min(limit, slots.total - (under?.count ?? 0));
  if (free <= 0) return [];
  const rows = await runner.env.DB.prepare(
    `with waiting as (
       select registration.id as draft_id, registration.publisher_id, registration.generation,
         registration.config_json, registration.updated_at,
         (select j.id from jobs j where j.draft_id = registration.id and j.kind = 'scan' and j.state = 'succeeded'
          order by j.generation desc, j.id desc limit 1) as scan_id,
         -- The slot of its Publisher's this registration would take: the preparations under way, then its turn.
         ${publisherPreparations('registration.publisher_id')}
           + row_number() over (partition by registration.publisher_id order by registration.updated_at, registration.id)
           as slot
       from drafts registration join publishers p on p.id = registration.publisher_id
       where p.status = 'active' and ${waitsForPreparation('registration')}
     )
     select draft_id, publisher_id, generation, config_json, scan_id from waiting
     where slot <= ?2
     order by slot, updated_at, draft_id
     limit ?1`,
  )
    .bind(free, slots.perPublisher)
    .all<
      Row<'drafts', 'publisher_id' | 'generation' | 'config_json'> & {
        draft_id: Cell<'drafts', 'id'>;
        scan_id: Cell<'jobs', 'id'> | null;
      }
    >();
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
 * Gives the free preparation slots to the registrations waiting for one, once a preparation has ended, so a batch of
 * registrations goes on at once instead of one per Cron sweep. Started now where the runner can; a start that fails
 * leaves the job queued for the sweep.
 */
export async function fillPrepareSlots(runner: JobRunner): Promise<void> {
  const { total } = prepareSlotsOf(runner.env);
  for (const jobId of await queueWaitingRegistrations(runner, total)) {
    await runner.startJob?.(jobId).catch(() => undefined);
  }
}
