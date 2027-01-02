import { listNotifications } from '@be-music/service-notifications';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import type { Env } from './env.ts';
import { describeNotification } from './notifications/describe.ts';
import { draftSteps } from './test-support/drafts.ts';
import { createTestRegistry, ORIGIN, startTestBindings } from './test-support/support.ts';
import { MAX_BULK_TRANSFERS, parseRecipient } from './transfers/transfers.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);
afterAll(async () => dispose());

const json = async (response: Response) => (await response.json()) as Record<string, any>;

interface Published {
  id: string;
  trackId: string;
  draftId: string;
}

async function published(as: string, title: string, visibility = 'public', publisherId?: string): Promise<Published> {
  const draft = await steps.readyDraft(as, {
    config: { track: { title, artist: as } },
    files: {
      'song/a.bms': `#TITLE ${title}\n#ARTIST ${as}\n#WAV01 kick.wav\n#00111:01\n#00118:01`,
      'song/kick.wav': title,
    },
    ...(publisherId === undefined ? {} : { publisherId }),
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  if (response.status !== 201) throw new Error(`publish: ${response.status} ${await response.text()}`);
  await registry.runBackground();
  const release = await json(response);
  const trackId = await env.DB.prepare('select track_id from distributions where id = ?')
    .bind(release.distributionId)
    .first<string>('track_id');
  return { id: release.id, trackId: trackId!, draftId: draft.id };
}

async function team(as: string, name: string): Promise<string> {
  await registry.artistOf(as);
  const response = await registry.request('/v0/teams', {
    method: 'POST',
    as,
    key: steps.key(),
    json: { slug: name, displayName: name },
  });
  if (response.status !== 201) throw new Error(`team: ${response.status} ${await response.text()}`);
  return (await json(response)).id as string;
}

/** A published Package of `as` that lists `releases`. */
async function packageOf(as: string, slug: string, releases: readonly string[], visibility = 'public') {
  const created = await registry.request('/v0/packages', {
    method: 'POST',
    as,
    key: steps.key(),
    json: { ownerPublisherId: await registry.artistOf(as), slug, title: `${slug} title`, visibility },
  });
  const { id } = await json(created);
  const edited = await registry.request(`/v0/packages/${id}/draft`, {
    method: 'PATCH',
    as,
    headers: { 'if-match': '"1"' },
    json: { entries: releases.map((releaseId) => ({ releaseId })) },
  });
  if (edited.status !== 200) throw new Error(`edit: ${edited.status} ${await edited.text()}`);
  const out = await registry.request(`/v0/packages/${id}/publish`, {
    method: 'POST',
    as,
    key: steps.key(),
    headers: { 'if-match': '"2"' },
  });
  if (out.status !== 201) throw new Error(`publish package: ${out.status} ${await out.text()}`);
  await registry.runBackground();
  return id as string;
}

const form = async (as: string, path: string, fields: readonly (readonly [string, string])[]) => {
  const response = await registry.request(path, {
    method: 'POST',
    as,
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
    body: new URLSearchParams(fields.map(([name, value]) => [name, value])).toString(),
  });
  await registry.runBackground();
  return response;
};

/** Offers works, and says what the address the form returns to tells. */
async function offer(as: string, recipient: string, works: readonly string[]) {
  const response = await form(as, '/studio/transfers', [
    ['recipient', recipient],
    ...works.map((work) => ['work', work] as const),
  ]);
  return { status: response.status, ...outcome(response) };
}

async function decide(as: string, decision: string, ids: readonly string[]) {
  const response = await form(as, '/studio/transfers/decisions', [
    ['decision', decision],
    ...ids.map((id) => ['transfer', id] as const),
  ]);
  return { status: response.status, ...outcome(response) };
}

function outcome(response: Response) {
  const params = new URL(response.headers.get('location') ?? '/', ORIGIN).searchParams;
  return { done: Number(params.get('done')), failed: Number(params.get('failed')) };
}

/** The pending offers of works, by the works' IDs. */
async function offersOf(...targets: string[]): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `select id, target_id from transfers where status = 'pending' and target_id in (select value from json_each(?))`,
  )
    .bind(JSON.stringify(targets))
    .all<{ id: string; target_id: string }>();
  return targets.flatMap((target) => results.filter((row) => row.target_id === target).map(({ id }) => id));
}

const handOver = async (from: string, recipient: string, to: string, work: string) => {
  expect(await offer(from, recipient, [work])).toEqual({ status: 303, done: 1, failed: 0 });
  expect(await decide(to, 'accept', await offersOf(work.split(':')[1]!))).toEqual({ status: 303, done: 1, failed: 0 });
};

const location = async (path: string) => {
  const response = await registry.request(path, { redirect: 'manual' });
  return [response.status, response.headers.get('location')];
};

const listed = async (kind: string, id: string) => {
  const response = await registry.request(`/v0/catalogs/${kind}/${id}`);
  return response.status === 200
    ? (await json(response)).entries.map((entry: any) => entry.releaseId)
    : response.status;
};

/** What a page's link to the transfers says. */
const transfersLinkOn = async (path: string, as: string) => {
  const body = await (await registry.request(`${path}?lang=en`, { as })).text();
  return /href="\/studio\/transfers"[^>]*>([^<]*)</.exec(body)?.[1]?.trim();
};

const told = async (sub: string) =>
  (await listNotifications(env.DB, sub)).notifications
    .filter(({ kind }) => kind === 'transfer')
    .map(({ kind, items }) => describeNotification(kind, items, 'en'));

describe('a track', () => {
  test('moves once its recipient accepts, with its files, catalogs and everything its author may do', async () => {
    const track = await published('give-ann', 'Gift');
    const [ann, ben] = [await registry.artistOf('give-ann'), await registry.artistOf('give-ben')];
    expect(await listed('artist', ann)).toEqual([track.id]);
    expect(await listed('artist', ben)).toEqual([]);

    expect(await offer('give-ann', '@give-ben', [`track:${track.trackId}`])).toEqual({
      status: 303,
      done: 1,
      failed: 0,
    });
    // Nothing moved yet.
    expect((await registry.request(`/artists/give-ann/tracks/${track.trackId}`)).status).toBe(200);
    expect(await told('give-ben')).toEqual([
      { title: 'GIVE-ANN wants to transfer “Gift” to you', href: '/studio/transfers' },
    ]);
    const page = await (await registry.request('/studio/transfers?lang=en', { as: 'give-ben' })).text();
    expect(page).toContain('Gift');
    expect(page).toContain('value="accept"');

    expect(await decide('give-ben', 'accept', await offersOf(track.trackId))).toMatchObject({ done: 1, failed: 0 });
    expect(await told('give-ann')).toEqual([
      { title: 'GIVE-BEN accepted the transfer of “Gift”', href: '/studio/transfers' },
    ]);
    expect(await listed('artist', ann)).toEqual([]);
    expect(await listed('artist', ben)).toEqual([track.id]);
    const catalog = await json(await registry.request(`/v0/catalogs/track/${track.trackId}`));
    expect(catalog.entries[0].publisher.id).toBe(ben);
    // The draft page and the update are the new author's only.
    expect((await registry.request(`/drafts/${track.draftId}`, { as: 'give-ann' })).status).toBe(404);
    expect((await registry.request(`/drafts/${track.draftId}`, { as: 'give-ben' })).status).toBe(200);
    expect((await form('give-ann', `/drafts/${track.draftId}/update`, [])).status).toBe(404);
    expect((await form('give-ben', `/drafts/${track.draftId}/update`, [])).status).toBe(303);
    const owners = await env.DB.prepare(
      `select (select owner_publisher_id from charts where track_id = ?1) as chart,
         (select publisher_id from distributions where track_id = ?1) as distribution`,
    )
      .bind(track.trackId)
      .first();
    expect(owners).toEqual({ chart: ben, distribution: ben });
  });

  test('is found at every address it had, whoever has it now', async () => {
    const track = await published('move-ann', 'Wanderer');
    await registry.artistOf('move-ben');
    await team('move-cat', 'move-crew');
    const at = (owner: string) => `/${owner}/tracks/${track.trackId}`;
    await handOver('move-ann', 'move-ben', 'move-ben', `track:${track.trackId}`);
    expect(await location(at('artists/move-ann'))).toEqual([302, at('artists/move-ben')]);
    expect(await location(`/tracks/${track.trackId}`)).toEqual([302, at('artists/move-ben')]);

    await handOver('move-ben', 'teams/move-crew', 'move-cat', `track:${track.trackId}`);
    for (const owner of ['artists/move-ann', 'artists/move-ben'])
      expect(await location(at(owner))).toEqual([302, at('teams/move-crew')]);
    expect((await registry.request(at('teams/move-crew'))).status).toBe(200);
  });

  test('stays in the Packages that listed it, except an unlisted one in another’s', async () => {
    const open = await published('keep-ann', 'Open');
    const quiet = await published('keep-ann', 'Quiet', 'unlisted');
    await registry.artistOf('keep-ben');
    const pkg = await packageOf('keep-ann', 'keep-pack', [open.id, quiet.id], 'unlisted');
    expect(await listed('package', pkg)).toEqual([open.id, quiet.id]);
    await handOver('keep-ann', 'keep-ben', 'keep-ben', `track:${open.trackId}`);
    await handOver('keep-ann', 'keep-ben', 'keep-ben', `track:${quiet.trackId}`);
    expect(await listed('package', pkg)).toEqual([open.id]);
    // With the Package, both are one Publisher's again.
    await handOver('keep-ann', 'keep-ben', 'keep-ben', `package:${pkg}`);
    expect(await listed('package', pkg)).toEqual([open.id, quiet.id]);
  });

  test('cannot move while it is updated, on hold or taken down, neither offered nor accepted', async () => {
    const track = await published('stop-ann', 'Busy');
    await registry.artistOf('stop-ben');
    const work = `track:${track.trackId}`;
    const update = await form('stop-ann', `/drafts/${track.draftId}/update`, []);
    expect(await offer('stop-ann', 'stop-ben', [work])).toMatchObject({ done: 0, failed: 1 });
    const updateId = update.headers.get('location')!.split('/').pop()!.split('?')[0]!;
    expect((await form('stop-ann', `/drafts/${updateId}/delete`, [['confirm', 'yes']])).status).toBe(303);

    expect(await offer('stop-ann', 'stop-ben', [work])).toMatchObject({ done: 1, failed: 0 });
    const ids = await offersOf(track.trackId);
    await env.DB.prepare('update releases set held_at = 1 where id = ?').bind(track.id).run();
    expect(await decide('stop-ben', 'accept', ids)).toMatchObject({ done: 0, failed: 1 });
    const page = await (await registry.request('/studio/transfers?lang=en', { as: 'stop-ben' })).text();
    expect(page).toContain('data-transfer-blocker="held"');
    await env.DB.prepare(`update releases set held_at = null, state = 'yanked' where id = ?`).bind(track.id).run();
    expect(await decide('stop-ben', 'accept', ids)).toMatchObject({ done: 0, failed: 1 });
    const owner = await env.DB.prepare('select publisher_id from tracks where id = ?')
      .bind(track.trackId)
      .first('publisher_id');
    expect(owner).toBe(await registry.artistOf('stop-ann'));
    // It can still be declined.
    expect(await decide('stop-ben', 'decline', ids)).toMatchObject({ done: 1, failed: 0 });
  });
});

describe('a Package', () => {
  test('moves under the same address and keeps its entries', async () => {
    const track = await published('pack-ann', 'Inside');
    await registry.artistOf('pack-ben');
    const pkg = await packageOf('pack-ann', 'pack-one', [track.id]);
    const path = `/packages/pack-one`;
    await handOver('pack-ann', 'pack-ben', 'pack-ben', `package:${pkg}`);
    const page = await registry.request(path);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('/artists/pack-ben');
    expect(await listed('package', pkg)).toEqual([track.id]);
    expect((await registry.request(`/packages/${pkg}/edit`, { as: 'pack-ann' })).status).not.toBe(200);
    expect((await registry.request(`/packages/${pkg}/edit`, { as: 'pack-ben' })).status).toBe(200);
    // An edit form opened before the move saves nothing.
    const stale = await registry.request(`/v0/packages/${pkg}/draft`, {
      method: 'PATCH',
      as: 'pack-ben',
      headers: { 'if-match': '"2"' },
      json: { title: 'Old form' },
    });
    expect(stale.status).toBe(409);
  });
});

describe('answers', () => {
  test('take several offers at once, and leave those that cannot move', async () => {
    const tracks = [
      await published('bulk-ann', 'One'),
      await published('bulk-ann', 'Two'),
      await published('bulk-ann', 'Three'),
    ];
    await registry.artistOf('bulk-ben');
    const pkg = await packageOf('bulk-ann', 'bulk-pack', [tracks[0]!.id]);
    const selected = tracks.map(({ id }) => `release=${id}`).join('&');
    const chosen = await registry.request(`/studio/transfers/new?${selected}&package=${pkg}`, { as: 'bulk-ann' });
    const works = [...(await chosen.text()).matchAll(/name="work" value="([^"]+)"/g)].map(([, work]) => work!);
    expect(works).toHaveLength(4);
    expect(await offer('bulk-ann', 'bulk-ben', works)).toMatchObject({ done: 4, failed: 0 });
    expect(await told('bulk-ben')).toMatchObject([{ title: 'BULK-ANN wants to transfer 4 items to you' }]);
    for (const path of ['/studio', '/studio/tracks', '/studio/packages']) {
      expect(await transfersLinkOn(path, 'bulk-ben')).toBe('4 transfers waiting for your answer');
      expect(await transfersLinkOn(path, 'bulk-ann')).toBe('4 transfers waiting for the recipient');
    }

    await env.DB.prepare('update releases set held_at = 1 where id = ?').bind(tracks[2]!.id).run();
    const ids = await offersOf(...tracks.map(({ trackId }) => trackId), pkg);
    expect(await decide('bulk-ben', 'accept', ids)).toMatchObject({ done: 3, failed: 1 });
    expect(await offersOf(...tracks.map(({ trackId }) => trackId), pkg)).toEqual([ids[2]]);
  });

  test('are linked from both lists without an open offer, and from the overview only with one', async () => {
    await registry.artistOf('link-ann');
    expect(await transfersLinkOn('/studio/tracks', 'link-ann')).toBe('View transfers');
    expect(await transfersLinkOn('/studio/packages', 'link-ann')).toBe('View transfers');
    expect(await transfersLinkOn('/studio', 'link-ann')).toBeUndefined();
  });

  test('come only from those who may publish for the recipient, and a cancellation from the sender', async () => {
    const track = await published('role-ann', 'Guarded');
    const crew = await team('role-cat', 'role-crew');
    await registry.artistOf('role-eve');
    await env.DB.prepare(
      `insert into team_members (team_id, account_sub, role, joined_at) values (?, 'role-eve', 'editor', 0)`,
    )
      .bind(crew)
      .run();
    const work = `track:${track.trackId}`;
    expect(await offer('role-eve', 'role-eve', [work])).toMatchObject({ done: 0, failed: 1 });
    expect(await offer('role-ann', 'role-crew', [work])).toMatchObject({ done: 1 });
    // One offer at a time.
    expect(await offer('role-ann', 'role-eve', [work])).toMatchObject({ done: 0, failed: 1 });
    const ids = await offersOf(track.trackId);
    for (const [as, decision] of [
      ['role-eve', 'accept'],
      ['role-ann', 'accept'],
      ['role-cat', 'cancel'],
    ] as const)
      expect(await decide(as, decision, ids)).toMatchObject({ done: 0, failed: 1 });
    expect(await told('role-eve')).toEqual([]);
    expect(await decide('role-ann', 'cancel', ids)).toMatchObject({ done: 1 });
    expect(await decide('role-cat', 'accept', ids)).toMatchObject({ done: 0, failed: 1 });
    expect(await registry.request(`/studio/transfers`, { as: 'role-cat' }).then((r) => r.text())).not.toContain(
      'Guarded',
    );
  });

  test('refuse a recipient nobody has, the same one, no selection and too many', async () => {
    const track = await published('form-ann', 'Form');
    const work = `track:${track.trackId}`;
    for (const recipient of ['nobody-here', 'form-ann']) {
      const response = await form('form-ann', '/studio/transfers', [
        ['recipient', recipient],
        ['work', work],
      ]);
      expect(response.status).toBe(422);
      const text = await response.text();
      expect(text).toContain('data-form-error');
      expect(text).toContain(`value="${recipient}"`);
    }
    expect((await decide('form-ann', 'accept', [])).status).toBe(422);
    const many = Array.from({ length: MAX_BULK_TRANSFERS + 1 }, () => crypto.randomUUID());
    expect((await decide('form-ann', 'accept', many)).status).toBe(422);
  });
});

describe('parseRecipient', () => {
  test.each([
    ['@Ann', { kind: undefined, slug: 'ann' }],
    [' crew ', { kind: undefined, slug: 'crew' }],
    ['teams/crew', { kind: 'team', slug: 'crew' }],
    ['/artists/ann/tracks/x', { kind: 'artist', slug: 'ann' }],
    ['https://registry.test/teams/crew', { kind: 'team', slug: 'crew' }],
    ['https://elsewhere.test/teams/crew', { kind: undefined, slug: 'https://elsewhere.test/teams/crew' }],
    ['artists/%E0', { kind: 'artist', slug: '%e0' }],
  ])('reads %s', (text, expected) => {
    expect(parseRecipient(text, 'https://registry.test')).toEqual(expected);
  });
});
