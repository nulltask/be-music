import { checkDistributionPath, distributionPathCollisionKey } from '@be-music/registry-schema';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { unzipSync } from 'fflate';
import { and, eq, ne } from 'drizzle-orm';
import { auditIfChangedStatement } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { uploadSessions } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { assertIntakeOpen } from '../operations/intake.ts';
import { loadDraftFor } from './drafts.ts';
import { zipModifiedTimes } from './modified-time.ts';
import {
  discardStoredFiles,
  requireEditable,
  staging,
  UPLOAD_LIMITS,
  UPLOAD_PART_BYTES,
  UPLOAD_SESSION_TTL_MS,
} from './uploads.ts';

/**
 * A bundle carries many small files in one request (docs/registry-spec.md section 5.1): a ZIP of stored (uncompressed)
 * entries, no longer than an upload part plus the ZIP's own headers, so the Worker holds it whole without trouble.
 */
export const UPLOAD_BUNDLE_LIMITS = {
  /** The whole body: the client fills a bundle with up to one part's worth of files, and this leaves room for the
   * local and central headers of every entry. */
  bodyBytes: UPLOAD_PART_BYTES + 1024 * 1024,
  files: 500,
} as const;

export interface UploadBundleResult {
  /** The files the bundle completed, by path. */
  items: { id: string; path: string; size: number }[];
}

const invalid = (message: string, details?: { path: string; message: string }[]) =>
  new Problem(422, 'invalid-request', message, details);

/**
 * The bundle's files by path, with the times its entries record. Only stored entries are accepted: their bytes are the
 * files', so no entry can expand.
 */
function readBundle(bytes: Uint8Array): { files: Map<string, Uint8Array>; times: Map<string, string> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: (entry) => {
        if (entry.compression !== 0)
          throw invalid(`${entry.name} is compressed; a bundle stores its files as they are.`);
        return !entry.name.endsWith('/');
      },
    });
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw invalid('The bundle is not a ZIP the Registry can read.');
  }
  const files = new Map(Object.entries(entries));
  if (files.size === 0) throw invalid('The bundle holds no files.');
  if (files.size > UPLOAD_BUNDLE_LIMITS.files) {
    throw invalid(`A bundle holds at most ${UPLOAD_BUNDLE_LIMITS.files} files.`);
  }
  const problems: { path: string; message: string }[] = [];
  const keys = new Map<string, string>();
  for (const path of files.keys()) {
    const problem = checkDistributionPath(path);
    if (problem !== undefined) problems.push({ path, message: problem });
    const key = distributionPathCollisionKey(path);
    const other = keys.get(key);
    if (other !== undefined) problems.push({ path, message: `collides with ${JSON.stringify(other)}` });
    keys.set(key, path);
  }
  if (problems.length > 0) throw invalid('The bundle names files a BMS cannot hold.', problems.slice(0, 20));
  // An entry with a DOS time alone is read as UTC, the Worker's clock; the client sends the instant beside it.
  return { files, times: zipModifiedTimes(bytes, () => 0) };
}

/** The request body, refused before it is read when it is longer than a bundle may be. */
async function readBody(request: Request): Promise<Uint8Array> {
  const length = request.headers.get('content-length');
  if (length === null || !/^\d+$/.test(length)) throw new Problem(411, 'invalid-request', 'Send Content-Length.');
  if (Number(length) > UPLOAD_BUNDLE_LIMITS.bodyBytes) {
    throw new Problem(413, 'quota-exceeded', `A bundle is at most ${UPLOAD_BUNDLE_LIMITS.bodyBytes} bytes.`);
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== Number(length)) throw invalid(`The body is ${bytes.length} bytes, not ${length}.`);
  return bytes;
}

/**
 * Uploads every file of a bundle and completes it at once: each file becomes a completed upload of the draft, as if
 * sent alone, and replaces an earlier file of the same path. The quota counts the bundle as a whole, so it is taken
 * whole or not at all.
 */
export async function createUploadBundle(
  c: AppContext,
  actor: Actor,
  draftId: string,
  request: Request,
): Promise<UploadBundleResult> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  requireEditable(draft);
  await assertIntakeOpen(c);
  const { files, times } = readBundle(await readBody(request));
  const db = c.get('db');
  const existing = await db
    .select()
    .from(uploadSessions)
    .where(and(eq(uploadSessions.draftId, draftId), ne(uploadSessions.state, 'aborted')));
  const replaced = existing.filter((session) => files.has(session.path));
  const keys = new Map([...files.keys()].map((path) => [distributionPathCollisionKey(path), path]));
  const clashes = existing
    .filter((session) => keys.has(session.pathKey) && keys.get(session.pathKey) !== session.path)
    .map((session) => ({ path: keys.get(session.pathKey)!, message: `collides with ${JSON.stringify(session.path)}` }));
  if (clashes.length > 0) {
    throw new Problem(
      409,
      'conflict',
      'A path collides with another file (case or normalization).',
      clashes.slice(0, 20),
    );
  }

  const bucket = staging(c);
  const now = c.get('deps').now();
  // Each file's SHA-256 is computed here, where its bytes are, so the scan need not read it again; R2 checks it on
  // the way in.
  const rows = await Promise.all(
    [...files].map(async ([path, bytes]) => {
      const id = newId(c);
      const r2Key = `drafts/${draftId}/uploads/${id}`;
      return {
        id,
        path,
        pathKey: distributionPathCollisionKey(path),
        r2Key,
        bytes,
        sha256: await sha256HexAsync(bytes),
        modifiedAt: times.get(path) ?? null,
      };
    }),
  );
  await Promise.all(rows.map((row) => bucket.put(row.r2Key, row.bytes, { sha256: row.sha256 })));
  const listed = JSON.stringify(
    rows.map((row) => ({
      id: row.id,
      path: row.path,
      pathKey: row.pathKey,
      r2Key: row.r2Key,
      size: row.bytes.length,
      sha256: row.sha256,
      modifiedAt: row.modifiedAt,
    })),
  );
  const totalBytes = rows.reduce((sum, row) => sum + row.bytes.length, 0);
  const others = `from upload_sessions where draft_id = ?1 and state <> 'aborted'
    and path not in (select json_extract(value, '$.path') from json_each(?2))`;
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `insert into upload_sessions (id, draft_id, path, path_key, r2_key, upload_id, expected_size, sha256, modified_at, state, created_by_account_sub, created_at, expires_at)
       select json_extract(j.value, '$.id'), ?1, json_extract(j.value, '$.path'), json_extract(j.value, '$.pathKey'),
              json_extract(j.value, '$.r2Key'), '', json_extract(j.value, '$.size'), json_extract(j.value, '$.sha256'),
              json_extract(j.value, '$.modifiedAt'), 'completed', ?3, ?4, ?5
       from json_each(?2) j
       where (select coalesce(sum(expected_size), 0) ${others}) + ?6 <= ?7
         and (select count(*) ${others}) + ?8 <= ?9
         and exists (select 1 from drafts where id = ?1 and state not in ('PUBLISHED', 'YANKED'))`,
    ).bind(
      draftId,
      listed,
      actor.sub,
      now,
      now + UPLOAD_SESSION_TTL_MS,
      totalBytes,
      UPLOAD_LIMITS.totalBytes,
      rows.length,
      UPLOAD_LIMITS.files,
    ),
    auditIfChangedStatement(c, {
      actorSub: actor.sub,
      publisherId: draft.publisherId,
      action: 'upload.bundle',
      targetId: draftId,
      detail: { draftId, files: rows.length, size: totalBytes },
    }),
    c.env.DB.prepare(
      `update upload_sessions set state = 'aborted'
       where draft_id = ?1 and state <> 'aborted'
         and path in (select json_extract(value, '$.path') from json_each(?2))
         and id not in (select json_extract(value, '$.id') from json_each(?2))
         and exists (select 1 from upload_sessions where id = ?3)`,
    ).bind(draftId, listed, rows[0]!.id),
    c.env.DB.prepare(
      `update drafts set
         state = 'UPLOADING',
         generation = generation + case when state in ('DRAFT', 'UPLOADING') then 0 else 1 end,
         updated_at = ?
       where id = ? and exists (select 1 from upload_sessions where id = ?)`,
    ).bind(now, draftId, rows[0]!.id),
  ]);
  if (results[0]!.meta.changes === 0) {
    await Promise.allSettled(rows.map((row) => bucket.delete(row.r2Key)));
    throw new Problem(
      413,
      'quota-exceeded',
      `A draft holds at most ${UPLOAD_LIMITS.files} files and ${UPLOAD_LIMITS.totalBytes} bytes.`,
    );
  }
  await discardStoredFiles(bucket, replaced);
  return { items: rows.map((row) => ({ id: row.id, path: row.path, size: row.bytes.length })) };
}
