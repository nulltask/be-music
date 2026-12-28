import type { RegistryPublishedTable } from '@be-music/registry-schema';
import { askBinding } from '@be-music/registry-schema';
import type { Env } from '../env.ts';
import type { DifficultyTableSource } from './sources.ts';

/**
 * The difficulty tables Be-Music Registry publishes, followed besides the fixed list (ADR 0055). Each keeps the
 * Scoreboard's id `registry-{slug}`, so a Registry table never takes the id of a table on the fixed list.
 */
export const REGISTRY_TABLE_PREFIX = 'registry-';

/** The sources of the Registry's published tables: each table's page, whose `bmstable` meta names its header. */
export function registryTableSources(
  tables: readonly RegistryPublishedTable[],
  registryOrigin: string,
): DifficultyTableSource[] {
  return tables
    .filter((table) => /^[a-z0-9-]{1,64}$/.test(table.slug))
    .map((table) => ({ id: REGISTRY_TABLE_PREFIX + table.slug, url: `${registryOrigin}tables/${table.slug}/` }));
}

/**
 * The tables the Registry publishes now, as sources, or `undefined` when it cannot say (no binding, a Registry that
 * predates the call, a failure): then the Scoreboard keeps the Registry tables it has, rather than dropping them.
 */
export async function followedRegistryTables(
  env: Pick<Env, 'REGISTRY'>,
  registryOrigin: string,
): Promise<DifficultyTableSource[] | undefined> {
  const registry = env.REGISTRY;
  const tables = await askBinding<RegistryPublishedTable[] | undefined>(
    registry?.publishedTables === undefined ? undefined : () => registry.publishedTables!(),
    undefined,
    10_000,
  );
  return tables === undefined ? undefined : registryTableSources(tables, registryOrigin);
}

/**
 * A fetch that reads the Registry's own URLs through its binding, so its tables are read while the preview's hosts
 * are behind Cloudflare Access, and every other URL through `fallback`.
 */
export function registryAwareFetch(
  env: Pick<Env, 'REGISTRY'>,
  registryOrigin: string,
  fallback: typeof fetch,
): typeof fetch {
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const registry = env.REGISTRY;
    if (registry?.fetch !== undefined && url.startsWith(registryOrigin)) return registry.fetch(new Request(url, init));
    return fallback(input, init);
  };
}

/**
 * Removes the Registry tables it no longer publishes (taken down, made unlisted, or their Publisher suspended), with
 * their entries: `published` holds the ids of those it publishes now.
 */
export async function pruneRegistryTables(d1: D1Database, published: readonly string[]): Promise<void> {
  const stale = `select id from difficulty_table where id like '${REGISTRY_TABLE_PREFIX}%'
    and id not in (select value from json_each(?))`;
  const ids = JSON.stringify(published);
  await d1.batch([
    d1.prepare(`delete from difficulty_table_entry where table_id in (${stale})`).bind(ids),
    d1.prepare(`delete from difficulty_table where id in (${stale})`).bind(ids),
  ]);
}
