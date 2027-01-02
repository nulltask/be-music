import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vite-plus/test';
import { DATABASE_PACKAGES, migratedShape, readMigrations, type DatabasePackage } from '../database/migrations.ts';
import { handTypedColumns } from './sql-rows.ts';

/** Values a query computes under the name of a column, and one key of an external format. */
const COMPUTED: Partial<Record<DatabasePackage, readonly string[]>> = {
  'app-registry': [
    // How many tracks of a Publisher are listed, counted under the name of a stored count of the front page.
    'browse/browse.ts: tracks',
    // One batch reads the names of every kind of catalog, each from its own table.
    'catalogs/build.ts: id',
    'catalogs/build.ts: name',
    // The `rowid` a page of the inventory goes on from.
    'gc/report.ts: position',
    // The title in a draft's configuration, which may still be missing.
    'notifications/notices.ts: title',
    // The key of the BMS difficulty table format.
    'tables/format.ts: url_diff',
  ],
  // The plays of a player that pass the filter of a ranking.
  'app-scoreboard': ['ranking-plays.ts: play_count'],
};

const packagesPath = resolve(import.meta.dirname, '../../packages');

describe('handTypedColumns', () => {
  const columns = new Set(['id', 'held_at', 'revision']);

  test('finds a column a raw query types by hand', () => {
    expect(handTypedColumns('const row = await x.first<{ id: string; held_at: number | null }>();', columns)).toEqual([
      'id',
      'held_at',
    ]);
    expect(handTypedColumns('db.batch<{\n  revision?: number;\n  total: number;\n}>([])', columns)).toEqual([
      'revision',
    ]);
    expect(handTypedColumns('type Listed = Row<"a", "id"> & {\n  held_at: number | null;\n};', columns)).toEqual([
      'held_at',
    ]);
  });

  test('leaves computed values, derived ones and other types alone', () => {
    expect(
      handTypedColumns(
        `x.all<Row<'releases', 'id'> & { held_at: Cell<'releases', 'held_at'>; total: number }>();
         interface View { id: string; revision: number }`,
        columns,
      ),
    ).toEqual([]);
  });
});

test.each(DATABASE_PACKAGES)('%s types the columns raw SQL reads from its schema', (name) => {
  const columns = new Set([...migratedShape(readMigrations(name)).values()].flatMap((table) => [...table.keys()]));
  const source = join(packagesPath, name, 'src');
  const found = readdirSync(source, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !/\.(test|generated)\.ts$/.test(file) && !file.includes('test-support'))
    .flatMap((file) =>
      handTypedColumns(readFileSync(join(source, file), 'utf8'), columns).map((column) => `${file}: ${column}`),
    );
  expect(found, "use Row<'table', 'column'> or Cell<'table', 'column'> of db/rows.ts").toEqual(COMPUTED[name] ?? []);
});
