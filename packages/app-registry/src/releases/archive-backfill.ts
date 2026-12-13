import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import type { Env } from '../env.ts';
import { readIntake } from '../operations/intake.ts';
import { buildOriginalArchive } from '../prepare/archive-run.ts';
import { blobKey } from '../prepare/run.ts';
import { archiveIndexKey } from '../storage/blob-key.ts';

/**
 * Releases published before the preparation packed the originals into a ZIP have none, although they allow the
 * download. The Cron sweep gives them one, a Release at a time, in a Workflow instance: the archive is built from the
 * blobs the Release already delivers and listed with the Release's blobs, so the Delivery Worker serves it and the
 * track page links it. The Release's manifest is immutable (docs/registry-spec.md section 4.6), so it keeps its digest
 * and does not name the archive; a Release prepared since names it in `distributions.originalArchive`.
 */

/** The `registry_settings` row that holds the backfill's lease and the Releases it gave up on. */
const BACKFILL_KEY = 'original-archive-backfill';
/** How long a started backfill holds the lease: past it, the sweep takes the Release up again. */
export const BACKFILL_LEASE_MS = 40 * 60 * 1000;
/** Tries a Release gets before the backfill passes over it. */
export const BACKFILL_ATTEMPTS = 3;

interface BackfillState {
  /** The Release being given an archive, and when that started. */
  releaseId?: string;
  startedAt?: number;
  /** How many times each Release was started without finishing. */
  attempts: Record<string, number>;
}

async function readState(db: D1Database): Promise<BackfillState> {
  const row = await db.prepare('select value_json from registry_settings where key = ?').bind(BACKFILL_KEY).first<{
    value_json: string;
  }>();
  if (row === null) return { attempts: {} };
  try {
    const value = JSON.parse(row.value_json) as Partial<BackfillState>;
    return { ...value, attempts: value.attempts ?? {} };
  } catch {
    return { attempts: {} };
  }
}

const writeState = (db: D1Database, state: BackfillState, now: number) =>
  db
    .prepare(
      `insert into registry_settings (key, value_json, updated_at, updated_by_sub) values (?1, ?2, ?3, 'system')
       on conflict (key) do update set value_json = ?2, updated_at = ?3`,
    )
    .bind(BACKFILL_KEY, JSON.stringify(state), now)
    .run();

/**
 * The oldest published Release that allows downloading the originals and has no archive yet, leaving out those the
 * backfill gave up on.
 */
export async function releaseWithoutArchive(db: D1Database, skip: readonly string[]): Promise<string | undefined> {
  const row = await db
    .prepare(
      `select r.id from releases r
       where r.state = 'published' and json_extract(r.rights_json, '$.originalDownload') = 1
         and not exists (select 1 from release_blobs b where b.release_id = r.id and b.role = 'original-archive')
         and r.id not in (select value from json_each(?1))
       order by r.published_at, r.id limit 1`,
    )
    .bind(JSON.stringify(skip))
    .first<{ id: string }>();
  return row?.id;
}

/**
 * The Cron sweep's part: when no backfill holds the lease, takes the next Release without an archive and starts the
 * Workflow instance that gives it one (or, without the Workflow, gives it one here). Nothing starts while the intake
 * is paused.
 */
export async function sweepOriginalArchives(env: Env, now: number): Promise<void> {
  if (env.ARTIFACTS === undefined || (await readIntake(env.DB)).paused) return;
  const state = await readState(env.DB);
  if (state.releaseId !== undefined && state.startedAt !== undefined && now - state.startedAt < BACKFILL_LEASE_MS) {
    return;
  }
  const given = Object.entries(state.attempts)
    .filter(([, attempts]) => attempts >= BACKFILL_ATTEMPTS)
    .map(([id]) => id);
  const releaseId = await releaseWithoutArchive(env.DB, given);
  if (releaseId === undefined) {
    if (state.releaseId !== undefined) await writeState(env.DB, { attempts: state.attempts }, now);
    return;
  }
  const attempts = { ...state.attempts, [releaseId]: (state.attempts[releaseId] ?? 0) + 1 };
  await writeState(env.DB, { releaseId, startedAt: now, attempts }, now);
  if (env.JOB_WORKFLOW === undefined) {
    await attachOriginalArchive(env, releaseId, now);
  } else {
    await env.JOB_WORKFLOW.create({ params: { originalArchiveOf: releaseId } });
  }
}

/**
 * Builds the archive of a Release's originals and lists it with the Release's blobs, then frees the lease so the next
 * sweep takes up the next Release. A Release that has one by now, or no longer allows the download, is left as it is.
 */
export async function attachOriginalArchive(env: Env, releaseId: string, now: number): Promise<'attached' | 'skipped'> {
  const bucket = env.ARTIFACTS;
  if (bucket === undefined) throw new Error('Storage is not configured.');
  const release = await env.DB.prepare(
    `select manifest_key from releases r where id = ?1 and state = 'published'
       and json_extract(rights_json, '$.originalDownload') = 1
       and not exists (select 1 from release_blobs b where b.release_id = r.id and b.role = 'original-archive')`,
  )
    .bind(releaseId)
    .first<{ manifest_key: string }>();
  let outcome: 'attached' | 'skipped' = 'skipped';
  if (release !== null) {
    const object = await bucket.get(release.manifest_key);
    if (object === null) throw new Error(`The manifest of ${releaseId} is missing.`);
    const manifest = (await object.json()) as BMSReleaseManifestV0;
    const archive = await buildOriginalArchive(bucket, blobKey, manifest.sourceFiles);
    await env.DB.batch([
      env.DB.prepare('insert or ignore into blobs (sha256, size, r2_key, created_at) values (?1, ?2, ?3, ?4)').bind(
        archive.sha256,
        archive.size,
        archiveIndexKey(archive.sha256),
        now,
      ),
      env.DB.prepare(
        `insert or ignore into release_blobs (release_id, sha256, role, media_type)
         values (?1, ?2, 'original-archive', ?3)`,
      ).bind(releaseId, archive.sha256, archive.mediaType),
    ]);
    outcome = 'attached';
  }
  const state = await readState(env.DB);
  const { [releaseId]: _done, ...attempts } = state.attempts;
  await writeState(env.DB, state.releaseId === releaseId ? { attempts } : { ...state, attempts }, now);
  return outcome;
}
