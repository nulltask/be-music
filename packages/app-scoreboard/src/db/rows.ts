import type { SQLRows } from '@be-music/shared-utils/core';
import type * as schema from './schema.ts';

/** The rows raw SQL answers, by the names the tables and their columns have in the database. */
type Rows = SQLRows<typeof schema>;

/** The named columns of a table, as a raw query answers them: `Row<'releases', 'id' | 'revision'>`. */
export type Row<Table extends keyof Rows, Column extends keyof Rows[Table]> = Pick<Rows[Table], Column>;

/** One column's value, for a query that gives it another name: `{ release_id: Cell<'releases', 'id'> }`. */
export type Cell<Table extends keyof Rows, Column extends keyof Rows[Table]> = Rows[Table][Column];
