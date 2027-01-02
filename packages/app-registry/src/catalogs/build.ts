import { addOnSourceAvailable } from '../drafts/add-ons.ts';
import { CATALOG_SCHEMA_VERSION, type BMSLibraryCatalogV0, type CatalogEntry } from '@be-music/registry-schema';
import { runWithConcurrency } from '@be-music/shared-utils/core';
import type { Cell, Row } from '../db/rows.ts';
import type { CatalogKind } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { entryAllowed } from '../packages/rules.ts';
import { issuerOf } from '../prepare/run.ts';
import { releaseManifestPath } from '../releases/manifest-path.ts';
import { contentOriginOf } from '../releases/publish.ts';
import { releaseContentPath } from '../releases/stamp.ts';

/** What building a catalog needs: the bindings and a clock, so the outbox and a request build the same way. */
export interface CatalogContext {
  env: Env;
  now: () => number;
}

/**
 * A catalog: its kind and the ID of the Publisher, Track, Package or logical chart it lists (`''` for the global
 * Bemuse catalog).
 */
export interface CatalogTarget {
  kind: CatalogKind;
  id: string;
}

/** A catalog as `catalog_generations` names it. */
type TargetRow = {
  kind: Cell<'catalog_generations', 'target_kind'>;
  id: Cell<'catalog_generations', 'target_id'>;
};

/** Entries per page of a native catalog. */
export const CATALOG_PAGE_SIZE = 200;

/**
 * The revision of the code that builds snapshots. Raise it when the same data would give another catalog: other fields,
 * URLs or order, or other Releases listed. Each catalog is then built again as it is next read
 * ({@link currentCatalog}). `build.test.ts` notices such a change.
 */
export const CATALOG_BUILDER = 0;

/** The R2 key of a catalog generation's snapshot, which names the builder that made it. */
export const catalogSnapshotKey = (target: CatalogTarget, generation: number) =>
  `catalogs/${target.kind}/${target.id === '' ? 'all' : target.id}/${generation}-${CATALOG_BUILDER}.json`;

/**
 * The condition the Release `release` (its table or alias) must meet to be listed anywhere: published, public, not
 * held for review, of an active Publisher, and, for an add-on, with its main BMS listed too. It reads the Publisher
 * itself, so a query cannot forget to ask.
 */
export const listedRelease = (release: string) =>
  `${release}.state = 'published' and ${release}.visibility = 'public' and ${release}.held_at is null and exists (
  select 1 from distributions ld join publishers lp on lp.id = ld.publisher_id
  where ld.id = ${release}.distribution_id and lp.status = 'active') and ${addOnSourceAvailable(release)}`;

/** {@link listedRelease} of `r`, as most queries name the Release. */
export const LISTED_RELEASE = listedRelease('r');

/**
 * Whether a profile of the Release `r` delivers the chart revision `cr`, so Be-Music Play can open it: a chart whose
 * sounds did not all resolve is in the manifest but in no profile. A Release published before its catalog charts were
 * kept does not say, and counts as delivering it. The ID is looked for as text, which parses no JSON per chart.
 */
export const DELIVERED_CHART = `(r.catalog_charts_json is null or instr(r.catalog_charts_json, cr.chart_id) > 0)`;

export type ListedRow = Row<'distributions', 'track_id'> &
  Row<
    'releases',
    | 'revision'
    | 'manifest_digest'
    | 'metadata_manifest_digest'
    | 'manifest_key'
    | 'catalog_charts_json'
    | 'bemuse_prefix'
  > &
  Row<'tracks', 'title' | 'artist'> & {
    release_id: Cell<'releases', 'id'>;
    distribution_id: Cell<'distributions', 'id'>;
    publisher_id: Cell<'publishers', 'id'>;
    publisher_kind: Cell<'publishers', 'kind'>;
    publisher_name: Cell<'publishers', 'display_name'>;
    /** A Package entry's place and selected charts (JSON, `null`: all). */
    position?: Cell<'package_entries', 'position'>;
    selected_chart_ids_json?: Cell<'package_entries', 'selected_chart_ids_json'>;
  };

const isPackage = (target: CatalogTarget) => target.kind === 'package' || target.kind === 'bemuse-package';

export const LISTED_COLUMNS = `r.id as release_id, d.id as distribution_id, d.track_id, r.revision, r.manifest_digest, r.manifest_key, r.metadata_manifest_digest,
  r.bemuse_prefix, r.catalog_charts_json, t.title, t.artist, p.id as publisher_id, p.kind as publisher_kind,
  p.display_name as publisher_name`;

/**
 * The entries of a Package's latest Edition it may list now, in the Edition's order (section 3.4): each the
 * fixed Release, not the Distribution's latest, and only while it is published and permitted.
 */
async function packageReleases(ctx: CatalogContext, target: CatalogTarget): Promise<ListedRow[]> {
  const allowed = entryAllowed({
    release: 'r',
    packageId: 'c.id',
    visibility: 'c.visibility',
    ownerPublisherId: 'c.owner_publisher_id',
  });
  const rows = await ctx.env.DB.prepare(
    `select ${LISTED_COLUMNS}, e.position, e.selected_chart_ids_json
     from packages c join package_entries e on e.edition_id = c.current_edition_id
       join releases r on r.id = e.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id join publishers p on p.id = d.publisher_id
     where c.id = ? and c.state = 'published' and ${allowed}
       ${target.kind === 'bemuse-package' ? 'and r.bemuse_prefix is not null' : ''}
     order by e.position`,
  )
    .bind(target.id)
    .all<ListedRow>();
  return rows.results;
}

/**
 * A Package draft's entries as its next Edition would list them, in the draft's order: each Release the
 * Package may list now (section 3.4), as a native catalog of the draft, revision being its generation. The draft
 * page's preview reads it (`packages/preview.ts`); it is never stored or listed.
 */
export async function packageDraftCatalog(
  ctx: CatalogContext,
  pkg: { id: string; ownerPublisherId: string; visibility: string; title: string; generation: number },
  entries: readonly { releaseId: string; chartIds: readonly string[] | null; position: number }[],
): Promise<NativeSnapshot> {
  const allowed = entryAllowed({ release: 'r', packageId: '?2', visibility: '?3', ownerPublisherId: '?4' });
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
            .bind(JSON.stringify(entries.map((entry) => entry.releaseId)), pkg.id, pkg.visibility, pkg.ownerPublisherId)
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
  return nativeSnapshot(ctx, { kind: 'package', id: pkg.id }, pkg.title, pkg.generation, listed);
}

/**
 * The latest listed Release of each Distribution a catalog covers, oldest publication first (section 3.6): the
 * Publisher's or the Track's for a native catalog, and only those with a Bemuse export for a Bemuse one. Unlisted and
 * private Releases are never in a catalog.
 */
async function listedReleases(ctx: CatalogContext, target: CatalogTarget): Promise<ListedRow[]> {
  if (isPackage(target)) return packageReleases(ctx, target);
  if (target.kind === 'chart') return chartRelease(ctx, target.id);
  const conditions = [LISTED_RELEASE];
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

/**
 * The latest listed Release of a logical chart's Distribution, narrowed to that chart, while it still delivers the
 * chart (docs/registry-spec.md section 3.5, ADR 0061): a chart subscription follows the Distribution's updates as a
 * Track subscription does, and lists nothing once the latest Release drops the chart.
 */
export async function chartRelease(ctx: CatalogContext, chartId: string): Promise<ListedRow[]> {
  const rows = await ctx.env.DB.prepare(
    `select ${LISTED_COLUMNS}, ?2 as selected_chart_ids_json
     from distributions d join releases r on r.id = d.current_release_id join tracks t on t.id = d.track_id
       join publishers p on p.id = d.publisher_id
     where ${LISTED_RELEASE} and exists (
       select 1 from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
       where rc.release_id = r.id and cr.chart_id = ?1)`,
  )
    .bind(chartId, JSON.stringify([chartId]))
    .all<ListedRow>();
  return rows.results;
}

/** The name a native catalog gives its target, or `undefined` when the target does not exist (or is suspended). */
export async function catalogTargetName(ctx: CatalogContext, target: CatalogTarget): Promise<string | undefined> {
  return (await catalogTargetNames(ctx, [target]))[0];
}

/** Where a target's name is read: a query of the rows whose ID is in the JSON list `?1`, each with its `name`. */
const NAME_QUERIES = {
  package: `select c.id, c.title as name from packages c join publishers p on p.id = c.owner_publisher_id
    where c.id in (select value from json_each(?1))
      and c.state = 'published' and c.visibility <> 'private' and p.status = 'active'`,
  chart: `select c.id, t.title as name from charts c join tracks t on t.id = c.track_id
    where c.id in (select value from json_each(?1))`,
  track: 'select id, title as name from tracks where id in (select value from json_each(?1))',
  artist: `select id, display_name as name from publishers
    where id in (select value from json_each(?1)) and kind = 'artist' and status = 'active'`,
  team: `select id, display_name as name from publishers
    where id in (select value from json_each(?1)) and kind = 'team' and status = 'active'`,
} as const;

/** The names of `targets` ({@link catalogTargetName}), in their order: one round trip however many there are. */
export async function catalogTargetNames(
  ctx: CatalogContext,
  targets: readonly CatalogTarget[],
): Promise<(string | undefined)[]> {
  const sourceOf = ({ kind }: CatalogTarget) =>
    kind === 'bemuse' ? undefined : (kind.replace(/^bemuse-/, '') as keyof typeof NAME_QUERIES);
  const ids = new Map<keyof typeof NAME_QUERIES, string[]>();
  for (const target of targets) {
    const source = sourceOf(target);
    if (source === undefined) continue;
    const list = ids.get(source);
    if (list === undefined) ids.set(source, [target.id]);
    else list.push(target.id);
  }
  const DB = ctx.env.DB;
  const results =
    ids.size === 0
      ? []
      : await DB.batch<{ id: string; name: string }>(
          [...ids].map(([source, list]) => DB.prepare(NAME_QUERIES[source]).bind(JSON.stringify(list))),
        );
  const names = new Map(
    [...ids.keys()].map((source, index) => [
      source,
      new Map(results[index]!.results.map((row) => [row.id, row.name] as const)),
    ]),
  );
  return targets.map((target) => {
    const source = sourceOf(target);
    return source === undefined ? 'Be-Music Registry' : names.get(source)!.get(target.id);
  });
}

/** The Registry's origin for absolute URLs, or `''` for root-relative ones where it has no HTTPS one (local). */
const registryBase = (env: Env) => (env.PUBLIC_ORIGIN?.startsWith('https://') ? new URL(env.PUBLIC_ORIGIN).origin : '');

/** A native catalog snapshot: every entry, paged when served. */
export interface NativeSnapshot extends Omit<BMSLibraryCatalogV0, 'nextCursor'> {
  entries: CatalogEntry[];
}

const selectedChartIds = (row: ListedRow) =>
  row.selected_chart_ids_json == null ? undefined : (JSON.parse(row.selected_chart_ids_json) as string[]);

/** A listed Release as a native catalog lists it (section 3.6), with the charts a Package entry selects. */
export function catalogEntryOf(env: Env, row: ListedRow): CatalogEntry {
  const base = registryBase(env);
  const chartIds = selectedChartIds(row);
  const summaries =
    row.catalog_charts_json === null
      ? undefined
      : (JSON.parse(row.catalog_charts_json) as NonNullable<CatalogEntry['charts']>);
  const charts = chartIds === undefined ? summaries : summaries?.filter((chart) => chartIds.includes(chart.chartId));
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
}

/**
 * A native catalog snapshot (section 3.6). A Package's carries its Edition, whose number is the revision, and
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
  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    issuer: issuerOf(ctx.env.PUBLIC_ORIGIN),
    target: { type: target.kind as 'artist' | 'team' | 'package' | 'track' | 'chart', id: target.id, name },
    revision,
    ...(editionId === undefined ? {} : { editionId }),
    updatedAt: new Date(ctx.now()).toISOString(),
    entries: rows.map((row) => catalogEntryOf(ctx.env, row)),
  };
}

/**
 * A Bemuse music server index (section 6.2): each Release's `bemuse-song.json`, with the Distribution as the stable
 * `id` and the Release's export as `path`. A Package entry that selects charts keeps only those (matched by
 * MD5), and is left out if none of them is in the export. A song whose export cannot be read is left out rather than
 * failing the whole catalog.
 */
export async function bemuseSnapshot(ctx: CatalogContext, rows: readonly ListedRow[]) {
  const content = contentOriginOf(ctx.env) || registryBase(ctx.env);
  const listed = rows.map((): Record<string, unknown> | undefined => undefined);
  await runWithConcurrency(rows, 6, async (row, index) => {
    const object = await ctx.env.ARTIFACTS?.get(`${row.bemuse_prefix}bemuse-song.json`);
    if (object === null || object === undefined) return;
    const song = (await object.json()) as Record<string, unknown>;
    const chartIds = selectedChartIds(row);
    const selected = chartIds === undefined ? undefined : await selectedChartMD5s(ctx, row.release_id, chartIds);
    listed[index] = bemuseSongOf(row, song, content, selected);
  });
  return { songOfTheDayEnabled: false, songs: listed.filter((song) => song !== undefined) };
}

/** A Release's `bemuse-song.json` as the index lists it, with the charts of the `selected` MD5s where there are any. */
function bemuseSongOf(
  row: ListedRow,
  song: Record<string, unknown>,
  content: string,
  selected: ReadonlySet<string> | undefined,
): Record<string, unknown> | undefined {
  const entry = { id: row.distribution_id, path: `${content}${releaseContentPath(row.release_id)}bemuse/` };
  if (selected === undefined) return { ...song, ...entry };
  const charts = ((song.charts ?? []) as { md5?: string }[]).filter((chart) => selected.has(chart.md5 ?? ''));
  return charts.length === 0 ? undefined : { ...song, charts, ...entry };
}

/** The MD5s of the charts of a Release a Package entry selects. */
async function selectedChartMD5s(ctx: CatalogContext, releaseId: string, chartIds: readonly string[]) {
  const rows = await ctx.env.DB.prepare(
    `select cr.md5 from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
     where rc.release_id = ? and cr.chart_id in (select value from json_each(?))`,
  )
    .bind(releaseId, JSON.stringify(chartIds))
    .all<Row<'chart_revisions', 'md5'>>();
  return new Set(rows.results.map((row) => row.md5));
}

/** A Package's latest Edition: the revision its native catalog carries. */
async function currentEdition(ctx: CatalogContext, packageId: string) {
  const row = await ctx.env.DB.prepare(
    `select e.id, e.revision from packages c join package_editions e on e.id = c.current_edition_id
     where c.id = ?`,
  )
    .bind(packageId)
    .first<Row<'package_editions', 'id' | 'revision'>>();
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
  let snapshot;
  if (target.kind.startsWith('bemuse')) snapshot = await bemuseSnapshot(ctx, rows);
  else if (target.kind === 'package') {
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
  // One statement however many there are. The `where true` keeps SQLite from reading `on conflict` as a join.
  await ctx.env.DB.prepare(
    `insert into catalog_generations (target_kind, target_id, generation, snapshot_key, updated_at)
     select json_extract(value, '$.kind'), json_extract(value, '$.id'), 1, null, ?2 from json_each(?1) where true
     on conflict (target_kind, target_id) do update set generation = generation + 1, snapshot_key = null,
       updated_at = ?2`,
  )
    .bind(JSON.stringify(targets.map(({ kind, id }) => ({ kind, id }))), ctx.now())
    .run();
}

/**
 * The current generation of a catalog and its snapshot's key, building the snapshot first if no one has yet. Two
 * builders of the same generation write the same content, so they need no lock; a builder that loses to a newer
 * generation leaves its snapshot for the GC.
 *
 * A snapshot of another builder is replaced under a new generation, since ETags and cursors name the generation. The
 * catalog keeps its `updated_at`: nothing was published, and an Account's summary counts what was.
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
  const read = () =>
    DB.prepare('select generation, snapshot_key from catalog_generations where target_kind = ? and target_id = ?')
      .bind(target.kind, target.id)
      .first<Row<'catalog_generations', 'generation' | 'snapshot_key'>>();
  let row = await read();
  if (row !== null && row.snapshot_key !== null && row.snapshot_key !== catalogSnapshotKey(target, row.generation)) {
    await DB.prepare(
      `update catalog_generations set generation = generation + 1, snapshot_key = null
       where target_kind = ? and target_id = ? and generation = ? and snapshot_key = ?`,
    )
      .bind(target.kind, target.id, row.generation, row.snapshot_key)
      .run();
    row = await read();
  }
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

/** A Package's catalogs, native and Bemuse. */
export const catalogsOfPackage = (packageId: string): CatalogTarget[] => [
  { kind: 'package', id: packageId },
  { kind: 'bemuse-package', id: packageId },
];

/**
 * The catalogs a Release's publication change affects: its Publisher's and Track's, native and Bemuse, those of every
 * Package whose latest Edition lists it, and the chart catalogs built so far of the charts its Distribution delivers.
 */
export async function catalogsOfRelease(ctx: CatalogContext, releaseId: string): Promise<CatalogTarget[]> {
  const affected = `select r.id from releases r join drafts ad on ad.id = r.draft_id
    where r.id = ?1 or ad.add_on_release_id = ?1`;
  const packages = await ctx.env.DB.prepare(
    `select distinct c.id from packages c join package_entries e on e.edition_id = c.current_edition_id
     where e.release_id in (${affected}) order by c.id`,
  )
    .bind(releaseId)
    .all<Row<'packages', 'id'>>();
  const targets = packages.results.flatMap(({ id }) => catalogsOfPackage(id));
  const rows = await ctx.env.DB.prepare(
    `select distinct d.publisher_id, d.track_id, p.kind from releases r join distributions d on d.id = r.distribution_id
       join publishers p on p.id = d.publisher_id where r.id in (${affected})`,
  )
    .bind(releaseId)
    .all<Row<'distributions', 'publisher_id' | 'track_id'> & Row<'publishers', 'kind'>>();
  // The chart catalogs built so far of every chart the Distributions ever delivered: an update may add or drop one.
  const charts = await ctx.env.DB.prepare(
    `select g.target_id from catalog_generations g where g.target_kind = 'chart' and g.target_id in (
       select cr.chart_id from releases r join release_charts rc on rc.release_id = r.id
         join chart_revisions cr on cr.id = rc.chart_revision_id
       where r.distribution_id in (select distribution_id from releases where id in (${affected})))
     order by g.target_id`,
  )
    .bind(releaseId)
    .all<Row<'catalog_generations', 'target_id'>>();
  for (const { target_id } of charts.results) targets.push({ kind: 'chart', id: target_id });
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

/**
 * The catalogs built so far that name a Publisher, its own first: every native one its Releases are listed in, as each
 * entry names the Publisher of its Release. One never built takes the name when it is, and a Bemuse index names none.
 */
export async function catalogsNamingPublisher(ctx: CatalogContext, publisherId: string): Promise<CatalogTarget[]> {
  const rows = await ctx.env.DB.prepare(
    `select g.target_kind as kind, g.target_id as id from catalog_generations g
     where (g.target_kind in ('artist', 'team') and g.target_id = ?1)
       or (g.target_kind = 'track' and g.target_id in (select track_id from distributions where publisher_id = ?1))
       or (g.target_kind = 'package' and g.target_id in (
         select c.id from distributions d join releases r on r.distribution_id = d.id
           join package_entries e on e.release_id = r.id join packages c on c.current_edition_id = e.edition_id
         where d.publisher_id = ?1))
       or (g.target_kind = 'chart' and g.target_id in (
         select cr.chart_id from distributions d join releases r on r.distribution_id = d.id
           join release_charts rc on rc.release_id = r.id join chart_revisions cr on cr.id = rc.chart_revision_id
         where d.publisher_id = ?1))
     order by g.target_kind not in ('artist', 'team'), g.target_kind, g.target_id`,
  )
    .bind(publisherId)
    .all<TargetRow>();
  return rows.results;
}

/**
 * The catalogs built so far that name a Track, its own first: every native one that lists a Release of it, whichever
 * revision and whosever add-on that is. A Bemuse index takes its names from each Release's export.
 */
export async function catalogsNamingTrack(ctx: CatalogContext, trackId: string): Promise<CatalogTarget[]> {
  const rows = await ctx.env.DB.prepare(
    `select g.target_kind as kind, g.target_id as id from catalog_generations g
     where (g.target_kind = 'track' and g.target_id = ?1)
       or (g.target_kind in ('artist', 'team') and g.target_id in (
         select publisher_id from distributions where track_id = ?1))
       or (g.target_kind = 'package' and g.target_id in (
         select c.id from distributions d join releases r on r.distribution_id = d.id
           join package_entries e on e.release_id = r.id join packages c on c.current_edition_id = e.edition_id
         where d.track_id = ?1))
       or (g.target_kind = 'chart' and g.target_id in (select id from charts where track_id = ?1))
     order by g.target_kind <> 'track', g.target_kind, g.target_id`,
  )
    .bind(trackId)
    .all<TargetRow>();
  return rows.results;
}

/**
 * The catalogs a Track's transfer changes: those of both Publishers, native and Bemuse, and those that name the Track, as each
 * of its entries names its Publisher. A Package's are both, as what it may list depends on whose the Release is.
 */
export async function catalogsOfTransferredTrack(
  ctx: CatalogContext,
  trackId: string,
  publisherIds: readonly string[],
): Promise<CatalogTarget[]> {
  const publishers = await ctx.env.DB.prepare(
    'select id, kind from publishers where id in (select value from json_each(?)) order by id',
  )
    .bind(JSON.stringify(publisherIds))
    .all<Row<'publishers', 'id' | 'kind'>>();
  const packages = await ctx.env.DB.prepare(
    `select distinct c.id from distributions d join releases r on r.distribution_id = d.id
       join package_entries e on e.release_id = r.id join packages c on c.current_edition_id = e.edition_id
     where d.track_id = ? order by c.id`,
  )
    .bind(trackId)
    .all<Row<'packages', 'id'>>();
  const targets = [
    ...publishers.results.flatMap(({ id, kind }): CatalogTarget[] => [
      { kind, id },
      { kind: `bemuse-${kind}`, id },
    ]),
    ...(await catalogsNamingTrack(ctx, trackId)),
    ...packages.results.flatMap(({ id }) => catalogsOfPackage(id)),
  ];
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
