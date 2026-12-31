import { sha256Hex } from '@be-music/shared-utils/hash';
import { describe, expect, test } from 'vite-plus/test';
import { CATALOG_KINDS } from '../db/schema.ts';
import type { Env } from '../env.ts';
import { bemuseSnapshot, buildCatalogSnapshot, CATALOG_BUILDER, type CatalogContext, type ListedRow } from './build.ts';

const row = (id: string, selected?: readonly string[]): ListedRow =>
  ({
    release_id: `release-${id}`,
    distribution_id: `distribution-${id}`,
    bemuse_prefix: `bemuse/${id}/`,
    ...(selected === undefined ? {} : { selected_chart_ids_json: JSON.stringify(selected) }),
  }) as ListedRow;

/** A bucket with `songs` by row, each read answered later than the one after it, and the MD5 `md5-<chart>` of a chart. */
function context(songs: Readonly<Record<string, unknown>>) {
  const reads = { open: 0, most: 0 };
  const bucket = {
    get: async (key: string) => {
      const id = key.split('/')[1]!;
      reads.most = Math.max(reads.most, (reads.open += 1));
      await new Promise((resolve) => setTimeout(resolve, id === 'a' ? 5 : 1));
      reads.open -= 1;
      return songs[id] === undefined ? null : { json: async () => songs[id] };
    },
  };
  const prepare = () => ({
    bind: (_release: string, chartIds: string) => ({
      all: async () => ({ results: (JSON.parse(chartIds) as string[]).map((id) => ({ md5: `md5-${id}` })) }),
    }),
  });
  const env = { ARTIFACTS: bucket, DB: { prepare }, PUBLIC_ORIGIN: 'https://registry.example' } as unknown as Env;
  return { ctx: { env, now: () => 0 } satisfies CatalogContext, reads };
}

describe('bemuseSnapshot', () => {
  test('reads the songs at once and lists them in the order of the catalog', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const { ctx, reads } = context(Object.fromEntries(ids.map((id) => [id, { title: id }])));
    const { songs } = await bemuseSnapshot(
      ctx,
      ids.map((id) => row(id)),
    );
    expect(songs.map(({ title, id }) => [title, id])).toEqual(ids.map((id) => [id, `distribution-${id}`]));
    expect(songs[0]!.path).toMatch(/\/releases\/release-a\/bemuse\/$/u);
    expect(reads.most).toBeGreaterThan(1);
    expect(reads.most).toBeLessThanOrEqual(6);
  });

  test('keeps the selected charts, and leaves out a song without one or without an export', async () => {
    const charts = [{ md5: 'md5-1' }, { md5: 'md5-2' }];
    const { ctx } = context({ a: { title: 'a', charts }, b: { title: 'b', charts }, d: { title: 'd', charts } });
    const rows = [row('a', ['2']), row('b', ['3']), row('c'), row('d')];
    const { songs } = await bemuseSnapshot(ctx, rows);
    expect(songs).toEqual([
      expect.objectContaining({ id: 'distribution-a', charts: [{ md5: 'md5-2' }] }),
      expect.objectContaining({ id: 'distribution-d', charts }),
    ]);
  });
});

describe('CATALOG_BUILDER', () => {
  /** What building every kind of catalog asks of the database, and the snapshot it writes of the same answers. */
  async function everyCatalog(): Promise<unknown[]> {
    const made: unknown[] = [];
    const listed: ListedRow = {
      release_id: 'release-a',
      distribution_id: 'distribution-a',
      track_id: 'track-a',
      revision: 2,
      manifest_digest: 'digest-a',
      metadata_manifest_digest: null,
      manifest_key: 'manifest-a',
      catalog_charts_json: null,
      bemuse_prefix: 'bemuse/a/',
      title: 'Title',
      artist: 'Artist',
      publisher_id: 'publisher-a',
      publisher_kind: 'artist',
      publisher_name: 'Publisher',
    };
    const selected: ListedRow = {
      ...listed,
      release_id: 'release-b',
      metadata_manifest_digest: 'digest-b',
      catalog_charts_json: JSON.stringify([{ chartId: 'chart-1' }, { chartId: 'chart-2' }]),
      position: 1,
      selected_chart_ids_json: '["chart-2"]',
    };
    const rowsOf = (sql: string): unknown[] => {
      if (sql.includes('as release_id')) return [listed, selected];
      if (sql.includes('as name') || sql.includes(' name from ')) return [{ id: 'target', name: 'Name' }];
      if (sql.includes('cr.md5')) return [{ md5: 'md5-2' }];
      return [{ id: 'edition', revision: 3 }];
    };
    const prepare = (text: string) => {
      const sql = text.replaceAll(/\s+/g, ' ');
      const statement = {
        bind: (...values: unknown[]) => {
          made.push([sql, values]);
          return statement;
        },
        all: async () => ({ results: rowsOf(sql) }),
        first: async () => rowsOf(sql)[0],
      };
      return statement;
    };
    const env = {
      DB: { prepare, batch: (statements: { all(): unknown }[]) => Promise.all(statements.map((each) => each.all())) },
      ARTIFACTS: {
        get: async () => ({ json: async () => ({ title: 'Song', charts: [{ md5: 'md5-1' }, { md5: 'md5-2' }] }) }),
        put: async (_key: string, text: string) => made.push(JSON.parse(text)),
      },
      PUBLIC_ORIGIN: 'https://registry.example',
    } as unknown as Env;
    for (const kind of CATALOG_KINDS) {
      made.push(kind);
      await buildCatalogSnapshot({ env, now: () => 0 }, { kind, id: kind === 'bemuse' ? '' : 'target' }, 7);
    }
    return made;
  }

  test('is raised when a catalog would list or say something else', async () => {
    const made = await everyCatalog();
    // Each kind asks something and writes a snapshot.
    expect(made.filter((entry) => typeof entry === 'object' && !Array.isArray(entry))).toHaveLength(
      CATALOG_KINDS.length,
    );
    expect(
      { builder: CATALOG_BUILDER, made: sha256Hex(JSON.stringify(made)).slice(0, 16) },
      'What builds the catalogs changed. Snapshots already stored are served until the builder is another, so raise ' +
        'CATALOG_BUILDER if a catalog would list or say something else, and then record both here. Record the digest ' +
        'alone if every catalog stays the same.',
    ).toEqual({ builder: 0, made: 'c4a4c34f75ec6348' });
  });
});
