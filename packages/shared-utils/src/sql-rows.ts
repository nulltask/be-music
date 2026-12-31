/** What a Drizzle table's type says of it, as far as {@link SQLRows} reads it. */
interface SQLTableShape {
  _: {
    name: string;
    columns: Record<string, { _: { name: string; data: unknown; driverParam: unknown; notNull: boolean } }>;
  };
}

/**
 * A column's value as the driver answers it: the value the schema gives it, enums included, except where Drizzle would
 * convert the driver's (a Boolean or a Date, which SQLite keeps as a number, and JSON as text).
 */
type SQLValue<Column extends { data: unknown; driverParam: unknown; notNull: boolean }> =
  | (Column['data'] extends string | number ? Column['data'] : Column['driverParam'])
  | (Column['notNull'] extends true ? never : null);

type SQLRow<Columns extends SQLTableShape['_']['columns']> = {
  [Key in keyof Columns as Columns[Key]['_']['name']]: SQLValue<Columns[Key]['_']>;
};

/**
 * The rows raw SQL answers for each table of a Drizzle schema (`typeof import('./schema.ts')`), under the names the
 * table and its columns have in the database: `SQLRows<typeof schema>['releases']['yanked_at']`. A query typed from it
 * stops compiling when the schema renames or drops a column it reads, and learns of one that may be null.
 */
export type SQLRows<Schema> = {
  [
    Key in keyof Schema as Schema[Key] extends SQLTableShape ? Schema[Key]['_']['name'] : never
  ]: Schema[Key] extends SQLTableShape ? SQLRow<Schema[Key]['_']['columns']> : never;
};
