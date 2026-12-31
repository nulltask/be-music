import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** The packages with a D1 database, whose `migrations` directory `cf d1 migrations apply` runs. */
export const DATABASE_PACKAGES = ['app-dashboard', 'app-registry', 'app-scoreboard'] as const;
export type DatabasePackage = (typeof DATABASE_PACKAGES)[number];

export interface Migration {
  /** Its file name, whose order is the order the migrations run in. */
  name: string;
  sql: string;
}

/** The repository's directory of a package's migrations, with `/` separators. */
export const migrationsPath = (name: DatabasePackage): string => `packages/${name}/migrations`;

export function readMigrations(name: DatabasePackage): Migration[] {
  const directory = resolve(import.meta.dirname, '../..', migrationsPath(name));
  return readdirSync(directory)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => ({ name: file, sql: readFileSync(join(directory, file), 'utf8') }));
}

/** What a package's `database.json` says of the database that neither its schema nor its migrations can. */
export interface DatabaseNotes {
  /**
   * Tables and columns (`table.column`) that no code uses any more and a later migration may drop. The schema leaves
   * them out, since Drizzle names every column it declares in its queries.
   */
  retired: readonly string[];
  /** Tables that only raw SQL uses, which the schema leaves out. */
  rawOnly: readonly string[];
}

export const databaseNotesPath = (name: DatabasePackage): string => `packages/${name}/database.json`;

export function parseDatabaseNotes(text: string): DatabaseNotes {
  const { retired = [], rawOnly = [], ...others } = JSON.parse(text) as Partial<DatabaseNotes>;
  if (Object.keys(others).length > 0) throw new Error(`database.json: unknown ${Object.keys(others).join(', ')}`);
  return { retired, rawOnly };
}

/** A package's notes; none when it has no file. */
export function readDatabaseNotes(name: DatabasePackage): DatabaseNotes {
  const path = resolve(import.meta.dirname, '../..', databaseNotesPath(name));
  return parseDatabaseNotes(existsSync(path) ? readFileSync(path, 'utf8') : '{}');
}

export interface DatabaseColumn {
  type: string;
  /** Whether a row always holds a value: `not null`, or part of the primary key (SQLite checks only the former). */
  notNull: boolean;
  /** Whether an insert that leaves it out still succeeds. */
  optional: boolean;
}

/** A database's columns by table and name. */
export type DatabaseShape = Map<string, Map<string, DatabaseColumn>>;

/** The tables and columns the migrations leave, from running them on an empty SQLite database in memory. */
export function migratedShape(migrations: readonly Migration[]): DatabaseShape {
  const database = new DatabaseSync(':memory:');
  try {
    for (const { name, sql } of migrations) {
      try {
        // One transaction for each file, as D1 runs it.
        database.exec('begin; pragma defer_foreign_keys = on;');
        database.exec(sql);
        database.exec('commit');
      } catch (error) {
        throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
    const tables = database
      .prepare(
        `select name from pragma_table_list where schema = 'main' and type = 'table' and name not like 'sqlite_%'`,
      )
      .all() as { name: string }[];
    const columnsOf = database.prepare('select name, type, "notnull", dflt_value, pk from pragma_table_info(?)');
    return new Map(
      tables.map(({ name }) => {
        const columns = columnsOf.all(name) as {
          name: string;
          type: string;
          notnull: number;
          dflt_value: string | null;
          pk: number;
        }[];
        return [
          name,
          new Map(
            columns.map((column) => {
              const rowid = column.pk === 1 && column.type.toLowerCase() === 'integer';
              const notNull = column.notnull === 1 || column.pk > 0;
              return [
                column.name,
                { type: column.type.toLowerCase(), notNull, optional: !notNull || rowid || column.dflt_value !== null },
              ];
            }),
          ),
        ];
      }),
    );
  } finally {
    database.close();
  }
}
