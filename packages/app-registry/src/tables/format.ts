// A difficulty table as the Registry keeps and serves it (docs/registry-spec.md section 3.7): the de facto format
// beatoraja and Be-Music Play read from a URL, an HTML page with `<meta name="bmstable">`, its `header.json` and the
// `data.json` that header names.
import { canonicalizeJSONValue, sha256Hex } from '@be-music/chart-model';
import * as v from 'valibot';
import { TABLE_VISIBILITIES } from '../db/schema.ts';

/** The most charts one table lists; a draft is replaced whole, in one statement. */
export const MAX_TABLE_ENTRIES = 2000;
export const MAX_TABLE_COURSES = 50;

const text = (max: number) => v.pipe(v.string(), v.trim(), v.maxLength(max));
const optionalText = (max: number) => v.optional(v.pipe(text(max), v.minLength(1)));
const hex = (length: number) => v.pipe(v.string(), v.toLowerCase(), v.regex(new RegExp(`^[0-9a-f]{${length}}$`)));
/** Source and add-on URLs are user input the Registry never fetches; only HTTPS is kept. */
const httpsURL = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(2000), v.url(), v.startsWith('https://')));

export const tableEntrySchema = v.strictObject({
  md5: hex(32),
  sha256: v.optional(hex(64)),
  level: v.pipe(text(16), v.minLength(1)),
  title: optionalText(300),
  artist: optionalText(300),
  url: httpsURL,
  urlDiff: httpsURL,
  comment: optionalText(500),
  /** A published, public Registry Release delivering this chart; its public page becomes `url` when none is given. */
  releaseId: v.optional(v.pipe(v.string(), v.uuid())),
});

export type TableEntry = v.InferOutput<typeof tableEntrySchema>;

export const tableMetadataSchema = v.strictObject({
  name: v.pipe(text(200), v.minLength(1)),
  /** Shown before each level, as `★` in `★12`. */
  symbol: v.pipe(text(8), v.minLength(1)),
  visibility: v.picklist(TABLE_VISIBILITIES),
  /** The order of the levels, when it is not the order they first appear in. */
  levelOrder: v.pipe(v.array(v.pipe(text(16), v.minLength(1))), v.maxLength(100)),
  /** Published Registry Courses the header lists, in order. */
  courseIds: v.pipe(v.array(v.pipe(v.string(), v.uuid())), v.maxLength(MAX_TABLE_COURSES)),
});

export type TableMetadata = v.InferOutput<typeof tableMetadataSchema>;

/** One `data.json` element, with the Registry's own link to a Release kept beside it (never served). */
export interface StoredTableEntry {
  md5: string;
  sha256?: string;
  level: string;
  title?: string;
  artist?: string;
  url?: string;
  url_diff?: string;
  comment?: string;
  releaseId?: string;
}

/** A `data.json` element as the table format writes it (`url_diff`), from an entry. */
export function storedEntry(entry: TableEntry): StoredTableEntry {
  return {
    md5: entry.md5,
    ...(entry.sha256 === undefined ? {} : { sha256: entry.sha256 }),
    level: entry.level,
    ...(entry.title === undefined ? {} : { title: entry.title }),
    ...(entry.artist === undefined ? {} : { artist: entry.artist }),
    ...(entry.url === undefined ? {} : { url: entry.url }),
    ...(entry.urlDiff === undefined ? {} : { url_diff: entry.urlDiff }),
    ...(entry.comment === undefined ? {} : { comment: entry.comment }),
    ...(entry.releaseId === undefined ? {} : { releaseId: entry.releaseId }),
  };
}

/**
 * The served `data.json`: every entry but those linking a Release that is no longer listed (taken down, held, made
 * private or unlisted), without the Registry's link.
 */
export function servedEntries(
  entries: readonly StoredTableEntry[],
  listedReleases: ReadonlySet<string>,
): Omit<StoredTableEntry, 'releaseId'>[] {
  return entries
    .filter((entry) => entry.releaseId === undefined || listedReleases.has(entry.releaseId))
    .map(({ releaseId: _releaseId, ...entry }) => entry);
}

/** A table's `header.json`: its name, symbol, `data_url` beside it, level order and courses. */
export function tableHeader(
  metadata: Pick<TableMetadata, 'name' | 'symbol' | 'levelOrder'>,
  courses: readonly Record<string, unknown>[],
): Record<string, unknown> {
  return {
    name: metadata.name,
    symbol: metadata.symbol,
    data_url: 'data.json',
    ...(metadata.levelOrder.length === 0 ? {} : { level_order: [...metadata.levelOrder] }),
    ...(courses.length === 0 ? {} : { course: [courses.map((course) => ({ ...course }))] }),
  };
}

/** The digest of a publication: the SHA-256 of its header and data under RFC 8785. */
export const tableDigest = (header: unknown, entries: readonly StoredTableEntry[]) =>
  sha256Hex(canonicalizeJSONValue({ header, entries } as never));

/** The levels in the order a page shows them: the table's level order, then the others as they first appear. */
export function orderedLevels(levelOrder: readonly string[], entries: readonly { level: string }[]): string[] {
  const others = new Set(entries.map((entry) => entry.level));
  for (const level of levelOrder) others.delete(level);
  return [...levelOrder, ...others];
}

/** The entries of `added` for charts `listed` does not have, by MD5. */
export function entriesNotListed<E extends { md5: string }>(
  listed: readonly { md5: string }[],
  added: readonly E[],
): E[] {
  const known = new Set(listed.map((entry) => entry.md5));
  return added.filter((entry) => !known.has(entry.md5));
}

/** The columns of the edit page's tab-separated entries, in order. */
export const TABLE_TSV_COLUMNS = [
  'level',
  'md5',
  'sha256',
  'title',
  'artist',
  'url',
  'urlDiff',
  'comment',
  'releaseId',
] as const;

/**
 * Entries from tab-separated lines in {@link TABLE_TSV_COLUMNS} order; empty cells are left out and blank lines
 * skipped. The result is checked by {@link tableEntrySchema} as an API body is.
 */
export function parseTableTSV(text: string): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const cells = line.split('\t');
    const row: Record<string, string> = {};
    for (const [index, column] of TABLE_TSV_COLUMNS.entries()) {
      const cell = cells[index]?.trim() ?? '';
      if (cell !== '') row[column] = cell;
    }
    rows.push(row);
  }
  return rows;
}

/** The tab-separated lines {@link parseTableTSV} reads back; tabs and line breaks inside a cell become spaces. */
export const tableTSV = (entries: readonly TableEntry[]) =>
  entries
    .map((entry) =>
      TABLE_TSV_COLUMNS.map((column) => (entry[column] ?? '').replace(/[\t\r\n]+/g, ' '))
        .join('\t')
        .replace(/\t+$/, ''),
    )
    .join('\n');
