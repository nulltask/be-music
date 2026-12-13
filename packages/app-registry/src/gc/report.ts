import type { BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { readStoredManifest } from '../prepare/stored-manifest.ts';
import type { Env } from '../env.ts';
import { Problem } from '../http/problem.ts';
import { readArchiveIndex } from '../prepare/archive-run.ts';
import { BACKFILL_LEASE_MS } from '../releases/archive-backfill.ts';
import { isArchiveRole } from '../releases/archive-rights.ts';
import { releaseManifestKey } from '../releases/manifest-path.ts';
import { releaseBlobsOf } from '../releases/stamp.ts';
import { sliceOf } from '../storage/blob-read.ts';
import { PREPARATION_GRACE_MS } from './collect.ts';

// Bound the in-memory mark set, not the number of objects inspected. Never return a partial estimate.
const MAX_MARKS = 100_000;
const PAGE = 1000;
const incomplete = () => new Problem(409, 'artifact-missing', 'The Registry could not verify all storage references.');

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
    if (!page.cursor || page.cursor === cursor) throw incomplete();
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
  if (!data) throw incomplete();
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
  const live = new Set<string>();
  const zips = new Set<string>();
  const mark = (hash: string, archive = false) => {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw incomplete();
    (archive ? zips : live).add(hash);
    if (live.size + zips.size > MAX_MARKS)
      throw new Problem(503, 'storage-unavailable', 'The storage report exceeds the reference limit.');
  };
  const manifest = async (key: string, draft = false) => {
    const value = await storageManifest(bucket, key, draft);
    visitor?.manifest(value, key, draft);
    // Undelivered originals have no release_blobs row. Retain them even for held and yanked releases.
    for (const file of value.sourceFiles) mark(file.sha256);
    for (const blob of releaseBlobsOf(value)) mark(blob.sha256, isArchiveRole(blob.role));
    for (const profile of value.profiles)
      for (const asset of profile.assets) {
        if (asset.bundleSlice) mark(asset.bundleSlice.sha256);
      }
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
    mark(row.sha256, isArchiveRole(row.role));
  }
  for await (const row of rows<{ report_key: string | null }>(
    DB,
    `select d.rowid as position,j.report_key from drafts d
    join jobs j on j.id = (select id from jobs where draft_id=d.id and generation=d.generation
      and kind='prepare' and state='succeeded' order by updated_at desc,id desc limit 1)
    where d.rowid > ? and d.state not in ('PUBLISHED','YANKED') order by d.rowid limit ?`,
  )) {
    if (!row.report_key) throw incomplete();
    await manifest(row.report_key, true);
  }
  for await (const row of rows<{ sha256: string }>(
    DB,
    `select s.rowid as position,s.sha256 from upload_sessions s
    join drafts d on d.id=s.draft_id where s.rowid > ? and s.source='blob' and s.state='completed'
    and d.state not in ('PUBLISHED','YANKED') order by s.rowid limit ?`,
  ))
    mark(row.sha256);

  // Old ZIPs live at blobs/<hash>. Where both forms exist, retain both pending a verified migration.
  const legacy = new Set(zips);
  for await (const object of inventory(bucket, 'archives/')) {
    const hash = /^archives\/([0-9a-f]{64})\.json$/.exec(object.key)?.[1];
    count(archives, object, hash === undefined ? undefined : zips.has(hash), cutoff);
    if (!hash || !zips.has(hash)) continue;
    const index = await readArchiveIndex(bucket, hash);
    if (!index) throw incomplete();
    legacy.delete(hash);
    for (const entry of index.entries) mark(entry.sha256);
  }
  visitor?.ordinary(live);
  for (const hash of legacy) mark(hash);
  // A member's first bundle can belong to an older revision and sort before the member.
  // Resolve references before counting. Bundle objects are always whole (ADR 0053).
  const bundles = new Map<string, number>();
  for await (const object of inventory(bucket, 'blobs/', true)) {
    const hash = object.key.slice('blobs/'.length);
    const needed = live.has(hash) || zips.has(hash);
    if (!needed && !visitor) continue;
    try {
      const slice = sliceOf(object);
      if (visitor) {
        if (slice) visitor.bundle(slice.key.slice('blobs/'.length));
        else if (needed && object.size > 0) visitor.whole(hash);
      }
      if (!needed) continue;
      if (slice) {
        const previous = bundles.get(slice.key);
        if (previous !== undefined && previous !== slice.bundleSize) throw incomplete();
        bundles.set(slice.key, slice.bundleSize);
      }
    } catch {
      throw incomplete();
    }
  }
  for await (const object of inventory(bucket, 'blobs/')) {
    const hash = /^blobs\/([0-9a-f]{64})$/.exec(object.key)?.[1];
    const expected = bundles.get(object.key);
    if (expected !== undefined && object.size !== expected) throw incomplete();
    bundles.delete(object.key);
    if (hash === undefined) {
      count(blobs, object, undefined, cutoff);
      continue;
    }
    const referenced = live.has(hash) || zips.has(hash) || expected !== undefined;
    live.delete(hash);
    count(blobs, object, referenced, cutoff);
  }
  if (live.size || bundles.size) throw incomplete();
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
