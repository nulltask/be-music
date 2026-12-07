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

/** Staged files handled per run: one R2 delete call takes this many keys. */
export const STALE_STAGING_PER_RUN = 1000;

/** Unpublished staging is kept this long after the draft's last action (docs/registry-spec.md section 9.3). */
export const STAGING_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Deletes the staged files no draft needs any more (docs/registry-spec.md section 9.3): those of a published or
 * taken-down draft, whose Release serves the blobs its preparation stored, and those of a draft left untouched for
 * `STAGING_GRACE_MS`. A draft a job holds is skipped, so processing never counts as abandonment. The sessions are
 * marked aborted; an abandoned draft goes back to collecting files at a new generation and loses its scan reports,
 * which describe files it no longer has. `updated_at` is left alone, so a draft with more files than one run takes
 * is finished by the next runs. Returns how many files were deleted.
 */
export async function discardStaleStaging(env: Env, now: number): Promise<number> {
  const staging = env.STAGING;
  if (staging === undefined) return 0;
  const { results } = await env.DB.prepare(
    `select s.id as id, s.draft_id as draft_id, s.r2_key as r2_key,
            d.state in ('PUBLISHED', 'YANKED') as final
     from drafts d join upload_sessions s on s.draft_id = d.id and s.state = 'completed'
     where d.state in ('PUBLISHED', 'YANKED')
        or (d.updated_at <= ?1 and d.state not in ('UPLOADED', 'SCANNING', 'PREPARING'))
     limit ?2`,
  )
    .bind(now - STAGING_GRACE_MS, STALE_STAGING_PER_RUN)
    .all<{ id: string; draft_id: string; r2_key: string; final: number }>();
  if (results.length === 0) return 0;
  const abandoned = JSON.stringify([...new Set(results.filter((row) => row.final === 0).map((row) => row.draft_id))]);
  const reports = await env.DB.prepare(
    `select report_key from jobs
     where kind = 'scan' and report_key is not null and draft_id in (select value from json_each(?))`,
  )
    .bind(abandoned)
    .all<{ report_key: string }>();
  // R2 first: a run that stops before the rows change deletes the same keys again, which R2 allows.
  const keys = [...results.map((row) => row.r2_key), ...reports.results.map((row) => row.report_key)];
  for (let start = 0; start < keys.length; start += 1000) await staging.delete(keys.slice(start, start + 1000));
  await env.DB.batch([
    env.DB.prepare(
      `update upload_sessions set state = 'aborted'
       where state = 'completed' and id in (select value from json_each(?))`,
    ).bind(JSON.stringify(results.map((row) => row.id))),
    env.DB.prepare(
      `update jobs set report_key = null where kind = 'scan' and draft_id in (select value from json_each(?))`,
    ).bind(abandoned),
    env.DB.prepare(
      `update drafts set
         state = case when exists (select 1 from upload_sessions s where s.draft_id = drafts.id and s.state <> 'aborted')
                 then 'UPLOADING' else 'DRAFT' end,
         generation = generation + case when state in ('DRAFT', 'UPLOADING') then 0 else 1 end
       where id in (select value from json_each(?)) and state not in ('PUBLISHED', 'YANKED')`,
    ).bind(abandoned),
  ]);
  return results.length;
}
