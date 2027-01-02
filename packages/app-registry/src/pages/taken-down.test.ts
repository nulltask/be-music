import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: 'mod', SHOW_COURSES_AND_TABLES: 'true' };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
}, 60_000);
afterAll(() => dispose());

const read = async (path: string, as: string) => {
  const response = await registry.request(path, { as });
  expect(response.status, path).toBe(200);
  return response.text();
};

describe.each([
  { kind: 'packages', noun: 'packages', table: 'packages', name: 'title', more: [] },
  { kind: 'courses', noun: 'courses', table: 'courses', name: 'name', more: [['kind', 'grade']] },
  { kind: 'tables', noun: 'difficulty tables', table: 'difficulty_tables', name: 'name', more: [['symbol', 'X']] },
])('Studio’s $kind that were taken down', ({ kind, noun, table, name, more }) => {
  const as = `taken-down-${kind}`;
  const path = `/studio/${kind}?lang=en`;
  let publisherId: string;

  const create = async (title: string) => {
    const body = new URLSearchParams([['ownerPublisherId', publisherId], [name, title], ...more]);
    const response = await registry.request(`/${kind}`, { method: 'POST', as, body, redirect: 'manual' });
    expect(response.status).toBe(303);
    return new RegExp(`/${kind}/([^/]+)/edit`).exec(response.headers.get('location')!)![1]!;
  };
  const takeDown = (id: string) => env.DB.prepare(`update ${table} set state = 'yanked' where id = ?`).bind(id).run();

  beforeAll(async () => {
    publisherId = await registry.artistOf(as);
  });

  test('stay out of the list and the overview until asked for', async () => {
    const standing = await create('Standing work');
    expect(await read(path, as)).not.toContain('data-taken-down');
    await takeDown(await create('Gone work'));

    const list = await read(path, as);
    expect(list).toContain('Standing work');
    expect(list).not.toContain('Gone work');
    expect(list).toMatch(new RegExp(`href="/studio/${kind}\\?takenDown=1"[^>]*>Show 1 taken down<`));

    const all = await read(`${path}&takenDown=1`, as);
    expect(all).toContain('Standing work');
    expect(all).toContain('Gone work');
    expect(all).toMatch(new RegExp(`href="/studio/${kind}"[^>]*>Hide taken down ${noun}<`));

    const overview = await read('/studio?lang=en', as);
    const section = new RegExp(`data-studio-list="${kind}"[^]*?</section>`).exec(overview)![0];
    expect(section).toContain('Standing work');
    expect(section).not.toContain('Gone work');
    expect(section).toMatch(/data-studio-total>1 /);

    await takeDown(standing);
    const none = await read(path, as);
    expect(none).toContain(`All your ${noun} were taken down.`);
    expect(none).toContain('Show 2 taken down');
  });

  test('stay in view for a moderator', async () => {
    expect(await read(`/admin/studio/${publisherId}/${kind}`, 'mod')).toContain('Gone work');
    expect(await read(`/admin/studio/${publisherId}`, 'mod')).toContain('Gone work');
  });
});

test('the pages of a list that shows taken down Packages keep showing them', async () => {
  const as = 'taken-down-pages';
  const ownerPublisherId = await registry.artistOf(as);
  const body = new URLSearchParams({ ownerPublisherId, title: 'Gone work' });
  await registry.request('/packages', { method: 'POST', as, body, redirect: 'manual' });
  const { results } = await env.DB.prepare(`select name from pragma_table_info('packages')`).all<{ name: string }>();
  const own: Record<string, string> = {
    id: `printf('00000000-0000-4000-8000-%012d', i)`,
    slug: `'gone-' || i`,
    created_at: 'i',
    state: `'yanked'`,
  };
  const names = results.map((column) => column.name);
  await env.DB.prepare(
    `with recursive n(i) as (select 1 union all select i + 1 from n where i < 200)
     insert into packages (${names.join(', ')})
     select ${names.map((column) => own[column] ?? column).join(', ')} from n, packages where owner_publisher_id = ?`,
  )
    .bind(ownerPublisherId)
    .run();
  expect(await read('/studio/packages?lang=en', as)).not.toContain('rel="next"');
  const first = await read('/studio/packages?lang=en&takenDown=1', as);
  const next = /<a\b[^>]*rel="next"[^>]*>/.exec(first)![0];
  const href = /href="([^"]*)"/.exec(next)![1]!.replaceAll('&amp;', '&');
  expect(href).toContain('takenDown=1');
  expect(await read(`${href}&lang=en`, as)).toContain('Page 2 of 2');
});
