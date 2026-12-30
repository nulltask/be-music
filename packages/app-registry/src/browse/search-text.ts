import { containsPattern } from '../publishers/publishers.ts';

/** The lists with a stored `search_text` and the FTS5 table that indexes it (migrations/0017_search_fts.sql). */
export type SearchIndex = 'tracks_search' | 'packages_search' | 'courses_search' | 'difficulty_tables_search';

/** The shortest search the index answers: the trigram tokenizer indexes every run of three characters. */
export const MIN_INDEXED_SEARCH = 3;

/** An FTS5 query that finds `text` anywhere in `search_text`: one phrase, its double quotes doubled. */
export function searchPhrase(text: string): string {
  return `search_text : "${text.replaceAll('"', '""')}"`;
}

/**
 * The condition that the row `alias` of a list holds `normalized` (the search after the list's own normalization)
 * anywhere in its `search_text`, with its one parameter. A search of three or more characters goes through the list's
 * FTS5 index; a shorter one, which no trigram covers, reads the stored text with LIKE. Both find the same rows.
 */
export function searchTextCondition(
  alias: string,
  index: SearchIndex,
  normalized: string,
): { sql: string; param: string } {
  // The tokenizer counts code points, not UTF-16 units: an emoji is one character to it.
  if (Array.from(normalized).length >= MIN_INDEXED_SEARCH) {
    return { sql: `${alias}.id in (select id from ${index} where ${index} match ?)`, param: searchPhrase(normalized) };
  }
  return { sql: `${alias}.search_text like ? escape '\\'`, param: containsPattern(normalized) };
}

/** Reuse the first page size when it covers every match. Later pages pass undefined. */
export async function searchTotal(
  db: D1Database,
  sql: string,
  params: (string | number)[],
  fetched: number | undefined,
  limit: number,
) {
  if (fetched !== undefined && fetched <= limit) return fetched;
  const result = await db
    .prepare(`select count(*) as total from (${sql})`)
    .bind(...params)
    .first<{ total: number }>();
  if (!result) throw new Error('Missing search count');
  return result.total;
}
