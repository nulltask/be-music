import { is } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { expect, test } from 'vite-plus/test';
import { compareSchema } from '../../../../scripts/database/schema.ts';
import * as schema from './schema.ts';

test('the schema names the columns the migrations leave, with their types and whether they may be null', () => {
  const tables = Object.values(schema).flatMap((table) => (is(table, SQLiteTable) ? [getTableConfig(table)] : []));
  const { declared, migrated, undeclared, noted, unfillable } = compareSchema('app-scoreboard', tables);
  expect(declared).toEqual(migrated);
  // `database.json` names what the schema leaves out.
  expect(undeclared).toEqual(noted);
  expect(unfillable).toEqual([]);
});
