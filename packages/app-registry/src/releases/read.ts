import { afterCursor, orderTerms, TRACK_SORTS, trackOrder } from '../browse/track-sort.ts';
import { filesModifiedAtOf } from './files-modified.ts';
import { addOnSourceAvailable } from '../drafts/add-ons.ts';
import { searchTextCondition } from '../browse/search-text.ts';
import type { BlobDescriptor } from '@be-music/registry-schema';
import { and, desc, eq, sql } from 'drizzle-orm';
import { LISTED_RELEASE, listedRelease } from '../catalogs/build.ts';
import * as v from 'valibot';
import { currentActor, type AppContext } from '../context.ts';
import type { Cell, Row } from '../db/rows.ts';
import { distributions, releases, tracks } from '../db/schema.ts';
import { publisherAllows } from '../drafts/access.ts';
import { notFound, Problem } from '../http/problem.ts';
import { DEFAULT_PAGE_SIZE, loadPublisher, MAX_PAGE_SIZE } from '../publishers/publishers.ts';
import { ARCHIVE_ALLOWED } from './archive-rights.ts';
import { etagMatches, PUBLIC_MAX_AGE_SECONDS } from './delivery.ts';
import { releaseManifestKey } from './manifest-path.ts';
import { contentOriginOf, releaseManifestURL, releaseView } from './publish.ts';
import { releaseContentPath, trackSearchText } from './stamp.ts';

async function sourceAvailable(c: AppContext, releaseId: string): Promise<boolean> {
  return (
    (await c.env.DB.prepare(`select 1 from releases r where r.id = ? and ${addOnSourceAvailable('r')}`)
      .bind(releaseId)
      .first()) !== null
  );
}

/** Whether the signed-in Account may see the Publisher's private Releases: anyone who may author for it. */
async function seesPrivate(c: AppContext, publisherId: string): Promise<boolean> {
  const actor = await currentActor(c);
  return actor !== null && (await publisherAllows(c, actor, publisherId, 'author')) !== undefined;
}

/**
 * A Distribution and its publication history (docs/registry-spec.md section 7): the latest Release, and every Release
 * the reader may see. Private Releases are shown to the Publisher's authors only; a Distribution with nothing else to
 * show is 404 to everyone else. A Release taken down is listed without its manifest.
 */
export async function distributionView(c: AppContext, distributionId: string) {
  const db = c.get('db');
  const distribution = await db.query.distributions.findFirst({ where: eq(distributions.id, distributionId) });
  if (distribution === undefined) throw notFound('The distribution');
  const author = await seesPrivate(c, distribution.publisherId);
  const rows = await db
    .select()
    .from(releases)
    .where(eq(releases.distributionId, distributionId))
    .orderBy(desc(releases.revision));
  const visible = rows.filter((row) => author || row.visibility !== 'private');
  if (visible.length === 0) throw notFound('The distribution');
  const track = await db.query.tracks.findFirst({ where: eq(tracks.id, distribution.trackId) });
  const publisher = await loadPublisher(db, distribution.publisherId);
  const history = visible.map((row) => {
    const view = releaseView(c, row);
    return row.state === 'yanked' ? { ...view, manifestURL: null } : view;
  });
  const latest = history.find((release) => release.id === distribution.currentReleaseId) ?? null;
  return {
    id: distribution.id,
    track: track === undefined ? null : trackSummary(track),
    publisher: publisher ?? null,
    latest,
    releases: history,
  };
}

const trackSummary = (track: typeof tracks.$inferSelect) => ({
  id: track.id,
  title: track.title,
  artist: track.artist,
  genre: track.genre,
});

/**
 * A Release's immutable manifest (section 4.6), with its digest as the ETag. Taken down, it is 410; private, it is
 * served only to the Publisher's authors and never cached.
 */
export async function serveReleaseManifest(
  c: AppContext,
  distributionId: string,
  revision: number,
  metadataDigest = c.req.query('metadata'),
): Promise<Response> {
  const db = c.get('db');
  const row = await db.query.releases.findFirst({
    where: and(eq(releases.distributionId, distributionId), eq(releases.revision, revision)),
  });
  const distribution =
    row === undefined
      ? undefined
      : await db.query.distributions.findFirst({ where: eq(distributions.id, distributionId) });
  if (row === undefined || distribution === undefined) throw notFound('The release');
  const isPrivate = row.visibility === 'private';
  if (isPrivate && !(await seesPrivate(c, distribution.publisherId))) throw notFound('The release');
  if (row.state !== 'published' || row.heldAt !== null || !(await sourceAvailable(c, row.id))) {
    throw new Problem(410, 'release-taken-down', 'This release was taken down.');
  }
  if (metadataDigest !== undefined && metadataDigest !== row.metadataManifestDigest) throw notFound('The manifest');
  const digest = metadataDigest ?? row.manifestDigest;
  const etag = `"${digest}"`;
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    etag,
    'cache-control': isPrivate ? 'private, no-store' : `public, max-age=${PUBLIC_MAX_AGE_SECONDS}`,
    'x-content-type-options': 'nosniff',
    'x-manifest-digest': digest,
  });
  if (etagMatches(c.req.header('if-none-match'), etag)) return new Response(null, { status: 304, headers });
  const object = await c.env.ARTIFACTS?.get(
    metadataDigest === undefined ? row.manifestKey : releaseManifestKey(row.id, digest),
  );
  if (object === null || object === undefined) throw notFound('The release');
  return new Response(object.body, { headers });
}

/** The ZIPs of a Release a reader may download. */
export interface ReleaseArchives {
  /** The original files, where the rights let them be downloaded. */
  originalArchive?: BlobDescriptor;
  /** The download profile's files, where the rights also let derivatives be made. */
  compactArchive?: BlobDescriptor;
}

/**
 * The Releases among `releaseIds` that a distributor the rights holder licensed uploaded on the holder's behalf: their
 * draft's rights declaration names the role `licensed-distributor`. A published draft no longer changes, so its latest
 * declaration is the one it was published under.
 */
export async function proxyUploadedReleases(c: AppContext, releaseIds: readonly string[]): Promise<Set<string>> {
  if (releaseIds.length === 0) return new Set();
  const rows = await c.env.DB.prepare(
    `select r.id from releases r where r.id in (select value from json_each(?))
       and (select d.role from rights_declarations d where d.draft_id = r.draft_id
            order by d.declared_at desc, d.id desc limit 1) = 'licensed-distributor'`,
  )
    .bind(JSON.stringify(releaseIds))
    .all<Row<'releases', 'id'>>();
  return new Set(rows.results.map((row) => row.id));
}

/** The ZIPs currently available to an anonymous reader, including those added after publication, by Release. */
export async function releaseArchives(
  c: AppContext,
  releaseIds: readonly string[],
): Promise<Map<string, ReleaseArchives>> {
  if (releaseIds.length === 0) return new Map();
  const rows = await c.env.DB.prepare(
    `select b.release_id, b.role, b.sha256, blobs.size, b.media_type
     from release_blobs b join blobs on blobs.sha256 = b.sha256 join releases r on r.id = b.release_id
     where b.role in ('original-archive', 'compact-archive') and b.release_id in (select value from json_each(?))
       and r.state = 'published' and r.held_at is null and r.visibility != 'private' and ${ARCHIVE_ALLOWED}
     order by b.sha256`,
  )
    .bind(JSON.stringify(releaseIds))
    .all<Row<'release_blobs', 'release_id' | 'role' | 'sha256' | 'media_type'> & Row<'blobs', 'size'>>();
  const origin = contentOriginOf(c.env);
  const archives = new Map<string, ReleaseArchives>();
  for (const { release_id, role, sha256, size, media_type } of rows.results) {
    const archive = {
      sha256,
      size,
      mediaType: media_type,
      url: `${origin}${releaseContentPath(release_id)}files/${sha256}`,
    };
    const entry = archives.get(release_id) ?? {};
    entry[role === 'original-archive' ? 'originalArchive' : 'compactArchive'] = archive;
    archives.set(release_id, entry);
  }
  return archives;
}

/** The manifest pointer and the downloads available now for a Release a visitor can open by ID. */
export async function publicReleaseView(c: AppContext, releaseId: string) {
  const row = await c.get('db').query.releases.findFirst({ where: eq(releases.id, releaseId) });
  if (row === undefined || row.visibility === 'private') throw notFound('The release');
  if (row.state !== 'published' || row.heldAt !== null || !(await sourceAvailable(c, row.id))) {
    throw new Problem(410, 'release-taken-down', 'This release was taken down.');
  }
  return { ...releaseView(c, row), ...(await releaseArchives(c, [releaseId])).get(releaseId) };
}

const resolveSchema = v.union([
  v.strictObject({ sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/)) }),
  v.strictObject({ md5: v.pipe(v.string(), v.regex(/^[0-9a-f]{32}$/)) }),
  v.strictObject({ fingerprint: v.pipe(v.string(), v.regex(/^bmfp0:[\x21-\x7e]{1,256}$/)) }),
]);

/** How many delivery candidates one resolution returns at most. */
export const MAX_RESOLVE_RESULTS = 100;

/** A chart a public Release delivers, as resolution and track pages list it. */
export interface ChartCandidate {
  chartId: string;
  sha256: string;
  md5: string;
  chartFingerprint: string;
  sourcePath: string;
  title: string | null;
  artist: string | null;
  mode: string | null;
  release: {
    id: string;
    distributionId: string;
    revision: number;
    manifestURL: string;
    publishedAt: string;
    filesModifiedAt: string | null;
  };
}

type CandidateRow = Row<'chart_revisions', 'chart_id' | 'sha256' | 'md5' | 'chart_fingerprint' | 'metadata_json'> &
  Row<'release_charts', 'source_path'> &
  Row<
    'releases',
    'distribution_id' | 'revision' | 'published_at' | 'files_modified_at' | 'metadata_manifest_digest'
  > & {
    release_id: Cell<'releases', 'id'>;
  };

const CANDIDATE_SELECT = `select cr.chart_id, cr.sha256, cr.md5, cr.chart_fingerprint, cr.metadata_json, rc.source_path,
    r.id as release_id, r.distribution_id, r.revision, r.published_at, r.files_modified_at,
    r.metadata_manifest_digest
  from chart_revisions cr join release_charts rc on rc.chart_revision_id = cr.id join releases r on r.id = rc.release_id`;

function candidate(c: AppContext, row: CandidateRow): ChartCandidate {
  const metadata = JSON.parse(row.metadata_json) as { title?: string; artist?: string; mode?: string };
  return {
    chartId: row.chart_id,
    sha256: row.sha256,
    md5: row.md5,
    chartFingerprint: row.chart_fingerprint,
    sourcePath: row.source_path,
    title: metadata.title ?? null,
    artist: metadata.artist ?? null,
    mode: metadata.mode ?? null,
    release: {
      id: row.release_id,
      distributionId: row.distribution_id,
      revision: row.revision,
      manifestURL: releaseManifestURL(c, row.distribution_id, row.revision, row.metadata_manifest_digest),
      publishedAt: new Date(row.published_at).toISOString(),
      filesModifiedAt: filesModifiedAtOf(row.files_modified_at),
    },
  };
}

/**
 * Delivery candidates of a chart by its SHA-256, MD5 or chart fingerprint (section 7): every public, published Release
 * that delivers it, newest first. An MD5 or a fingerprint may match several; the caller chooses, preferring SHA-256.
 */
export async function resolveCharts(
  c: AppContext,
  query: Readonly<Record<string, string | undefined>>,
): Promise<{ items: ChartCandidate[] }> {
  const parsed = v.safeParse(resolveSchema, query);
  if (!parsed.success) {
    throw new Problem(400, 'invalid-request', 'Give exactly one of sha256, md5 or fingerprint.');
  }
  const input = parsed.output;
  const [column, value] =
    'sha256' in input
      ? ['cr.sha256', input.sha256]
      : 'md5' in input
        ? ['cr.md5', input.md5]
        : ['cr.chart_fingerprint', input.fingerprint];
  const rows = await c.env.DB.prepare(
    `${CANDIDATE_SELECT} where ${column} = ? and ${LISTED_RELEASE}
     order by r.published_at desc, r.id desc limit ${MAX_RESOLVE_RESULTS}`,
  )
    .bind(value)
    .all<CandidateRow>();
  return { items: rows.results.map((row) => candidate(c, row)) };
}

const trackSearchSchema = v.object({
  q: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(64))),
  cursor: v.optional(v.pipe(v.string(), v.regex(/^\d{1,16}\.[0-9a-f-]{36}$/))),
  limit: v.optional(
    v.pipe(v.string(), v.regex(/^\d{1,3}$/), v.transform(Number), v.minValue(1), v.maxValue(MAX_PAGE_SIZE)),
  ),
  sort: v.optional(v.picklist(TRACK_SORTS)),
});

const NEWEST_PUBLICATION = { key: 'r.published_at', id: 'r.id', direction: 'desc' } as const;

type TrackRow = Row<'tracks', 'id' | 'title' | 'artist' | 'genre'> &
  Row<'distributions', 'publisher_id'> &
  Row<'releases', 'revision' | 'published_at' | 'files_modified_at' | 'metadata_manifest_digest'> & {
    distribution_id: Cell<'distributions', 'id'>;
    release_id: Cell<'releases', 'id'>;
    sort_key: number;
  };

/**
 * Public tracks, newest publication first (section 7): those whose Distribution's latest Release is published and
 * public. `q` matches title, artist and genre in part, after the same normalization as the stored search text. The
 * cursor is the last item's publication time and Release ID, so pages stay stable while new Releases arrive. `sort`
 * orders them by when their files last changed instead (`TRACK_SORTS`); a cursor belongs to the order that gave it.
 */
export async function searchTracks(c: AppContext, query: Readonly<Record<string, string | undefined>>) {
  const parsed = v.safeParse(trackSearchSchema, query);
  if (!parsed.success) throw new Problem(400, 'invalid-request', 'The search parameters are invalid.');
  const { q, cursor, sort, limit = DEFAULT_PAGE_SIZE } = parsed.output;
  const order = trackOrder(sort, NEWEST_PUBLICATION);
  const conditions = [
    LISTED_RELEASE,
    'not exists (select 1 from drafts ad where ad.id = r.draft_id and ad.add_on_release_id is not null)',
  ];
  const params: (string | number)[] = [];
  const normalized = q === undefined ? '' : trackSearchText({ title: q, artist: '' });
  if (normalized !== '') {
    const search = searchTextCondition('t', 'tracks_search', normalized);
    conditions.push(search.sql);
    params.push(search.param);
  }
  if (cursor !== undefined) {
    const [time, id] = cursor.split('.') as [string, string];
    conditions.push(afterCursor(order));
    params.push(Number(time), Number(time), id);
  }
  const rows = await c.env.DB.prepare(
    `select t.id, t.title, t.artist, t.genre, d.publisher_id, d.id as distribution_id, r.id as release_id, r.revision,
       r.published_at, r.files_modified_at, r.metadata_manifest_digest, ${order.key} as sort_key
     from tracks t join distributions d on d.track_id = t.id join releases r on r.id = d.current_release_id
     where ${conditions.join(' and ')} order by ${orderTerms(order)} limit ${limit + 1}`,
  )
    .bind(...params)
    .all<TrackRow>();
  const items = rows.results.slice(0, limit);
  const last = items.at(-1);
  return {
    items: items.map((row) => ({
      id: row.id,
      title: row.title,
      artist: row.artist,
      genre: row.genre,
      publisherId: row.publisher_id,
      distributionId: row.distribution_id,
      release: {
        id: row.release_id,
        revision: row.revision,
        manifestURL: releaseManifestURL(c, row.distribution_id, row.revision, row.metadata_manifest_digest),
        publishedAt: new Date(row.published_at).toISOString(),
        filesModifiedAt: filesModifiedAtOf(row.files_modified_at),
      },
    })),
    nextCursor: rows.results.length > limit && last !== undefined ? `${last.sort_key}.${last.release_id}` : null,
  };
}

/**
 * A public track (section 7): its Distributions whose latest Release is listed, and the charts each delivers. An add-on
 * is left out while its main BMS is not available, as its manifest and files do not answer then.
 */
export async function trackView(c: AppContext, trackId: string) {
  const db = c.get('db');
  const track = await db.query.tracks.findFirst({ where: eq(tracks.id, trackId) });
  if (track === undefined) throw notFound('The track');
  const current = await db
    .select({ distribution: distributions, release: releases })
    .from(distributions)
    .innerJoin(releases, eq(releases.id, distributions.currentReleaseId))
    .where(and(eq(distributions.trackId, trackId), sql.raw(listedRelease('releases'))));
  if (current.length === 0) throw notFound('The track');
  // The charts of every Distribution's Release in one round trip.
  const rows = await c.env.DB.prepare(
    `${CANDIDATE_SELECT} where r.id in (select value from json_each(?)) order by rc.source_path`,
  )
    .bind(JSON.stringify(current.map(({ release }) => release.id)))
    .all<CandidateRow>();
  const charts = new Map<string, ChartCandidate[]>(current.map(({ release }) => [release.id, []]));
  for (const row of rows.results) charts.get(row.release_id)?.push(candidate(c, row));
  const items = current.map(({ distribution, release }) => ({
    distributionId: distribution.id,
    publisherId: distribution.publisherId,
    release: releaseView(c, release),
    charts: charts.get(release.id) ?? [],
  }));
  return {
    ...trackSummary(track),
    publisher: (await loadPublisher(db, track.publisherId)) ?? null,
    distributions: items,
  };
}
