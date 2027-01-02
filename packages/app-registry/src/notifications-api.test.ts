import { listNotifications, type StoredNotification } from '@be-music/service-notifications';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { DEFAULT_TERMS_VERSION } from './drafts/rights-model.ts';
import type { Env } from './env.ts';
import { describeNotification, kindLabels } from './notifications/describe.ts';
import { NOTIFICATION_KINDS } from './notifications/notices.ts';
import { draftSteps, RIGHTS_REPORT } from './test-support/drafts.ts';
import { createTestRegistry, ORIGIN, startTestBindings } from './test-support/support.ts';

const MODERATOR = 'note-moderator';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;

beforeAll(async () => {
  const bindings = await startTestBindings();
  env = { ...bindings.env, MODERATOR_SUBS: MODERATOR };
  dispose = bindings.dispose;
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);
afterAll(async () => dispose());

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const stored = async (sub: string): Promise<StoredNotification[]> =>
  (await listNotifications(env.DB, sub)).notifications;
/** What an Account was told, in words, the latest first. */
const told = async (sub: string) =>
  (await stored(sub)).map(({ kind, items }) => describeNotification(kind, items, 'en').title);
const song = (title: string) => ({
  'song/a.bms': `#TITLE ${title}\n#ARTIST Ann\n#WAV01 kick.wav\n#00111:01\n#00118:01`,
  'song/kick.wav': `RIFF ${title}`,
});
const form = (path: string, as: string, fields: Record<string, string>) =>
  registry.request(path, {
    method: 'POST',
    as,
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
    body: new URLSearchParams(fields).toString(),
  });

/** Sends a registration to be published, as its page does, and lets its preparation end. */
async function register(as: string, files: Record<string, string>) {
  const draft = await steps.scannedDraft(as, { files });
  const sent = await form(`/drafts/${draft.id}/settings`, as, {
    generation: String(draft.generation),
    intent: 'process',
    role: 'author',
    uses: 'webPlayback',
    termsVersion: DEFAULT_TERMS_VERSION,
    releaseVisibility: 'public',
  });
  expect(sent.status).toBe(303);
  await registry.runBackground();
  return draft;
}

describe('several events in one notification', () => {
  const registered = (title: string, href: string, distributionId: string | null = null) => ({
    key: href,
    title,
    href,
    distributionId,
    result: 'published',
  });

  test('say who offered or answered a transfer, and how many works it was', () => {
    const offered = (title: string) => ({
      key: title,
      action: 'offered',
      publisher: 'Ann',
      title,
      href: '/studio/transfers',
    });
    expect(describeNotification('transfer', [offered('Gift')], 'ja')).toEqual({
      title: 'Ann から「Gift」の転送の申請が届きました',
      href: '/studio/transfers',
    });
    expect(describeNotification('transfer', [offered('Gift'), offered('Pack')], 'en')).toEqual({
      title: 'Ann wants to transfer 2 items to you',
      body: 'Gift, Pack',
      href: '/studio/transfers',
    });
  });

  test('count the revisions of a track as one track, under its latest name', () => {
    const revisions = [registered('Old', '/drafts/1', 'd1'), registered('New', '/drafts/2', 'd1')];
    expect(describeNotification('registration', revisions, 'ja')).toEqual({
      title: '「New」の登録が完了しました',
      href: '/drafts/2',
    });
    expect(describeNotification('registration', [...revisions, registered('Other', '/drafts/3', 'd2')], 'ja')).toEqual({
      title: '2 曲の登録が完了しました',
      body: 'New、Other',
      href: '/studio/tracks',
    });
  });

  test('keep tracks of the same name apart', () => {
    const same = [registered('Same', '/drafts/1'), registered('Same', '/drafts/2')];
    expect(describeNotification('registration', same, 'en').title).toBe('2 tracks were registered');
  });

  test.each([
    ['needs-fix', '「Same」のファイルに修正が必要です', '2 曲のファイルに修正が必要です'],
    ['blocked', '「Same」の登録を完了できませんでした', '2 曲の登録を完了できませんでした'],
  ])('say what happened to one track and to several: %s', (result, one, many) => {
    const items = ['/drafts/1', '/drafts/2'].map((href) => ({ ...registered('Same', href), result }));
    expect(describeNotification('registration', items.slice(1), 'ja').title).toBe(one);
    expect(describeNotification('registration', items, 'ja').title).toBe(many);
  });

  test.each([
    ['held', '通報を確認するため、「Song」の配信を保留しました'],
    ['restored', '通報の確認が終わり、「Song」の配信を再開しました'],
    ['taken-down', 'モデレーターが「Song」を取り下げました'],
  ])('name what moderation did in the words of its pages: %s', (action, title) => {
    const item = { key: 'r', title: 'Song', href: '/drafts/1', action };
    expect(describeNotification('moderation', [item], 'ja').title).toBe(title);
  });

  test('count a Release once, and every report', () => {
    const held = { key: 'r:1', title: 'Song', href: '/drafts/1', action: 'held' };
    const twice = [held, { ...held, key: 'r:2' }];
    expect(describeNotification('moderation', twice, 'en').title).toBe('“Song” is on hold while we review a report');
    expect(describeNotification('report', twice, 'en')).toMatchObject({ title: '2 new reports', body: 'Song' });
  });
});

describe('a registration', () => {
  test('tells its sender once that it was published, and not that it was ready on the way', async () => {
    const draft = await register('note-ann', song('Note One'));
    expect(await told('note-ann')).toEqual(['“Note One” was registered']);
    const [{ kind, items }] = (await stored('note-ann')) as [StoredNotification];
    expect(items[0]!.distributionId).toEqual(expect.any(String));
    expect(describeNotification(kind, items, 'en').href).toBe(`/drafts/${draft.id}`);
    // One that ends before the push joins it.
    await register('note-ann', song('Note Two'));
    expect(await told('note-ann')).toEqual(['2 tracks were registered']);
  });

  test('that waits for its author to publish it says that it is ready', async () => {
    await steps.readyDraft('note-bea', { files: song('Note Ready') });
    const titles = await told('note-bea');
    expect(titles).toHaveLength(1);
    expect(titles[0]).toContain('is ready to publish');
  });
});

test('a report tells the moderators, and holding, restoring and taking down the Release its Publisher', async () => {
  await register('note-cid', song('Note Reported'));
  const { id: releaseId } = (await env.DB.prepare(
    `select r.id from releases r join distributions d on d.id = r.distribution_id join tracks t on t.id = d.track_id
     where t.title = 'Note Reported'`,
  ).first<{ id: string }>())!;
  const report = async () => {
    const filed = await registry.request('/v0/reports', {
      method: 'POST',
      as: 'note-reporter',
      key: steps.key(),
      json: { releaseId, category: 'rights', details: 'This is mine.', ...RIGHTS_REPORT },
    });
    expect(filed.status).toBe(201);
    return (await json(filed)).id as string;
  };
  const decide = async (id: string, decision: string) => {
    const path = `/v0/admin/reports/${id}/decision`;
    expect((await registry.request(path, { method: 'POST', as: MODERATOR, json: { decision } })).status).toBe(200);
  };
  const first = await report();
  expect(await told(MODERATOR)).toEqual(['New report on “Note Reported”']);
  // A report alone changes nothing for the Publisher, and neither does dismissing it.
  const before = await told('note-cid');
  await decide(first, 'dismiss');
  expect(await told('note-cid')).toEqual(before);
  const second = await report();
  await decide(second, 'hold');
  await decide(second, 'dismiss');
  await decide(await report(), 'takedown');
  const titles = await told('note-cid');
  expect(titles).toContain('“Note Reported” is available again after the review');
  expect(titles).toContain('“Note Reported” was taken down by a moderator');
  expect(titles.some((title) => title.includes('on hold while'))).toBe(true);
  expect(await told('note-reporter')).toEqual([]);
  // Nobody learns who reported it, or what they wrote.
  const { results } = await env.DB.prepare('select items_json from notification').all<{ items_json: string }>();
  for (const secret of ['note-reporter', 'This is mine.', ...Object.values(RIGHTS_REPORT)])
    expect(results.map(({ items_json }) => items_json).join()).not.toContain(secret);
});

test('an invitation tells the invitee, whose link works for them alone', async () => {
  for (const name of ['note-dee', 'note-eve']) await registry.artistOf(name);
  const created = await form('/teams', 'note-dee', { slug: 'note-team', displayName: 'Note Team' });
  const id = created.headers.get('location')!.split('/')[2]!;
  await form(`/teams/${id}/invitations`, 'note-dee', { artist: 'note-eve', role: 'editor' });
  const [{ kind, items }] = (await stored('note-eve')) as [StoredNotification];
  const { title, href } = describeNotification(kind, items, 'en');
  expect(title).toBe('You are invited to join Note Team');
  // The token is not stored: it opens the invitation from the link its sender shares.
  expect(JSON.stringify(items)).not.toContain('token');
  expect((await registry.request(href, { as: 'note-dee' })).status).toBe(404);
  const page = await (await registry.request(href, { as: 'note-eve' })).text();
  expect(page).toContain('Invitation to Note Team');
  expect((await form(`${href}/accept`, 'note-dee', {})).status).toBe(404);
  expect((await form(`${href}/accept`, 'note-eve', {})).status).toBe(303);
});

describe('the bell and the push settings', () => {
  test('the bell lists what it counts, the page holds the settings, and anyone signed out is asked to sign in', async () => {
    await register('note-fay', song('Note Page'));
    const studio = await (await registry.request('/studio/tracks', { as: 'note-fay' })).text();
    expect(studio).toContain('aria-label="Notifications (1 unread)"');
    const response = await registry.request('/notifications', { as: 'note-fay' });
    expect(response.headers.get('cache-control')).toContain('private');
    const page = await response.text();
    expect(page).toContain('Push notifications</h1>');
    expect(page).not.toContain('Note Page');
    // Opening the settings reads nothing.
    expect(page).toContain('aria-label="Notifications (1 unread)"');
    expect(await (await registry.request('/notifications')).text()).not.toContain('Push notifications</h1>');
    const recent = await json(await registry.request('/notifications/recent', { as: 'note-fay' }));
    expect(recent.notifications).toMatchObject([{ title: '“Note Page” was registered', read: false }]);
    const read = await registry.request('/notifications/read', {
      method: 'POST',
      as: 'note-fay',
      json: { through: registry.state.clock },
      headers: { 'content-length': '30' },
    });
    expect(read.status).toBe(204);
    expect(await (await registry.request('/studio/tracks', { as: 'note-fay' })).text()).toContain(
      'aria-label="Notifications"',
    );
  });

  test('takes no change from another site or from anyone signed out', async () => {
    const send = (init: { as?: string; headers?: Record<string, string> }) =>
      registry.request('/notifications/read', { method: 'POST', json: { through: 1 }, ...init });
    expect((await send({ as: 'note-fay', headers: { origin: 'https://example.com' } })).status).toBe(403);
    expect((await send({})).status).toBe(401);
  });

  test('has its service worker at the root, and a manifest that opens as an app', async () => {
    expect((await registry.request('/sw.js')).headers.get('content-type')).toContain('text/javascript');
    expect(await json(await registry.request('/manifest.webmanifest'))).toMatchObject({ display: 'standalone' });
  });
});

test('only moderators choose whether reports are pushed', () => {
  expect(kindLabels('en', true).map(({ kind }) => kind)).toEqual([...NOTIFICATION_KINDS]);
  expect(kindLabels('ja', false).map(({ kind }) => kind)).not.toContain('report');
});
