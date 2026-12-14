import type { RegistryLibraryAPI } from '@be-music/registry-schema';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { openDatabase } from '../db/client.ts';
import type { Env } from '../env.ts';
import { startTestBindings } from '../test-support/support.ts';
import { refreshStaleDifficultyTable, TABLE_REFRESH_INTERVAL_MS } from './refresh.ts';
import {
  followedRegistryTables,
  pruneRegistryTables,
  registryAwareFetch,
  registryTableSources,
  REGISTRY_TABLE_PREFIX,
} from './registry-sources.ts';

let env: Env;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
}, 60_000);

afterAll(async () => {
  await dispose();
});

const ORIGIN = 'https://registry.example.test/';
const registry = (methods: Partial<RegistryLibraryAPI>): RegistryLibraryAPI => ({
  subscriptions: async () => ({ ok: true, value: [] }),
  subscribe: async () => ({ ok: false, status: 503, code: 'registry-unavailable', detail: '' }),
  unsubscribe: async () => ({ ok: true, value: null }),
  ...methods,
});

/** The Registry's binding serving one published table, `insane`, as its routes do; and the paths it was asked for. */
function servingRegistry() {
  const paths: string[] = [];
  const binding = registry({
    publishedTables: async () => [
      { slug: 'insane', name: 'Insane' },
      { slug: 'Bad Slug', name: 'Refused' },
    ],
    fetch: async (request) => {
      const url = new URL(typeof request === 'string' ? request : request.url);
      paths.push(url.pathname);
      if (url.pathname === '/tables/insane/') return new Response('<meta name="bmstable" content="header.json">');
      if (url.pathname === '/tables/insane/header.json')
        return Response.json({ name: 'Insane', symbol: '★', data_url: 'data.json', level_order: ['1'] });
      if (url.pathname === '/tables/insane/data.json') return Response.json([{ md5: 'a'.repeat(32), level: '1' }]);
      return new Response('Not found', { status: 404 });
    },
  });
  return { binding, paths };
}

describe('Difficulty tables from the Registry', () => {
  test('follows each well-named published table under its own id', () => {
    expect(
      registryTableSources(
        [
          { slug: 'insane', name: 'Insane' },
          { slug: '../x', name: 'x' },
        ],
        ORIGIN,
      ),
    ).toEqual([{ id: 'registry-insane', url: 'https://registry.example.test/tables/insane/' }]);
  });

  test('knows no tables when the Registry cannot say, and an empty list when it publishes none', async () => {
    expect(await followedRegistryTables({}, ORIGIN)).toBeUndefined();
    expect(await followedRegistryTables({ REGISTRY: registry({}) }, ORIGIN)).toBeUndefined();
    const failing = registry({ publishedTables: () => Promise.reject(new Error('down')) });
    expect(await followedRegistryTables({ REGISTRY: failing }, ORIGIN)).toBeUndefined();
    expect(await followedRegistryTables({ REGISTRY: registry({ publishedTables: async () => [] }) }, ORIGIN)).toEqual(
      [],
    );
  });

  test('reads the Registry’s URLs through its binding and every other URL as before', async () => {
    const { binding, paths } = servingRegistry();
    const elsewhere: string[] = [];
    const fetcher = registryAwareFetch({ REGISTRY: binding }, ORIGIN, (async (input: RequestInfo | URL) => {
      elsewhere.push(String(input));
      return new Response('elsewhere');
    }) as typeof fetch);
    expect(await (await fetcher(`${ORIGIN}tables/insane/header.json`)).json()).toMatchObject({ name: 'Insane' });
    expect(await (await fetcher('https://tables.example/table.html')).text()).toBe('elsewhere');
    expect(paths).toEqual(['/tables/insane/header.json']);
    expect(elsewhere).toEqual(['https://tables.example/table.html']);
  });

  test('reads a Registry table like any other, and drops it once the Registry no longer publishes it', async () => {
    const { binding, paths } = servingRegistry();
    const sources = (await followedRegistryTables({ REGISTRY: binding }, ORIGIN))!;
    expect(sources.map((source) => source.id)).toEqual(['registry-insane']);
    const offline = (async () => {
      throw new Error('no network in this test');
    }) as typeof fetch;
    const db = openDatabase(env.DB);
    const read = await refreshStaleDifficultyTable(
      db,
      registryAwareFetch({ REGISTRY: binding }, ORIGIN, offline),
      TABLE_REFRESH_INTERVAL_MS,
      sources,
    );
    expect(read).toBe('registry-insane');
    expect(paths).toEqual(['/tables/insane/', '/tables/insane/header.json', '/tables/insane/data.json']);
    const stored = () =>
      env.DB.prepare(
        `select t.id, t.name, (select count(*) from difficulty_table_entry e where e.table_id = t.id) as entries
         from difficulty_table t where t.id like '${REGISTRY_TABLE_PREFIX}%'`,
      ).all();
    expect((await stored()).results).toEqual([{ id: 'registry-insane', name: 'Insane', entries: 1 }]);

    await pruneRegistryTables(env.DB, ['registry-insane']);
    expect((await stored()).results).toHaveLength(1);
    await pruneRegistryTables(env.DB, []);
    expect((await stored()).results).toEqual([]);
  });
});
