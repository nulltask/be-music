import { readBlob, type BlobBody } from '../storage/blob-read.ts';
import { checkDistributionPath, distributionPathCollisionKey } from '@be-music/registry-schema';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { and, eq, ne } from 'drizzle-orm';
import * as v from 'valibot';
import { auditIfChangedStatement } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { uploadSessions } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { R2_CONCURRENCY } from '../jobs/runner.ts';
import { assertIntakeOpen } from '../operations/intake.ts';
import { blobKey } from '../storage/blob-key.ts';
import { claimProofPrefix } from './claim-proof.ts';
import { loadDraftFor } from './drafts.ts';
import {
  discardStoredFiles,
  modifiedAtSchema,
  requireEditable,
  UPLOAD_LIMITS,
  UPLOAD_SESSION_TTL_MS,
} from './uploads.ts';

/**
 * One request claims at most this many files, which fits the JSON body the API reads, and checks files of at most
 * this many bytes together, since the Worker reads a blob whole to check its proof; the files past that are answered
 * as `deferred`, to claim again.
 */
export const UPLOAD_CLAIM_LIMITS = {
  files: 200,
  checkedBytes: 512 * 1024 * 1024,
} as const;

const hex64 = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/));

export const uploadClaimSchema = v.strictObject({
  files: v.pipe(
    v.array(
      v.strictObject({
        path: v.string(),
        size: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(UPLOAD_LIMITS.fileBytes)),
        sha256: hex64,
        /** SHA-256 of `claimProofPrefix(draftId)` followed by the file's bytes. */
        proof: hex64,
        /** When the file last changed, as for an upload. */
        modifiedAt: v.optional(modifiedAtSchema),
      }),
    ),
    v.minLength(1),
    v.maxLength(UPLOAD_CLAIM_LIMITS.files),
  ),
});

export interface UploadClaimResult {
  /** The files the Registry held already, each now a completed upload of the draft. */
  items: { id: string; path: string; size: number }[];
  /** The paths past what one request checks; claim them again. Every other file is to be uploaded. */
  deferred: string[];
}

type DigestStreamConstructor = new (algorithm: string) => WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> };

const hexOf = (digest: ArrayBuffer) =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** SHA-256 of `prefix` followed by the object's bytes, streamed in Workers and read whole elsewhere (tests). */
async function proofOfObject(prefix: Uint8Array, object: BlobBody): Promise<string> {
  const DigestStream = (crypto as { DigestStream?: DigestStreamConstructor }).DigestStream;
  if (DigestStream === undefined) {
    const bytes = new Uint8Array(prefix.length + object.size);
    bytes.set(prefix);
    bytes.set(new Uint8Array(await object.arrayBuffer()), prefix.length);
    return sha256HexAsync(bytes);
  }
  const digest = new DigestStream('SHA-256');
  const writer = digest.getWriter();
  await writer.write(prefix);
  writer.releaseLock();
  await object.body.pipeTo(digest);
  return hexOf(await digest.digest);
}

/** Compares two digests without stopping at the first difference. */
function sameDigest(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index % b.length);
  return difference === 0;
}

const invalid = (message: string, details?: { path: string; message: string }[]) =>
  new Problem(422, 'invalid-request', message, details);

/**
 * Takes files the Registry holds already as uploads of a draft, so the browser does not send them again
 * (docs/registry-spec.md section 5.1, ADR 0051). A file is taken when a blob of its SHA-256 and size exists, whoever
 * stored it, and the proof shows the claimant has its bytes: the hash alone is public. A file without such a blob and
 * one with a wrong proof are answered alike, by leaving them out, so a hash tells nothing about what the Registry
 * holds. Each file taken becomes a completed upload whose bytes are the blob's and replaces an earlier file of the
 * same path; the quota counts it like a file that was sent.
 */
export async function claimUploads(
  c: AppContext,
  actor: Actor,
  draftId: string,
  input: v.InferOutput<typeof uploadClaimSchema>,
): Promise<UploadClaimResult> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  requireEditable(draft);
  await assertIntakeOpen(c);
  const artifacts = c.env.ARTIFACTS;
  if (artifacts === undefined) throw new Problem(503, 'storage-unavailable', 'Upload storage is not configured.');

  const problems: { path: string; message: string }[] = [];
  const keys = new Map<string, string>();
  for (const { path } of input.files) {
    const problem = checkDistributionPath(path);
    if (problem !== undefined) problems.push({ path, message: problem });
    const key = distributionPathCollisionKey(path);
    const other = keys.get(key);
    if (other !== undefined) problems.push({ path, message: `collides with ${JSON.stringify(other)}` });
    keys.set(key, path);
  }
  if (problems.length > 0) throw invalid('The claim names files a BMS cannot hold.', problems.slice(0, 20));

  // A blob is read whole to check its proof, so the bytes one request may read are bounded by what the files declare,
  // not by what exists: which files are deferred then tells nothing about the blobs. The first file always fits.
  const prefix = claimProofPrefix(draftId);
  const deferred: string[] = [];
  const checked: (typeof input.files)[number][] = [];
  let declared = 0;
  for (const file of input.files) {
    if (checked.length > 0 && declared + file.size > UPLOAD_CLAIM_LIMITS.checkedBytes) {
      deferred.push(file.path);
      continue;
    }
    declared += file.size;
    checked.push(file);
  }
  const proven = new Set<string>();
  await runWithConcurrency(checked, R2_CONCURRENCY, async (file) => {
    const object = await readBlob(artifacts, blobKey(file.sha256));
    if (object === null) return;
    if (object.size !== file.size) {
      await object.body.cancel();
      return;
    }
    if (sameDigest(await proofOfObject(prefix, object), file.proof)) proven.add(file.path);
  });
  const held = checked.filter((file) => proven.has(file.path));
  if (held.length === 0) return { items: [], deferred };

  const db = c.get('db');
  const existing = await db
    .select()
    .from(uploadSessions)
    .where(and(eq(uploadSessions.draftId, draftId), ne(uploadSessions.state, 'aborted')));
  const heldKeys = new Map(held.map((file) => [distributionPathCollisionKey(file.path), file.path]));
  const clashes = existing
    .filter((session) => heldKeys.has(session.pathKey) && heldKeys.get(session.pathKey) !== session.path)
    .map((session) => ({
      path: heldKeys.get(session.pathKey)!,
      message: `collides with ${JSON.stringify(session.path)}`,
    }));
  if (clashes.length > 0) {
    throw new Problem(
      409,
      'conflict',
      'A path collides with another file (case or normalization).',
      clashes.slice(0, 20),
    );
  }
  const heldPaths = new Set(held.map((file) => file.path));
  const replaced = existing.filter((session) => heldPaths.has(session.path));

  const now = c.get('deps').now();
  const rows = held.map((file) => {
    const id = newId(c);
    return {
      id,
      path: file.path,
      pathKey: distributionPathCollisionKey(file.path),
      // Nothing is stored under this key: the column is unique and the bytes are the blob's.
      r2Key: `drafts/${draftId}/uploads/${id}`,
      size: file.size,
      sha256: file.sha256,
      modifiedAt: file.modifiedAt ?? null,
    };
  });
  const listed = JSON.stringify(rows);
  const totalBytes = rows.reduce((sum, row) => sum + row.size, 0);
  const others = `from upload_sessions where draft_id = ?1 and state <> 'aborted'
    and path not in (select json_extract(value, '$.path') from json_each(?2))`;
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `insert into upload_sessions (id, draft_id, path, path_key, r2_key, upload_id, expected_size, sha256, modified_at, source, state, created_by_account_sub, created_at, expires_at)
       select json_extract(j.value, '$.id'), ?1, json_extract(j.value, '$.path'), json_extract(j.value, '$.pathKey'),
              json_extract(j.value, '$.r2Key'), '', json_extract(j.value, '$.size'), json_extract(j.value, '$.sha256'),
              json_extract(j.value, '$.modifiedAt'), 'blob', 'completed', ?3, ?4, ?5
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
      action: 'upload.claim',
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
    throw new Problem(
      413,
      'quota-exceeded',
      `A draft holds at most ${UPLOAD_LIMITS.files} files and ${UPLOAD_LIMITS.totalBytes} bytes.`,
    );
  }
  if (c.env.STAGING !== undefined) await discardStoredFiles(c.env.STAGING, replaced);
  return { items: rows.map((row) => ({ id: row.id, path: row.path, size: row.size })), deferred };
}
