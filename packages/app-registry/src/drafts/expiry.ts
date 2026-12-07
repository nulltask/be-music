import type { Env } from '../env.ts';

/** Expired sessions handled per run, so one run stays bounded; the next run takes the rest. */
export const EXPIRED_UPLOADS_PER_RUN = 100;

/**
 * Aborts the uploads left open past their expiry (docs/registry-spec.md section 9.3, 24 hours): the R2 multipart
 * upload is aborted so its parts stop costing storage, the session is marked aborted, and a draft left with no file
 * goes back to DRAFT. A session that completed meanwhile is left alone. Returns how many were aborted.
 */
export async function abortExpiredUploads(env: Env, now: number): Promise<number> {
  const { results } = await env.DB.prepare(
    `select id, draft_id, r2_key, upload_id from upload_sessions
     where state = 'open' and expires_at <= ? order by expires_at limit ?`,
  )
    .bind(now, EXPIRED_UPLOADS_PER_RUN)
    .all<{ id: string; draft_id: string; r2_key: string; upload_id: string }>();
  let aborted = 0;
  for (const session of results) {
    const [marked] = await env.DB.batch([
      env.DB.prepare(`update upload_sessions set state = 'aborted' where id = ? and state = 'open'`).bind(session.id),
      env.DB.prepare(
        `update drafts set state = 'DRAFT', updated_at = ?2
         where id = ?1 and state = 'UPLOADING' and changes() > 0
           and not exists (select 1 from upload_sessions where draft_id = ?1 and state <> 'aborted')`,
      ).bind(session.draft_id, now),
    ]);
    if (marked!.meta.changes === 0) continue;
    aborted += 1;
    try {
      await env.STAGING?.resumeMultipartUpload(session.r2_key, session.upload_id).abort();
    } catch {
      // Already aborted or completed in R2: nothing is left to free.
    }
  }
  return aborted;
}
