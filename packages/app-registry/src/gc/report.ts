import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { readStoredManifest } from '../prepare/stored-manifest.ts';
import type { Env } from '../env.ts';
import { Problem } from '../http/problem.ts';
import { readArchiveIndex } from '../prepare/archive-run.ts';
import { BACKFILL_LEASE_MS } from '../releases/archive-backfill.ts';
import { isArchiveRole } from '../releases/archive-rights.ts';
import { releaseManifestKey } from '../releases/manifest-path.ts';
import { sliceOf } from '../storage/blob-read.ts';
import { PREPARATION_GRACE_MS } from './collect.ts';
import { incompleteStorage, StorageMarks } from './marks.ts';

const PAGE = 1000;

/** Detect new claims, publications (including backfills) and preparations that finish during a walk. */
async function idleSnapshot(db: D1Database, now: number) {
  const active = await db
    .prepare(`select 1 from jobs where state in ('queued','running')
    union all select 1 from registry_settings where key = 'original-archive-backfill'
      and json_extract(value_json,'$.releaseId') is not null and json_extract(value_json,'$.startedAt') > ? limit 1`)
    .bind(now - BACKFILL_LEASE_MS)
    .first();
  if (active !== null) throw new Problem(409, 'invalid-state', 'Retry the storage report when jobs have finished.');
  return db
    .prepare(`select json_array(
    (select max(rowid) from upload_sessions where source='blob' and state='completed'),
    (select max(rowid) from release_blobs),
    (select max(updated_at) from jobs where kind='prepare'),
    (select max(rowid) from releases)
  ) as revision`)
    .first<string>('revision');
}

/** Keyset pagination keeps large session and release tables out of a single D1 response. */
async function* rows<T>(db: D1Database, query: string) {
  let after = 0;
  for (;;) {
    const page = await db.prepare(query).bind(after, PAGE).all<T & { position: number }>();
    yield* page.results;
    if (page.results.length < PAGE) return;
    after = page.results[page.results.length - 1]!.position;
  }
}

async function* inventory(bucket: Pick<R2Bucket, 'list'>, prefix: string, metadata = false) {
  let cursor: string | undefined;
  for (;;) {
    const page = await bucket.list({
      prefix,
      limit: PAGE,
      include: metadata ? ['customMetadata'] : [],
      ...(cursor === undefined ? {} : { cursor }),
    });
    yield* page.objects;
    if (!page.truncated) return;
    if (!page.cursor || page.cursor === cursor) throw incompleteStorage();
    cursor = page.cursor;
  }
}

function counts() {
  return {
    referenced: { objects: 0, bytes: 0 },
    recent: { objects: 0, bytes: 0 },
    candidates: { objects: 0, bytes: 0 },
    unknown: { objects: 0, bytes: 0 },
  };
}

function count(totals: ReturnType<typeof counts>, object: R2Object, live: boolean | undefined, cutoff: number) {
  const group =
    live === undefined
      ? totals.unknown
      : live
        ? totals.referenced
        : object.uploaded.getTime() < cutoff
          ? totals.candidates
          : totals.recent;
  group.objects++;
  group.bytes += object.size;
}

export async function storageManifest(bucket: R2Bucket, key: string, draft: boolean) {
  const data = await bucket.get(key);
  if (!data) throw incompleteStorage();
  return readStoredManifest(data, draft ? 'draft' : 'release');
}

interface StorageVisitor {
  manifest(value: BMSReleaseManifestV0, key: string, draft: boolean): void;
  archive(hash: string, releaseId: string, role: string): void;
  bundle(hash: string): void;
  ordinary(hashes: ReadonlySet<string>): void;
  whole(hash: string): void;
}

/** Both maintenance tools require the same complete, idle inventory. */
export async function inspectStorage(env: Pick<Env, 'DB' | 'ARTIFACTS'>, now: number, visitor?: StorageVisitor) {
  const { DB, ARTIFACTS: bucket } = env;
  if (!bucket) throw new Problem(503, 'storage-unavailable', 'Storage is not configured.');
  const before = await idleSnapshot(DB, now);
  const cutoff = now - PREPARATION_GRACE_MS;
  const blobs = counts();
  const archives = counts();
  const marks = new StorageMarks();
  const manifest = async (key: string, draft = false) => {
    const value = await storageManifest(bucket, key, draft);
    visitor?.manifest(value, key, draft);
    // Held and yanked releases keep their blobs too.
    marks.markManifest(value);
  };
  for await (const row of rows<{ id: string; manifest_key: string; metadata_manifest_digest: string | null }>(
    DB,
    'select rowid as position,id,manifest_key,metadata_manifest_digest from releases where rowid > ? order by rowid limit ?',
  )) {
    await manifest(row.manifest_key);
    if (row.metadata_manifest_digest) await manifest(releaseManifestKey(row.id, row.metadata_manifest_digest));
  }
  // A backfilled ZIP may appear only in release_blobs.
  for await (const row of rows<{ sha256: string; role: string; release_id: string }>(
    DB,
    'select rowid as position,sha256,role,release_id from release_blobs where rowid > ? order by rowid limit ?',
  )) {
    if (isArchiveRole(row.role)) visitor?.archive(row.sha256, row.release_id, row.role);
    if (row.role === 'bundle') visitor?.bundle(row.sha256);
    marks.mark(row.sha256, isArchiveRole(row.role));
  }
  for await (const row of rows<{ report_key: string | null }>(
    DB,
    `select d.rowid as position,j.report_key from drafts d
    join jobs j on j.id = (select id from jobs where draft_id=d.id and generation=d.generation
      and kind='prepare' and state='succeeded' order by updated_at desc,id desc limit 1)
    where d.rowid > ? and d.state not in ('PUBLISHED','YANKED') order by d.rowid limit ?`,
  )) {
    if (!row.report_key) throw incompleteStorage();
    await manifest(row.report_key, true);
  }
  for await (const row of rows<{ sha256: string }>(
    DB,
    `select s.rowid as position,s.sha256 from upload_sessions s
    join drafts d on d.id=s.draft_id where s.rowid > ? and s.source='blob' and s.state='completed'
    and d.state not in ('PUBLISHED','YANKED') order by s.rowid limit ?`,
  ))
    marks.mark(row.sha256);

  // Old ZIPs live at blobs/<hash>. Where both forms exist, retain both pending a verified migration.
  const legacy = new Set(marks.zips);
  for await (const object of inventory(bucket, 'archives/')) {
    const hash = /^archives\/([0-9a-f]{64})\.json$/.exec(object.key)?.[1];
    count(archives, object, hash === undefined ? undefined : marks.zips.has(hash), cutoff);
    if (!hash || !marks.zips.has(hash)) continue;
    const index = await readArchiveIndex(bucket, hash);
    if (!index) throw incompleteStorage();
    legacy.delete(hash);
    for (const entry of index.entries) marks.mark(entry.sha256);
  }
  visitor?.ordinary(marks.live);
  for (const hash of legacy) marks.mark(hash);
  // A member's first bundle can belong to an older revision and sort before the member.
  // Resolve references before counting. Bundle objects are always whole (ADR 0053).
  for await (const object of inventory(bucket, 'blobs/', true)) {
    const hash = object.key.slice('blobs/'.length);
    const needed = marks.has(hash);
    if (!needed && !visitor) continue;
    try {
      const slice = sliceOf(object);
      if (visitor) {
        if (slice) visitor.bundle(slice.key.slice('blobs/'.length));
        else if (needed && object.size > 0) visitor.whole(hash);
      }
      if (needed && slice) marks.needBundle(slice);
    } catch {
      throw incompleteStorage();
    }
  }
  for await (const object of inventory(bucket, 'blobs/')) {
    const hash = /^blobs\/([0-9a-f]{64})$/.exec(object.key)?.[1];
    count(blobs, object, marks.meet(object, hash), cutoff);
  }
  if (!marks.met) throw incompleteStorage();
  const assertIdle = async () => {
    if (before !== (await idleSnapshot(DB, now)))
      throw new Problem(409, 'invalid-state', 'Storage references changed. Retry the report.');
  };
  await assertIdle();
  return { report: { dryRun: true, startedAt: now, cutoff, blobs, archives }, assertIdle };
}

export async function reportBlobGC(env: Pick<Env, 'DB' | 'ARTIFACTS'>, now: number) {
  return (await inspectStorage(env, now)).report;
}
