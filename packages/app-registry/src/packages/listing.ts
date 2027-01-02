import { LISTED_RELEASE } from '../catalogs/build.ts';
import { searchTextCondition } from '../browse/search-text.ts';
import type { Actor, AppContext } from '../context.ts';
import { publisherAllows, readerSub, readsStudioOf, type StudioReader } from '../drafts/access.ts';
import { pageInfo, parseListCursor, type ListCursor, type PageInfo } from '../http/list-page.ts';
import { notFound } from '../http/problem.ts';
import { trackSearchText } from '../releases/stamp.ts';
import { entryAllowed } from './rules.ts';
import { PACKAGE_SELECT, packageView, isPubliclyReadable, type PackageRow, type PackageView } from './packages.ts';
import type { Cell, Row } from '../db/rows.ts';

/** Packages one page of the author's list shows at most; the newest first. */
export const PACKAGES_PER_PAGE = 200;

/** A Package as its author manages it. */
export interface MyPackage extends PackageView {
  /** How many tracks its latest Edition lists while published, or its draft otherwise. */
  tracks: number;
}

/** One page of the author's Packages. */
export interface MyPackagePage extends PageInfo {
  packages: MyPackage[];
  /** How many were taken down, whether the list shows them or not. */
  takenDown: number;
}

/**
 * The Packages of the Publishers the Account (?1) may author for, or of one (?2), which a moderator (no ?1) names. Those
 * that were taken down are left out unless ?3 is 1.
 */
const MY_PACKAGES = `with found as (
    select c.id, c.created_at, c.updated_at, c.state from packages c join publishers p on p.id = c.owner_publisher_id
    where p.status = 'active' and (?2 is null or c.owner_publisher_id = ?2)
      and ${readsStudioOf('c.owner_publisher_id', '?1', '?2')}
  ), mine as (select id, created_at, updated_at from found where state <> 'yanked' or ?3 = 1)`;

/** The Packages of the CTE `page`, and how many tracks each has. */
const PAGE_ROWS = `${PACKAGE_SELECT} where c.id in (select id from page)`;
const PAGE_TRACKS = `select c.id, case when c.state = 'published'
      then (select count(*) from package_entries e where e.edition_id = c.current_edition_id)
      else (select count(*) from package_draft_entries e where e.package_id = c.id) end as tracks
  from page join packages c on c.id = page.id`;

function myPackages(
  c: AppContext,
  rows: readonly PackageRow[],
  entries: readonly { id: string; tracks: number }[],
): MyPackage[] {
  const tracks = new Map(entries.map((entry) => [entry.id, entry.tracks]));
  return rows.map((row) => ({ ...packageView(c, row), tracks: tracks.get(row.id) ?? 0 }));
}

/**
 * The last changed of all the Publisher's Packages, at most `limit`, and how many it has (Studio's overview). Like the
 * list, it leaves out those that were taken down unless `takenDown` asks for them.
 */
export async function packageOverview(
  c: AppContext,
  reader: StudioReader,
  publisherId: string,
  limit: number,
  takenDown = false,
): Promise<{ total: number; recent: MyPackage[] }> {
  const db = c.env.DB;
  const scope = [readerSub(reader), publisherId, takenDown ? 1 : 0] as const;
  const page = `${MY_PACKAGES}, page as (select * from mine order by updated_at desc, id desc limit ?4)`;
  const [listed, entries, counted] = (await db.batch([
    db.prepare(`${page} ${PAGE_ROWS} order by c.updated_at desc, c.id desc`).bind(...scope, limit),
    db.prepare(`${page} ${PAGE_TRACKS}`).bind(...scope, limit),
    db.prepare(`${MY_PACKAGES} select count(*) as total from mine`).bind(...scope),
  ])) as [D1Result<PackageRow>, D1Result<{ id: string; tracks: number }>, D1Result<{ total: number }>];
  return {
    total: counted.results[0]?.total ?? 0,
    recent: myPackages(c, listed.results, entries.results),
  };
}

/**
 * The Packages the Account may author, newest first (the author pages): the page that `cursor` starts, or the first
 * one. A cursor that nothing follows leads to the first page. Packages that were taken down are left out unless
 * `takenDown` asks for them.
 */
export async function listMyPackages(
  c: AppContext,
  reader: StudioReader,
  options: { publisherId?: string | undefined; cursor?: string | undefined; takenDown?: boolean | undefined } = {},
): Promise<MyPackagePage> {
  const db = c.env.DB;
  const after = parseListCursor(options.cursor);
  const scope = [readerSub(reader), options.publisherId ?? null, options.takenDown === true ? 1 : 0] as const;
  const from = [after?.time ?? null, after?.id ?? null] as const;
  const page = `${MY_PACKAGES}, page as (
      select * from mine where ?4 is null or (created_at, id) < (?4, ?5)
      order by created_at desc, id desc limit ${PACKAGES_PER_PAGE}
    )`;
  const [listed, entries, counted] = (await db.batch([
    db.prepare(`${page} ${PAGE_ROWS} order by c.created_at desc, c.id desc`).bind(...scope, ...from),
    db.prepare(`${page} ${PAGE_TRACKS}`).bind(...scope, ...from),
    // The Packages of the pages before this one, the cursor's own among them.
    db
      .prepare(
        `${MY_PACKAGES} select count(*) as total,
           count(*) filter (where ?4 is not null and (created_at, id) >= (?4, ?5)) as skipped,
           (select count(*) from found where state = 'yanked') as taken_down from mine`,
      )
      .bind(...scope, ...from),
  ])) as [
    D1Result<PackageRow>,
    D1Result<{ id: string; tracks: number }>,
    D1Result<{ total: number; skipped: number; taken_down: number }>,
  ];
  const rows = listed.results;
  if (rows.length === 0 && after !== undefined) return listMyPackages(c, reader, { ...options, cursor: undefined });
  const { total, skipped, taken_down: takenDown } = counted.results[0] ?? { total: 0, skipped: 0, taken_down: 0 };
  const previous =
    skipped > PACKAGES_PER_PAGE
      ? await db
          .prepare(
            `${MY_PACKAGES} select id, created_at as time from mine where (created_at, id) >= (?4, ?5)
             order by created_at, id limit 1 offset ${PACKAGES_PER_PAGE}`,
          )
          .bind(...scope, ...from)
          .first<ListCursor>()
      : null;
  const last = rows.at(-1);
  return {
    packages: myPackages(c, rows, entries.results),
    takenDown,
    ...pageInfo({
      size: PACKAGES_PER_PAGE,
      total,
      skipped,
      shown: rows.length,
      paged: after !== undefined,
      previous,
      last: last && { time: last.created_at, id: last.id },
    }),
  };
}

/** A Package by its slug, if anyone may read it or the actor may edit it; 404 otherwise. */
export async function loadPackageBySlug(c: AppContext, actor: Actor | null, slug: string) {
  const row = await c.env.DB.prepare(`${PACKAGE_SELECT} where c.slug = ?`).bind(slug).first<PackageRow>();
  const editable =
    row !== null && actor !== null && (await publisherAllows(c, actor, row.owner_publisher_id, 'author')) !== undefined;
  if (row === null || !(isPubliclyReadable(row) || editable)) throw notFound('The Package');
  return { package: packageView(c, row), editable };
}

/** What the author pages show of a Release: its Track, revision, Publisher and state. */
export interface ReleaseSummary {
  id: string;
  title: string;
  artist: string;
  revision: number;
  publisherName: string;
  publisherKind: 'artist' | 'team';
  publisherSlug: string;
  visibility: 'public' | 'unlisted' | 'private';
  state: 'published' | 'yanked';
  held: boolean;
}

type SummaryRow = Row<'releases', 'id' | 'revision' | 'visibility' | 'state' | 'held_at'> &
  Row<'tracks', 'title' | 'artist'> & {
    publisher_name: Cell<'publishers', 'display_name'>;
    publisher_kind: Cell<'publishers', 'kind'>;
    publisher_slug: Cell<'publishers', 'slug'>;
  };

const SUMMARY_SELECT = `select r.id, t.title, t.artist, r.revision, p.display_name as publisher_name,p.kind as publisher_kind,p.slug as publisher_slug, r.visibility,
    r.state, r.held_at
  from releases r join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id
    join publishers p on p.id = d.publisher_id`;

const summaryOf = (row: SummaryRow): ReleaseSummary => ({
  id: row.id,
  title: row.title,
  artist: row.artist,
  revision: row.revision,
  publisherName: row.publisher_name,
  publisherKind: row.publisher_kind,
  publisherSlug: row.publisher_slug,
  visibility: row.visibility,
  state: row.state,
  held: row.held_at !== null,
});

/** Summaries of the given Releases, by ID; an unknown ID is left out. */
export async function releaseSummaries(c: AppContext, ids: readonly string[]): Promise<Map<string, ReleaseSummary>> {
  if (ids.length === 0) return new Map();
  const rows = await c.env.DB.prepare(`${SUMMARY_SELECT} where r.id in (select value from json_each(?))`)
    .bind(JSON.stringify(ids))
    .all<SummaryRow>();
  return new Map(rows.results.map((row) => [row.id, summaryOf(row)]));
}

/** Why a selected track cannot go into a new Package of its owner. */
export type PackageBlocker = 'taken-down' | 'held' | 'private' | 'unavailable';

/** A selected track, as the form that makes a Package of it lists it. */
export interface PackageCandidate {
  releaseId: string;
  title: string;
  artist: string;
  visibility: ReleaseSummary['visibility'];
  blocker: PackageBlocker | null;
  /** Whether a public Package may list it, too, not only an unlisted or a private one. */
  inPublic: boolean;
}

/**
 * The Releases among `ids` that `publisherId` distributes, in the order given, and whether a new Package of that
 * Publisher may list each. Anyone else's are left out, as the reader may not know of them.
 */
export async function packageCandidates(
  c: AppContext,
  publisherId: string,
  ids: readonly string[],
): Promise<PackageCandidate[]> {
  if (ids.length === 0) return [];
  const allowedIn = (visibility: 'public' | 'unlisted') =>
    entryAllowed({ release: 'r', packageId: 'null', visibility: `'${visibility}'`, ownerPublisherId: '?2' });
  const rows = await c.env.DB.prepare(
    `select r.id, t.title, t.artist, r.visibility, r.state, r.held_at,
       ${allowedIn('public')} as in_public, ${allowedIn('unlisted')} as in_unlisted
     from json_each(?1) j join releases r on r.id = j.value join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id
     where d.publisher_id = ?2 order by j.key`,
  )
    .bind(JSON.stringify(ids), publisherId)
    .all<
      Row<'releases', 'id' | 'visibility' | 'state' | 'held_at'> &
        Row<'tracks', 'title' | 'artist'> & { in_public: number; in_unlisted: number }
    >();
  const blockerOf = (row: (typeof rows.results)[number]): PackageBlocker | null => {
    if (row.in_unlisted === 1) return null;
    if (row.state !== 'published') return 'taken-down';
    if (row.held_at !== null) return 'held';
    return row.visibility === 'private' ? 'private' : 'unavailable';
  };
  return rows.results.map((row) => ({
    releaseId: row.id,
    title: row.title,
    artist: row.artist,
    visibility: row.visibility,
    blocker: blockerOf(row),
    inPublic: row.in_public === 1,
  }));
}

/** A Package selected tracks can go into, as its draft stands. */
export interface PackageTarget {
  id: string;
  title: string;
  /** Its draft's, which decides what it may list. */
  visibility: PackageView['visibility'];
  tracks: number;
}

/**
 * The Packages of `publisherId` and what their drafts hold, the last changed first, without those taken down. The caller
 * checks who asks.
 */
export async function packageTargets(c: AppContext, publisherId: string): Promise<PackageTarget[]> {
  const rows = await c.env.DB.prepare(
    `select d.package_id as id, json_extract(d.metadata_json, '$.title') as title,
       json_extract(d.metadata_json, '$.visibility') as visibility,
       (select count(*) from package_draft_entries e where e.package_id = d.package_id) as tracks
     from packages c join package_drafts d on d.package_id = c.id
     where c.owner_publisher_id = ? and c.state <> 'yanked' order by d.updated_at desc, c.id desc limit ${PACKAGES_PER_PAGE}`,
  )
    .bind(publisherId)
    .all<PackageTarget>();
  return rows.results;
}

/** The latest published, not private Release of each of a Publisher's Distributions: what it can add to its own. */
export async function ownReleaseCandidates(c: AppContext, publisherId: string): Promise<ReleaseSummary[]> {
  const rows = await c.env.DB.prepare(
    `${SUMMARY_SELECT} where d.publisher_id = ? and r.id = d.current_release_id and r.state = 'published'
       and r.visibility <> 'private' and r.held_at is null
     order by t.title, r.id limit 500`,
  )
    .bind(publisherId)
    .all<SummaryRow>();
  return rows.results.map(summaryOf);
}

/**
 * Releases to suggest for a Package's entries as an author types: the current Release of the tracks anyone can
 * find whose title or artist holds `q`, newest first. Nothing for an empty search.
 */
export async function suggestReleases(c: AppContext, q: string, limit = 8): Promise<ReleaseSummary[]> {
  const normalized = trackSearchText({ title: q, artist: '' });
  if (normalized === '') return [];
  const search = searchTextCondition('t', 'tracks_search', normalized);
  const rows = await c.env.DB.prepare(
    `${SUMMARY_SELECT} where r.id = d.current_release_id and ${LISTED_RELEASE}
       and ${search.sql}
     order by r.published_at desc, r.id desc limit ?`,
  )
    .bind(search.param, limit)
    .all<SummaryRow>();
  return rows.results.map(summaryOf);
}

/** A public Publisher page's subject: an active Artist or Team by its slug. */
export async function loadPublisherBySlug(c: AppContext, kind: 'artist' | 'team', slug: string) {
  const row = await c.env.DB.prepare(
    `select id, display_name from publishers where kind = ? and slug = ? and status = 'active'`,
  )
    .bind(kind, slug)
    .first<Row<'publishers', 'id' | 'display_name'>>();
  if (row === null) throw notFound(kind === 'artist' ? 'The Artist' : 'The Team');
  return { id: row.id, name: row.display_name };
}

/** A Release a published Package lists now, as its row in the Package list offers it for download. */
export interface PackageListedRelease {
  releaseId: string;
  title: string;
}

/**
 * The Releases each of `packageIds` lists in its latest Edition and may list now (section 3.4), in the Edition's
 * order: one query for a whole page of the Package list.
 */
export async function packageListedReleases(
  c: AppContext,
  packageIds: readonly string[],
): Promise<Map<string, PackageListedRelease[]>> {
  const listed = new Map<string, PackageListedRelease[]>();
  if (packageIds.length === 0) return listed;
  const allowed = entryAllowed({
    release: 'r',
    packageId: 'c.id',
    visibility: 'c.visibility',
    ownerPublisherId: 'c.owner_publisher_id',
  });
  const rows = await c.env.DB.prepare(
    `select c.id as package_id, r.id as release_id, t.title
     from packages c join package_entries e on e.edition_id = c.current_edition_id
       join releases r on r.id = e.release_id join distributions d on d.id = r.distribution_id
       join tracks t on t.id = d.track_id
     where c.id in (select value from json_each(?)) and c.state = 'published' and ${allowed}
     order by c.id, e.position`,
  )
    .bind(JSON.stringify(packageIds))
    .all<Row<'tracks', 'title'> & { package_id: Cell<'packages', 'id'>; release_id: Cell<'releases', 'id'> }>();
  for (const row of rows.results) {
    const releases = listed.get(row.package_id) ?? [];
    releases.push({ releaseId: row.release_id, title: row.title });
    listed.set(row.package_id, releases);
  }
  return listed;
}
