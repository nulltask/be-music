import { auditRecord } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import { runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import { Problem } from '../http/problem.ts';
import { FINAL_DRAFT_STATES, JOB_HELD_DRAFT_STATES, loadDraftFor } from './drafts.ts';
import { staging } from './uploads.ts';

/** The states a draft can be deleted in, as SQL: neither published nor held by a job. */
const DELETABLE = `state not in ('PUBLISHED', 'YANKED', 'UPLOADED', 'SCANNING', 'PREPARING')`;

/**
 * Deletes a draft that was never published, with its files, jobs and rights declarations (docs/registry-spec.md
 * section 8). A published or taken-down draft stays as the record of its Release (409), and so does one a job holds
 * until the job finishes or is cancelled. The rows go in one batch, each guarded by the draft's state, so a job that
 * starts meanwhile keeps everything. The staged files are removed afterwards on a best-effort basis; what is left behind
 * no row names, and the garbage collection removes the draft's preparations.
 */
export async function deleteDraft(c: AppContext, actor: Actor, draftId: string): Promise<void> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  if (FINAL_DRAFT_STATES.has(draft.state)) {
    throw new Problem(409, 'invalid-state', `A ${draft.state} draft stays as the record of its release.`);
  }
  if (JOB_HELD_DRAFT_STATES.has(draft.state)) {
    throw new Problem(
      409,
      'invalid-state',
      `A ${draft.state} draft cannot be deleted; wait for the job, or cancel it.`,
    );
  }
  const db = c.env.DB;
  const { results: sessions } = await db
    .prepare(`select r2_key, upload_id, state from upload_sessions where draft_id = ? and state <> 'aborted'`)
    .bind(draftId)
    .all<Row<'upload_sessions', 'r2_key' | 'upload_id' | 'state'>>();
  const { results: reports } = await db
    .prepare(`select report_key from jobs where draft_id = ? and report_key is not null`)
    .bind(draftId)
    .all<{ report_key: NonNullable<Cell<'jobs', 'report_key'>> }>();
  const guard = `exists (select 1 from drafts where id = ?1 and ${DELETABLE})`;
  const deleted = await runChange(db, {
    before: [
      db
        .prepare(
          `delete from upload_parts where session_id in (select id from upload_sessions where draft_id = ?1) and ${guard}`,
        )
        .bind(draftId),
      db.prepare(`delete from upload_inventory where draft_id = ?1 and ${guard}`).bind(draftId),
      db.prepare(`delete from upload_sessions where draft_id = ?1 and ${guard}`).bind(draftId),
      db.prepare(`delete from jobs where draft_id = ?1 and ${guard}`).bind(draftId),
      db.prepare(`delete from rights_declarations where draft_id = ?1 and ${guard}`).bind(draftId),
    ],
    change: db.prepare(`delete from drafts where id = ?1 and ${DELETABLE}`).bind(draftId),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'draft.delete',
        targetId: draftId,
        detail: { state: draft.state, files: sessions.length },
      }),
    ],
  });
  if (!deleted) throw new Problem(409, 'invalid-state', 'The draft changed meanwhile.');
  if (c.env.STAGING === undefined) return;
  const bucket = staging(c);
  await Promise.allSettled([
    ...sessions
      .filter((session) => session.state === 'open')
      .map((session) => bucket.resumeMultipartUpload(session.r2_key, session.upload_id).abort()),
    ...chunks(
      [
        ...sessions.filter((session) => session.state === 'completed').map((session) => session.r2_key),
        ...reports.map((report) => report.report_key),
      ],
      1000,
    ).map((keys) => bucket.delete(keys)),
  ]);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += size) out.push(items.slice(start, start + size));
  return out;
}
