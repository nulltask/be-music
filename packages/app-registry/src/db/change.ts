import { getTableColumns } from 'drizzle-orm';
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import { noticeStatement, type Notice } from '@be-music/service-notifications';

/**
 * A guarded change and what goes with it: the audit event, the outbox event, the job it starts. They belong in one
 * batch and only if the change changed a row, which SQLite tells the statement right after it (`changes()`). A
 * statement put between the two would take the answer for its own, so this file is the only place that writes the
 * condition, and {@link changeStatements} the only way to put such a statement in a batch: a {@link ChangeRecord} and a
 * {@link NextChange} are not statements that `D1Database.batch` takes.
 */
const CHANGED = 'changes() > 0';

type Value = string | number | null;

/** The insert of one row that says a change was made. It is written only with the change ({@link Change.records}). */
export class ChangeRecord {
  readonly #statement: D1PreparedStatement;
  private constructor(statement: D1PreparedStatement) {
    this.#statement = statement;
  }

  /** One row of `table`. A column left out takes its default. */
  static insert<Table extends SQLiteTable>(DB: D1Database, table: Table, row: Table['$inferInsert']): ChangeRecord {
    const columns = getTableColumns(table);
    const values = Object.entries(row).filter(([, value]) => value !== undefined);
    const names = values.map(([key]) => columns[key]!.name);
    const params = values.map(([key, value]) =>
      value === null ? null : (columns[key]!.mapToDriverValue(value) as Value),
    );
    return new ChangeRecord(
      DB.prepare(
        `insert into ${getTableConfig(table).name} (${names.join(', ')})
         select ${names.map(() => '?').join(', ')} where ${CHANGED}`,
      ).bind(...params),
    );
  }

  /** One row that `sql` selects: an `insert into … select … where …` whose conditions are joined by `and`. */
  static select(DB: D1Database, sql: string, ...params: readonly Value[]): ChangeRecord {
    return new ChangeRecord(DB.prepare(`${sql} and ${CHANGED}`).bind(...params));
  }

  static statementOf(record: ChangeRecord): D1PreparedStatement {
    return record.#statement;
  }
}

/** A change to make only if the one it follows was made ({@link Change.next}). */
export class NextChange {
  readonly #statements: readonly D1PreparedStatement[];
  /** `sql` is an update, an insert or a delete that ends in its `where`, whose conditions are joined by `and`. */
  constructor(DB: D1Database, sql: string, params: readonly Value[], follows: Omit<Change, 'change'> = {}) {
    this.#statements = changeStatements(DB, {
      change: DB.prepare(`${sql} and ${CHANGED}`).bind(...params),
      ...follows,
    });
  }

  static statementsOf(next: NextChange): readonly D1PreparedStatement[] {
    return next.#statements;
  }
}

export interface Change {
  /** The statement that decides: it changes a row, or nothing below is written. */
  readonly change: D1PreparedStatement;
  readonly records?: readonly ChangeRecord[];
  /** Comes last, as it may find nothing to change. */
  readonly next?: NextChange | undefined;
  /** Who to tell of the change. Comes last too, as there may be nobody to tell, so a change has this or `next`. */
  readonly notice?: Notice | undefined;
}

/** The statements of a change, for a batch that holds more than one. Use {@link runChange} for a single one. */
export function changeStatements(
  DB: D1Database,
  { change, records = [], next, notice }: Change,
): D1PreparedStatement[] {
  if (next !== undefined && notice !== undefined) throw new TypeError('A change has a next one or a notice.');
  return [
    change,
    ...records.map((record) => ChangeRecord.statementOf(record)),
    ...(next === undefined ? [] : NextChange.statementsOf(next)),
    ...(notice === undefined ? [] : [noticeStatement(DB, notice, { sql: CHANGED, params: [] })]),
  ];
}

/**
 * Runs a change in one batch and says whether it changed a row. The statements of `before` and `after` always run, so
 * each has its own condition.
 */
export async function runChange(
  DB: D1Database,
  {
    before = [],
    after = [],
    ...change
  }: Change & { readonly before?: readonly D1PreparedStatement[]; readonly after?: readonly D1PreparedStatement[] },
): Promise<boolean> {
  const results = await DB.batch([...before, ...changeStatements(DB, change), ...after]);
  return results[before.length]!.meta.changes > 0;
}
