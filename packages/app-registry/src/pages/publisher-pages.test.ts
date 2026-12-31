import { generatedTeamAvatarSVG } from '@be-music/service-avatar';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from '../env.ts';
import { profileBody } from './publisher-pages.ts';
import { renderHTML } from '@be-music/service-web-theme/server';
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

  test('introduce the Artist once, and link the public page only where the link above leads elsewhere', () => {
    const artist = { id: 'a', kind: 'artist', slug: 'amy', displayName: 'Amy', bio: '', links: [] } as never;
    const render = (locale: 'en' | 'ja', acting: boolean) => renderHTML(profileBody(locale, { artist, acting }));
    const own = render('ja', true);
    expect(own).toContain('クリエイターの公開ページに表示する、あなたの紹介です。');
    expect(own).toContain('表示名・ユーザー名・アイコンは、Be-Music アカウントと共通です。');
    expect(own).toContain('data-add="リンクを追加"');
    expect(own).not.toContain('href="/artists/amy"');
    const asTeam = render('en', false);
    expect(asTeam).toContain('Your introduction on your public creator page.');
    expect(asTeam).toContain('href="/artists/amy"');
    expect(asTeam).toContain('You can add up to 8 links.');
  });

  test('read the escapes of an address once, and know no page behind a malformed one', async () => {
    await registry.artistOf('pub-percent', '100%', 'Percent');
    const artist = await registry.request('/artists/100%25');
    expect(artist.status).toBe(200);
    expect(await artist.text()).toContain('Percent');
    for (const path of ['/artists/%', '/artists/99%25', '/teams/%', '/packages/%', '/preview/unknown/bemuse/%']) {
      expect((await registry.request(path)).status).toBe(404);
    }
  });

  test('create a Team, invite a member by handle and let them accept', async () => {
    await registry.artistOf('pub-ben');
    await registry.artistOf('pub-cat');
    const created = await post('/teams', 'pub-ben', { slug: 'Pub-Team', displayName: 'Pub Team' });
    expect(created.status).toBe(303);
    const manage = created.headers.get('location')!;
    const id = /^\/teams\/([0-9a-f-]+)\/manage$/.exec(manage)![1]!;
    const none = await text('/teams', 'pub-cat');
    expect(none).toContain('You’re not in a team yet');
    expect(none).toMatch(/data-empty-teams[^]*?data-dialog-open="new-team-dialog"/);
    const teams = await text('/teams', 'pub-ben');
    expect(teams).toMatch(new RegExp(`data-row-link\\s+href="/teams/${id}/manage"`));
    expect(teams).toMatch(/href="\/teams\/pub-team"\s*>Public page/);
    expect(teams).toContain('1 team<');
    expect(teams.match(/action="\/teams"/g)).toHaveLength(1);
    // The profile no longer lists Teams; the Teams page and its nested navigation do.
    const profile = await text('/settings', 'pub-ben');
    expect(profile).not.toContain('id="teams"');
    expect(profile).not.toContain('data-team-nav');
    expect(teams).toContain('data-team-nav');
    const nested = await text(manage, 'pub-ben');
    expect(nested).toContain('data-team-nav');
    expect(nested).toMatch(new RegExp(`href="/teams/${id}/manage"\\s*aria-current="page"`));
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
    expect(accepted.headers.get('location')).toBe('/teams?notice=joined');
    expect(await text('/teams?notice=joined', 'pub-cat')).toContain('Pub Team');

    // An owner changes roles; the editor leaves on their own.
    const members = await text(manage, 'pub-ben');
    expect(members).toContain('/members/pub-cat/role');
    expect((await post(`/teams/${id}/members/pub-cat/role`, 'pub-ben', { role: 'admin' })).status).toBe(303);
    const left = await post(`/teams/${id}/members/pub-cat/remove`, 'pub-cat', {});
    expect(left.headers.get('location')).toBe('/teams?notice=left');
    expect(await text('/teams', 'pub-cat')).not.toContain('Pub Team');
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

  test('give a Team an avatar, shown as a squircle, and go back to the generated one', async () => {
    await registry.artistOf('pub-eve');
    await registry.artistOf('pub-fay');
    const created = await post('/teams', 'pub-eve', { slug: 'pub-avatar', displayName: 'Avatar Team' });
    const manage = created.headers.get('location')!;
    const id = /^\/teams\/([0-9a-f-]+)\/manage$/.exec(manage)![1]!;

    // Without an upload, the Registry draws one from the Team's ID.
    const generated = await registry.request('/teams/pub-avatar/avatar');
    expect(generated.status).toBe(200);
    expect(generated.headers.get('content-type')).toContain('image/svg+xml');
    expect(await generated.text()).toBe(generatedTeamAvatarSVG(id));
    expect((await registry.request('/teams/nobody-here/avatar')).status).toBe(404);
    const page = await text(manage, 'pub-eve');
    expect(page).toMatch(/data-shape="squircle"[^>]*>\s*<img\s+src="\/teams\/pub-avatar\/avatar\?v=g0"/);
    expect(page).not.toContain('/avatar/remove');

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const upload = (as: string, bytes: Uint8Array<ArrayBuffer>) => {
      const body = new FormData();
      body.set('avatar', new File([bytes], 'a.png', { type: 'image/png' }));
      return registry.request(`/teams/${id}/avatar`, { method: 'POST', as, body, redirect: 'manual' });
    };
    expect((await upload('pub-fay', png)).status).toBe(403);
    expect((await upload('pub-eve', new Uint8Array([1, 2, 3]))).status).toBe(415);
    const saved = await upload('pub-eve', png);
    expect(saved.headers.get('location')).toBe(`${manage}?notice=saved`);
    const uploaded = await registry.request('/teams/pub-avatar/avatar?v=1');
    expect(uploaded.headers.get('content-type')).toBe('image/png');
    expect(uploaded.headers.get('cache-control')).toContain('immutable');
    expect(new Uint8Array(await uploaded.arrayBuffer())).toEqual(png);
    expect(await text(manage, 'pub-eve')).toContain('/avatar/remove');

    const keys = async () => (await env.ARTIFACTS!.list({ prefix: `avatars/${id}/` })).objects.map((o) => o.key);
    expect(await keys()).toHaveLength(1);
    await post(`/teams/${id}/avatar/remove`, 'pub-eve', {});
    expect(await keys()).toHaveLength(0);
    expect((await registry.request('/teams/pub-avatar/avatar')).headers.get('content-type')).toContain('svg');
  });
});
