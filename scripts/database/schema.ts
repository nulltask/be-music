import { migratedShape, readMigrations, type DatabasePackage } from './migrations.ts';

/** A table as Drizzle's `getTableConfig` describes it, as far as {@link compareSchema} reads it. */
export interface DeclaredTable {
  name: string;
  columns: readonly { name: string; notNull: boolean; getSQLType(): string }[];
}

type Tables = Record<string, Record<string, string>>;

const describeTable = (columns: Iterable<readonly [name: string, type: string, notNull: boolean]>) =>
  Object.fromEntries(
    [...columns]
      .map(([name, type, notNull]) => [name, notNull ? `${type} not null` : type] as const)
      .sort(([left], [right]) => (left < right ? -1 : 1)),
  );

/**
 * A package's Drizzle schema beside the database its migrations leave: every column by table and name, with its type and
 * whether it may be null, for a test to compare. The rows of raw queries are typed from the schema (`SQLRows`), so they
 * are only as true as it is. `undeclared` lists the tables the schema leaves out.
 */
export function compareSchema(
  name: DatabasePackage,
  tables: readonly DeclaredTable[],
): { declared: Tables; migrated: Tables; undeclared: string[] } {
  const database = migratedShape(readMigrations(name));
  const declared: Tables = {};
  const migrated: Tables = {};
  for (const table of tables) {
    declared[table.name] = describeTable(
      table.columns.map((column) => [column.name, column.getSQLType(), column.notNull] as const),
    );
    migrated[table.name] = describeTable(
      [...(database.get(table.name) ?? [])].map(([column, { type, notNull }]) => [column, type, notNull] as const),
    );
  }
  return { declared, migrated, undeclared: [...database.keys()].filter((table) => !(table in declared)).sort() };
}
