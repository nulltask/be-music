import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { searchableSlug } from './publishers/teams.ts';
import { createTestRegistry, startTestBindings } from './test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
}, 60_000);

afterAll(async () => {
  await dispose();
});

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const post = (path: string, as: string, fields: Record<string, string>) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(fields), redirect: 'manual' });

const KINDS: { path: string; table?: string; fields: Record<string, string> }[] = [
  { path: 'packages', fields: { title: 'No Slug' } },
  { path: 'courses', fields: { name: 'No Slug', kind: 'grade' } },
  { path: 'tables', table: 'difficulty_tables', fields: { name: 'No Slug', symbol: '★' } },
];

test('searchableSlug leaves out an ID that stands in for a slug', () => {
  expect(searchableSlug('id', 'id')).toBe('');
  expect(searchableSlug('id', 'own')).toBe('own');
});

describe.each(KINDS)('$path without a slug', ({ path, table = path, fields }) => {
  const stored = (id: string) =>
    env.DB.prepare(`select slug, search_text from ${table} where id = ?`)
      .bind(id)
      .first<{ slug: string; search_text: string }>();

  test('the API uses the ID, and still refuses a malformed slug', async () => {
    const ownerPublisherId = await registry.artistOf('slug-api');
    const create = (key: string, extra: object) =>
      registry.request(`/v0/${path}`, {
        method: 'POST',
        as: 'slug-api',
        key: `${path}-${key}`,
        json: { ownerPublisherId, ...fields, ...extra },
      });
    const response = await create('none', {});
    expect(response.status).toBe(201);
    const created = await json(response);
    expect(created.slug).toBe(created.id);
    const row = (await stored(created.id))!;
    expect(row.slug).toBe(created.id);
    expect(row.search_text.trim()).toBe('no slug');
    expect((await create('bad', { slug: 'a--b' })).status).toBe(422);
  });

  test('the form uses the ID when the field is empty', async () => {
    const ownerPublisherId = await registry.artistOf('slug-form');
    const response = await post(`/${path}`, 'slug-form', { ownerPublisherId, slug: ' ', ...fields });
    expect(response.status).toBe(303);
    const id = response.headers.get('location')!.split('/')[2]!;
    expect((await stored(id))?.slug).toBe(id);
    const page = await (await registry.request(`/registrations/${path}`, { as: 'slug-form' })).text();
    const input = /<input[^>]*name="slug"[^>]*aria-describedby="slug-hint"[^>]*>/.exec(page)![0];
    expect(input).not.toContain('required');
  });
});

describe('Teams without a slug', () => {
  test('use the ID, which a search does not match, and return to it when the slug is cleared', async () => {
    await registry.artistOf('slug-team');
    const response = await post('/teams', 'slug-team', { slug: '', displayName: 'Nameless' });
    expect(response.status).toBe(303);
    const manage = response.headers.get('location')!;
    const id = manage.split('/')[2]!;
    const slug = async () => (await json(await registry.request(`/v0/teams/${id}`))).slug;
    const found = async (q: string) =>
      ((await json(await registry.request(`/v0/teams?q=${q}`))).items as { id: string }[]).map((team) => team.id);
    expect(await slug()).toBe(id);
    expect((await registry.request(`/teams/${id}`)).status).toBe(200);
    expect(await found(id)).toEqual([]);
    expect(await found('nameless')).toEqual([id]);
    expect(await (await registry.request(manage, { as: 'slug-team' })).text()).not.toContain(`@${id}`);

    await post(`/teams/${id}/settings`, 'slug-team', { slug: 'named-team', displayName: 'Nameless' });
    expect(await slug()).toBe('named-team');
    expect(await found('named-team')).toEqual([id]);
    await post(`/teams/${id}/settings`, 'slug-team', { slug: '', displayName: 'Nameless' });
    expect(await slug()).toBe(id);
  });
});
