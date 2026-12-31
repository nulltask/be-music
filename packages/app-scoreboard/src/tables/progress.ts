import { asc, eq, gt, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import type { Cell, Row } from '../db/rows.ts';
import { difficultyTable } from '../db/schema.ts';
import { isRuleset, RULESET_IDS, type RulesetId } from '../rulesets.ts';
import { playerEntryChart } from './matching.ts';
import { orderTableLevels } from './format.ts';

export interface DifficultyTableSummary {
  id: string;
  name: string;
  symbol: string;
  sourceURL: string;
  entryCount: number;
  updatedAt: number | null;
}

/** The difficulty tables that have been read at least once, by name. */
export async function listDifficultyTables(db: Database): Promise<DifficultyTableSummary[]> {
  const rows = await db
    .select()
    .from(difficultyTable)
    .where(gt(difficultyTable.entryCount, 0))
    .orderBy(asc(difficultyTable.name), asc(difficultyTable.id));
  return rows.map(summary);
}

const summary = (row: typeof difficultyTable.$inferSelect): DifficultyTableSummary => ({
  id: row.id,
  name: row.name,
  symbol: row.symbol,
  sourceURL: row.sourceURL,
  entryCount: row.entryCount,
  updatedAt: row.updatedAt?.getTime() ?? null,
});

/** A player's lamps on one level of a table under one ruleset: how many charts hold each lamp (by stored rank). */
export interface LevelLamps {
  /** Charts the player has an unassisted best on. */
  played: number;
  lamps: Array<{ lamp: number; count: number }>;
}

export interface TableLevelProgress {
  level: string;
  /** Charts the table lists at this level. */
  charts: number;
  rulesets: Record<RulesetId, LevelLamps>;
}

export interface TableProgress {
  table: DifficultyTableSummary;
  levels: TableLevelProgress[];
}

function emptyLamps(): Record<RulesetId, LevelLamps> {
  const lamps = {} as Record<RulesetId, LevelLamps>;
  for (const ruleset of RULESET_IDS) lamps[ruleset] = { played: 0, lamps: [] };
  return lamps;
}

/**
 * A player's progress through a difficulty table: per level, the lamps of their unassisted bests under each ruleset the
 * Scoreboard ranks. An entry whose file is neither confirmed nor one the player played counts as not played.
 * `undefined` when there is no such table.
 */
export async function loadTableProgress(
  db: Database,
  tableId: string,
  userId: string,
): Promise<TableProgress | undefined> {
  const [found] = await db.select().from(difficultyTable).where(eq(difficultyTable.id, tableId));
  if (found === undefined) return undefined;
  const [totals, lamps] = await Promise.all([
    db.all<Row<'difficulty_table_entry', 'level'> & { charts: number }>(sql`
      select e.level, count(*) as charts from difficulty_table_entry e
      where e.table_id = ${tableId} group by e.level order by min(e.position)`),
    db.all<
      Row<'difficulty_table_entry', 'level'> &
        Row<'best_score', 'ruleset'> & { lamp: Cell<'best_score', 'best_lamp'>; count: number }
    >(sql`
      select m.level, b.ruleset, b.best_lamp as lamp, count(*) as count
      from (select e.level, ${playerEntryChart(userId)} as chart_fingerprint from difficulty_table_entry e
        where e.table_id = ${tableId}) m
      join best_score b on b.chart_fingerprint = m.chart_fingerprint and b.user_id = ${userId} and b.assisted = 0
      group by m.level, b.ruleset, b.best_lamp`),
  ]);
  const byLevel = new Map<string, TableLevelProgress>(
    totals.map((row) => [row.level, { level: row.level, charts: row.charts, rulesets: emptyLamps() }]),
  );
  for (const row of lamps) {
    const level = byLevel.get(row.level);
    if (level === undefined || !isRuleset(row.ruleset)) continue;
    const target = level.rulesets[row.ruleset];
    target.played += row.count;
    target.lamps.push({ lamp: row.lamp, count: row.count });
  }
  const order = orderTableLevels(
    found.levelOrder,
    totals.map((row) => row.level),
  );
  return { table: summary(found), levels: order.map((level) => byLevel.get(level)!) };
}

export interface TableLevelChart {
  title: string;
  artist: string;
  /** The entry's chart, or null while its file is neither confirmed nor one the player played. */
  chartFingerprint: string | null;
  /** The player's best lamp under each ruleset they have an unassisted best under. */
  lamps: Partial<Record<RulesetId, number>>;
}

/** The charts of one level of a table, in the table's order, with a player's best lamps. */
export async function loadTableLevelCharts(
  db: Database,
  tableId: string,
  level: string,
  userId: string,
): Promise<TableLevelChart[]> {
  const rows = await db.all<
    Row<'difficulty_table_entry', 'position' | 'title' | 'artist'> & {
      chart_fingerprint: Cell<'chart', 'chart_fingerprint'> | null;
      ruleset: Cell<'best_score', 'ruleset'> | null;
      lamp: Cell<'best_score', 'best_lamp'> | null;
    }
  >(sql`
    select m.position, m.title, m.artist, m.chart_fingerprint, b.ruleset, b.best_lamp as lamp
    from (select e.position, e.title, e.artist, ${playerEntryChart(userId)} as chart_fingerprint from difficulty_table_entry e
      where e.table_id = ${tableId} and e.level = ${level}) m
    left join best_score b on b.chart_fingerprint = m.chart_fingerprint and b.user_id = ${userId} and b.assisted = 0
    order by m.position`);
  const charts = new Map<number, TableLevelChart>();
  for (const row of rows) {
    let chart = charts.get(row.position);
    if (chart === undefined) {
      chart = { title: row.title, artist: row.artist, chartFingerprint: row.chart_fingerprint, lamps: {} };
      charts.set(row.position, chart);
    }
    if (row.ruleset !== null && row.lamp !== null && isRuleset(row.ruleset)) chart.lamps[row.ruleset] = row.lamp;
  }
  return [...charts.values()];
}
