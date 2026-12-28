import { describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { bemuseSnapshot, type CatalogContext, type ListedRow } from './build.ts';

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
