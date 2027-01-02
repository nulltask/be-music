import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';
import { openDatabase, type Database } from './db/client.ts';
import type { Env } from './env.ts';
import { listEventsOf } from './events.ts';
import { confirmByRegistry } from './scores/chart-files.ts';
import { startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let db: Database;
/** What the code asked of the database, with its parameters. */
const asked: { sql: string; params: unknown[] }[] = [];

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  const DB = new Proxy(env.DB, {
    get(target, property) {
      if (property === 'prepare') {
        return (sql: string) =>
          new Proxy(target.prepare(sql), {
            get(statement, method) {
              const value: unknown = Reflect.get(statement, method);
              if (typeof value !== 'function') return value;
              if (method !== 'bind') return value.bind(statement);
              return (...params: unknown[]) => {
                asked.push({ sql, params });
                return statement.bind(...params);
              };
            },
          });
      }
      const value: unknown = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  db = openDatabase(DB);
  const users = ['ann', 'bob', 'cat'];
  await env.DB.batch([
    ...users.map((id) => env.DB.prepare('insert into user (id, name, email) values (?1, ?1, ?1)').bind(id)),
    ...users.map((id) =>
      env.DB.prepare('insert into profile (user_id, handle, display_name) values (?1, ?1, ?1)').bind(id),
    ),
    // Ann owns one and has joined it too, has joined Bob's, and has nothing to do with Cat's.
    ...users.map((id, i) =>
      env.DB.prepare(
        `insert into event (id, owner_user_id, title, ruleset, starts_at, ends_at) values (?1, ?2, 't', 'lr2', 1, ?3)`,
      ).bind(`event-${id}`, id, 10 + i),
    ),
    ...['event-ann', 'event-bob'].map((id) =>
      env.DB.prepare(`insert into event_entry (event_id, user_id) values (?, 'ann')`).bind(id),
    ),
  ]);
}, 60_000);

afterAll(async () => dispose());

beforeEach(() => {
  asked.length = 0;
});

/** How SQLite runs the last statement the code asked that contains `part`. */
async function planOf(part: string): Promise<string> {
  const query = asked.filter(({ sql }) => sql.includes(part)).at(-1);
  if (query === undefined) throw new Error(`Nothing asked contains ${part}`);
  const plan = await env.DB.prepare(`explain query plan ${query.sql}`)
    .bind(...query.params)
    .all<{ detail: string }>();
  return plan.results.map((step) => step.detail).join('\n');
}

describe('listEventsOf', () => {
  test('lists each event a player owns or has joined once, without reading the others', async () => {
    expect((await listEventsOf(db, 'ann')).map(({ id }) => id)).toEqual(['event-bob', 'event-ann']);
    expect((await listEventsOf(db, 'cat')).map(({ id }) => id)).toEqual(['event-cat']);
    const plan = await planOf('from "event"');
    expect(plan).toContain('event_owner_idx');
    expect(plan).toContain('event_entry_user_idx');
    expect(plan).not.toMatch(/^SCAN (event|event_entry|profile)\b/m);
  });
});

describe('confirmByRegistry', () => {
  test("finds a chart's claimed files by the chart", async () => {
    await confirmByRegistry(db, env, Date.now(), { chartFingerprint: 'chart' });
    expect(await planOf('from "chart_file_claim"')).toContain(
      'USING INDEX chart_file_claim_chart_idx (chart_fingerprint=?)',
    );
  });
});
