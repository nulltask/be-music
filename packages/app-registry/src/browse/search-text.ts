import { containsPattern } from '../publishers/publishers.ts';
import { trackSearchText } from '../releases/stamp.ts';

/**
 * The FTS5 tables that index a list's stored `search_text` (migrations/0017_search_fts.sql), but for `tracks_search`,
 * which `trackSearchCondition` reads.
 */
export type SearchIndex = 'packages_search' | 'courses_search' | 'difficulty_tables_search';

/** The shortest search the index answers: the trigram tokenizer indexes every run of three characters. */
export const MIN_INDEXED_SEARCH = 3;

/** The words of a search, each once: a row is found when its text holds every one of them, in any order. */
export function searchTerms(normalized: string): string[] {
  return [...new Set(normalized.split(/\s+/u).filter((term) => term !== ''))];
}

/** An FTS5 query that finds `text` anywhere in `search_text`: one phrase, its double quotes doubled. */
export function searchPhrase(text: string): string {
  return `search_text : "${text.replaceAll('"', '""')}"`;
}

/**
 * The condition that the row `alias` of a list holds every word of `normalized` (the search after the list's own
 * normalization, not empty) anywhere in its `search_text`, with its parameters in order. Words of three or more
 * characters go through the list's FTS5 index together; a shorter one, which no trigram covers, reads the stored text
 * with LIKE. Both match a word as a substring.
 */
export function searchTextCondition(
  alias: string,
  index: SearchIndex,
  normalized: string,
): { sql: string; params: string[] } {
  const indexed: string[] = [];
  const short: string[] = [];
  for (const term of searchTerms(normalized)) {
    // The tokenizer counts code points, not UTF-16 units: an emoji is one character to it.
    (Array.from(term).length >= MIN_INDEXED_SEARCH ? indexed : short).push(term);
  }
  const conditions = short.map(() => `${alias}.search_text like ? escape '\\'`);
  const params = short.map(containsPattern);
  if (indexed.length > 0) {
    conditions.unshift(`${alias}.id in (select id from ${index} where ${index} match ?)`);
    params.unshift(indexed.map(searchPhrase).join(' AND '));
  }
  return { sql: conditions.join(' and '), params };
}

/**
 * The Publishers whose handle or display name holds a word, given as one JSON parameter: the word as typed and as
 * normalized, since the names are stored as typed. A Team without a slug of its own has its ID there, which a search
 * does not match.
 */
const PUBLISHERS_NAMED = `select sp.id from publishers sp join json_each(?) word
  where (sp.slug <> sp.id and instr(lower(sp.slug), lower(word.value)) > 0)
    or instr(lower(sp.display_name), lower(word.value)) > 0`;

/**
 * The condition that the track `t` holds every word of the search `q`, with its parameters in order, or none for an
 * empty search. Each word may be in the track's `search_text`, as `searchTextCondition` finds it, or in the handle or
 * the display name of its Publisher. The names are read from the Publishers, so a search follows a rename at once.
 */
export function trackSearchCondition(q: string): { sql: string; params: string[] } | undefined {
  const conditions: string[] = [];
  const params: string[] = [];
  for (const word of new Set(q.split(/\s+/u))) {
    const text = trackSearchText({ title: word, artist: '' });
    if (text === '') continue;
    const names = JSON.stringify([...new Set([word, text])]);
    if (Array.from(text).length >= MIN_INDEXED_SEARCH) {
      // One list of IDs, not two conditions joined by `or`, which would read every track.
      conditions.push(`t.id in (select id from tracks_search where tracks_search match ?
        union all select id from tracks where publisher_id in (${PUBLISHERS_NAMED}))`);
      params.push(searchPhrase(text), names);
    } else {
      conditions.push(`(t.search_text like ? escape '\\' or t.publisher_id in (${PUBLISHERS_NAMED}))`);
      params.push(containsPattern(text), names);
    }
  }
  return conditions.length === 0 ? undefined : { sql: conditions.join(' and '), params };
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
