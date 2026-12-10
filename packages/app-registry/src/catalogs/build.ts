import { addOnSourceAvailable } from '../drafts/add-ons.ts';
import {
  CATALOG_SCHEMA_VERSION,
  type BMSLibraryCatalogV0,
  type BMSPackageManifestV0,
  type CatalogEntry,
} from '@be-music/registry-schema';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import { catalogChartsOf } from './chart-summaries.ts';
import type { CatalogKind } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { entryAllowed } from '../compilations/rules.ts';
import { issuerOf } from '../prepare/run.ts';
import { releaseManifestPath } from '../releases/manifest-path.ts';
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
export const LISTED_RELEASE = `r.state = 'published' and r.visibility = 'public' and r.held_at is null and ${addOnSourceAvailable('r')}`;

interface ListedRow {
  release_id: string;
  distribution_id: string;
  track_id: string;
  revision: number;
  manifest_digest: string;
  metadata_manifest_digest: string | null;
  manifest_key: string;
  catalog_charts_json: string | null;
  bemuse_prefix: string | null;
  title: string;
  artist: string;
  publisher_id: string;
  publisher_kind: 'artist' | 'team';
  publisher_name: string;
  /** A Compilation entry's place and selected charts (JSON, `null`: all). */
  position?: number;
  selected_chart_ids_json?: string | null;
}

const isCompilation = (target: CatalogTarget) => target.kind === 'compilation' || target.kind === 'bemuse-compilation';

const LISTED_COLUMNS = `r.id as release_id, d.id as distribution_id, d.track_id, r.revision, r.manifest_digest, r.manifest_key, r.metadata_manifest_digest,
  r.bemuse_prefix, r.catalog_charts_json, t.title, t.artist, p.id as publisher_id, p.kind as publisher_kind,
  p.display_name as publisher_name`;

/**
 * The entries of a Compilation's latest Edition it may list now, in the Edition's order (section 3.4): each the
 * fixed Release, not the Distribution's latest, and only while it is published and permitted.
 */
async function compilationReleases(ctx: CatalogContext, target: CatalogTarget): Promise<ListedRow[]> {
  const allowed = entryAllowed({
    release: 'r',
    compilationId: 'c.id',
    visibility: 'c.visibility',
    ownerPublisherId: 'c.owner_publisher_id',
  });
  const rows = await ctx.env.DB.prepare(
    `select ${LISTED_COLUMNS}, e.position, e.selected_chart_ids_json
     from compilations c join compilation_entries e on e.edition_id = c.current_edition_id
       join releases r on r.id = e.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id join publishers p on p.id = d.publisher_id
     where c.id = ? and c.state = 'published' and ${allowed}
       ${target.kind === 'bemuse-compilation' ? 'and r.bemuse_prefix is not null' : ''}
     order by e.position`,
  )
    .bind(target.id)
    .all<ListedRow>();
  return rows.results;
}

/**
 * A Compilation draft's entries as its next Edition would list them, in the draft's order: each Release the
 * Compilation may list now (section 3.4), as a native catalog of the draft, revision being its generation. The draft
 * page's preview reads it (`compilations/preview.ts`); it is never stored or listed.
 */
export async function compilationDraftCatalog(
  ctx: CatalogContext,
  compilation: { id: string; ownerPublisherId: string; visibility: string; title: string; generation: number },
  entries: readonly { releaseId: string; chartIds: readonly string[] | null; position: number }[],
): Promise<NativeSnapshot> {
  const allowed = entryAllowed({ release: 'r', compilationId: '?2', visibility: '?3', ownerPublisherId: '?4' });
  const rows =
    entries.length === 0
      ? []
      : (
          await ctx.env.DB.prepare(
            `select ${LISTED_COLUMNS}
             from releases r join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id
               join publishers p on p.id = d.publisher_id
             where r.id in (select value from json_each(?1)) and ${allowed}`,
          )
            .bind(
              JSON.stringify(entries.map((entry) => entry.releaseId)),
              compilation.id,
              compilation.visibility,
              compilation.ownerPublisherId,
            )
            .all<ListedRow>()
        ).results;
  const byId = new Map(rows.map((row) => [row.release_id, row]));
  const listed = entries.flatMap((entry): ListedRow[] => {
    const row = byId.get(entry.releaseId);
    return row === undefined
      ? []
      : [
          {
            ...row,
            position: entry.position,
            selected_chart_ids_json: entry.chartIds === null ? null : JSON.stringify(entry.chartIds),
          },
        ];
  });
  await fillLegacyChartSummaries(ctx, listed);
  return nativeSnapshot(
    ctx,
    { kind: 'compilation', id: compilation.id },
    compilation.title,
    compilation.generation,
    listed,
  );
}

/**
 * The latest listed Release of each Distribution a catalog covers, oldest publication first (section 3.6): the
 * Publisher's or the Track's for a native catalog, and only those with a Bemuse export for a Bemuse one. Unlisted and
 * private Releases are never in a catalog.
 */
async function listedReleases(ctx: CatalogContext, target: CatalogTarget): Promise<ListedRow[]> {
  if (isCompilation(target)) return compilationReleases(ctx, target);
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
    `select ${LISTED_COLUMNS}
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
  if (isCompilation(target)) {
    const compilation = await ctx.env.DB.prepare(
      `select c.title as name from compilations c join publishers p on p.id = c.owner_publisher_id
       where c.id = ? and c.state = 'published' and p.status = 'active'`,
    )
      .bind(target.id)
      .first<{ name: string }>();
    return compilation?.name;
  }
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
export interface NativeSnapshot extends Omit<BMSLibraryCatalogV0, 'nextCursor'> {
  entries: CatalogEntry[];
}

const selectedChartIds = (row: ListedRow) =>
  row.selected_chart_ids_json == null ? undefined : (JSON.parse(row.selected_chart_ids_json) as string[]);

/** Fills summaries for older releases without changing the manifests or their digests. */
async function fillLegacyChartSummaries(ctx: CatalogContext, rows: readonly ListedRow[]): Promise<void> {
  const bucket = ctx.env.ARTIFACTS;
  if (bucket === undefined) return;
  await runWithConcurrency(
    rows.filter((row) => row.catalog_charts_json === null),
    6,
    async (row) => {
      const object = await bucket.get(row.manifest_key);
      if (object === null) return;
      const manifest = await object.json<BMSPackageManifestV0>();
      const summaries = JSON.stringify(catalogChartsOf(manifest));
      await ctx.env.DB.prepare(
        'update releases set catalog_charts_json = ? where id = ? and catalog_charts_json is null',
      )
        .bind(summaries, row.release_id)
        .run();
      row.catalog_charts_json = summaries;
    },
  );
}

/**
 * A native catalog snapshot (section 3.6). A Compilation's carries its Edition, whose number is the revision, and
 * each entry's place and selected charts; another's revision is the catalog generation.
 */
function nativeSnapshot(
  ctx: CatalogContext,
  target: CatalogTarget,
  name: string,
  revision: number,
  rows: ListedRow[],
  editionId?: string,
): NativeSnapshot {
  const base = registryBase(ctx.env);
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    issuer: issuerOf(ctx.env.PUBLIC_ORIGIN),
    target: { type: target.kind as 'artist' | 'team' | 'compilation' | 'track', id: target.id, name },
    revision,
    ...(editionId === undefined ? {} : { editionId }),
    updatedAt: new Date(ctx.now()).toISOString(),
    entries: rows.map((row) => {
      const chartIds = selectedChartIds(row);
      const summaries =
        row.catalog_charts_json === null
          ? undefined
          : (JSON.parse(row.catalog_charts_json) as NonNullable<CatalogEntry['charts']>);
      const charts =
        chartIds === undefined ? summaries : summaries?.filter((chart) => chartIds.includes(chart.chartId));
      return {
        trackId: row.track_id,
        distributionId: row.distribution_id,
        releaseId: row.release_id,
        manifestURL: `${base}${releaseManifestPath(row.distribution_id, row.revision, row.metadata_manifest_digest)}`,
        manifestDigest: row.metadata_manifest_digest ?? row.manifest_digest,
        title: row.title,
        artist: row.artist,
        publisher: { id: row.publisher_id, kind: row.publisher_kind, name: row.publisher_name },
        ...(chartIds === undefined ? {} : { chartIds }),
        ...(charts === undefined ? {} : { charts }),
        ...(row.position === undefined ? {} : { position: row.position }),
      };
    }),
  };
}

/**
 * A Bemuse music server index (section 6.2): each Release's `bemuse-song.json`, with the Distribution as the stable
 * `id` and the Release's export as `path`. A Compilation entry that selects charts keeps only those (matched by
 * MD5), and is left out if none of them is in the export. A song whose export cannot be read is left out rather than
 * failing the whole catalog.
 */
async function bemuseSnapshot(ctx: CatalogContext, rows: ListedRow[]) {
  const content = contentOriginOf(ctx.env) || registryBase(ctx.env);
  const songs: Record<string, unknown>[] = [];
  for (const row of rows) {
    const object = await ctx.env.ARTIFACTS?.get(`${row.bemuse_prefix}bemuse-song.json`);
    if (object === null || object === undefined) continue;
    let song = (await object.json()) as Record<string, unknown>;
    const selected = selectedChartIds(row);
    if (selected !== undefined) {
      const md5s = await selectedChartMD5s(ctx, row.release_id, selected);
      const charts = ((song.charts ?? []) as { md5?: string }[]).filter((chart) => md5s.has(chart.md5 ?? ''));
      if (charts.length === 0) continue;
      song = { ...song, charts };
    }
    songs.push({ ...song, id: row.distribution_id, path: `${content}${releaseContentPath(row.release_id)}bemuse/` });
  }
  return { songOfTheDayEnabled: false, songs };
}

/** The MD5s of the charts of a Release a Compilation entry selects. */
async function selectedChartMD5s(ctx: CatalogContext, releaseId: string, chartIds: readonly string[]) {
  const rows = await ctx.env.DB.prepare(
    `select cr.md5 from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
     where rc.release_id = ? and cr.chart_id in (select value from json_each(?))`,
  )
    .bind(releaseId, JSON.stringify(chartIds))
    .all<{ md5: string }>();
  return new Set(rows.results.map((row) => row.md5));
}

/** A Compilation's latest Edition: the revision its native catalog carries. */
async function currentEdition(ctx: CatalogContext, compilationId: string) {
  const row = await ctx.env.DB.prepare(
    `select e.id, e.revision from compilations c join compilation_editions e on e.id = c.current_edition_id
     where c.id = ?`,
  )
    .bind(compilationId)
    .first<{ id: string; revision: number }>();
  return row ?? undefined;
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
  if (!target.kind.startsWith('bemuse')) await fillLegacyChartSummaries(ctx, rows);
  let snapshot;
  if (target.kind.startsWith('bemuse')) snapshot = await bemuseSnapshot(ctx, rows);
  else if (target.kind === 'compilation') {
    const edition = await currentEdition(ctx, target.id);
    if (edition === undefined) return undefined;
    snapshot = nativeSnapshot(ctx, target, name, edition.revision, rows, edition.id);
  } else snapshot = nativeSnapshot(ctx, target, name, generation, rows);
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

/** A Compilation's catalogs, native and Bemuse. */
export const catalogsOfCompilation = (compilationId: string): CatalogTarget[] => [
  { kind: 'compilation', id: compilationId },
  { kind: 'bemuse-compilation', id: compilationId },
];

/**
 * The catalogs a Release's publication change affects: its Publisher's and Track's, native and Bemuse, and those of
 * every Compilation whose latest Edition lists it.
 */
export async function catalogsOfRelease(ctx: CatalogContext, releaseId: string): Promise<CatalogTarget[]> {
  const affected = `select r.id from releases r join drafts ad on ad.id = r.draft_id
    where r.id = ?1 or ad.add_on_release_id = ?1`;
  const compilations = await ctx.env.DB.prepare(
    `select distinct c.id from compilations c join compilation_entries e on e.edition_id = c.current_edition_id
     where e.release_id in (${affected}) order by c.id`,
  )
    .bind(releaseId)
    .all<{ id: string }>();
  const targets = compilations.results.flatMap(({ id }) => catalogsOfCompilation(id));
  const rows = await ctx.env.DB.prepare(
    `select distinct d.publisher_id, d.track_id, p.kind from releases r join distributions d on d.id = r.distribution_id
       join publishers p on p.id = d.publisher_id where r.id in (${affected})`,
  )
    .bind(releaseId)
    .all<{ publisher_id: string; track_id: string; kind: 'artist' | 'team' }>();
  for (const row of rows.results) {
    targets.push(
      { kind: row.kind, id: row.publisher_id },
      { kind: 'track', id: row.track_id },
      { kind: 'bemuse', id: '' },
      { kind: `bemuse-${row.kind}`, id: row.publisher_id },
    );
  }
  return [...new Map(targets.map((target) => [`${target.kind}:${target.id}`, target])).values()];
}

/** The current snapshot of a native catalog, whole, for a page to show; `undefined` when the target does not exist. */
export async function readNativeCatalog(
  ctx: CatalogContext,
  target: CatalogTarget,
): Promise<NativeSnapshot | undefined> {
  const current = await currentCatalog(ctx, target);
  const object = current === undefined ? null : await ctx.env.ARTIFACTS?.get(current.key);
  if (object === null || object === undefined) return undefined;
  return (await object.json()) as NativeSnapshot;
}
