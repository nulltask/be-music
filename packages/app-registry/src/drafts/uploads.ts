import { sha256HexAsync } from '@be-music/shared-utils/hash';
import { checkDistributionPath, distributionPathCollisionKey } from '@be-music/registry-schema';
import { assertIntakeOpen } from '../operations/intake.ts';
import { and, asc, eq, ne } from 'drizzle-orm';
import * as v from 'valibot';
import { auditRecord } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { NextChange, runChange } from '../db/change.ts';
import { uploadParts, uploadSessions, type UploadSessionState } from '../db/schema.ts';
import { notFound, Problem } from '../http/problem.ts';
import { FINAL_DRAFT_STATES, loadDraftFor, type DraftRow } from './drafts.ts';
import { isModifiedAt } from './modified-time.ts';

/** Every part but the last is exactly this long (docs/registry-spec.md section 5.1), above R2's 5 MiB minimum. */
export const UPLOAD_PART_BYTES = 16 * 1024 * 1024;

/** Initial limits per draft (docs/registry-spec.md section 9.3). */
export const UPLOAD_LIMITS = {
  fileBytes: 512 * 1024 * 1024,
  totalBytes: 2 * 1024 * 1024 * 1024,
  files: 10_000,
} as const;

/** An unfinished upload is abandoned after this long. */
export const UPLOAD_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** A file's `ModifiedAt` time, as a client sends it. */
export const modifiedAtSchema = v.pipe(
  v.string(),
  v.check(isModifiedAt, 'Give the time as YYYY-MM-DDTHH:MM:SS with its UTC offset (+HH:MM).'),
);

export const uploadCreateSchema = v.strictObject({
  path: v.string(),
  size: v.pipe(v.number(), v.integer(), v.minValue(0)),
  /** When the file last changed: the ZIPs the track offers date the file with it. */
  modifiedAt: v.optional(modifiedAtSchema),
});

/** How many parts a file of `size` bytes is sent in; an empty file is one empty part. */
export function uploadPartCount(size: number): number {
  return Math.max(1, Math.ceil(size / UPLOAD_PART_BYTES));
}

/** The exact length of part `partNumber` (from 1) of a file of `size` bytes. */
export function uploadPartSize(size: number, partNumber: number): number {
  return Math.min(UPLOAD_PART_BYTES, size - (partNumber - 1) * UPLOAD_PART_BYTES);
}

export interface UploadSessionView {
  id: string;
  draftId: string;
  path: string;
  expectedSize: number;
  partSize: number;
  partCount: number;
  state: UploadSessionState;
  /** When the upload was opened: a picked file changed after this is not the file the Registry holds. */
  createdAt: string;
  expiresAt: string;
  /** The parts already received, so an interrupted upload sends only the rest (AC-03). */
  parts: { partNumber: number; size: number }[];
}

export type SessionRow = typeof uploadSessions.$inferSelect;

export function staging(c: AppContext): R2Bucket {
  if (c.env.STAGING === undefined) {
    throw new Problem(503, 'storage-unavailable', 'Upload storage is not configured.');
  }
  return c.env.STAGING;
}

export async function sessionView(c: AppContext, session: SessionRow): Promise<UploadSessionView> {
  const parts = await c
    .get('db')
    .select({ partNumber: uploadParts.partNumber, size: uploadParts.size })
    .from(uploadParts)
    .where(eq(uploadParts.sessionId, session.id))
    .orderBy(asc(uploadParts.partNumber));
  return viewOf(session, parts);
}

function viewOf(session: SessionRow, parts: UploadSessionView['parts']): UploadSessionView {
  return {
    id: session.id,
    draftId: session.draftId,
    path: session.path,
    expectedSize: session.expectedSize,
    partSize: UPLOAD_PART_BYTES,
    partCount: uploadPartCount(session.expectedSize),
    state: session.state,
    createdAt: new Date(session.createdAt).toISOString(),
    expiresAt: new Date(session.expiresAt).toISOString(),
    parts,
  };
}

/** The session and its draft, if the actor may author under the draft's Publisher; 404 otherwise. */
async function loadSessionFor(c: AppContext, actor: Actor, sessionId: string) {
  const session = await c.get('db').query.uploadSessions.findFirst({ where: eq(uploadSessions.id, sessionId) });
  if (session === undefined) throw notFound('The upload');
  try {
    const { draft } = await loadDraftFor(c, actor, session.draftId);
    return { session, draft };
  } catch {
    throw notFound('The upload');
  }
}

export function requireEditable(draft: DraftRow): void {
  if (FINAL_DRAFT_STATES.has(draft.state)) {
    throw new Problem(409, 'invalid-state', `A ${draft.state} draft cannot change; start a new draft.`);
  }
}

/**
 * Moves a draft back to collecting files after its files changed: UPLOADING while any file remains, DRAFT when none
 * does. Leaving a state the old files led to (UPLOADED and later) advances the generation, so what was derived from
 * them goes stale.
 */
function filesChanged(c: AppContext, draftId: string): NextChange {
  return new NextChange(
    c.env.DB,
    `update drafts set
       state = case when exists (select 1 from upload_sessions where draft_id = ?1 and state <> 'aborted') then 'UPLOADING' else 'DRAFT' end,
       generation = generation + case when state in ('DRAFT', 'UPLOADING') then 0 else 1 end,
       updated_at = ?2
     where id = ?1 and state not in ('PUBLISHED', 'YANKED')`,
    [draftId, c.get('deps').now()],
  );
}

/**
 * Opens the upload of one file of a draft (docs/registry-spec.md section 5.1). The R2 key comes from the session, never
 * from the client. A file of the same path replaces the earlier one; a path that differs from another only in case or
 * normalization is refused. The per-draft quota is checked in the insert itself, so concurrent uploads cannot pass it
 * together.
 */
export async function createUploadSession(
  c: AppContext,
  actor: Actor,
  draftId: string,
  input: v.InferOutput<typeof uploadCreateSchema>,
): Promise<UploadSessionView> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  requireEditable(draft);
  await assertIntakeOpen(c);
  const pathProblem = checkDistributionPath(input.path);
  if (pathProblem !== undefined) {
    throw new Problem(422, 'invalid-request', 'The path cannot name a file in a BMS.', [
      { path: '/path', message: pathProblem },
    ]);
  }
  if (input.size > UPLOAD_LIMITS.fileBytes) {
    throw new Problem(413, 'quota-exceeded', `A file is at most ${UPLOAD_LIMITS.fileBytes} bytes.`);
  }
  const db = c.get('db');
  const pathKey = distributionPathCollisionKey(input.path);
  const sameKey = await db
    .select()
    .from(uploadSessions)
    .where(
      and(
        eq(uploadSessions.draftId, draftId),
        eq(uploadSessions.pathKey, pathKey),
        ne(uploadSessions.state, 'aborted'),
      ),
    );
  const clash = sameKey.find((session) => session.path !== input.path);
  if (clash !== undefined) {
    throw new Problem(409, 'conflict', `The path collides with ${JSON.stringify(clash.path)} (case or normalization).`);
  }
  const bucket = staging(c);
  const id = newId(c);
  const now = c.get('deps').now();
  const r2Key = `drafts/${draftId}/uploads/${id}`;
  const multipart = await bucket.createMultipartUpload(r2Key);
  const stored = await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `insert into upload_sessions (id, draft_id, path, path_key, r2_key, upload_id, expected_size, modified_at, state, created_by_account_sub, created_at, expires_at)
       select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?13, 'open', ?8, ?9, ?10
       where (select coalesce(sum(expected_size), 0) from upload_sessions where draft_id = ?2 and state <> 'aborted' and path <> ?3) + ?7 <= ?11
         and (select count(*) from upload_sessions where draft_id = ?2 and state <> 'aborted' and path <> ?3) < ?12
         and exists (select 1 from drafts where id = ?2 and state not in ('PUBLISHED', 'YANKED'))`,
    ).bind(
      id,
      draftId,
      input.path,
      pathKey,
      r2Key,
      multipart.uploadId,
      input.size,
      actor.sub,
      now,
      now + UPLOAD_SESSION_TTL_MS,
      UPLOAD_LIMITS.totalBytes,
      UPLOAD_LIMITS.files,
      input.modifiedAt ?? null,
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'upload.create',
        targetId: id,
        detail: { draftId, path: input.path, size: input.size },
      }),
    ],
    after: [
      c.env.DB.prepare(
        `update upload_sessions set state = 'aborted'
       where draft_id = ? and path = ? and state <> 'aborted' and id <> ? and exists (select 1 from upload_sessions where id = ?)`,
      ).bind(draftId, input.path, id, id),
      c.env.DB.prepare(
        `update drafts set
         state = 'UPLOADING',
         generation = generation + case when state in ('DRAFT', 'UPLOADING') then 0 else 1 end,
         updated_at = ?
       where id = ? and exists (select 1 from upload_sessions where id = ?)`,
      ).bind(now, draftId, id),
    ],
  });
  if (!stored) {
    await multipart.abort();
    throw new Problem(
      413,
      'quota-exceeded',
      `A draft holds at most ${UPLOAD_LIMITS.files} files and ${UPLOAD_LIMITS.totalBytes} bytes.`,
    );
  }
  await discardStoredFiles(bucket, sameKey);
  const session = await db.query.uploadSessions.findFirst({ where: eq(uploadSessions.id, id) });
  return sessionView(c, session!);
}

/** Best effort: the replaced uploads' bytes. What is left behind is collected with the rest of staging. */
export async function discardStoredFiles(bucket: R2Bucket, sessions: readonly SessionRow[]): Promise<void> {
  await Promise.allSettled(
    sessions.map((session) =>
      session.state === 'open'
        ? bucket.resumeMultipartUpload(session.r2Key, session.uploadId).abort()
        : bucket.delete(session.r2Key),
    ),
  );
}

export async function loadUploadSession(c: AppContext, actor: Actor, sessionId: string): Promise<UploadSessionView> {
  const { session } = await loadSessionFor(c, actor, sessionId);
  return sessionView(c, session);
}

export async function listDraftUploads(c: AppContext, actor: Actor, draftId: string): Promise<UploadSessionView[]> {
  await loadDraftFor(c, actor, draftId);
  return uploadsOfDraft(c, draftId);
}

/** The draft's uploads, after the caller has authorized reading it. */
export async function uploadsOfDraft(c: AppContext, draftId: string): Promise<UploadSessionView[]> {
  const sessions = await c
    .get('db')
    .select()
    .from(uploadSessions)
    .where(and(eq(uploadSessions.draftId, draftId), ne(uploadSessions.state, 'aborted')))
    .orderBy(asc(uploadSessions.path));
  // Every session's parts in one query: a folder of thousands of files would otherwise take a query each.
  const parts = await c
    .get('db')
    .select({ sessionId: uploadParts.sessionId, partNumber: uploadParts.partNumber, size: uploadParts.size })
    .from(uploadParts)
    .innerJoin(uploadSessions, eq(uploadSessions.id, uploadParts.sessionId))
    .where(and(eq(uploadSessions.draftId, draftId), ne(uploadSessions.state, 'aborted')))
    .orderBy(asc(uploadParts.sessionId), asc(uploadParts.partNumber));
  const bySession = new Map<string, UploadSessionView['parts']>();
  for (const { sessionId, partNumber, size } of parts) {
    const list = bySession.get(sessionId) ?? [];
    list.push({ partNumber, size });
    bySession.set(sessionId, list);
  }
  return sessions.map((session) => viewOf(session, bySession.get(session.id) ?? []));
}

function requireOpen(c: AppContext, session: SessionRow): void {
  if (session.state !== 'open') {
    throw new Problem(409, 'invalid-state', `The upload is ${session.state}.`);
  }
  if (session.expiresAt <= c.get('deps').now()) {
    throw new Problem(409, 'upload-expired', 'The upload expired; start it again.');
  }
}

/**
 * Streams one part to R2. The part number must be one of the file's, and the body exactly as long as that part:
 * every part but the last is `UPLOAD_PART_BYTES`. Sending a part again replaces it.
 */
export async function putUploadPart(
  c: AppContext,
  actor: Actor,
  sessionId: string,
  partNumber: number,
): Promise<{ partNumber: number; size: number }> {
  const { session } = await loadSessionFor(c, actor, sessionId);
  requireOpen(c, session);
  const partCount = uploadPartCount(session.expectedSize);
  if (!Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > partCount) {
    throw new Problem(404, 'not-found', `This upload has parts 1 to ${partCount}.`);
  }
  const expected = uploadPartSize(session.expectedSize, partNumber);
  const lengthHeader = c.req.header('content-length');
  if (lengthHeader === undefined || !/^\d+$/.test(lengthHeader)) {
    throw new Problem(411, 'invalid-request', 'Send Content-Length.');
  }
  if (Number(lengthHeader) !== expected) {
    throw new Problem(422, 'invalid-request', `Part ${partNumber} is ${expected} bytes, not ${lengthHeader}.`);
  }
  const multipart = staging(c).resumeMultipartUpload(session.r2Key, session.uploadId);
  // A file of one part is hashed as it passes, so the scan does not read it again for its SHA-256 (section 5.1).
  const part = await partBody(c.req.raw.body, expected, partCount === 1);
  const uploaded = await multipart.uploadPart(partNumber, part.body);
  await c
    .get('db')
    .insert(uploadParts)
    .values({ sessionId, partNumber, etag: uploaded.etag, size: expected })
    .onConflictDoUpdate({
      target: [uploadParts.sessionId, uploadParts.partNumber],
      set: { etag: uploaded.etag, size: expected },
    });
  if (part.sha256 !== undefined) {
    await c.env.DB.prepare(`update upload_sessions set sha256 = ? where id = ?`)
      .bind(await part.sha256, sessionId)
      .run();
  }
  return { partNumber, size: expected };
}

interface DigestStreamConstructor {
  new (algorithm: string): WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> };
}

const hexOf = (digest: ArrayBuffer) =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

interface FixedLengthStreamConstructor {
  new (length: number): { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
}

/**
 * A part's body for R2, which needs its length up front, and with `hash` the SHA-256 of what passed. In Workers it
 * streams through a `FixedLengthStream`, which also fails if the body is not exactly that long, and a second branch
 * of the stream feeds `crypto.DigestStream`; elsewhere (tests through Miniflare) it is read into memory, which a
 * part's 16 MiB allows.
 */
async function partBody(
  body: ReadableStream<Uint8Array> | null,
  length: number,
  hash = false,
): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; sha256?: Promise<string> }> {
  const FixedLengthStream = (globalThis as { FixedLengthStream?: FixedLengthStreamConstructor }).FixedLengthStream;
  const DigestStream = (crypto as { DigestStream?: DigestStreamConstructor }).DigestStream;
  if (body === null || length === 0 || FixedLengthStream === undefined || (hash && DigestStream === undefined)) {
    const bytes =
      body === null || length === 0 ? new Uint8Array(0) : new Uint8Array(await new Response(body).arrayBuffer());
    if (bytes.length !== length) {
      throw new Problem(422, 'invalid-request', `The part body is ${bytes.length} bytes, not ${length}.`);
    }
    return { body: bytes, ...(hash ? { sha256: sha256HexAsync(bytes) } : {}) };
  }
  const fixed = new FixedLengthStream(length);
  if (!hash) {
    // A failed copy errors the readable side, and with it the part upload.
    void body.pipeTo(fixed.writable).catch(() => undefined);
    return { body: fixed.readable };
  }
  // Not `tee()`: a branch that reads ahead of the other makes the Worker buffer the difference, and fails past its
  // limit. Each piece goes to the digest as it passes to R2 instead, at the upload's pace.
  const digest = new DigestStream!('SHA-256');
  const digesting = digest.getWriter();
  const counted = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      async transform(piece, controller) {
        await digesting.write(piece);
        controller.enqueue(piece);
      },
      async flush() {
        await digesting.close();
      },
    }),
  );
  void counted.pipeTo(fixed.writable).catch((error: unknown) => digesting.abort(error).catch(() => undefined));
  const sha256 = digest.digest.then(hexOf);
  // Read only after the part is stored; a body that broke fails the part upload first.
  sha256.catch(() => undefined);
  return { body: fixed.readable, sha256 };
}

/**
 * Puts the uploaded parts together and returns the stored object's size. R2 completes a multipart upload once, so a
 * retry after the database write failed finds the object an earlier attempt left under the session's own key.
 */
async function storeParts(
  bucket: R2Bucket,
  session: { r2Key: string; uploadId: string },
  parts: R2UploadedPart[],
): Promise<number> {
  try {
    return (await bucket.resumeMultipartUpload(session.r2Key, session.uploadId).complete(parts)).size;
  } catch (error) {
    const stored = await bucket.head(session.r2Key);
    if (stored === null) throw error;
    return stored.size;
  }
}

/** Completes the upload once every part arrived, then checks the stored object's size against the declared one. */
export async function completeUploadSession(
  c: AppContext,
  actor: Actor,
  sessionId: string,
): Promise<UploadSessionView> {
  const { session, draft } = await loadSessionFor(c, actor, sessionId);
  requireOpen(c, session);
  const parts = await c
    .get('db')
    .select()
    .from(uploadParts)
    .where(eq(uploadParts.sessionId, sessionId))
    .orderBy(asc(uploadParts.partNumber));
  const partCount = uploadPartCount(session.expectedSize);
  const missing: number[] = [];
  for (let number = 1; number <= partCount; number += 1) {
    if (parts[number - 1]?.partNumber !== number) {
      missing.push(number);
      break;
    }
  }
  if (missing.length > 0 || parts.length !== partCount) {
    throw new Problem(409, 'upload-incomplete', `Part ${missing[0] ?? partCount} has not arrived.`);
  }
  const bucket = staging(c);
  const size = await storeParts(
    bucket,
    session,
    parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag })),
  );
  if (size !== session.expectedSize) {
    await bucket.delete(session.r2Key);
    throw new Problem(409, 'upload-incomplete', `The file is ${size} bytes, not ${session.expectedSize}.`);
  }
  await runChange(c.env.DB, {
    change: c.env.DB.prepare(`update upload_sessions set state = 'completed' where id = ? and state = 'open'`).bind(
      sessionId,
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'upload.complete',
        targetId: sessionId,
        detail: { draftId: draft.id, size },
      }),
    ],
  });
  return sessionView(c, { ...session, state: 'completed' });
}

/** Aborts an upload, or takes back a completed file, and returns the draft to collecting files. */
export async function abortUploadSession(c: AppContext, actor: Actor, sessionId: string): Promise<void> {
  const { session, draft } = await loadSessionFor(c, actor, sessionId);
  requireEditable(draft);
  if (session.state === 'aborted') return;
  // A concurrent abort records and moves nothing twice.
  await runChange(c.env.DB, {
    change: c.env.DB.prepare(`update upload_sessions set state = 'aborted' where id = ? and state <> 'aborted'`).bind(
      sessionId,
    ),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'upload.abort',
        targetId: sessionId,
        detail: { draftId: draft.id },
      }),
    ],
    next: filesChanged(c, draft.id),
  });
  await discardStoredFiles(staging(c), [session]);
}

/** One request removes at most this many files, which fits the JSON body the API reads. */
export const UPLOAD_REMOVAL_FILES = 1000;

export const uploadRemovalSchema = v.strictObject({
  uploads: v.pipe(v.array(v.pipe(v.string(), v.uuid())), v.minLength(1), v.maxLength(UPLOAD_REMOVAL_FILES)),
});

/**
 * Removes files of a draft in one change, which returns it to collecting files. An ID that is no upload of this draft
 * refuses them all; one removed already is passed over.
 */
export async function removeUploads(
  c: AppContext,
  actor: Actor,
  draftId: string,
  ids: readonly string[],
): Promise<void> {
  const { draft } = await loadDraftFor(c, actor, draftId);
  requireEditable(draft);
  const wanted = new Set(ids);
  const sessions = (await c.get('db').select().from(uploadSessions).where(eq(uploadSessions.draftId, draftId))).filter(
    (session) => wanted.has(session.id),
  );
  if (sessions.length < wanted.size) throw notFound('The upload');
  const removed = sessions.filter((session) => session.state !== 'aborted');
  if (removed.length === 0) return;
  await runChange(c.env.DB, {
    change: c.env.DB.prepare(
      `update upload_sessions set state = 'aborted'
       where draft_id = ?1 and state <> 'aborted' and id in (select value from json_each(?2))
         and exists (select 1 from drafts where id = ?1 and state not in ('PUBLISHED', 'YANKED'))`,
    ).bind(draftId, JSON.stringify(removed.map((session) => session.id))),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'upload.remove',
        targetId: draftId,
        detail: { draftId, files: removed.length },
      }),
    ],
    next: filesChanged(c, draftId),
  });
  await discardStoredFiles(
    staging(c),
    removed.filter((session) => session.source === 'staging'),
  );
}
