import * as v from 'valibot';
import type { CatalogEntry } from '@be-music/registry-schema';
import {
  catalogEntryOf,
  fillLegacyChartSummaries,
  LISTED_COLUMNS,
  LISTED_RELEASE,
  type CatalogContext,
  type ListedRow,
} from '../catalogs/build.ts';
import { Problem } from '../http/problem.ts';
import { issuerOf } from '../prepare/run.ts';

/*
 * What Be-Music Play's "Discover the Registry" folder lists (docs/registry-spec.md section 3.5): the newest public
 * releases, and the Packages the operator picked as a starter set. Playing from either adds nothing to a library.
 */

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
  nextCursor: string | null;
}

/**
 * The tracks whose current Release came out most recently, newest first, as catalog entries (`GET /v0/discover/new`).
 * It lists what the track search lists (`GET /v0/tracks`) in the same order: public, published, not held, not an
 * add-on, by an active Publisher.
 */
export async function newestReleases(
  ctx: CatalogContext,
  query: Readonly<Record<string, string | undefined>>,
): Promise<NewestPage> {
  const parsed = v.safeParse(newestQuerySchema, query);
  if (!parsed.success) throw new Problem(400, 'invalid-request', 'The list parameters are invalid.');
  const { cursor, limit = NEWEST_PAGE_SIZE } = parsed.output;
  const conditions = [
    LISTED_RELEASE,
    "p.status = 'active'",
    'not exists (select 1 from drafts ad where ad.id = r.draft_id and ad.add_on_release_id is not null)',
  ];
  const params: (string | number)[] = [];
  if (cursor !== undefined) {
    const [time, id] = cursor.split('.') as [string, string];
    conditions.push('(r.published_at < ? or (r.published_at = ? and r.id < ?))');
    params.push(Number(time), Number(time), id);
  }
  const rows = await ctx.env.DB.prepare(
    `select ${LISTED_COLUMNS}, r.published_at
     from tracks t join distributions d on d.track_id = t.id join releases r on r.id = d.current_release_id
       join publishers p on p.id = d.publisher_id
     where ${conditions.join(' and ')} order by r.published_at desc, r.id desc limit ${limit + 1}`,
  )
    .bind(...params)
    .all<ListedRow & { published_at: number }>();
  const listed = rows.results.slice(0, limit);
  await fillLegacyChartSummaries(ctx, listed);
  const last = listed.at(-1);
  return {
    issuer: issuerOf(ctx.env.PUBLIC_ORIGIN),
    entries: listed.map((row) => catalogEntryOf(ctx.env, row)),
    nextCursor: rows.results.length > limit && last !== undefined ? `${last.published_at}.${last.release_id}` : null,
  };
}

/** A Package of the starter set: its name and the catalog Be-Music Play reads its charts from. */
export interface StarterPackage {
  id: string;
  name: string;
  catalogURL: string;
}

/**
 * The starter set (`GET /v0/discover/starter`): the Packages `STARTER_PACKAGES` names, by slug or ID and in that
 * order, that are published, not private and owned by an active Publisher. Empty when it names none.
 */
export async function starterPackages(ctx: CatalogContext, origin: string): Promise<StarterPackage[]> {
  const names = parseStarterPackages(ctx.env.STARTER_PACKAGES);
  if (names.length === 0) return [];
  const rows = await ctx.env.DB.prepare(
    `select c.id, c.slug, c.title from packages c join publishers p on p.id = c.owner_publisher_id
     where (c.id in (select value from json_each(?1)) or c.slug in (select value from json_each(?1)))
       and c.state = 'published' and c.visibility <> 'private' and c.current_edition_id is not null
       and p.status = 'active'`,
  )
    .bind(JSON.stringify(names))
    .all<{ id: string; slug: string; title: string }>();
  const byName = new Map(rows.results.flatMap((row) => [[row.id, row] as const, [row.slug, row] as const]));
  const seen = new Set<string>();
  return names.flatMap((name) => {
    const row = byName.get(name);
    if (row === undefined || seen.has(row.id)) return [];
    seen.add(row.id);
    return [{ id: row.id, name: row.title, catalogURL: new URL(`/v0/catalogs/package/${row.id}`, origin).href }];
  });
}

/** The slugs or IDs `STARTER_PACKAGES` lists, comma- or space-separated, blanks left out. */
export function parseStarterPackages(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[\s,]+/u)
    .map((name) => name.trim())
    .filter((name) => name !== '');
}
