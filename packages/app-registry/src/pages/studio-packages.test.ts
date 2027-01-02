import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { PACKAGES_PER_PAGE } from '../packages/listing.ts';
import { draftSteps } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
}, 60_000);
afterAll(() => dispose());

const read = async (path: string, as: string) => (await registry.request(path, { as })).text();
const post = (path: string, as: string, fields: Record<string, string>) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(fields), redirect: 'manual' });
const generationOn = (page: string) => /name="generation" value="(\d+)"/.exec(page)![1]!;

describe('Studio’s Packages', () => {
  test('say what a Package is for, and how to make the first', async () => {
    const as = 'studio-pack-empty';
    await registry.artistOf(as);
    const ja = await read('/studio/packages?lang=ja', as);
    expect(ja).toContain('楽曲を集めて、プレイヤーがまとめてライブラリに追加できるパッケージを作成できます。');
    expect(ja).toMatch(
      /data-empty-packages[^]*?commandfor="new-package-dialog"[^]*?lucide-plus[^]*?パッケージを作成\s*<\/button>/,
    );
    expect(ja.match(/commandfor="new-package-dialog"/g)).toHaveLength(1);
    expect(ja).toContain('最初のパッケージを作成しましょう');
    expect(ja).toContain('作成すると、ここに表示されます。');
    expect(ja).not.toContain('data-package-total');
    const en = await read('/studio/packages?lang=en', as);
    expect(en).toContain('Group tracks into a package that players can add to their library all at once.');
    expect(en).toContain('Create your first package');
    expect(en).toContain('Packages you create will appear here.');
  });

  test('count what players get from a published Package, and what a draft holds until then', async () => {
    const as = 'studio-pack-ann';
    const steps = draftSteps(registry);
    const draft = await steps.readyDraft(as);
    const released = await registry.request(`/v0/drafts/${draft.id}/publish`, {
      method: 'POST',
      as,
      key: steps.key(),
      headers: { 'if-match': `"${draft.generation}"` },
      json: { visibility: 'public' },
    });
    expect(released.status).toBe(201);
    const { id: releaseId } = (await released.json()) as { id: string };
    const ownerPublisherId = await registry.artistOf(as);
    const created = await post('/packages', as, { ownerPublisherId, title: 'Pack', visibility: 'public' });
    const edit = new URL(created.headers.get('location')!, 'https://registry.example').pathname;
    const change = async (action: string, fields: Record<string, string> = {}) => {
      const generation = generationOn(await read(edit, as));
      expect((await post(edit.replace('edit', action), as, { generation, ...fields })).status).toBe(303);
    };
    const list = () => read('/studio/packages?lang=ja', as);
    const filled = await list();
    expect(filled).toContain('title="0曲"');
    expect(filled.match(/commandfor="new-package-dialog"/g)).toHaveLength(1);
    await change('entries', { op: 'add', releaseId });
    expect(await list()).toContain('title="1曲"');
    expect(await list()).toContain('下書き');
    await change('publish');
    // What the next revision drops stays with players until it is published.
    await change('entries', { op: 'remove', releaseId });
    const published = await list();
    expect(published).toMatch(/data-package-total>全1件</);
    expect(published).toContain('title="1曲"');
    expect(published).toContain('リビジョン 1');
  });

  test('go on past what one page holds', async () => {
    const as = 'studio-pack-many';
    const publisherId = await registry.artistOf(as);
    await post('/packages', as, { ownerPublisherId: publisherId, title: 'Newest', visibility: 'public' });
    const { results: columns } = await env.DB.prepare(`select name from pragma_table_info('packages')`).all<{
      name: string;
    }>();
    // Older copies share creation times in pairs, so a page may end between two Packages of the same moment.
    const own: Record<string, string> = {
      id: `printf('00000000-0000-4000-8000-%012d', i)`,
      slug: `'many-' || i`,
      created_at: 'i / 2',
    };
    const names = columns.map((column) => column.name);
    await env.DB.prepare(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ?1)
       insert into packages (${names.join(', ')})
       select ${names.map((name) => own[name] ?? name).join(', ')} from n, packages where owner_publisher_id = ?2`,
    )
      .bind(PACKAGES_PER_PAGE * 2, publisherId)
      .run();
    const to = (html: string, rel: string) =>
      /href="([^"]*)"/.exec(html.match(/<a\b[^>]*>/g)?.find((tag) => tag.includes(`rel="${rel}"`)) ?? '')?.[1];
    const rows = (html: string) => new Set([...html.matchAll(/\/packages\/([0-9a-f-]{36})\/edit/g)].map((m) => m[1]!));
    const first = await read('/studio/packages', as);
    expect(first).toContain('401 packages');
    expect(first).toContain('Page 1 of 3');
    const second = await read(to(first, 'next')!, as);
    const third = await read(to(second, 'next')!, as);
    expect(third).toContain('Page 3 of 3');
    expect(to(third, 'next')).toBeUndefined();
    const seen = [first, second, third].map(rows);
    expect(seen.map((ids) => ids.size)).toEqual([PACKAGES_PER_PAGE, PACKAGES_PER_PAGE, 1]);
    expect(new Set(seen.flatMap((ids) => [...ids])).size).toBe(401);
    expect(rows(await read(to(third, 'prev')!, as))).toEqual(seen[1]);
    expect(await read('/studio/packages?cursor=0.00000000-0000-4000-8000-000000000000', as)).toContain('Page 1 of 3');
    expect((await registry.request('/studio/packages?cursor=nope', { as })).status).toBe(400);
    // Studio's overview counts them all.
    expect(await read('/studio', as)).toMatch(/data-studio-list="packages"[^]*?data-studio-total>401 packages</);
  });
});
