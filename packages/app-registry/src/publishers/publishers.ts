import { and, desc, eq, lt, sql, type SQL } from 'drizzle-orm';
import * as v from 'valibot';
import type { Database } from '../db/client.ts';
import { publishers, type PublisherKind } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';

/** What anyone may read of a Publisher. */
export interface PublisherView {
  id: string;
  kind: PublisherKind;
  slug: string;
  displayName: string;
}

export const publisherColumns = {
  id: publishers.id,
  kind: publishers.kind,
  slug: publishers.slug,
  displayName: publishers.displayName,
};

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** `?q=&cursor=&limit=` of a search: newest first by ID (UUID v7, so creation time), 50 by default, at most 100. */
export const searchQuerySchema = v.object({
  q: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(64))),
  cursor: v.optional(v.pipe(v.string(), v.uuid())),
  limit: v.optional(
    v.pipe(v.string(), v.regex(/^\d{1,3}$/), v.transform(Number), v.minValue(1), v.maxValue(MAX_PAGE_SIZE)),
  ),
});
export type SearchQuery = v.InferOutput<typeof searchQuerySchema>;

export function parseSearchQuery(query: Readonly<Record<string, string | undefined>>): SearchQuery {
  const result = v.safeParse(searchQuerySchema, query);
  if (!result.success) {
    throw new Problem(400, 'invalid-request', 'The search parameters are invalid.');
  }
  return result.output;
}

/**
 * A LIKE pattern matching `text` anywhere, with `%`, `_` and the escape character taken literally. Only for a text of a
 * few characters: D1 refuses a pattern over 50 bytes, so a search of any length uses `instr` instead.
 */
export function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** The conditions a public search of `kind` applies: active Publishers matching the query, after the cursor. */
export function searchConditions(kind: PublisherKind, query: SearchQuery): SQL | undefined {
  const conditions: (SQL | undefined)[] = [eq(publishers.kind, kind), eq(publishers.status, 'active')];
  if (query.q) {
    // A Team without a slug of its own has its ID there, which a search does not match. ASCII letters match in either
    // case, as with LIKE.
    conditions.push(
      sql`((${publishers.slug} <> ${publishers.id} and instr(lower(${publishers.slug}), lower(${query.q})) > 0) or instr(lower(${publishers.displayName}), lower(${query.q})) > 0)`,
    );
  }
  if (query.cursor) conditions.push(lt(publishers.id, query.cursor));
  return and(...conditions);
}

export const searchOrder = desc(publishers.id);

/** A page of `rows` fetched with one extra row: the page and the cursor of the next one, if any. */
export function page<Row extends { id: string }>(
  rows: Row[],
  limit: number,
): { items: Row[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? items.at(-1)!.id : null };
}

/** Whether `error` (or its cause, as drizzle wraps D1's) is a UNIQUE constraint violation. */
export function isUniqueViolation(error: unknown): boolean {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current.message.includes('UNIQUE constraint failed')) return true;
  }
  return false;
}

export async function loadPublisher(db: Database, id: string): Promise<PublisherView | undefined> {
  const [row] = await db
    .select(publisherColumns)
    .from(publishers)
    .where(and(eq(publishers.id, id), eq(publishers.status, 'active')));
  return row;
}
