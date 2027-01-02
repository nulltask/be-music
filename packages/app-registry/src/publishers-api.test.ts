import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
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

const json = async (response: Response) => (await response.json()) as Record<string, unknown>;

async function createTeam(owner: string, slug: string, displayName = slug) {
  const response = await registry.request('/v0/teams', {
    method: 'POST',
    as: owner,
    key: `create-${slug}`,
    json: { slug, displayName },
  });
  expect(response.status).toBe(201);
  return (await json(response)).id as string;
}

async function invite(teamId: string, by: string, artistId: string, role: string) {
  return registry.request(`/v0/teams/${teamId}/invitations`, {
    method: 'POST',
    as: by,
    key: `invite-${artistId}-${role}-${by}`,
    json: { artistId, role },
  });
}

async function join(teamId: string, by: string, member: string, role: string) {
  const artistId = await registry.artistOf(member);
  const invitation = await json(await invite(teamId, by, artistId, role));
  const accepted = await registry.request(`/v0/invitations/${invitation.id as string}/accept`, {
    method: 'POST',
    as: member,
    json: { token: invitation.token },
  });
  expect(accepted.status).toBe(200);
}

describe('authentication', () => {
  test('answers problem+json: 401 signed out, 403 for a guest', async () => {
    const signedOut = await registry.request('/v0/me/artist');
    expect(signedOut.status).toBe(401);
    expect(signedOut.headers.get('content-type')).toBe('application/problem+json');
    expect(await json(signedOut)).toMatchObject({
      status: 401,
      code: 'sign-in-required',
      requestId: expect.any(String),
    });
    const guest = await registry.request('/v0/me/artist', { as: 'guest', headers: { 'x-test-guest': '1' } });
    expect(guest.status).toBe(403);
    expect((await json(guest)).code).toBe('account-required');
  });

  test('refuses a cookie-authenticated update from another origin, but not a bearer one', async () => {
    await registry.artistOf('origin-check');
    const crossSite = await registry.request('/v0/me/artist', {
      method: 'PATCH',
      as: 'origin-check',
      headers: { origin: 'https://evil.example' },
      json: { bio: 'x' },
    });
    expect(crossSite.status).toBe(403);
    expect((await json(crossSite)).code).toBe('invalid-origin');
    const bearer = await registry.request('/v0/me/artist', {
      method: 'PATCH',
      as: 'origin-check',
      headers: { origin: 'https://evil.example', authorization: 'Bearer test' },
      json: { bio: 'from the player' },
    });
    expect(bearer.status).toBe(200);
  });

  test('answers 404 problems for unknown routes and malformed IDs', async () => {
    expect((await registry.request('/v0/nothing')).status).toBe(404);
    const malformed = await registry.request('/v0/artists/not-a-uuid');
    expect(malformed.status).toBe(404);
    expect((await json(malformed)).code).toBe('not-found');
  });
});

describe('Artists', () => {
  test('creates one Artist per Account, even for concurrent first requests (AC-19)', async () => {
    registry.profiles.set('alice', { handle: 'Alice', displayName: 'Alice A.' });
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => registry.request('/v0/me/artist', { as: 'alice' })),
    );
    const bodies = await Promise.all(responses.map(json));
    expect(new Set(bodies.map((body) => body.id)).size).toBe(1);
    expect(bodies[0]).toEqual({
      id: expect.any(String),
      kind: 'artist',
      slug: 'alice',
      displayName: 'Alice A.',
      bio: '',
      links: [],
    });
    expect(responses[0]!.headers.get('cache-control')).toBe('private, no-store');
  });

  test('follows the Accounts profile, and keeps the last projection while Accounts is down', async () => {
    const id = await registry.artistOf('bob', 'bob', 'Bob');
    registry.profiles.set('bob', { handle: 'bobby', displayName: 'Bobby' });
    expect(await json(await registry.request('/v0/me/artist', { as: 'bob' }))).toMatchObject({
      id,
      slug: 'bobby',
      displayName: 'Bobby',
    });
    registry.state.accountsDown = true;
    try {
      expect((await json(await registry.request('/v0/me/artist', { as: 'bob' }))).slug).toBe('bobby');
      const unknown = await registry.request('/v0/me/artist', { as: 'nobody-yet' });
      expect(unknown.status).toBe(503);
      expect((await json(unknown)).code).toBe('accounts-unavailable');
    } finally {
      registry.state.accountsDown = false;
    }
    expect(await json(await registry.request(`/v0/artists/${id}`))).toMatchObject({ slug: 'bobby' });
  });

  test('gives a handle to the Account Accounts gave it to, moving the Artist that still shows it', async () => {
    const artist = async (sub: string) => json(await registry.request('/v0/me/artist', { as: sub }));
    const shown = async (id: string) => json(await registry.request(`/v0/artists/${id}`));
    const former = await registry.artistOf('former-owner', 'passed_on', 'Former');
    // The Account changed its handle and has not opened the Registry since; the handle went to a new Account.
    registry.profiles.set('former-owner', { handle: 'moved_away', displayName: 'Moved' });
    const next = await registry.artistOf('next-owner', 'passed_on', 'Next');
    expect(await shown(next)).toMatchObject({ slug: 'passed_on', displayName: 'Next' });
    expect(await shown(former)).toMatchObject({ slug: 'moved_away', displayName: 'Moved' });

    // An Account that has an Artist already takes over a handle the same way. The one that had it is gone.
    registry.profiles.delete('former-owner');
    registry.profiles.set('next-owner', { handle: 'moved_away', displayName: 'Next' });
    expect(await artist('next-owner')).toMatchObject({ id: next, slug: 'moved_away' });
    expect(await shown(former)).toMatchObject({ slug: former, displayName: 'Moved' });
  });

  test('stands in the ID for a moved Artist whose own handle another one still shows', async () => {
    const first = await registry.artistOf('chain-1', 'chain_a');
    const second = await registry.artistOf('chain-2', 'chain_b');
    registry.profiles.set('chain-1', { handle: 'chain_b', displayName: 'First' });
    registry.profiles.set('chain-2', { handle: 'chain_c', displayName: 'Second' });
    const third = await registry.artistOf('chain-3', 'chain_a');
    const slugOf = async (id: string) => (await json(await registry.request(`/v0/artists/${id}`))).slug;
    expect(await slugOf(third)).toBe('chain_a');
    expect(await slugOf(first)).toBe(first);
    // Back in the Registry, the first Account gets its handle, and the second Artist moves on in turn.
    expect(await json(await registry.request('/v0/me/artist', { as: 'chain-1' }))).toMatchObject({ slug: 'chain_b' });
    expect(await slugOf(second)).toBe('chain_c');
  });

  test('edits only the Registry fields and validates them', async () => {
    await registry.artistOf('carol');
    const updated = await registry.request('/v0/me/artist', {
      method: 'PATCH',
      as: 'carol',
      json: { bio: 'Composer.', links: ['https://carol.example/'] },
    });
    expect(await json(updated)).toMatchObject({ bio: 'Composer.', links: ['https://carol.example/'] });
    const invalid = await registry.request('/v0/me/artist', {
      method: 'PATCH',
      as: 'carol',
      json: { links: ['http://carol.example/'], displayName: 'Not here' },
    });
    expect(invalid.status).toBe(422);
    expect((await json(invalid)).issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: '/links/0' })]),
    );
    const notJSON = await registry.request('/v0/me/artist', {
      method: 'PATCH',
      as: 'carol',
      headers: { 'content-type': 'text/plain' },
      body: 'bio',
    });
    expect(notJSON.status).toBe(415);
  });

  test('searches by handle or name with literal wildcards, page by page', async () => {
    for (const name of ['search_1', 'search_2', 'search_3']) await registry.artistOf(name);
    // Newest first.
    const first = await json(await registry.request('/v0/artists?q=search_&limit=2'));
    expect((first.items as { slug: string }[]).map((item) => item.slug)).toEqual(['search_3', 'search_2']);
    const second = await json(
      await registry.request(`/v0/artists?q=search_&limit=2&cursor=${first.nextCursor as string}`),
    );
    expect((second.items as { slug: string }[]).map((item) => item.slug)).toEqual(['search_1']);
    expect(second.nextCursor).toBeNull();
    expect((await json(await registry.request('/v0/artists?q=%25'))).items).toEqual([]);
    expect((await registry.request('/v0/artists?limit=101')).status).toBe(400);
  });
});

describe('searches of names', () => {
  // 57 bytes in UTF-8: a search may hold 64 characters, however many bytes they take.
  const longName = 'とても長い名前のアーティストの名義です';

  test('find an Artist and a Team by a long name, and nothing by another long text', async () => {
    const artistId = await registry.artistOf('long-name', 'long_name', longName);
    const teamId = await createTeam('long-name', 'long-team', `${longName}と仲間`);
    const found = async (path: string, q: string) => {
      const response = await registry.request(`${path}?q=${encodeURIComponent(q)}`);
      expect(response.status).toBe(200);
      return ((await json(response)).items as { id: string }[]).map((item) => item.id);
    };
    expect(await found('/v0/artists', longName)).toEqual([artistId]);
    expect(await found('/v0/teams', `${longName}と仲間`)).toEqual([teamId]);
    for (const path of ['/v0/artists', '/v0/teams']) {
      expect(await found(path, 'あ'.repeat(64))).toEqual([]);
      expect(await found(path, 'a'.repeat(64))).toEqual([]);
    }
    // ASCII letters match in either case, and the wildcards of LIKE are plain characters.
    expect(await found('/v0/artists', 'LONG_NAME')).toEqual([artistId]);
    expect(await found('/v0/teams', 'LONG-TEAM')).toEqual([teamId]);
    expect(await found('/v0/teams', 'long_team')).toEqual([]);
    expect(await found('/v0/teams', 'long%team')).toEqual([]);
  });
});

describe('Teams', () => {
  test('creates a team once per Idempotency-Key and refuses a reused key or a taken slug', async () => {
    const create = (key: string | undefined, body: unknown) =>
      registry.request('/v0/teams', { method: 'POST', as: 'dave', key, json: body });
    expect((await json(await create(undefined, { slug: 'team-dave', displayName: 'Dave' }))).code).toBe(
      'idempotency-key-required',
    );
    const first = await create('k1', { slug: 'team-dave', displayName: 'Team Dave' });
    expect(first.status).toBe(201);
    const replay = await create('k1', { slug: 'team-dave', displayName: 'Team Dave' });
    expect(replay.status).toBe(201);
    expect(await json(replay)).toEqual(await json(first.clone()));
    const reused = await create('k1', { slug: 'team-other', displayName: 'Other' });
    expect(reused.status).toBe(409);
    expect((await json(reused)).code).toBe('idempotency-key-reused');
    const taken = await create('k2', { slug: 'team-dave', displayName: 'Again' });
    expect(taken.status).toBe(409);
    expect((await json(taken)).code).toBe('slug-taken');
    // The failed request released its key, so a corrected retry with it goes through.
    expect((await create('k2', { slug: 'team-dave-2', displayName: 'Again' })).status).toBe(201);
    expect((await create('k3', { slug: 'admin', displayName: 'Reserved' })).status).toBe(422);
    expect((await create('k4', { slug: 'a--b', displayName: 'Hyphens' })).status).toBe(422);
  });

  test('lets owners and admins edit settings, but not editors or outsiders', async () => {
    const id = await createTeam('erin', 'team-erin');
    await join(id, 'erin', 'erin-editor', 'editor');
    const patch = (as: string) =>
      registry.request(`/v0/teams/${id}`, { method: 'PATCH', as, json: { displayName: `By ${as}` } });
    expect((await patch('erin')).status).toBe(200);
    expect((await patch('erin-editor')).status).toBe(403);
    expect((await patch('stranger')).status).toBe(403);
    expect(await json(await registry.request(`/v0/teams/${id}`))).toMatchObject({
      kind: 'team',
      slug: 'team-erin',
      displayName: 'By erin',
    });
  });

  test('invites through an Artist; only the invitee accepts, with the token, once', async () => {
    const id = await createTeam('frank', 'team-frank');
    await join(id, 'frank', 'frank-admin', 'admin');
    const grace = await registry.artistOf('grace');
    expect((await invite(id, 'frank-admin', grace, 'admin')).status).toBe(403);
    const created = await invite(id, 'frank-admin', grace, 'editor');
    expect(created.status).toBe(201);
    const invitation = await json(created);
    expect(invitation).toMatchObject({
      role: 'editor',
      invitee: { id: grace, kind: 'artist' },
      token: expect.any(String),
    });
    // The token is shown once: a retry of the same request is answered without it, and it is not stored.
    const replayed = await invite(id, 'frank-admin', grace, 'editor');
    expect(replayed.status).toBe(201);
    expect(await json(replayed)).toEqual({ ...invitation, token: undefined });
    const stored = await env.DB.prepare(
      `select result_json from idempotency_keys where operation = 'team.invitation.create'`,
    ).all<{ result_json: string }>();
    expect(stored.results.some((row) => row.result_json.includes(invitation.token as string))).toBe(false);
    const listed = await json(await registry.request(`/v0/teams/${id}/invitations`, { as: 'frank' }));
    expect(listed.items).toEqual([expect.not.objectContaining({ token: expect.anything() })]);
    const accept = (as: string, token: unknown) =>
      registry.request(`/v0/invitations/${invitation.id as string}/accept`, { method: 'POST', as, json: { token } });
    expect((await accept('frank-admin', invitation.token)).status).toBe(404);
    expect((await accept('grace', 'A'.repeat(43))).status).toBe(404);
    expect(await json(await accept('grace', invitation.token))).toEqual({ teamId: id, role: 'editor' });
    expect((await accept('grace', invitation.token)).status).toBe(409);
    expect((await invite(id, 'frank', grace, 'admin')).status).toBe(409);
    const publishers = await json(await registry.request('/v0/me/publishers', { as: 'grace' }));
    expect(publishers).toMatchObject({
      artist: { id: grace },
      teams: [{ id, kind: 'team', role: 'editor' }],
    });
  });

  test('makes an open invitation that the first Account to accept it takes, also one new to the Registry', async () => {
    const id = await createTeam('opal', 'team-opal');
    const open = async (key: string, as = 'opal', role = 'editor') =>
      registry.request(`/v0/teams/${id}/invitations`, { method: 'POST', as, key, json: { role } });
    const accept = (invitation: Record<string, unknown>, as: string, token = invitation.token) =>
      registry.request(`/v0/invitations/${invitation.id as string}/accept`, { method: 'POST', as, json: { token } });
    const invitation = await json(await open('open-1'));
    expect(invitation).toMatchObject({ role: 'editor', invitee: null, token: expect.any(String) });
    // Each is for another person, so a second one does not replace the first.
    const second = await json(await open('open-2'));
    const listed = async () =>
      (await json(await registry.request(`/v0/teams/${id}/invitations`, { as: 'opal' }))).items as { id: string }[];
    expect((await listed()).map((item) => item.id)).toEqual([invitation.id, second.id]);

    expect((await accept(invitation, 'pearl', 'A'.repeat(43))).status).toBe(404);
    // A member who tries the link does not use it up.
    expect((await accept(invitation, 'opal')).status).toBe(409);
    const both = await Promise.all([accept(invitation, 'pearl'), accept(invitation, 'quartz')]);
    expect(both.filter((response) => response.status === 200)).toHaveLength(1);
    const members = await json(await registry.request(`/v0/teams/${id}/members`, { as: 'opal' }));
    expect(members.items).toHaveLength(2);
    expect((await accept(invitation, 'ruby')).status).toBe(404);
    expect((await listed()).map((item) => item.id)).toEqual([second.id]);
  });

  test('revokes a pending invitation, for those who may make it', async () => {
    const id = await createTeam('sable', 'team-sable');
    await join(id, 'sable', 'sable-admin', 'admin');
    await join(id, 'sable', 'sable-editor', 'editor');
    const open = async (key: string, role: string) =>
      json(await registry.request(`/v0/teams/${id}/invitations`, { method: 'POST', as: 'sable', key, json: { role } }));
    const revoke = (invitation: Record<string, unknown>, as: string, team = id) =>
      registry.request(`/v0/teams/${team}/invitations/${invitation.id as string}`, { method: 'DELETE', as });
    const admin = await open('revoke-admin', 'admin');
    const editor = await open('revoke-editor', 'editor');
    expect((await revoke(editor, 'sable-editor')).status).toBe(403);
    expect((await revoke(admin, 'sable-admin')).status).toBe(403);
    const other = await createTeam('sable', 'team-sable-2');
    expect((await revoke(admin, 'sable', other)).status).toBe(404);
    expect((await revoke(editor, 'sable-admin')).status).toBe(204);
    expect((await revoke(editor, 'sable')).status).toBe(409);
    const refused = await registry.request(`/v0/invitations/${editor.id as string}/accept`, {
      method: 'POST',
      as: 'topaz',
      json: { token: editor.token },
    });
    expect(refused.status).toBe(409);
  });

  test('revokes the open invitations of a member who may no longer make them', async () => {
    const id = await createTeam('umber', 'team-umber');
    await join(id, 'umber', 'umber-two', 'owner');
    const open = async (as: string, key: string, role: string) =>
      json(await registry.request(`/v0/teams/${id}/invitations`, { method: 'POST', as, key, json: { role } }));
    const pending = async () =>
      (
        (await json(await registry.request(`/v0/teams/${id}/invitations`, { as: 'umber' }))).items as { id: string }[]
      ).map((item) => item.id);
    const kept = await open('umber', 'lapse-0', 'admin');
    await open('umber-two', 'lapse-1', 'admin');
    const editor = await open('umber-two', 'lapse-2', 'editor');
    const member = `/v0/teams/${id}/members/umber-two`;
    // An admin still invites editors, so only the other goes.
    expect((await registry.request(member, { method: 'PATCH', as: 'umber', json: { role: 'admin' } })).status).toBe(
      204,
    );
    expect(await pending()).toEqual([kept.id, editor.id]);
    expect((await registry.request(member, { method: 'DELETE', as: 'umber' })).status).toBe(204);
    expect(await pending()).toEqual([kept.id]);
    const back = await registry.request(`/v0/invitations/${editor.id as string}/accept`, {
      method: 'POST',
      as: 'umber-two',
      json: { token: editor.token },
    });
    expect(back.status).toBe(409);
  });

  test('refuses an expired invitation', async () => {
    const id = await createTeam('heidi', 'team-heidi');
    const ivan = await registry.artistOf('ivan');
    const invitation = await json(await invite(id, 'heidi', ivan, 'editor'));
    registry.state.clock += 8 * 24 * 60 * 60 * 1000;
    const accepted = await registry.request(`/v0/invitations/${invitation.id as string}/accept`, {
      method: 'POST',
      as: 'ivan',
      json: { token: invitation.token },
    });
    expect(accepted.status).toBe(409);
    expect((await json(accepted)).code).toBe('invitation-expired');
  });

  test('protects the last owner and checks roles for member changes', async () => {
    const id = await createTeam('judy', 'team-judy');
    await join(id, 'judy', 'judy-admin', 'admin');
    await join(id, 'judy', 'judy-editor', 'editor');
    const members = await json(await registry.request(`/v0/teams/${id}/members`, { as: 'judy-editor' }));
    expect((members.items as { accountId: string; role: string }[]).map((m) => [m.accountId, m.role])).toEqual([
      ['judy', 'owner'],
      ['judy-admin', 'admin'],
      ['judy-editor', 'editor'],
    ]);
    expect((await registry.request(`/v0/teams/${id}/members`, { as: 'stranger' })).status).toBe(403);
    const setRole = (as: string, target: string, role: string) =>
      registry.request(`/v0/teams/${id}/members/${target}`, { method: 'PATCH', as, json: { role } });
    const remove = (as: string, target: string) =>
      registry.request(`/v0/teams/${id}/members/${target}`, { method: 'DELETE', as });
    expect((await setRole('judy-admin', 'judy-editor', 'admin')).status).toBe(403);
    const demote = await setRole('judy', 'judy', 'admin');
    expect(demote.status).toBe(409);
    expect((await json(demote)).code).toBe('last-owner');
    expect((await remove('judy', 'judy')).status).toBe(409);
    expect((await remove('judy-admin', 'judy')).status).toBe(403);
    expect((await remove('judy-admin', 'judy-editor')).status).toBe(204);
    expect((await setRole('judy', 'judy-admin', 'owner')).status).toBe(204);
    expect((await remove('judy', 'judy')).status).toBe(204);
    expect((await registry.request(`/v0/teams/${id}`, { method: 'PATCH', as: 'judy', json: {} })).status).toBe(403);
    const left = await json(await registry.request(`/v0/teams/${id}/members`, { as: 'judy-admin' }));
    expect(left.items).toEqual([expect.objectContaining({ accountId: 'judy-admin', role: 'owner' })]);
  });

  test('records who did each update', async () => {
    const id = await createTeam('mallory', 'team-mallory');
    const rows = await env.DB.prepare('select actor_sub, publisher_id, action from audit_events where target_id = ?')
      .bind(id)
      .all();
    expect(rows.results).toEqual([{ actor_sub: 'mallory', publisher_id: id, action: 'team.create' }]);
  });
});
