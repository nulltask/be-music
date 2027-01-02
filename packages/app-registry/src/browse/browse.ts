import type { CatalogEntry } from '@be-music/registry-schema';
import { serviceOrigins } from '@be-music/service-web-theme';
import { summarizeCharts, type ChartSummary } from './chart-summary.ts';
import { searchTextCondition, searchTotal } from './search-text.ts';
import * as v from 'valibot';
import { DELIVERED_CHART, LISTED_RELEASE } from '../catalogs/build.ts';
import { addOnSourceAvailable } from '../drafts/add-ons.ts';
import type { AppContext } from '../context.ts';
import type { Cell, Row } from '../db/rows.ts';
import type { PublisherKind } from '../db/schema.ts';
import { notFound, Problem } from '../http/problem.ts';
import { DEFAULT_PAGE_SIZE } from '../publishers/publishers.ts';
import { releaseManifestURL, type ReleaseView } from '../releases/publish.ts';
import { trackSearchText } from '../releases/stamp.ts';
import { filesModifiedAtOf } from '../releases/files-modified.ts';
import { releaseArchives } from '../releases/read.ts';
import { afterCursor, orderTerms, TRACK_SORTS, trackOrder } from './track-sort.ts';

/**
 * What the public pages list (docs/registry-spec.md section 3.5): Artists that publish something, public tracks, and
 * one track with its charts. Everything here shows only Releases that are published, public and not held, of an
 * active Publisher.
 */

/** The Publisher a public page links: `/artists/{slug}` or `/teams/{slug}`. */
export interface PublisherLink {
  id: string;
  kind: PublisherKind;
  slug: string;
  name: string;
}

export const publisherPath = (publisher: Pick<PublisherLink, 'kind' | 'slug'>) =>
  `/${publisher.kind}s/${encodeURIComponent(publisher.slug)}`;

/** A track's page, under the Publisher that owns it. */
export const trackPath = (publisher: Pick<PublisherLink, 'kind' | 'slug'>, trackId: string) =>
  `${publisherPath(publisher)}/tracks/${trackId}`;

/**
 * Be-Music Play's play link (docs/player-browser.md, "Be-Music Registry releases"): the select screen on the chart
 * `chartId` of the Release `releaseId` (its first chart without one), in the folder of `from` (`package:<id>`,
 * `creator:<id>` or `table:<id>:<level>`). Opening it adds nothing to the library and starts no play.
 */
export function playChartURL(c: AppContext, link: { releaseId: string; chartId?: string; from?: string }): string {
  const url = new URL(serviceOrigins(new URL(c.req.url).hostname).play);
  url.searchParams.set('release', link.releaseId);
  if (link.chartId !== undefined) url.searchParams.set('chart', link.chartId);
  if (link.from !== undefined) url.searchParams.set('from', link.from);
  return url.href;
}

/**
 * Be-Music Play's link to a catalog entry's Release. Where the entry lists only some of its charts, as a Package's can,
 * the link names the first of them: the Release's own first chart may not be one the page lists.
 */
export function playEntryURL(
  c: AppContext,
  entry: Pick<CatalogEntry, 'releaseId' | 'chartIds' | 'charts'>,
  from: string,
): string {
  const chartId = entry.chartIds === undefined ? undefined : (entry.charts?.[0]?.chartId ?? entry.chartIds[0]);
  return playChartURL(c, { releaseId: entry.releaseId, ...(chartId === undefined ? {} : { chartId }), from });
}

/** Be-Music Play's link to the Course `courseId`: the select screen on it, without adding it or starting it. */
export function playCourseURL(c: AppContext, courseId: string): string {
  const url = new URL(serviceOrigins(new URL(c.req.url).hostname).play);
  url.searchParams.set('course', courseId);
  return url.href;
}

/**
 * The Be-Music Play embed (`/embed/?release=`) that previews the Release whose manifest is at `manifestURL`, for an
 * iframe. It names the manifest in full, so the embed reads this Registry whichever environment Play derives.
 */
export function embedReleaseURL(c: AppContext, manifestURL: string): string {
  const play = serviceOrigins(new URL(c.req.url).hostname).play;
  const manifest = new URL(manifestURL, c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin).href;
  return `${play}embed/?release=${encodeURIComponent(manifest)}`;
}

/** Be-Music Play's embed listing every entry of the catalog at `catalogURL`, as a Package's page frames it. */
export function embedCatalogURL(c: AppContext, catalogURL: string): string {
  const play = serviceOrigins(new URL(c.req.url).hostname).play;
  const catalog = new URL(catalogURL, c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin).href;
  return `${play}embed/?catalog=${encodeURIComponent(catalog)}`;
}

/** Where others reach a published Release, as its draft page offers them. */
export interface ReleaseShareLinks {
  /** The public track page: only a public Release is listed there. */
  trackURL: string | null;
  /** Be-Music Play opened on the Release: a public or unlisted one. */
  playURL: string | null;
}

/**
 * The links an author shares once a Release is out (docs/registry-spec.md section 3.1). A held or taken-down Release
 * and a private one are served to nobody, so they have none.
 */
export async function releaseShareLinks(
  c: AppContext,
  release: Pick<ReleaseView, 'id' | 'distributionId' | 'manifestURL' | 'state' | 'held' | 'visibility'>,
  publisher: Pick<PublisherLink, 'kind' | 'slug'>,
): Promise<ReleaseShareLinks> {
  if (release.state !== 'published' || release.held || release.visibility === 'private') {
    return { trackURL: null, playURL: null };
  }
  const playURL = playChartURL(c, { releaseId: release.id });
  if (release.visibility !== 'public') return { trackURL: null, playURL };
  const row = await c.env.DB.prepare('select track_id from distributions where id = ?')
    .bind(release.distributionId)
    .first<Row<'distributions', 'track_id'>>();
  const origin = c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin;
  return { trackURL: row === null ? null : new URL(trackPath(publisher, row.track_id), origin).href, playURL };
}

const text = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(64)));

const artistQuerySchema = v.object({ q: text, cursor: v.optional(v.pipe(v.string(), v.uuid())) });
const trackQuerySchema = v.object({
  q: text,
  cursor: v.optional(v.pipe(v.string(), v.regex(/^\d{1,16}\.[0-9a-f-]{36}$/))),
  sort: v.optional(v.picklist(TRACK_SORTS)),
});

function parseQuery<const Schema extends v.GenericSchema>(
  schema: Schema,
  query: Readonly<Record<string, string | undefined>>,
) {
  const parsed = v.safeParse(schema, query);
  if (!parsed.success) throw new Problem(400, 'invalid-request', 'The search parameters are invalid.');
  return parsed.output;
}

/** An Artist a page shows with its picture: the avatar Accounts serves for its handle. */
export interface ArtistLink extends PublisherLink {
  kind: 'artist';
  avatarURL?: string;
}

export interface PublisherListing extends PublisherLink {
  /** How many of its tracks anyone can find now. */
  tracks: number;
  /** A Team's members, as their Artists, who joined first first. */
  members?: ArtistLink[];
}

/**
 * The avatar Accounts serves for the handle `slug` (an Artist's slug is its Account's handle, ADR 0009): an uploaded
 * picture, or one Accounts draws, and a handle the Account has left leads to its current one. Undefined without
 * Accounts.
 */
export function artistAvatarURL(issuer: string | undefined, slug: string): string | undefined {
  if (!issuer) return undefined;
  return new URL(`/profiles/${encodeURIComponent(slug)}/avatar`, issuer).href;
}

/** The members of each Team in `teamIds`, as their active Artists, who joined first first. */
export async function teamMemberArtists(c: AppContext, teamIds: readonly string[]): Promise<Map<string, ArtistLink[]>> {
  if (teamIds.length === 0) return new Map();
  const rows = await c.env.DB.prepare(
    `select tm.team_id, p.id, p.slug, p.display_name as name
     from team_members tm join artists a on a.account_sub = tm.account_sub
       join publishers p on p.id = a.publisher_id and p.status = 'active'
     where tm.team_id in (select value from json_each(?)) order by tm.joined_at, p.slug`,
  )
    .bind(JSON.stringify(teamIds))
    .all<
      Row<'team_members', 'team_id'> & Row<'publishers', 'id' | 'slug'> & { name: Cell<'publishers', 'display_name'> }
    >();
  const members = new Map<string, ArtistLink[]>();
  for (const { team_id, ...artist } of rows.results) {
    const avatarURL = artistAvatarURL(c.env.AUTH_ISSUER, artist.slug);
    const list = members.get(team_id) ?? [];
    list.push({ ...artist, kind: 'artist', ...(avatarURL === undefined ? {} : { avatarURL }) });
    members.set(team_id, list);
  }
  return members;
}

/**
 * Artists and Teams with at least one listed track, oldest first, each Team with its members. `q` matches part of the
 * handle or the display name. An Account gets its Artist the first time it opens the Registry, so one that has
 * published nothing is not listed.
 */
export async function browseArtists(
  c: AppContext,
  query: Readonly<Record<string, string | undefined>>,
  limit = DEFAULT_PAGE_SIZE,
  includeTotal = false,
): Promise<{
  items: PublisherListing[];
  nextCursor: string | null;
  total?: number;
  page?: number;
  pages?: number;
  previousCursor?: string | null;
}> {
  const { q, cursor } = parseQuery(artistQuerySchema, query);
  const conditions = [`p.kind in ('artist', 'team')`, `p.status = 'active'`];
  const params: string[] = [];
  if (q) {
    // As `searchConditions`: `instr`, since D1 refuses a LIKE pattern over 50 bytes.
    conditions.push(
      `((p.slug <> p.id and instr(lower(p.slug), lower(?)) > 0) or instr(lower(p.display_name), lower(?)) > 0)`,
    );
    params.push(q, q);
  }
  const matches = `select p.id as id, p.kind, p.slug, p.display_name as name, count(distinct case when ${LISTED_RELEASE} then d.track_id end) as tracks
     from publishers p left join distributions d on d.publisher_id = p.id left join releases r on r.id = d.current_release_id
     where ${conditions.join(' and ')} group by p.id having tracks > 0
       or exists(select 1 from courses where owner_publisher_id=p.id and state='published' and visibility='public')
       or exists(select 1 from packages where owner_publisher_id=p.id and state='published' and visibility='public')
       or exists(select 1 from difficulty_tables where owner_publisher_id=p.id and state='published' and visibility='public')`;
  const page = cursor === undefined ? matches : `select * from (${matches}) where id < ?`;
  const rows = await c.env.DB.prepare(`${page} order by id desc limit ${limit + 1}`)
    .bind(...(cursor === undefined ? params : [...params, cursor]))
    .all<Row<'publishers', 'id' | 'kind' | 'slug'> & { name: Cell<'publishers', 'display_name'>; tracks: number }>();
  const items = rows.results.slice(0, limit);
  const members = await teamMemberArtists(
    c,
    items.filter((row) => row.kind === 'team').map((row) => row.id),
  );
  let pagination;
  if (includeTotal) {
    const total = await searchTotal(
      c.env.DB,
      matches,
      params,
      cursor === undefined ? rows.results.length : undefined,
      limit,
    );
    const pages = Math.max(1, Math.ceil(total / limit));
    let skipped = 0;
    let previousCursor: string | null = null;
    if (cursor !== undefined && pages > 1) {
      const preceding = `select id from (${matches}) where id >= ?`;
      const values = [...params, cursor];
      skipped = await searchTotal(c.env.DB, preceding, values, undefined, limit);
      if (skipped > limit) {
        const before = await c.env.DB.prepare(`${preceding} order by id asc limit 1 offset ?`)
          .bind(...values, limit)
          .first<Row<'publishers', 'id'>>();
        previousCursor = before?.id ?? null;
      }
    }
    pagination = { total, pages, page: Math.min(pages, Math.floor(skipped / limit) + 1), previousCursor };
  }
  return {
    ...pagination,
    items: items.map((row) => (row.kind === 'team' ? { ...row, members: members.get(row.id) ?? [] } : row)),
    nextCursor: rows.results.length > limit ? items.at(-1)!.id : null,
  };
}

export interface TrackListing {
  id: string;
  title: string;
  artist: string;
  genre: string | null;
  publisher: PublisherLink;
  /** The track's current Release. */
  releaseId: string;
  /** The key modes and level span of the current Release's charts. */
  charts: ChartSummary;
  manifestURL: string;
  publishedAt: string;
  /** When the current Release's chart files last changed; null when their uploads gave no time. */
  filesModifiedAt: string | null;
}

type TrackRow = Row<'tracks', 'id' | 'title' | 'artist' | 'genre' | 'created_at'> &
  Row<'releases', 'revision' | 'published_at' | 'files_modified_at'> & {
    publisher_id: Cell<'publishers', 'id'>;
    publisher_kind: Cell<'publishers', 'kind'>;
    publisher_slug: Cell<'publishers', 'slug'>;
    publisher_name: Cell<'publishers', 'display_name'>;
    distribution_id: Cell<'distributions', 'id'>;
    release_id: Cell<'releases', 'id'>;
  };

// `cross join` keeps SQLite reading the tracks first, newest first, so a page stops once it is full; starting from the
// Releases or the Publishers it would gather and sort every track.
const TRACK_COLUMNS = `t.id, t.title, t.artist, t.genre, p.id as publisher_id, p.kind as publisher_kind,
    p.slug as publisher_slug, p.display_name as publisher_name, d.id as distribution_id, r.id as release_id,
    r.revision, r.published_at, r.files_modified_at, t.created_at`;
const TRACK_TABLES = `tracks t cross join publishers p on p.id = t.publisher_id cross join distributions d on d.track_id = t.id
    cross join releases r on r.id = d.current_release_id`;
const TRACK_SELECT = `select ${TRACK_COLUMNS} from ${TRACK_TABLES}`;
// The same for an order the Releases have an index for (`MODIFIED_KEY`), which SQLite would not pick by itself.
const RELEASE_TABLES = `releases r indexed by releases_modified_idx
    cross join distributions d on d.current_release_id = r.id
    cross join tracks t on t.id = d.track_id cross join publishers p on p.id = t.publisher_id`;
const NEWEST_TRACK = { key: 't.created_at', id: 't.id', direction: 'desc' } as const;

/** What a list's cursor is made of. */
interface SortedRow {
  sort_key: number;
  sort_id: string;
}

const publisherOf = (row: TrackRow): PublisherLink => ({
  id: row.publisher_id,
  kind: row.publisher_kind,
  slug: row.publisher_slug,
  name: row.publisher_name,
});

/**
 * Public tracks, newest first by when the track was created, as `GET /v0/tracks` finds them: `q` matches part of the
 * title, artist or genre after the stored normalization, and the cursor is the last item's creation time and track ID.
 * `sort` orders them by when their files last changed instead (`TRACK_SORTS`), with a cursor of that time and Release ID.
 */
export async function browseTracks(
  c: AppContext,
  query: Readonly<Record<string, string | undefined>>,
  limit = DEFAULT_PAGE_SIZE,
  includeTotal = false,
): Promise<{
  items: TrackListing[];
  nextCursor: string | null;
  total?: number;
  page?: number;
  pages?: number;
  previousCursor?: string | null;
}> {
  const { q, cursor, sort } = parseQuery(trackQuerySchema, query);
  const order = trackOrder(sort, NEWEST_TRACK);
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
  // A search reads the few tracks it finds and sorts them, whatever the order.
  const tables = sort === undefined || normalized !== '' ? TRACK_TABLES : RELEASE_TABLES;
  const matches = `select ${TRACK_COLUMNS}, ${order.key} as sort_key, ${order.id} as sort_id
    from ${tables} where ${conditions.join(' and ')}`;
  const pageParams = [...params];
  let pageSQL = matches;
  if (cursor !== undefined) {
    const [time, id] = cursor.split('.') as [string, string];
    pageSQL += ` and ${afterCursor(order)}`;
    pageParams.push(Number(time), Number(time), id);
  }
  const rows = await c.env.DB.prepare(`${pageSQL} order by ${orderTerms(order)} limit ${limit + 1}`)
    .bind(...pageParams)
    .all<TrackRow & SortedRow>();
  const items = rows.results.slice(0, limit);
  const last = items.at(-1);
  const charts = await releaseChartSummaries(
    c,
    items.map((row) => row.release_id),
  );
  let pagination;
  if (includeTotal) {
    const upTo = order.direction === 'desc' ? '>=' : '<=';
    let total: number;
    let skipped = 0;
    let previousCursor: string | null = null;
    if (cursor === undefined) {
      total = await searchTotal(c.env.DB, matches, params, rows.results.length, limit);
    } else {
      // Count from the same public matches, including the cursor row on the preceding page.
      const [time, id] = cursor.split('.');
      const counts = await c.env.DB.prepare(
        `select count(*) as total, count(*) filter (where (sort_key, sort_id) ${upTo} (?, ?)) as skipped from (${matches})`,
      )
        .bind(Number(time), id, ...params)
        .first<{ total: number; skipped: number }>();
      if (!counts) throw new Error('Missing track count');
      total = counts.total;
      skipped = counts.skipped;
      if (skipped > limit) {
        const before = await c.env.DB.prepare(
          `${matches} and (${order.key}, ${order.id}) ${upTo} (?, ?) order by ${orderTerms(order, true)} limit 1 offset ?`,
        )
          .bind(...params, Number(time), id, limit)
          .first<SortedRow>();
        if (before) previousCursor = `${before.sort_key}.${before.sort_id}`;
      }
    }
    const pages = Math.max(1, Math.ceil(total / limit));
    pagination = { total, pages, page: Math.min(pages, Math.floor(skipped / limit) + 1), previousCursor };
  }
  return {
    ...pagination,
    items: items.map((row) => ({
      id: row.id,
      title: row.title,
      artist: row.artist,
      genre: row.genre,
      publisher: publisherOf(row),
      releaseId: row.release_id,
      charts: charts.get(row.release_id) ?? summarizeCharts([]),
      manifestURL: releaseManifestURL(c, row.distribution_id, row.revision),
      publishedAt: new Date(row.published_at).toISOString(),
      filesModifiedAt: filesModifiedAtOf(row.files_modified_at),
    })),
    nextCursor: rows.results.length > limit && last !== undefined ? `${last.sort_key}.${last.sort_id}` : null,
  };
}

/**
 * The key modes and level span of each Release's charts. One row per Release and mode carries that mode's lowest and
 * highest level, so a page of tracks reads a few rows, not every chart.
 */
async function releaseChartSummaries(c: AppContext, releaseIds: readonly string[]): Promise<Map<string, ChartSummary>> {
  const summaries = new Map<string, ChartSummary>();
  if (releaseIds.length === 0) return summaries;
  const level = `case when json_type(cr.metadata_json, '$.level') in ('integer', 'real')
      then json_extract(cr.metadata_json, '$.level') end`;
  const rows = await c.env.DB.prepare(
    `select rc.release_id, json_extract(cr.metadata_json, '$.mode') as mode, min(${level}) as min_level,
       max(${level}) as max_level
     from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
     where rc.release_id in (select value from json_each(?)) group by rc.release_id, mode`,
  )
    .bind(JSON.stringify(releaseIds))
    .all<Row<'release_charts', 'release_id'> & { mode: unknown; min_level: unknown; max_level: unknown }>();
  const charts = new Map<string, { mode?: unknown; level?: unknown }[]>();
  for (const row of rows.results) {
    const list = charts.get(row.release_id) ?? [];
    list.push({ mode: row.mode, level: row.min_level }, { mode: row.mode, level: row.max_level });
    charts.set(row.release_id, list);
  }
  for (const [releaseId, list] of charts) summaries.set(releaseId, summarizeCharts(list));
  return summaries;
}

/** A chart of a track's page, with what the Release's manifest says of it. */
export interface TrackChart {
  chartId: string;
  md5: string;
  sha256: string;
  /** The chart fingerprint the Scoreboard ranks the chart by (`bmfp0:…`). */
  chartFingerprint: string;
  sourcePath: string;
  title: string | null;
  subtitle: string | null;
  mode: string | null;
  difficulty: string | null;
  level: string | null;
  bpm: string | null;
  /** Whether Be-Music Play can open it: a profile of the Release delivers it. */
  playable: boolean;
}

export interface TrackRelease {
  id: string;
  distributionId: string;
  revision: number;
  manifestURL: string;
  publishedAt: string;
  /** When its chart files last changed; null when their uploads gave no time. */
  filesModifiedAt: string | null;
  charts: TrackChart[];
  summary: ChartSummary;
  bpm: string | null;
  /** The ZIP of the original files, when the Release lets them be downloaded. */
  originalArchive?: { url: string; size: number };
  /** The ZIP of the download profile's files, smaller than the originals', when the Release lets it be downloaded. */
  compactArchive?: { url: string; size: number };
}

export interface PublicTrack {
  id: string;
  title: string;
  artist: string;
  genre: string | null;
  publisher: PublisherLink;
  /** The latest Release of each of its Distributions anyone can find, oldest first; never empty. */
  releases: TrackRelease[];
}

/** A manifest value as the page shows it: a number or a text, or a range such as a BPM's `{ min, max }`. */
export function metadataLabel(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'object' && value !== null) {
    const { min, max } = value as { min?: unknown; max?: unknown };
    const low = metadataLabel(min);
    const high = metadataLabel(max);
    if (low !== null && high !== null) return low === high ? low : `${low}–${high}`;
    return low ?? high;
  }
  return null;
}

/** The span of the tempos charts give, such as `150` or `75–150`; `null` when none gives one. */
function tempoLabel(charts: readonly Record<string, unknown>[]): string | null {
  const tempos = charts
    .flatMap(({ bpm }) => {
      if (typeof bpm !== 'object' || bpm === null) return [bpm];
      const { min, max } = bpm as { min?: unknown; max?: unknown };
      return [min, max];
    })
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
  return tempos.length === 0 ? null : metadataLabel({ min: Math.min(...tempos), max: Math.max(...tempos) });
}

/** What the picture of a link to a track or one of its Releases says. */
export interface TrackFigures {
  title: string;
  artist: string;
  genre: string | null;
  publisher: { name: string };
  summary: ChartSummary | undefined;
  bpm: string | null;
}

/**
 * A Release whose link works, as Be-Music Play opens one (`?release=`): public or unlisted, and neither taken down nor
 * held; 404 otherwise.
 */
export async function loadSharedRelease(c: AppContext, releaseId: string): Promise<TrackFigures> {
  const rows = await c.env.DB.prepare(
    `select t.title, t.artist, t.genre, p.display_name as publisher_name, cr.metadata_json
     from releases r join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id
       join publishers p on p.id = d.publisher_id left join release_charts rc on rc.release_id = r.id
       left join chart_revisions cr on cr.id = rc.chart_revision_id
     where r.id = ? and r.state = 'published' and r.held_at is null and r.visibility <> 'private'
       and p.status = 'active' and ${addOnSourceAvailable('r')}`,
  )
    .bind(releaseId)
    .all<
      Row<'tracks', 'title' | 'artist' | 'genre'> & {
        publisher_name: Cell<'publishers', 'display_name'>;
        metadata_json: Cell<'chart_revisions', 'metadata_json'> | null;
      }
    >();
  const [first] = rows.results;
  if (first === undefined) throw notFound('The release');
  const charts = rows.results.flatMap((row) =>
    row.metadata_json === null ? [] : [JSON.parse(row.metadata_json) as Record<string, unknown>],
  );
  return {
    title: first.title,
    artist: first.artist,
    genre: first.genre,
    publisher: { name: first.publisher_name },
    summary: summarizeCharts(charts),
    bpm: tempoLabel(charts),
  };
}

/** A public track with its charts (section 3.5); 404 when nothing of it is listed or its Publisher is suspended. */
export async function loadPublicTrack(c: AppContext, trackId: string): Promise<PublicTrack> {
  const rows = await c.env.DB.prepare(
    `${TRACK_SELECT} where t.id = ? and ${LISTED_RELEASE}
      order by exists(select 1 from drafts ad where ad.id = r.draft_id and ad.add_on_release_id is not null),
        r.published_at, r.id`,
  )
    .bind(trackId)
    .all<TrackRow>();
  const [first] = rows.results;
  if (first === undefined) throw notFound('The track');
  const charts = await c.env.DB.prepare(
    `select rc.release_id, cr.chart_id, cr.md5, cr.sha256, cr.chart_fingerprint, cr.metadata_json, rc.source_path,
       ${DELIVERED_CHART} as playable
     from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
       join releases r on r.id = rc.release_id
     where rc.release_id in (select value from json_each(?)) order by rc.source_path`,
  )
    .bind(JSON.stringify(rows.results.map((row) => row.release_id)))
    .all<
      Row<'release_charts', 'release_id' | 'source_path'> &
        Row<'chart_revisions', 'chart_id' | 'md5' | 'sha256' | 'chart_fingerprint' | 'metadata_json'> & {
          playable: number;
        }
    >();
  const archives = await releaseArchives(
    c,
    rows.results.map((row) => row.release_id),
  );
  const archiveOf = (releaseId: string) => archives.get(releaseId) ?? {};
  const chartsOf = (releaseId: string) => {
    const sources: Record<string, unknown>[] = [];
    const entries: TrackChart[] = charts.results
      .filter((chart) => chart.release_id === releaseId)
      .map((chart) => {
        const metadata = JSON.parse(chart.metadata_json) as Record<string, unknown>;
        sources.push(metadata);
        return {
          chartId: chart.chart_id,
          md5: chart.md5,
          sha256: chart.sha256,
          chartFingerprint: chart.chart_fingerprint,
          sourcePath: chart.source_path,
          title: metadataLabel(metadata.title),
          subtitle: metadataLabel(metadata.subtitle),
          mode: metadataLabel(metadata.mode),
          difficulty: metadataLabel(metadata.difficulty),
          level: metadataLabel(metadata.level),
          bpm: metadataLabel(metadata.bpm),
          playable: chart.playable !== 0,
        };
      });
    return {
      charts: entries,
      summary: summarizeCharts(sources),
      bpm: tempoLabel(sources),
    };
  };
  return {
    id: first.id,
    title: first.title,
    artist: first.artist,
    genre: first.genre,
    publisher: publisherOf(first),
    releases: rows.results.map((row) => ({
      id: row.release_id,
      distributionId: row.distribution_id,
      revision: row.revision,
      manifestURL: releaseManifestURL(c, row.distribution_id, row.revision),
      publishedAt: new Date(row.published_at).toISOString(),
      filesModifiedAt: filesModifiedAtOf(row.files_modified_at),
      ...chartsOf(row.release_id),
      ...archiveOf(row.release_id),
    })),
  };
}

/** An active Publisher of `kind` by ID, for a link that names it by ID rather than by slug. */
export async function loadPublisherLink(
  c: AppContext,
  kind: PublisherKind,
  id: string,
): Promise<PublisherLink | undefined> {
  const row = await c.env.DB.prepare(
    `select id, kind, slug, display_name as name from publishers where id = ? and kind = ? and status = 'active'`,
  )
    .bind(id, kind)
    .first<Row<'publishers', 'id' | 'kind' | 'slug'> & { name: Cell<'publishers', 'display_name'> }>();
  return row ?? undefined;
}
