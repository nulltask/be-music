import { describe, expectTypeOf, test } from 'vite-plus/test';
import type { SQLRows } from './sql-rows.ts';

/** A column as Drizzle's types describe it. */
interface Column<Name extends string, Data, Driver, NotNull extends boolean> {
  _: { name: Name; data: Data; driverParam: Driver; notNull: NotNull };
}

interface Schema {
  STATES: readonly string[];
  releases: {
    _: {
      name: 'releases';
      columns: {
        id: Column<'id', string, string, true>;
        state: Column<'state', 'published' | 'yanked', string, true>;
        heldAt: Column<'held_at', number, number, false>;
      };
    };
  };
  releaseFlags: {
    _: {
      name: 'release_flags';
      columns: {
        outdated: Column<'outdated', boolean, number, true>;
        checkedAt: Column<'checked_at', Date, number, false>;
        details: Column<'details_json', { note: string }, string, true>;
      };
    };
  };
}

// `pnpm run check` compiles these; there is nothing to run.
describe('SQLRows', () => {
  test('names the tables and columns as the database does, and leaves out what is no table', () => {
    expectTypeOf<SQLRows<Schema>>().toHaveProperty('release_flags');
    expectTypeOf<keyof SQLRows<Schema>>().toEqualTypeOf<'releases' | 'release_flags'>();
  });

  test('keeps enums and what may be null', () => {
    expectTypeOf<SQLRows<Schema>['releases']>().toEqualTypeOf<{
      id: string;
      state: 'published' | 'yanked';
      held_at: number | null;
    }>();
  });

  test('gives the stored value of what Drizzle converts', () => {
    expectTypeOf<SQLRows<Schema>['release_flags']>().toEqualTypeOf<{
      outdated: number;
      checked_at: number | null;
      details_json: string;
    }>();
  });
});
