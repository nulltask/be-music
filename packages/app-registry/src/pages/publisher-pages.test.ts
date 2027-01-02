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
    // The profile no longer lists Teams; the Teams page does.
    const profile = await text('/settings', 'pub-ben');
    expect(profile).not.toContain('id="teams"');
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
    expect(page).toMatch(/id="invite-dialog"[^>]*data-open-on-load[^]*?data-invitation-link/);
    // The page is the Team's: what leads back to it does not lead to the form's own path.
    expect(page).toMatch(new RegExp(`name="returnTo" value="${manage}"`));
    // Without the script no dialog opens, and the link shows on the page.
    expect(page.slice(page.indexOf('data-invitation-fallback'))).toContain(link.replaceAll('&', '&amp;'));
    expect(await text(manage, 'pub-ben')).toMatch(/Pending invitations[^]*?1 invitation<[^]*?pub-cat[^]*?Expires /i);

    // What cannot be sent comes back in the dialog, with what was typed.
    const unknown = await post(`/teams/${id}/invitations`, 'pub-ben', { artist: '@Nobody', role: 'admin' });
    expect(unknown.status).toBe(404);
    const again = await unknown.text();
    expect(again).toMatch(/id="invite-dialog"[^>]*data-open-on-load/);
    expect(again).toMatch(/value="admin" selected[^]*?value="nobody"[^]*?No creator has this username/);
    const present = await post(`/teams/${id}/invitations`, 'pub-ben', { artist: 'pub-ben', role: 'editor' });
    expect(present.status).toBe(409);
    expect(await present.text()).toContain('They are already in the team.');

    const { pathname, searchParams } = new URL(link);
    expect(await text(`${pathname}?${searchParams}`, 'pub-cat')).toContain(`action="${pathname}/accept"`);
    const accepted = await post(`${pathname}/accept`, 'pub-cat', { token: searchParams.get('token')! });
    expect(accepted.headers.get('location')).toBe(`${manage}?notice=joined`);
    // The member now acts as the Team.
    expect(accepted.headers.get('set-cookie')).toContain(`registry-publisher=${id}`);
    expect(await text(`${manage}?notice=joined`, 'pub-cat')).toContain('You joined Pub Team.');

    // An owner changes roles; the editor leaves on their own.
    const members = await text(manage, 'pub-ben');
    expect(members).toContain('/members/pub-cat/role');
    expect(members).toContain('2 members<');
    // Removing asks first; the only owner can neither leave nor take another role, and reads why.
    expect(members).toMatch(/data-dialog-open="remove-member-\d"/);
    expect(members).toMatch(/<dialog[^>]*id="remove-member-\d"[^]*?action="\/teams\/[^"]+\/members\/pub-cat\/remove"/);
    expect(members).toMatch(/aria-describedby="only-owner-role"\s+disabled/);
    expect(members).toMatch(/data-dialog-open="leave-dialog"\s+disabled/);
    expect(members.match(/Make another member an owner first\./g)).toHaveLength(2);
    expect(members).not.toContain('<dialog class="dialog" id="leave-dialog"');
    const editor = await text(manage, 'pub-cat');
    expect(editor).toMatch(/<dialog[^>]*id="leave-dialog"/);
    for (const absent of ['invite-dialog', 'remove-member-', 'name="role"', 'id="settings"']) {
      expect(editor).not.toContain(absent);
    }
    const promoted = await post(`/teams/${id}/members/pub-cat/role`, 'pub-ben', { role: 'owner' });
    expect(promoted.headers.get('location')).toBe(`${manage}?notice=role`);
    // With another owner, the first may leave.
    expect(await text(`${manage}?notice=role`, 'pub-ben')).toMatch(/Role changed\.[^]*<dialog[^>]*id="leave-dialog"/);
    const left = await post(`/teams/${id}/members/pub-cat/remove`, 'pub-cat', {});
    expect(left.headers.get('location')).toBe('/teams?notice=left');
    expect(await text('/teams', 'pub-cat')).not.toContain('Pub Team');
  });

  test('tell the invitee what the invitation offers, or why its link no longer works', async () => {
    for (const name of ['inv-amy', 'inv-bob', 'inv-cat']) await registry.artistOf(name);
    const created = await post('/teams', 'inv-amy', { slug: 'inv-team', displayName: 'Inv Team' });
    const manage = created.headers.get('location')!;
    const id = manage.split('/')[2]!;
    const invite = async (role: string) => {
      const answer = await (await post(`/teams/${id}/invitations`, 'inv-amy', { artist: 'inv-bob', role })).text();
      const url = new URL(/value="(http[^"]+\/invitations\/[^"]+)"/.exec(answer)![1]!.replaceAll('&amp;', '&'));
      return { page: url.pathname + url.search, path: url.pathname, token: url.searchParams.get('token')! };
    };
    const accept = (link: { path: string; token: string }, as = 'inv-bob') =>
      post(`${link.path}/accept`, as, { token: link.token });

    const first = await invite('editor');
    const link = await invite('admin');
    const offer = await text(link.page, 'inv-bob');
    expect(offer).toContain('Invitation to Inv Team');
    expect(offer).toMatch(/INV-AMY invited you[^]*?@inv-team[^]*?Admin<[^]*?invites editors[^]*?Expires/);
    expect(offer).toMatch(/form="accept-form"/);
    // The newer invitation replaced the first, whose link says so, also when it is accepted all the same.
    expect(await text(first.page, 'inv-bob')).toContain('This invitation link no longer works.');
    const refused = await accept(first);
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain('This invitation link no longer works.');

    // Another Account, a wrong token and an unknown invitation read the same, and name no Team.
    const wrong = [
      registry.request(link.page, { as: 'inv-cat' }),
      registry.request(`${link.path}?token=${'A'.repeat(43)}`, { as: 'inv-bob' }),
      registry.request(link.path, { as: 'inv-cat' }),
      registry.request('/invitations/nothing?token=x', { as: 'inv-bob' }),
      accept(link, 'inv-cat'),
      accept({ path: link.path, token: 'x' }),
    ];
    for (const response of await Promise.all(wrong)) {
      expect(response.status).toBe(404);
      const page = await response.text();
      expect(page).toContain('Invitation not found');
      expect(page).not.toContain('Inv Team');
    }
    // The notification of the invitation links to it without the token, which the invitee's own session stands in for.
    expect(await text(link.path, 'inv-bob')).toContain('Invitation to Inv Team');
    const signedOut = await (await registry.request(link.page)).text();
    expect(signedOut).toContain('Sign in to see the invitation.');
    expect(signedOut).not.toContain('Inv Team');

    registry.state.clock += 8 * 24 * 60 * 60 * 1000;
    const expired = await text(link.page, 'inv-bob');
    expect(expired).toContain('This invitation has expired.');
    expect(expired).not.toContain('accept-form');
    expect(await (await accept(link)).text()).toContain('This invitation has expired.');

    const last = await invite('editor');
    expect((await accept(last)).status).toBe(303);
    const member = await text(last.page, 'inv-bob');
    expect(member).toMatch(new RegExp(`already in this team[^]*?href="${manage}"`));
    await post(`/teams/${id}/members/inv-bob/remove`, 'inv-bob', {});
    expect(await text(last.page, 'inv-bob')).toContain('This invitation has been used.');
  });

  test('invite someone without an Account by an open link, and take one back', async () => {
    await registry.artistOf('open-amy');
    const manage = (await post('/teams', 'open-amy', { slug: 'open-team', displayName: 'Open Team' })).headers.get(
      'location',
    )!;
    const id = manage.split('/')[2]!;
    const invite = async () => {
      const page = await (await post(`/teams/${id}/invitations`, 'open-amy', { artist: '', role: 'editor' })).text();
      expect(page).toContain('The first person to accept it joins the team.');
      return new URL(/value="(http[^"]+\/invitations\/[^"]+)"/.exec(page)![1]!.replaceAll('&amp;', '&'));
    };
    const link = await invite();
    const path = link.pathname + link.search;
    // Signed out, the page tells how to get an Account, and signing in returns to the link with its token.
    const signedOut = await (await registry.request(path)).text();
    expect(signedOut).toContain('you can create one as you sign in');
    expect(signedOut).not.toContain('Open Team');
    const signIn = /href="([^"]+)"\s+data-sign-in/.exec(signedOut)![1]!.replaceAll('&amp;', '&');
    expect(decodeURIComponent(signIn)).toContain(path);

    // The inviter sees only that they are a member; without the token there is no invitation.
    expect(await text(path, 'open-amy')).toContain('already in this team');
    registry.profiles.set('open-new', { handle: 'open-new', displayName: 'New' });
    expect((await registry.request(link.pathname, { as: 'open-new' })).status).toBe(404);
    expect(await text(path, 'open-new')).toMatch(/OPEN-AMY invited you[^]*?form="accept-form"/);
    const token = link.searchParams.get('token')!;
    expect((await post(`${link.pathname}/accept`, 'open-new', { token })).headers.get('location')).toBe(
      `${manage}?notice=joined`,
    );
    registry.profiles.set('open-late', { handle: 'open-late', displayName: 'Late' });
    const late = await registry.request(path, { as: 'open-late' });
    expect(late.status).toBe(404);
    expect(await late.text()).toContain('Someone else may have used the link already.');

    const second = await invite();
    const pending = await text(manage, 'open-amy');
    expect(pending).toMatch(/Pending invitations[^]*?Anyone with the link[^]*?data-dialog-open="revoke-invitation-1"/);
    const action = /action="(\/teams\/[^"]+\/invitations\/[^"]+\/revoke)"/.exec(pending)![1]!;
    expect((await post(action, 'open-amy', {})).headers.get('location')).toBe(`${manage}?notice=revoked`);
    expect(await text(`${manage}?notice=revoked`, 'open-amy')).toContain('Invitation revoked.');
    expect(await text(second.pathname + second.search, 'open-late')).toContain('This invitation link no longer works.');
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
