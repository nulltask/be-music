import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';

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

const post = (path: string, as: string, fields: Record<string, string>) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(fields), redirect: 'manual' });
const text = async (path: string, as: string) => (await registry.request(path, { as })).text();

describe('profile and Team pages', () => {
  test('edit the Artist profile, and send /me to it', async () => {
    await registry.artistOf('pub-amy');
    expect((await registry.request('/me', { as: 'pub-amy', redirect: 'manual' })).headers.get('location')).toBe(
      '/settings',
    );
    const saved = await post('/settings/artist', 'pub-amy', {
      bio: 'Makes BMS.',
      links: 'https://example.com/a\r\n\r\nhttps://example.com/b',
    });
    expect(saved.headers.get('location')).toBe('/settings?notice=saved');
    const page = await text('/settings?notice=saved', 'pub-amy');
    expect(page).toContain('Makes BMS.</textarea');
    expect(page).toContain('https://example.com/a\nhttps://example.com/b</textarea');
    expect((await post('/settings/artist', 'pub-amy', { links: 'http://example.com' })).status).toBe(400);
  });

  test('create a Team, invite a member by handle and let them accept', async () => {
    await registry.artistOf('pub-ben');
    await registry.artistOf('pub-cat');
    const created = await post('/teams', 'pub-ben', { slug: 'Pub-Team', displayName: 'Pub Team' });
    expect(created.status).toBe(303);
    const manage = created.headers.get('location')!;
    const id = /^\/teams\/([0-9a-f-]+)\/manage$/.exec(manage)![1]!;
    expect(await text('/settings', 'pub-ben')).toContain(`href="/teams/${id}/manage"`);
    expect((await registry.request(manage, { as: 'pub-cat' })).status).toBe(403);

    const search = `/teams/${id}/artist-suggestions?q=pub-cat`;
    expect(await (await registry.request(search, { as: 'pub-ben' })).json()).toMatchObject({
      items: [{ id: 'pub-cat' }],
    });
    expect((await registry.request(search, { as: 'pub-cat' })).status).toBe(403);
    const invited = await post(`/teams/${id}/invitations`, 'pub-ben', { artist: '@pub-cat', role: 'editor' });
    expect(invited.status).toBe(200);
    const page = await invited.text();
    const link = /value="(http[^"]+\/invitations\/[^"]+)"/.exec(page)![1]!.replaceAll('&amp;', '&');
    // The token is shown once: the page does not show it again.
    expect(await text(manage, 'pub-ben')).not.toContain('data-invitation-link');
    expect((await post(`/teams/${id}/invitations`, 'pub-ben', { artist: 'nobody', role: 'editor' })).status).toBe(404);

    const { pathname, searchParams } = new URL(link);
    expect(await text(`${pathname}?${searchParams}`, 'pub-cat')).toContain(`action="${pathname}/accept"`);
    const accepted = await post(`${pathname}/accept`, 'pub-cat', { token: searchParams.get('token')! });
    expect(accepted.headers.get('location')).toBe('/settings?notice=joined');
    expect(await text('/settings', 'pub-cat')).toContain('Pub Team');

    // An owner changes roles; the editor leaves on their own.
    const members = await text(manage, 'pub-ben');
    expect(members).toContain('/members/pub-cat/role');
    expect((await post(`/teams/${id}/members/pub-cat/role`, 'pub-ben', { role: 'admin' })).status).toBe(303);
    const left = await post(`/teams/${id}/members/pub-cat/remove`, 'pub-cat', {});
    expect(left.headers.get('location')).toBe('/settings?notice=left');
    expect(await text('/settings', 'pub-cat')).not.toContain('Pub Team');
  });

  test('rename a Team from its settings', async () => {
    await registry.artistOf('pub-dan');
    const created = await post('/teams', 'pub-dan', { slug: 'pub-rename', displayName: 'Before' });
    const manage = created.headers.get('location')!;
    const id = /^\/teams\/([0-9a-f-]+)\/manage$/.exec(manage)![1]!;
    expect(
      (await post(`/teams/${id}/settings`, 'pub-dan', { slug: 'pub-renamed', displayName: 'After' })).headers.get(
        'location',
      ),
    ).toBe(`${manage}?notice=saved`);
    expect(await text(manage, 'pub-dan')).toContain('@pub-renamed');
  });
});
