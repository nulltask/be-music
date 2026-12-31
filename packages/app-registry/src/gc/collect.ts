import type { CatalogContext } from '../catalogs/build.ts';
import type { Row } from '../db/rows.ts';

/** Objects listed per prefix and run (pages of 1,000), so a run stays bounded. */
export const GC_LIST_LIMIT = 20_000;
/** A manifest no Release row points to is a lost publish race once it is this old. */
export const ORPHAN_MANIFEST_GRACE_MS = 24 * 60 * 60 * 1000;
/** Readers paging through an older catalog generation keep it this long (docs/registry-spec.md section 3.6). */
export const CATALOG_SNAPSHOT_GRACE_MS = 60 * 60 * 1000;
/** An unused preparation is kept this long, like other unpublished staging (section 9.3). */
export const PREPARATION_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

// No run here deletes `blobs/`. One that does must keep every blob a completed `source = 'blob'` upload session of a
// live draft names: the draft claimed it instead of sending the file (docs/registry-spec.md section 5.1, ADR 0051). It
// must also keep every blob the index of a live Release's ZIP names (`archives/`, ADR 0052): the ZIP is made of them.
// Follow each live slice's bundle metadata as well, even if no current profile lists that bundle (ADR 0053).

export interface CollectResult {
  manifests: number;
  catalogs: number;
  preparations: number;
}

async function listOld(bucket: R2Bucket, prefix: string, before: number): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;
  for (let listed = 0; listed < GC_LIST_LIMIT; listed += 1000) {
    const page = await bucket.list({ prefix, limit: 1000, ...(cursor === undefined ? {} : { cursor }) });
    for (const object of page.objects) if (object.uploaded.getTime() < before) keys.push(object.key);
    if (!page.truncated) break;
    cursor = page.cursor;
  }
  return keys;
}

/** Manifests under `releases/<id>/` whose Release row was never written (a publish that lost its race). */
async function orphanManifests(ctx: CatalogContext, bucket: R2Bucket, now: number): Promise<string[]> {
  const keys = await listOld(bucket, 'releases/', now - ORPHAN_MANIFEST_GRACE_MS);
  const orphans: string[] = [];
  for (const key of keys) {
    const match = /^releases\/([0-9a-f-]{36})\/manifest(?:-([0-9a-f]{64}))?\.json$/.exec(key);
    if (match === null) continue;
    const row = await ctx.env.DB.prepare(
      'select 1 as found from releases where id = ?1 and (?2 is null or metadata_manifest_digest = ?2)',
    )
      .bind(match[1], match[2] ?? null)
      .first();
    if (row === null) orphans.push(key);
  }
  return orphans;
}

/**
 * Snapshots of catalog generations older than the current one, past the grace readers get to finish a walk. The grace
 * runs from when a newer generation replaced a snapshot, not from its upload, which may be long before. That time has
 * passed when the current generation began before the grace, or when a newer snapshot was uploaded before it.
 */
async function staleSnapshots(ctx: CatalogContext, bucket: R2Bucket, now: number): Promise<string[]> {
  const before = now - CATALOG_SNAPSHOT_GRACE_MS;
  const catalogs = new Map<string, { kind: string; id: string; snapshots: { key: string; generation: number }[] }>();
  for (const key of await listOld(bucket, 'catalogs/', before)) {
    // The builder is in the name (`catalogSnapshotKey`), except in those of before it was.
    const match = /^catalogs\/([a-z-]+)\/([0-9a-f-]{36}|all)\/(\d+)(?:-\d+)?\.json$/.exec(key);
    if (match === null) continue;
    const [, kind = '', id = '', generation] = match;
    const catalog = catalogs.get(`${kind}/${id}`) ?? { kind, id: id === 'all' ? '' : id, snapshots: [] };
    catalog.snapshots.push({ key, generation: Number(generation) });
    catalogs.set(`${kind}/${id}`, catalog);
  }
  const stale: string[] = [];
  for (const { kind, id, snapshots } of catalogs.values()) {
    const row = await ctx.env.DB.prepare(
      'select generation, updated_at from catalog_generations where target_kind = ? and target_id = ?',
    )
      .bind(kind, id)
      .first<Row<'catalog_generations', 'generation' | 'updated_at'>>();
    const newest = snapshots.reduce((latest, { generation }) => Math.max(latest, generation), 0);
    for (const { key, generation } of snapshots) {
      if (row === null) stale.push(key);
      else if (generation < row.generation && (generation < newest || row.updated_at < before)) stale.push(key);
    }
  }
  return stale;
}

/**
 * Objects of preparations nothing needs any more: not the latest preparation of a draft still being worked on, and
 * not the Bemuse export a Release serves. Releases copy their manifest, so a published draft's preparation is needed
 * only for its export.
 */
async function unusedPreparations(ctx: CatalogContext, bucket: R2Bucket, now: number): Promise<string[]> {
  const keys = await listOld(bucket, 'drafts/', now - PREPARATION_GRACE_MS);
  const verdicts = new Map<string, boolean>();
  const unused: string[] = [];
  for (const key of keys) {
    const match = /^(drafts\/([0-9a-f-]{36})\/prepared\/(\d+)\/([0-9a-f-]{36})\/)/.exec(key);
    if (match === null) continue;
    const [, prefix = '', draftId = '', generation = '', jobId = ''] = match;
    let keep = verdicts.get(prefix);
    if (keep === undefined) {
      const row = await ctx.env.DB.prepare(
        `select
           (select count(*) from releases where bemuse_prefix = ?1) as serving,
           (select d.state not in ('PUBLISHED', 'YANKED') and d.generation = ?3 and ?4 = (
              select j.id from jobs j where j.draft_id = d.id and j.generation = d.generation and j.kind = 'prepare'
                and j.state = 'succeeded' order by j.updated_at desc, j.id desc limit 1)
            from drafts d where d.id = ?2) as current`,
      )
        .bind(`${prefix}bemuse/`, draftId, Number(generation), jobId)
        .first<{ serving: number; current: number | null }>();
      keep = (row?.serving ?? 0) > 0 || row?.current === 1;
      verdicts.set(prefix, keep);
    }
    // An earlier attempt may have stopped before cleanup, even when the same job later succeeded.
    if (!keep || /^members\/\d+\/[0-9a-f]{64}$/.test(key.slice(prefix.length))) unused.push(key);
  }
  return unused;
}

/**
 * The garbage collection the Cron runs (docs/registry-spec.md section 8): R2 objects no row references, past a grace
 * period. Blobs are content-addressed and shared between drafts and Releases, so they are not collected here yet.
 */
export async function collectGarbage(ctx: CatalogContext): Promise<CollectResult> {
  const bucket = ctx.env.ARTIFACTS;
  if (bucket === undefined) return { manifests: 0, catalogs: 0, preparations: 0 };
  const now = ctx.now();
  const manifests = await orphanManifests(ctx, bucket, now);
  const catalogs = await staleSnapshots(ctx, bucket, now);
  const preparations = await unusedPreparations(ctx, bucket, now);
  for (const keys of [manifests, catalogs, preparations]) {
    for (let start = 0; start < keys.length; start += 1000) await bucket.delete(keys.slice(start, start + 1000));
  }
  return { manifests: manifests.length, catalogs: catalogs.length, preparations: preparations.length };
}
