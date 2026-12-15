import { serviceOrigins } from '@be-music/service-web-theme';
import { searchTextCondition } from './search-text.ts';
import * as v from 'valibot';
import { LISTED_RELEASE } from '../catalogs/build.ts';
import type { Actor, AppContext } from '../context.ts';
import type { PublisherKind, SubscriptionKind } from '../db/schema.ts';
import { notFound, Problem } from '../http/problem.ts';
import { containsPattern, DEFAULT_PAGE_SIZE } from '../publishers/publishers.ts';
import { releaseManifestURL, type ReleaseView } from '../releases/publish.ts';
import { trackSearchText } from '../releases/stamp.ts';
import { releaseArchives } from '../releases/read.ts';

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

/** Be-Music Play opened on a Release's manifest, to try it without following anything (section 3.5). */
export function playReleaseURL(c: AppContext, manifestURL: string): string {
  const play = serviceOrigins(new URL(c.req.url).hostname).play;
  // A catalog built without a public origin names its manifests by path; the player needs the whole URL.
  const manifest = new URL(manifestURL, c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin).href;
  return `${play}?release=${encodeURIComponent(manifest)}`;
}

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const DISTRIBUTION_MANIFEST = new RegExp(`^/v0/distributions/(${ID})/releases/[1-9]\\d{0,8}/manifest$`);
const RELEASE_MANIFEST = new RegExp(`^/v0/releases/(${ID})/manifest$`);

/**
 * What a Release's manifest URL names on the Registry at `registryOrigin`: its Distribution by the canonical URL, or
 * the Release by the short one (docs/registry-spec.md section 4.4). `undefined` for any other URL, another site's
 * among them.
 */
export function manifestTarget(
  manifestURL: string,
  registryOrigin: string,
): { distributionId: string } | { releaseId: string } | undefined {
  if (!URL.canParse(manifestURL, registryOrigin)) return undefined;
  const url = new URL(manifestURL, registryOrigin);
  if (url.origin !== new URL(registryOrigin).origin) return undefined;
  const distribution = DISTRIBUTION_MANIFEST.exec(url.pathname)?.[1];
  if (distribution !== undefined) return { distributionId: distribution };
  const release = RELEASE_MANIFEST.exec(url.pathname)?.[1];
  return release === undefined ? undefined : { releaseId: release };
}

/** The Track of the Release whose manifest is at `manifestURL`, or `undefined` when it names none here. */
export async function trackOfManifest(c: AppContext, manifestURL: string): Promise<string | undefined> {
  const target = manifestTarget(manifestURL, c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin);
  if (target === undefined) return undefined;
  const row =
    'distributionId' in target
      ? await c.env.DB.prepare('select track_id from distributions where id = ?')
          .bind(target.distributionId)
          .first<{ track_id: string }>()
      : await c.env.DB.prepare(
          'select d.track_id from releases r join distributions d on d.id = r.distribution_id where r.id = ?',
        )
          .bind(target.releaseId)
          .first<{ track_id: string }>();
  return row?.track_id;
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
  release: Pick<ReleaseView, 'distributionId' | 'manifestURL' | 'state' | 'held' | 'visibility'>,
  publisher: Pick<PublisherLink, 'kind' | 'slug'>,
): Promise<ReleaseShareLinks> {
  if (release.state !== 'published' || release.held || release.visibility === 'private') {
    return { trackURL: null, playURL: null };
  }
  const playURL = playReleaseURL(c, release.manifestURL);
  if (release.visibility !== 'public') return { trackURL: null, playURL };
  const row = await c.env.DB.prepare('select track_id from distributions where id = ?')
    .bind(release.distributionId)
    .first<{ track_id: string }>();
  return { trackURL: row === null ? null : trackPath(publisher, row.track_id), playURL };
}

const text = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(64)));

const artistQuerySchema = v.object({ q: text, cursor: v.optional(v.pipe(v.string(), v.uuid())) });
const trackQuerySchema = v.object({
  q: text,
  cursor: v.optional(v.pipe(v.string(), v.regex(/^\d{1,16}\.[0-9a-f-]{36}$/))),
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
    .all<{ team_id: string; id: string; slug: string; name: string }>();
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
): Promise<{ items: PublisherListing[]; nextCursor: string | null }> {
  const { q, cursor } = parseQuery(artistQuerySchema, query);
  const conditions = [`p.kind in ('artist', 'team')`, `p.status = 'active'`];
  const params: string[] = [];
  if (q) {
    conditions.push(`((p.slug <> p.id and p.slug like ? escape '\\') or p.display_name like ? escape '\\')`);
    params.push(containsPattern(q), containsPattern(q));
  }
  if (cursor !== undefined) {
    conditions.push('p.id < ?');
    params.push(cursor);
  }
  const rows = await c.env.DB.prepare(
    `select p.id, p.kind, p.slug, p.display_name as name, count(distinct case when ${LISTED_RELEASE} then d.track_id end) as tracks
     from publishers p left join distributions d on d.publisher_id = p.id left join releases r on r.id = d.current_release_id
     where ${conditions.join(' and ')} group by p.id having tracks > 0
       or exists(select 1 from courses where owner_publisher_id=p.id and state='published' and visibility='public')
       or exists(select 1 from packages where owner_publisher_id=p.id and state='published' and visibility='public')
       or exists(select 1 from difficulty_tables where owner_publisher_id=p.id and state='published' and visibility='public')
     order by p.id desc limit ${limit + 1}`,
  )
    .bind(...params)
    .all<{ id: string; kind: PublisherKind; slug: string; name: string; tracks: number }>();
  const items = rows.results.slice(0, limit);
  const members = await teamMemberArtists(
    c,
    items.filter((row) => row.kind === 'team').map((row) => row.id),
  );
  return {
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
  manifestURL: string;
  publishedAt: string;
}

interface TrackRow {
  id: string;
  title: string;
  artist: string;
  genre: string | null;
  publisher_id: string;
  publisher_kind: PublisherKind;
  publisher_slug: string;
  publisher_name: string;
  distribution_id: string;
  release_id: string;
  revision: number;
  published_at: number;
  created_at: number;
}

const TRACK_SELECT = `select t.id, t.title, t.artist, t.genre, p.id as publisher_id, p.kind as publisher_kind,
    p.slug as publisher_slug, p.display_name as publisher_name, d.id as distribution_id, r.id as release_id,
    r.revision, r.published_at, t.created_at
  from tracks t join publishers p on p.id = t.publisher_id join distributions d on d.track_id = t.id
    join releases r on r.id = d.current_release_id`;

const publisherOf = (row: TrackRow): PublisherLink => ({
  id: row.publisher_id,
  kind: row.publisher_kind,
  slug: row.publisher_slug,
  name: row.publisher_name,
});

/**
 * Public tracks, newest first by when the track was created, as `GET /v0/tracks` finds them: `q` matches part of the
 * title, artist or genre after the stored normalization, and the cursor is the last item's creation time and track ID.
 */
export async function browseTracks(
  c: AppContext,
  query: Readonly<Record<string, string | undefined>>,
  limit = DEFAULT_PAGE_SIZE,
): Promise<{ items: TrackListing[]; nextCursor: string | null }> {
  const { q, cursor } = parseQuery(trackQuerySchema, query);
  const conditions = [
    LISTED_RELEASE,
    'not exists (select 1 from drafts ad where ad.id = r.draft_id and ad.add_on_release_id is not null)',
    `p.status = 'active'`,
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
    conditions.push('(t.created_at < ? or (t.created_at = ? and t.id < ?))');
    params.push(Number(time), Number(time), id);
  }
  const rows = await c.env.DB.prepare(
    `${TRACK_SELECT} where ${conditions.join(' and ')} order by t.created_at desc, t.id desc limit ${limit + 1}`,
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
      publisher: publisherOf(row),
      releaseId: row.release_id,
      manifestURL: releaseManifestURL(c, row.distribution_id, row.revision),
      publishedAt: new Date(row.published_at).toISOString(),
    })),
    nextCursor: rows.results.length > limit && last !== undefined ? `${last.created_at}.${last.id}` : null,
  };
}

/** A chart of a track's page, with what the Release's manifest says of it. */
export interface TrackChart {
  chartId: string;
  md5: string;
  /** The chart fingerprint the Scoreboard ranks the chart by (`bmfp0:…`). */
  chartFingerprint: string;
  sourcePath: string;
  title: string | null;
  subtitle: string | null;
  mode: string | null;
  difficulty: string | null;
  level: string | null;
  bpm: string | null;
}

export interface TrackRelease {
  id: string;
  distributionId: string;
  revision: number;
  manifestURL: string;
  publishedAt: string;
  charts: TrackChart[];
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

/** A public track with its charts (section 3.5); 404 when nothing of it is listed or its Publisher is suspended. */
export async function loadPublicTrack(c: AppContext, trackId: string): Promise<PublicTrack> {
  const rows = await c.env.DB.prepare(
    `${TRACK_SELECT} where t.id = ? and p.status = 'active' and ${LISTED_RELEASE}
      order by exists(select 1 from drafts ad where ad.id = r.draft_id and ad.add_on_release_id is not null),
        r.published_at, r.id`,
  )
    .bind(trackId)
    .all<TrackRow>();
  const [first] = rows.results;
  if (first === undefined) throw notFound('The track');
  const charts = await c.env.DB.prepare(
    `select rc.release_id, cr.chart_id, cr.md5, cr.chart_fingerprint, cr.metadata_json, rc.source_path
     from release_charts rc join chart_revisions cr on cr.id = rc.chart_revision_id
     where rc.release_id in (select value from json_each(?)) order by rc.source_path`,
  )
    .bind(JSON.stringify(rows.results.map((row) => row.release_id)))
    .all<{
      release_id: string;
      chart_id: string;
      md5: string;
      chart_fingerprint: string;
      metadata_json: string;
      source_path: string;
    }>();
  const archives = await releaseArchives(
    c,
    rows.results.map((row) => row.release_id),
  );
  const archiveOf = (releaseId: string) => archives.get(releaseId) ?? {};
  const chartsOf = (releaseId: string): TrackChart[] =>
    charts.results
      .filter((chart) => chart.release_id === releaseId)
      .map((chart) => {
        const metadata = JSON.parse(chart.metadata_json) as Record<string, unknown>;
        return {
          chartId: chart.chart_id,
          md5: chart.md5,
          chartFingerprint: chart.chart_fingerprint,
          sourcePath: chart.source_path,
          title: metadataLabel(metadata.title),
          subtitle: metadataLabel(metadata.subtitle),
          mode: metadataLabel(metadata.mode),
          difficulty: metadataLabel(metadata.difficulty),
          level: metadataLabel(metadata.level),
          bpm: metadataLabel(metadata.bpm),
        };
      });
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
      charts: chartsOf(row.release_id),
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
    .first<PublisherLink>();
  return row ?? undefined;
}

/** Whether the signed-in Account follows the target already; a guest or a visitor follows nothing. */
export async function isSubscribed(
  c: AppContext,
  actor: Actor | null,
  kind: SubscriptionKind,
  id: string,
): Promise<boolean> {
  if (actor === null || actor.anonymous) return false;
  const row = await c.env.DB.prepare(
    'select 1 from subscriptions where account_sub = ? and target_kind = ? and target_id = ?',
  )
    .bind(actor.sub, kind, id)
    .first();
  return row !== null;
}
