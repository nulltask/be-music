import { is } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { expect, test } from 'vite-plus/test';
import { compareSchema } from '../../../../scripts/database/schema.ts';
import * as schema from './schema.ts';

test('the schema names the columns the migrations leave, with their types and whether they may be null', () => {
  const tables = Object.values(schema).flatMap((table) => (is(table, SQLiteTable) ? [getTableConfig(table)] : []));
  const { declared, migrated, undeclared } = compareSchema('app-registry', tables);
  expect(declared).toEqual(migrated);
  // Triggers keep it, and one raw query reads it (`discover/discover.ts`).
  expect(undeclared).toEqual(['discovery_generations']);
});
