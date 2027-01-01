import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** DX Mode's id in the rows `0029_dx_mode.sql` renames (ADR 0067). */
export const EARLIER_ID = '____';

/** The id before {@link EARLIER_ID}, in the rows `0037_dx_mode_first_id.sql` renames. */
export const FIRST_ID = 'iidx';

/** Runs one migration's file on a database that already has every migration. */
export async function runMigration(database: D1Database, name: string): Promise<void> {
  const text = await readFile(join(import.meta.dirname, '../..', 'migrations', `${name}.sql`), 'utf8');
  await database.batch(text.split('--> statement-breakpoint').map((statement) => database.prepare(statement)));
}

/** Puts DX Mode's rows back as they were before `0029_dx_mode.sql`; only those of the play `playId`, when given. */
export async function undoDXModeMigration(database: D1Database, playId?: string): Promise<void> {
  const of = (column: string) => (playId === undefined ? '' : ` and ${column} = '${playId}'`);
  const statements = ['score', 'course_score'].flatMap((table) => [
    `update ${table} set played_ruleset = '${EARLIER_ID}' where played_ruleset = 'dx'${of('id')}`,
    `update ${table} set gauge = '${EARLIER_ID}' || substr(gauge, 3) where substr(gauge, 1, 3) = 'dx:'${of('id')}`,
    `update ${table}_result set ruleset = '${EARLIER_ID}', ruleset_revision = replace(ruleset_revision, 'dx/', '${EARLIER_ID}/')
     where ruleset = 'dx'${of(`${table}_id`)}`,
  ]);
  statements.push(`update score set lane_option = replace(lane_option, 'DX:', '${EARLIER_ID}:') where true${of('id')}`);
  if (playId === undefined)
    for (const table of ['best_score', 'course_best_score', 'event'])
      statements.push(`update ${table} set ruleset = '${EARLIER_ID}' where ruleset = 'dx'`);
  await database.batch(statements.map((statement) => database.prepare(statement)));
}

/**
 * Puts the DX Mode results of the plays `playIds` back under {@link FIRST_ID}, as they were before
 * `0037_dx_mode_first_id.sql`. The bests are the caller's to put back.
 */
export async function undoFirstIdMigration(database: D1Database, playIds: readonly string[]): Promise<void> {
  const ids = playIds.map((id) => `'${id}'`).join();
  await database.batch([
    database.prepare(`update score set played_ruleset = '${FIRST_ID}' where played_ruleset = 'dx' and id in (${ids})`),
    database.prepare(
      `update score_result set ruleset = '${FIRST_ID}', ruleset_revision = replace(ruleset_revision, 'dx/', '${FIRST_ID}/')
       where ruleset = 'dx' and score_id in (${ids})`,
    ),
  ]);
}

/** Every column that names a ruleset, as `table.column value`, for the rows that still hold the earlier id. */
export async function rowsUnderEarlierId(database: D1Database, id = EARLIER_ID): Promise<string[]> {
  const columns = [
    'score.played_ruleset',
    'score.gauge',
    'score.lane_option',
    'score_result.ruleset',
    'score_result.ruleset_revision',
    'best_score.ruleset',
    'course_score.played_ruleset',
    'course_score.gauge',
    'course_score_result.ruleset',
    'course_score_result.ruleset_revision',
    'course_best_score.ruleset',
    'event.ruleset',
  ].map((name) => name.split('.') as [string, string]);
  const query = columns.map(
    ([table, column]) =>
      `select distinct '${table}.${column} ' || ${column} as found from ${table} where instr(${column}, '${id}') > 0`,
  );
  const found: string[] = [];
  for (const statement of query) {
    const { results } = await database.prepare(statement).all<{ found: string }>();
    found.push(...results.map((row) => row.found));
  }
  return found;
}
