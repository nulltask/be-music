import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { TRACKS_PER_PAGE } from '../drafts/tracks.ts';
import type { Env } from '../env.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { STUDIO_ROWS } from './studio-pages.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
}, 60_000);
afterAll(() => dispose());

const read = async (as: string, lang = 'en') => (await registry.request(`/studio?lang=${lang}`, { as })).text();

/** A track's ID for `i`, and `count` new ones: track `i` was made at `i` and last changed at `changed`. */
const trackId = (prefix: string, i: number) => `${prefix}000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const addDrafts = async (
  as: string,
  prefix: string,
  count: number,
  of: (i: number) => { state: string; changed: number },
) => {
  const publisherId = await registry.artistOf(as);
  const rows = Array.from({ length: count }, (_, i) => ({ id: trackId(prefix, i), i, ...of(i) }));
  await env.DB.prepare(
    `insert into drafts (id, publisher_id, created_by_account_sub, state, config_json, created_at, updated_at)
     select value ->> 'id', ?1, ?2, value ->> 'state', json_object('track', json_object('title', 'Song ' || (value ->> 'i'),
       'artist', 'A', 'genre', 'G')), value ->> 'i', value ->> 'changed' from json_each(?3)`,
  )
    .bind(publisherId, as, JSON.stringify(rows))
    .run();
};

/** The tracks each of the overview's lists shows, in order. */
const listed = (html: string, id: string) => {
  const from = html.indexOf(`data-studio-list="${id}"`);
  if (from === -1) return undefined;
  const section = html.slice(from, html.indexOf('</section>', from));
  return [...section.matchAll(/data-row-link[^>]*href="\/drafts\/[0-9a-f]+-0000-4000-8000-0*(\d+)"/g)].map((m) =>
    Number(m[1]),
  );
};

describe('Studio’s overview', () => {
  test('tells a new Creator only how to register a first track', async () => {
    await registry.artistOf('studio-new');
    const ja = await read('studio-new', 'ja');
    expect(ja).toMatch(
      /data-studio-empty[^]*?最初の楽曲を登録しましょう[^]*?href="\/studio\/tracks#new-track-dialog"[^]*?BMS をアップロード/,
    );
    expect(ja).not.toContain('data-studio-list');
    expect(await read('studio-new')).toContain('Register your first track');
  });

  test('puts every stopped track first, and the last changed after it, beyond one page of the list', async () => {
    const as = 'studio-many';
    const count = TRACKS_PER_PAGE + 50;
    // The oldest ten stopped, and the oldest of the rest changed last.
    await addDrafts(as, 'aa', count, (i) => ({
      state: i < 7 ? 'NEEDS_FIX' : i < 10 ? 'FAILED' : 'SCANNED',
      changed: i < 20 ? 10_000 - i : i,
    }));
    const html = await read(as);
    expect(listed(html, 'attention')).toEqual([0, 1, 2, 3, 4]);
    expect(html).toMatch(/data-studio-list="attention"[^]*?data-studio-total>10 tracks</);
    expect(html).toMatch(/href="\/studio\/tracks" data-studio-more>\s*5 more in your tracks/);
    expect(listed(html, 'tracks')).toEqual([10, 11, 12, 13, 14]);
    expect(html).toMatch(new RegExp(`data-studio-list="tracks"[^]*?data-studio-total>${count} tracks<`));
  });

  test('links no further list when it shows all that stopped, and says when no other track is left', async () => {
    const as = 'studio-few';
    await addDrafts(as, 'bb', STUDIO_ROWS, (i) => ({ state: 'FAILED', changed: i }));
    const html = await read(as, 'ja');
    expect(listed(html, 'attention')).toHaveLength(STUDIO_ROWS);
    expect(html).not.toContain('data-studio-more');
    expect(listed(html, 'tracks')).toEqual([]);
    expect(html).toContain('ほかの楽曲はありません。');
    expect(html).toMatch(/まだパッケージはありません。[^]*?href="\/studio\/packages#new-package-dialog"/);
  });
});
