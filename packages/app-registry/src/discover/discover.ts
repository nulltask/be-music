import * as v from 'valibot';
import type { CatalogEntry } from '@be-music/registry-schema';
import {
  catalogEntryOf,
  LISTED_COLUMNS,
  LISTED_RELEASE,
  type CatalogContext,
  type ListedRow,
} from '../catalogs/build.ts';
import type { AppContext } from '../context.ts';
import { Problem } from '../http/problem.ts';
import { searchPackages } from '../packages/packages.ts';
import { issuerOf } from '../prepare/run.ts';
import { parseSearchQuery } from '../publishers/publishers.ts';
import type { Row } from '../db/rows.ts';

/*
 * What Be-Music Play's "Be-Music Registry" folder lists (docs/registry-spec.md section 3.5): the public Packages and
 * the newest public releases. Playing from either adds nothing to a library. The player reads both each time it is
 * opened, so neither counts against the search rate limit (src/http/rate-limit.ts).
 */

// Check both sides of the read so a concurrent publication cannot mix two generations.
async function discoveryPage<T extends { nextCursor: string | null }>(
  env: CatalogContext['env'],
  feed: 'new' | 'packages',
  query: Readonly<Record<string, string | undefined>>,
  read: (position: string | undefined) => Promise<T>,
): Promise<T & { snapshotId: string }> {
  const { cursor, snapshotId } = query;
  const generation = () =>
    env.DB.prepare('select token from discovery_generations where feed = ?').bind(feed).first<string>('token');
  const before = await generation();
  const changed = () => new Problem(409, 'catalog-changed', 'Refresh Discover to read the updated list.');
  const parts = cursor?.match(/^([0-9a-f.-]+)~([0-9a-f]{32})$/);
  if (!before || (snapshotId !== undefined && snapshotId !== before) || (parts && parts[2] !== before)) throw changed();
  if (cursor && !parts && /^(?:\d{1,16}\.)?[0-9a-f-]{36}$/.test(cursor)) throw changed();
  const page = await read(parts?.[1] ?? cursor);
  if ((await generation()) !== before) throw changed();
  if (page.nextCursor !== null) page.nextCursor += '~' + before;
  return { ...page, snapshotId: before };
}

/** Releases per page of the newest list, unless the request asks for fewer. */
export const NEWEST_PAGE_SIZE = 50;

const newestQuerySchema = v.object({
  cursor: v.optional(v.pipe(v.string(), v.regex(/^\d{1,16}\.[0-9a-f-]{36}$/))),
  limit: v.optional(
    v.pipe(v.string(), v.regex(/^\d{1,3}$/), v.transform(Number), v.minValue(1), v.maxValue(NEWEST_PAGE_SIZE)),
  ),
});

/** A page of the newest list: catalog entries, newest first, and the cursor of the next page. */
export interface NewestPage {
  issuer: string;
  entries: CatalogEntry[];
  /** The UTC year each Release was published on the Registry, by Release ID. */
  publicationYears: Record<string, number>;
  /** The tracks' genres by Release ID, apart from the entries, whose format has none. A track without one is left out. */
  genres: Record<string, string>;
  /** The UTC year its chart files last changed (`releases.files_modified_at`); a Release without the time is left out. */
  filesModifiedYears: Record<string, number>;
  snapshotId: string;
  nextCursor: string | null;
}

/** The UTC year of each row's time, by Release ID, for the rows that have one. */
const yearsOf = <T extends Pick<ListedRow, 'release_id'>>(rows: readonly T[], timeOf: (row: T) => number | null) =>
  Object.fromEntries(
    rows.flatMap((row) => {
      const time = timeOf(row);
      return time === null ? [] : [[row.release_id, new Date(time).getUTCFullYear()]];
    }),
  ) as Record<string, number>;

/**
 * The tracks whose current Release came out most recently, newest first, as catalog entries (`GET /v0/discover/new`).
 * It lists what the track search lists (`GET /v0/tracks`) in the same order: public, published, not held, not an
 * add-on, by an active Publisher.
 */
export async function newestReleases(
  ctx: CatalogContext,
  query: Readonly<Record<string, string | undefined>>,
): Promise<NewestPage> {
  return discoveryPage(ctx.env, 'new', query, async (position) => {
    const parsed = v.safeParse(newestQuerySchema, { ...query, cursor: position });
    if (!parsed.success) throw new Problem(400, 'invalid-request', 'The list parameters are invalid.');
    const { cursor, limit = NEWEST_PAGE_SIZE } = parsed.output;
    const conditions = [
      LISTED_RELEASE,
      'not exists (select 1 from drafts ad where ad.id = r.draft_id and ad.add_on_release_id is not null)',
    ];
    const params: (string | number)[] = [];
    if (cursor !== undefined) {
      const [time, id] = cursor.split('.') as [string, string];
      conditions.push('(r.published_at < ? or (r.published_at = ? and r.id < ?))');
      params.push(Number(time), Number(time), id);
    }
    const rows = await ctx.env.DB.prepare(
      `select ${LISTED_COLUMNS}, t.genre, r.published_at, r.files_modified_at
     from tracks t join distributions d on d.track_id = t.id join releases r on r.id = d.current_release_id
       join publishers p on p.id = d.publisher_id
     where ${conditions.join(' and ')} order by r.published_at desc, r.id desc limit ${limit + 1}`,
    )
      .bind(...params)
      .all<ListedRow & Row<'releases', 'published_at' | 'files_modified_at'> & Row<'tracks', 'genre'>>();
    const listed = rows.results.slice(0, limit);
    const last = listed.at(-1);
    const entries = listed.map((row) => catalogEntryOf(ctx.env, row));
    return {
      issuer: issuerOf(ctx.env.PUBLIC_ORIGIN),
      entries,
      publicationYears: yearsOf(listed, (row) => row.published_at),
      filesModifiedYears: yearsOf(listed, (row) => row.files_modified_at),
      genres: Object.fromEntries(listed.flatMap((row) => (row.genre ? [[row.release_id, row.genre]] : []))),
      nextCursor: rows.results.length > limit && last !== undefined ? `${last.published_at}.${last.release_id}` : null,
    };
  });
}

/** A page of the public Packages: what the player lists a folder of, and the cursor of the next page. */
export interface PackagesPage {
  items: { id: string; title: string; owner: { name: string }; catalogURL: string; event?: true }[];
  snapshotId: string;
  nextCursor: string | null;
}

/**
 * The public, published Packages, newest first (`GET /v0/discover/packages`): those the Package search lists
 * (`GET /v0/packages`), in the same order, each with the catalog its charts are read from.
 */
export async function offeredPackages(
  c: AppContext,
  query: Readonly<Record<string, string | undefined>>,
): Promise<PackagesPage> {
  return discoveryPage(c.env, 'packages', query, async (cursor) => {
    const page = await searchPackages(c, parseSearchQuery({ cursor, limit: query.limit }));
    const events = new Set(c.env.DISCOVERY_EVENT_PACKAGES?.split(',').map((value) => value.trim()));
    return {
      items: page.items.flatMap(({ id, title, owner, catalogURL }) =>
        catalogURL === null
          ? []
          : [
              {
                id,
                title,
                owner: { name: owner.name },
                catalogURL,
                ...(events.has(id) ? { event: true as const } : {}),
              },
            ],
      ),
      nextCursor: page.nextCursor,
    };
  });
}
