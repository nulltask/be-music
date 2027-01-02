import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { refreshStatistics } from './statistics.ts';

let env: Env;
let dispose: () => Promise<void>;
/** What the app asked of the database, with its parameters. */
const asked: { sql: string; params: unknown[] }[] = [];
let registry: ReturnType<typeof createTestRegistry>;

const TRACKS = 2000;

/** Fills `table` with `count` rows from the SQL expressions of `columns`, where `i` counts from `from`. */
const fill = (table: string, count: number, columns: Record<string, string>, from = 0) =>
  env.DB.prepare(
    `insert into ${table} (${Object.keys(columns).join(', ')})
     with recursive g(i) as (select ${from} union all select i + 1 from g where i < ${from + count - 1})
     select ${Object.values(columns).join(', ')} from g`,
  ).run();

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  await fill('publishers', 200, {
    id: `'p' || i`,
    kind: `'artist'`,
    slug: `'s' || i`,
    display_name: `'d'`,
    status: `'active'`,
    created_at: '1',
    updated_at: '1',
  });
  await fill('artists', 200, { publisher_id: `'p' || i`, account_sub: `'acc' || i` });
  await fill('tracks', TRACKS, {
    id: `'t' || i`,
    publisher_id: `'p' || (i % 200)`,
    title: `'Title ' || i`,
    artist: `'a'`,
    search_text: `'title ' || i`,
    created_at: 'i',
  });
  await fill('distributions', TRACKS, {
    id: `'d' || i`,
    track_id: `'t' || i`,
    publisher_id: `'p' || (i % 200)`,
    next_revision: '2',
    created_at: 'i',
  });
  await fill('drafts', TRACKS, {
    id: `'D' || i`,
    publisher_id: `'p' || (i % 200)`,
    distribution_id: `'d' || i`,
    created_by_account_sub: `'acc' || (i % 200)`,
    state: `'PUBLISHED'`,
    config_json: `'{}'`,
    created_at: 'i',
    updated_at: 'i',
  });
  await fill('releases', TRACKS, {
    id: `'r' || i`,
    distribution_id: `'d' || i`,
    draft_id: `'D' || i`,
    revision: '1',
    manifest_key: `'m' || i`,
    manifest_digest: `'m'`,
    metadata_manifest_digest: `'m'`,
    state: `'published'`,
    visibility: `'public'`,
    rights_json: `'{}'`,
    published_at: 'i',
  });
  await env.DB.prepare(`update distributions set current_release_id = 'r' || substr(id, 2)`).run();
  await fill('charts', TRACKS, {
    id: `'c' || i`,
    track_id: `'t' || i`,
    owner_publisher_id: `'p' || (i % 200)`,
    logical_label: `'l'`,
  });
  await fill('chart_revisions', TRACKS, {
    id: `'cr' || i`,
    chart_id: `'c' || i`,
    sha256: `printf('%064x', i)`,
    md5: `printf('%032x', i)`,
    chart_fingerprint: `'bmfp0:' || i`,
    format: `'bms'`,
    metadata_json: `'{}'`,
  });
  await fill('release_charts', TRACKS, {
    release_id: `'r' || i`,
    chart_revision_id: `'cr' || i`,
    source_path: `'a.bms'`,
  });
  await refreshStatistics(env.DB);

  const DB = new Proxy(env.DB, {
    get(db, name) {
      if (name !== 'prepare') {
        const value: unknown = Reflect.get(db, name);
        return typeof value === 'function' ? value.bind(db) : value;
      }
      return (sql: string) => {
        const query = { sql, params: [] as unknown[] };
        asked.push(query);
        return new Proxy(db.prepare(sql), {
          get(statement, method) {
            const value: unknown = Reflect.get(statement, method);
            if (typeof value !== 'function') return value;
            if (method !== 'bind') return value.bind(statement);
            return (...params: unknown[]) => {
              query.params = params;
              return statement.bind(...params);
            };
          },
        });
      };
    },
  });
  registry = createTestRegistry({ ...env, DB });
}, 60_000);

afterAll(async () => dispose());

beforeEach(() => {
  asked.length = 0;
});

/** How SQLite runs what the app asked that contains `part`: one line a step. */
async function planOf(part: string): Promise<string[]> {
  const query = asked.find(({ sql }) => sql.includes(part));
  if (query === undefined) throw new Error(`Nothing asked contains ${part}`);
  const plan = await env.DB.prepare(`explain query plan ${query.sql}`)
    .bind(...query.params)
    .all<{ detail: string }>();
  return plan.results.map((step) => step.detail);
}

describe('refreshStatistics', () => {
  const measured = (table: string) =>
    env.DB.prepare('select stat from sqlite_stat1 where tbl = ? limit 1').bind(table).first<string>('stat');
  const addKeys = (count: number, from: number) =>
    fill(
      'idempotency_keys',
      count,
      {
        actor_sub: `'a'`,
        operation: `'o'`,
        key: `'k' || i`,
        request_digest: `'d'`,
        status: '200',
        result_json: `'{}'`,
        expires_at: 'i',
      },
      from,
    );

  test('measures a table once it has rows, and again when it has grown', async () => {
    expect(await measured('idempotency_keys')).toBeNull();
    await addKeys(100, 0);
    await refreshStatistics(env.DB);
    expect(await measured('idempotency_keys')).toMatch(/^100 /);
    await addKeys(4900, 100);
    await refreshStatistics(env.DB);
    expect(await measured('idempotency_keys')).toMatch(/^5000 /);
  });
});

describe('the queries of a large Registry', () => {
  test('a page of the track list reads the newest tracks and sorts nothing', async () => {
    const response = await registry.request('/tracks');
    expect(await response.text()).toContain(`Title ${TRACKS - 1}`);
    const plan = await planOf('order by t.created_at desc');
    expect(plan[0]).toBe('SCAN t USING INDEX tracks_created_idx');
    expect(plan.join('\n')).not.toContain('TEMP B-TREE');
  });

  test.each([
    ['modified', 'desc', `Title ${TRACKS - 1}`],
    ['modified-asc', 'asc', 'Title 0'],
  ])('a page sorted by %s reads the Releases in that order and sorts nothing', async (sort, direction, first) => {
    const response = await registry.request(`/tracks?sort=${sort}`);
    expect(await response.text()).toContain(first);
    const plan = await planOf(`order by coalesce(r.files_modified_at, r.published_at) ${direction}`);
    expect(plan[0]).toBe('SCAN r USING INDEX releases_modified_idx');
    expect(plan.join('\n')).not.toContain('TEMP B-TREE');
  });

  test('a search of the track list reads only the tracks it finds', async () => {
    const response = await registry.request('/tracks?q=title%201999');
    expect(await response.text()).toContain('Title 1999');
    // Neither the list nor the Publishers' tracks: both go through an index.
    expect((await planOf('order by t.created_at desc')).join('\n')).not.toMatch(/SCAN (t|tracks)\b(?!_)/);
  });

  test('a chart is looked up by its hash, not among the published Releases', async () => {
    const response = await registry.request(`/v0/charts/resolve?md5=${(77).toString(16).padStart(32, '0')}`);
    expect(((await response.json()) as { items: unknown[] }).items).toHaveLength(1);
    const plan = (await planOf('cr.md5 = ?')).join('\n');
    expect(plan).toContain('chart_revisions_md5_idx');
    expect(plan).not.toContain('(state=?');
    expect(plan).not.toMatch(/^SCAN (r|cr|rc|d|t)\b/m);
  });

  test("an Account's tracks are read by its Publishers", async () => {
    const response = await registry.request('/studio/tracks', { as: 'acc7' });
    expect(response.status).toBeLessThan(400);
    const plan = (await planOf('with mine as')).join('\n');
    expect(plan).toContain('drafts_publisher_idx');
    expect(plan).not.toMatch(/^SCAN d\b/m);
  });
});
