import { CATALOG_SCHEMA_VERSION, type BMSLibraryCatalogV1, type CatalogEntry } from '@be-music/registry-schema';
import type { CatalogKind } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { issuerOf } from '../prepare/run.ts';
import { contentOriginOf } from '../releases/publish.ts';
import { releaseContentPath } from '../releases/stamp.ts';

/** What building a catalog needs: the bindings and a clock, so the outbox and a request build the same way. */
export interface CatalogContext {
  env: Env;
  now: () => number;
}

/** A catalog: its kind and the ID of the Publisher or Track it lists (`''` for the global Bemuse catalog). */
export interface CatalogTarget {
  kind: CatalogKind;
  id: string;
}

/** Entries per page of a native catalog. */
export const CATALOG_PAGE_SIZE = 200;

/** The R2 key of a catalog generation's snapshot. */
export const catalogSnapshotKey = (target: CatalogTarget, generation: number) =>
  `catalogs/${target.kind}/${target.id === '' ? 'all' : target.id}/${generation}.json`;

/** The condition a Release must meet to be listed anywhere: published, public and not held for review. */
export const LISTED_RELEASE = `r.state = 'published' and r.visibility = 'public' and r.held_at is null`;

interface ListedRow {
  release_id: string;
  distribution_id: string;
  track_id: string;
  revision: number;
  manifest_digest: string;
  bemuse_prefix: string | null;
  title: string;
  artist: string;
  publisher_id: string;
  publisher_kind: 'artist' | 'organization';
  publisher_name: string;
}

/**
 * The latest listed Release of each Distribution a catalog covers, oldest publication first (section 3.6): the
 * Publisher's or the Track's for a native catalog, and only those with a Bemuse export for a Bemuse one. Unlisted and
 * private Releases are never in a catalog.
 */
async function listedReleases(ctx: CatalogContext, target: CatalogTarget): Promise<ListedRow[]> {
  const conditions = [LISTED_RELEASE, `p.status = 'active'`];
  const params: string[] = [];
  if (target.kind === 'track') {
    conditions.push('d.track_id = ?');
    params.push(target.id);
  } else if (target.kind !== 'bemuse') {
    conditions.push('d.publisher_id = ?', 'p.kind = ?');
    params.push(target.id, target.kind.replace(/^bemuse-/, ''));
  }
  if (target.kind.startsWith('bemuse')) conditions.push('r.bemuse_prefix is not null');
  const rows = await ctx.env.DB.prepare(
    `select r.id as release_id, d.id as distribution_id, d.track_id, r.revision, r.manifest_digest, r.bemuse_prefix,
       t.title, t.artist, p.id as publisher_id, p.kind as publisher_kind, p.display_name as publisher_name
     from distributions d join releases r on r.id = d.current_release_id join tracks t on t.id = d.track_id
       join publishers p on p.id = d.publisher_id
     where ${conditions.join(' and ')} order by r.published_at, r.id`,
  )
    .bind(...params)
    .all<ListedRow>();
  return rows.results;
}

/** The name a native catalog gives its target, or `undefined` when the target does not exist (or is suspended). */
export async function catalogTargetName(ctx: CatalogContext, target: CatalogTarget): Promise<string | undefined> {
  if (target.kind === 'bemuse') return 'Be-Music Registry';
  const row =
    target.kind === 'track'
      ? await ctx.env.DB.prepare('select title as name from tracks where id = ?')
          .bind(target.id)
          .first<{ name: string }>()
      : await ctx.env.DB.prepare(
          `select display_name as name from publishers where id = ? and kind = ? and status = 'active'`,
        )
          .bind(target.id, target.kind.replace(/^bemuse-/, ''))
          .first<{ name: string }>();
  return row?.name;
}

/** The Registry's origin for absolute URLs, or `''` for root-relative ones where it has no HTTPS one (local). */
const registryBase = (env: Env) => (env.PUBLIC_ORIGIN?.startsWith('https://') ? new URL(env.PUBLIC_ORIGIN).origin : '');

/** A native catalog snapshot: every entry, paged when served. */
export interface NativeSnapshot extends Omit<BMSLibraryCatalogV1, 'nextCursor'> {
  entries: CatalogEntry[];
}

function nativeSnapshot(
  ctx: CatalogContext,
  target: CatalogTarget,
  name: string,
  generation: number,
  rows: ListedRow[],
): NativeSnapshot {
  const base = registryBase(ctx.env);
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    issuer: issuerOf(ctx.env.PUBLIC_ORIGIN),
    target: { type: target.kind as 'artist' | 'organization' | 'track', id: target.id, name },
    revision: generation,
    updatedAt: new Date(ctx.now()).toISOString(),
    entries: rows.map((row) => ({
      trackId: row.track_id,
      distributionId: row.distribution_id,
      releaseId: row.release_id,
      manifestURL: `${base}/v1/distributions/${row.distribution_id}/releases/${row.revision}/manifest`,
      manifestDigest: row.manifest_digest,
      title: row.title,
      artist: row.artist,
      publisher: { id: row.publisher_id, kind: row.publisher_kind, name: row.publisher_name },
    })),
  };
}

/**
 * A Bemuse music server index (section 6.2): each Release's `bemuse-song.json`, with the Distribution as the stable
 * `id` and the Release's export as `path`. A song whose export cannot be read is left out rather than failing the
 * whole catalog.
 */
async function bemuseSnapshot(ctx: CatalogContext, rows: ListedRow[]) {
  const content = contentOriginOf(ctx.env) || registryBase(ctx.env);
  const songs: Record<string, unknown>[] = [];
  for (const row of rows) {
    const object = await ctx.env.ARTIFACTS?.get(`${row.bemuse_prefix}bemuse-song.json`);
    if (object === null || object === undefined) continue;
    const song = (await object.json()) as Record<string, unknown>;
    songs.push({ ...song, id: row.distribution_id, path: `${content}${releaseContentPath(row.release_id)}bemuse/` });
  }
  return { songOfTheDayEnabled: false, songs };
}

/** Builds a catalog generation and stores it in R2; `undefined` when the target does not exist. */
export async function buildCatalogSnapshot(
  ctx: CatalogContext,
  target: CatalogTarget,
  generation: number,
): Promise<string | undefined> {
  const name = await catalogTargetName(ctx, target);
  if (name === undefined || ctx.env.ARTIFACTS === undefined) return undefined;
  const rows = await listedReleases(ctx, target);
  const snapshot = target.kind.startsWith('bemuse')
    ? await bemuseSnapshot(ctx, rows)
    : nativeSnapshot(ctx, target, name, generation, rows);
  const key = catalogSnapshotKey(target, generation);
  await ctx.env.ARTIFACTS.put(key, JSON.stringify(snapshot), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
  return key;
}

/**
 * Advances the generation of each catalog and clears its snapshot (section 3.6): the next read or the outbox builds
 * the new one. A catalog never built yet starts at generation 1.
 */
export async function advanceCatalogs(ctx: CatalogContext, targets: readonly CatalogTarget[]): Promise<void> {
  if (targets.length === 0) return;
  const now = ctx.now();
  await ctx.env.DB.batch(
    targets.map((target) =>
      ctx.env.DB.prepare(
        `insert into catalog_generations (target_kind, target_id, generation, snapshot_key, updated_at)
         values (?1, ?2, 1, null, ?3)
         on conflict (target_kind, target_id) do update set generation = generation + 1, snapshot_key = null,
           updated_at = ?3`,
      ).bind(target.kind, target.id, now),
    ),
  );
}

/**
 * The current generation of a catalog and its snapshot's key, building the snapshot first if no one has yet. Two
 * builders of the same generation write the same content, so they need no lock; a builder that loses to a newer
 * generation leaves its snapshot for the GC.
 */
export async function currentCatalog(
  ctx: CatalogContext,
  target: CatalogTarget,
): Promise<{ generation: number; key: string } | undefined> {
  const { DB } = ctx.env;
  await DB.prepare(
    `insert or ignore into catalog_generations (target_kind, target_id, generation, snapshot_key, updated_at)
     values (?, ?, 1, null, ?)`,
  )
    .bind(target.kind, target.id, ctx.now())
    .run();
  const row = await DB.prepare(
    'select generation, snapshot_key from catalog_generations where target_kind = ? and target_id = ?',
  )
    .bind(target.kind, target.id)
    .first<{ generation: number; snapshot_key: string | null }>();
  if (row === null) return undefined;
  if (row.snapshot_key !== null) return { generation: row.generation, key: row.snapshot_key };
  const key = await buildCatalogSnapshot(ctx, target, row.generation);
  if (key === undefined) return undefined;
  await DB.prepare(
    `update catalog_generations set snapshot_key = ?3 where target_kind = ?1 and target_id = ?2 and generation = ?4`,
  )
    .bind(target.kind, target.id, key, row.generation)
    .run();
  return { generation: row.generation, key };
}

/** The catalogs a Release's publication change affects: its Publisher's and Track's, native and Bemuse. */
export async function catalogsOfRelease(ctx: CatalogContext, releaseId: string): Promise<CatalogTarget[]> {
  const row = await ctx.env.DB.prepare(
    `select d.publisher_id, d.track_id, p.kind from releases r join distributions d on d.id = r.distribution_id
       join publishers p on p.id = d.publisher_id where r.id = ?`,
  )
    .bind(releaseId)
    .first<{ publisher_id: string; track_id: string; kind: 'artist' | 'organization' }>();
  if (row === null) return [];
  return [
    { kind: row.kind, id: row.publisher_id },
    { kind: 'track', id: row.track_id },
    { kind: 'bemuse', id: '' },
    { kind: `bemuse-${row.kind}`, id: row.publisher_id },
  ];
}
