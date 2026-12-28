import type { AppContext } from './context.ts';

/** A drizzle query as a D1 prepared statement, to run in one `D1Database.batch` with hand-written conditional SQL. */
export function toStatement(
  c: AppContext,
  query: { toSQL(): { sql: string; params: unknown[] } },
): D1PreparedStatement {
  const { sql, params } = query.toSQL();
  return c.env.DB.prepare(sql).bind(...params);
}
