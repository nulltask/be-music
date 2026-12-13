import { resolveTableHeaderURL } from '@be-music/player-engine/course';
import { sql } from 'drizzle-orm';
import { BMS_SEARCH_USER_AGENT } from '../chartsets/bms-search.ts';
import type { Database } from '../db/client.ts';
import { difficultyTable } from '../db/schema.ts';
import {
  parseDifficultyTableData,
  parseDifficultyTableHeader,
  type DifficultyTableChart,
  type DifficultyTableHeader,
} from './format.ts';
import { DIFFICULTY_TABLE_SOURCES, type DifficultyTableSource } from './sources.ts';

/** How long a table's stored entries stand before its site is asked again. */
export const TABLE_REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** The largest document read from a table's site. */
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

/** How many entries one insert statement carries, as JSON in a single bound value. */
const INSERT_CHUNK = 500;

export interface FetchedDifficultyTable {
  header: DifficultyTableHeader;
  charts: DifficultyTableChart[];
}

async function fetchText(fetcher: typeof fetch, url: string): Promise<string> {
  // The same header BMS Search gets: it says where the calls come from.
  const response = await fetcher(url, { headers: { 'user-agent': BMS_SEARCH_USER_AGENT } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_DOCUMENT_BYTES) throw new Error(`${url} is too large`);
  return text;
}

/**
 * Reads a difficulty table from the page players share (or from its header URL): the page's `bmstable` meta names the
 * header, and the header's `data_url` the chart list. Throws when a document cannot be fetched or read.
 */
export async function fetchDifficultyTable(fetcher: typeof fetch, url: string): Promise<FetchedDifficultyTable> {
  const first = await fetchText(fetcher, url);
  let header = parseDifficultyTableHeader(first, url);
  if (header === undefined) {
    const headerURL = resolveTableHeaderURL(url, first);
    if (headerURL === undefined) throw new Error(`${url} names no difficulty-table header`);
    header = parseDifficultyTableHeader(await fetchText(fetcher, headerURL), headerURL);
    if (header === undefined) throw new Error(`${headerURL} is not a difficulty-table header`);
  }
  const charts = parseDifficultyTableData(await fetchText(fetcher, header.dataURL));
  if (charts === undefined) throw new Error(`${header.dataURL} is not a difficulty-table chart list`);
  return { header, charts };
}

/**
 * Replaces a table's stored header and entries with what was read, and lists the charts it names: a chart in a
 * difficulty table is a real chart, however few players the Scoreboard has seen on it (docs/scoreboard.md section 7).
 */
export async function storeDifficultyTable(
  db: Database,
  source: DifficultyTableSource,
  table: FetchedDifficultyTable,
  now: number,
): Promise<void> {
  // Plain D1 statements: the entries travel as JSON in one bound value a chunk, and the whole replacement is one batch.
  const d1 = db.$client;
  const header = d1
    .prepare(
      `insert into difficulty_table
         (id, source_url, name, symbol, level_order, entry_count, checked_at, updated_at, error)
       values (?, ?, ?, ?, ?, ?, ?, ?, null)
       on conflict (id) do update set source_url = excluded.source_url, name = excluded.name,
         symbol = excluded.symbol, level_order = excluded.level_order, entry_count = excluded.entry_count,
         checked_at = excluded.checked_at, updated_at = excluded.updated_at, error = null`,
    )
    .bind(
      source.id,
      source.url,
      table.header.name,
      table.header.symbol,
      JSON.stringify(table.header.levelOrder),
      table.charts.length,
      now,
      now,
    );
  const inserts: D1PreparedStatement[] = [];
  for (let start = 0; start < table.charts.length; start += INSERT_CHUNK) {
    const chunk = table.charts
      .slice(start, start + INSERT_CHUNK)
      .map((chart, index) => ({ position: start + index, ...chart }));
    inserts.push(
      d1
        .prepare(
          `insert into difficulty_table_entry (table_id, position, md5, sha256, level, title, artist)
           select ?, json_extract(j.value, '$.position'), json_extract(j.value, '$.md5'),
             json_extract(j.value, '$.sha256'), json_extract(j.value, '$.level'), json_extract(j.value, '$.title'),
             json_extract(j.value, '$.artist')
           from json_each(?) j`,
        )
        .bind(source.id, JSON.stringify(chunk)),
    );
  }
  await d1.batch([
    header,
    d1.prepare('delete from difficulty_table_entry where table_id = ?').bind(source.id),
    ...inserts,
    d1.prepare(LIST_TABLE_CHARTS).bind(source.id),
  ]);
}

/** Lists every provisional chart a table's entries name by a file hash a play has reported. */
const LIST_TABLE_CHARTS = `
  update chart set status = 'listed'
  where status = 'provisional' and chart_fingerprint in (
    select a.chart_fingerprint from difficulty_table_entry e
    join chart_alias a on (a.kind = 'sha256' and a.hash = e.sha256) or (a.kind = 'md5' and a.hash = e.md5)
    where e.table_id = ?)`;

/** Whether a difficulty table names the chart, by any file hash a play has reported for it. */
export async function isChartInDifficultyTable(db: Database, chartFingerprint: string): Promise<boolean> {
  const rows = await db.all<{ found: number }>(sql`
    select 1 as found from chart_alias a
    join difficulty_table_entry e on (a.kind = 'sha256' and a.hash = e.sha256) or (a.kind = 'md5' and a.hash = e.md5)
    where a.chart_fingerprint = ${chartFingerprint} limit 1`);
  return rows.length > 0;
}

/**
 * Reads one table again: the one never read, or the one read longest ago, when that was more than
 * {@link TABLE_REFRESH_INTERVAL_MS} ago. One table a run keeps the Cron Trigger's work small. A table that cannot be
 * read keeps its entries and its error, and waits its turn like the others. Returns the table's id, or `undefined`
 * when every table is fresh.
 */
export async function refreshStaleDifficultyTable(
  db: Database,
  fetcher: typeof fetch,
  now: number,
  sources: readonly DifficultyTableSource[] = DIFFICULTY_TABLE_SOURCES,
): Promise<string | undefined> {
  const stored = await db
    .select({ id: difficultyTable.id, checkedAt: difficultyTable.checkedAt })
    .from(difficultyTable);
  const checkedAt = new Map(stored.map((row) => [row.id, row.checkedAt?.getTime() ?? 0]));
  const due = sources
    .map((source) => ({ source, checkedAt: checkedAt.get(source.id) ?? 0 }))
    .filter((entry) => now - entry.checkedAt >= TABLE_REFRESH_INTERVAL_MS)
    .sort((left, right) => left.checkedAt - right.checkedAt)[0];
  if (due === undefined) return undefined;
  const { source } = due;
  try {
    await storeDifficultyTable(db, source, await fetchDifficultyTable(fetcher, source.url), now);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 300);
    await db.run(sql`
      insert into difficulty_table (id, source_url, name, checked_at, error)
      values (${source.id}, ${source.url}, ${source.id}, ${now}, ${message})
      on conflict (id) do update set checked_at = excluded.checked_at, error = excluded.error`);
  }
  return source.id;
}
