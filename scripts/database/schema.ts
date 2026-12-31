import { migratedShape, readDatabaseNotes, readMigrations, type DatabasePackage } from './migrations.ts';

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
 * are only as true as it is. The schema may leave out what the package's `database.json` names, and nothing else:
 * `undeclared` lists what it does leave out, `noted` what the file names. A retired column must be one an insert can leave
 * out, and is in `unfillable` otherwise.
 */
export function compareSchema(
  name: DatabasePackage,
  tables: readonly DeclaredTable[],
): { declared: Tables; migrated: Tables; undeclared: string[]; noted: string[]; unfillable: string[] } {
  const { retired, rawOnly } = readDatabaseNotes(name);
  const database = migratedShape(readMigrations(name));
  const declared: Tables = {};
  const migrated: Tables = {};
  const undeclared: string[] = [];
  const unfillable: string[] = [];
  for (const table of tables) {
    declared[table.name] = describeTable(
      table.columns.map((column) => [column.name, column.getSQLType(), column.notNull] as const),
    );
    const names = new Set(table.columns.map((column) => column.name));
    const inUse = [...(database.get(table.name) ?? [])].filter(([column, { optional }]) => {
      const item = `${table.name}.${column}`;
      if (names.has(column) || !retired.includes(item)) return true;
      undeclared.push(item);
      if (!optional) unfillable.push(item);
      return false;
    });
    migrated[table.name] = describeTable(inUse.map(([column, { type, notNull }]) => [column, type, notNull] as const));
  }
  undeclared.push(...[...database.keys()].filter((table) => !(table in declared)));
  return { declared, migrated, undeclared: undeclared.sort(), noted: [...retired, ...rawOnly].sort(), unfillable };
}
