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

const post = (path: string, as: string, fields: Record<string, string>, cookie?: string) =>
  registry.request(path, {
    method: 'POST',
    as,
    body: new URLSearchParams(fields),
    redirect: 'manual',
    ...(cookie === undefined ? {} : { headers: { cookie } }),
  });
const text = async (path: string, as: string, cookie?: string) =>
  (await registry.request(path, { as, ...(cookie === undefined ? {} : { headers: { cookie } }) })).text();

/** The Publisher the BMS creation dialog starts its registration under. */
const registersAs = (page: string) => /data-publisher-id="([0-9a-f-]+)"/.exec(page)?.[1];

/** The hidden Publisher a create form on `page` sends as `name`. */
const sent = (page: string, name: string) => new RegExp(`name="${name}" value="([0-9a-f-]+)"`).exec(page)?.[1];

describe('the Publisher context', () => {
  test('an Account with only its Artist has nothing to switch, and its forms start under the Artist', async () => {
    const artist = await registry.artistOf('ctx-solo');
    const page = await text('/registrations', 'ctx-solo');
    expect(page).not.toContain('action="/context"');
    expect(page).not.toContain('<select class="select" name="publisherId"');
    expect(registersAs(page)).toBe(artist);
    // The switcher is still there, to make a Team from: its button opens the form in a dialog.
    expect(page).toMatch(/<button[^>]*commandfor="new-team-dialog"[^>]*data-dialog-open="new-team-dialog"/);
    expect(page).toMatch(
      /<dialog[^>]*id="new-team-dialog"[\s\S]*?<form[^>]*action="\/teams"[\s\S]*?name="returnTo"\s+value="\/registrations"/,
    );
  });

  test('a Team made from the switcher is acted as at once, on the page it was made from', async () => {
    await registry.artistOf('ctx-new');
    const created = await post('/teams', 'ctx-new', {
      slug: 'ctx-fresh',
      displayName: 'Ctx Fresh',
      returnTo: '/registrations/packages',
    });
    expect(created.headers.get('location')).toBe('/registrations/packages');
    const cookie = created.headers.get('set-cookie')!.split(';')[0]!;
    const after = await text('/registrations/packages', 'ctx-new', cookie);
    expect(after).toContain('action="/context"');
    expect(after).toMatch(/aria-current="true"[\s\S]*?Ctx Fresh/);
    // A return address off the Registry is not followed.
    const elsewhere = await post('/teams', 'ctx-new', {
      slug: 'ctx-away',
      displayName: 'Ctx Away',
      returnTo: 'https://example.com/',
    });
    expect(elsewhere.headers.get('location')).toBe('/');
  });

  test('switching acts as a Team: its forms and lists follow, and the page returns where it was', async () => {
    const artist = await registry.artistOf('ctx-amy');
    const created = await post('/teams', 'ctx-amy', { slug: 'ctx-crew', displayName: 'Ctx Crew' });
    const team = /^\/teams\/([0-9a-f-]+)\/manage$/.exec(created.headers.get('location')!)![1]!;

    // Starts as the Artist, with both Publishers in the switcher.
    const before = await text('/registrations/packages', 'ctx-amy');
    expect(before).toContain('action="/context"');
    expect(before).toMatch(new RegExp(`name="publisherId"\\s+value="${team}"`));
    expect(before).toMatch(/href="\/artists\/ctx-amy"\s+data-public-page/);
    expect(sent(before, 'ownerPublisherId')).toBe(artist);
    await post('/packages', 'ctx-amy', { ownerPublisherId: artist, slug: 'ctx-own', title: 'Ctx Own' });
    await registry.request('/v0/drafts', {
      method: 'POST',
      as: 'ctx-amy',
      key: 'ctx-own-draft',
      json: { publisherId: artist, config: { track: { title: 'Ctx own draft' } } },
    });

    const switched = await post('/context', 'ctx-amy', { publisherId: team, returnTo: '/packages?q=a' });
    expect(switched.status).toBe(303);
    expect(switched.headers.get('location')).toBe('/packages?q=a');
    const cookie = switched.headers.get('set-cookie')!.split(';')[0]!;
    expect(cookie).toBe(`registry-publisher=${team}`);

    // As the Team: the forms start under it and the Artist's own items are not listed.
    const packages = await text('/registrations/packages', 'ctx-amy', cookie);
    expect(sent(packages, 'ownerPublisherId')).toBe(team);
    expect(packages).not.toContain('Ctx Own');
    expect(packages).toMatch(/href="\/teams\/ctx-crew"\s+data-public-page/);
    expect(packages).not.toMatch(/href="\/artists\/ctx-amy"\s+data-public-page/);
    const drafts = await text('/registrations', 'ctx-amy', cookie);
    expect(registersAs(drafts)).toBe(team);
    expect(drafts).not.toContain('Ctx own draft');
    for (const path of ['/registrations/courses', '/registrations/tables']) {
      expect(sent(await text(path, 'ctx-amy', cookie), 'ownerPublisherId')).toBe(team);
    }
    // Back as the Artist, the draft is listed again.
    expect(await text('/registrations', 'ctx-amy')).toContain('Ctx own draft');
    // The public pages act as nobody: they carry no switcher.
    for (const path of ['/', '/tracks', '/packages']) {
      expect(await text(path, 'ctx-amy')).not.toContain('action="/context"');
    }
  });

  test('refuses a Publisher the Account cannot act as, and ignores a stale or foreign cookie', async () => {
    const artist = await registry.artistOf('ctx-ben');
    const other = await registry.artistOf('ctx-cat');
    expect((await post('/context', 'ctx-ben', { publisherId: other })).status).toBe(403);
    expect((await post('/context', 'ctx-ben', {})).status).toBe(403);
    const page = await text('/registrations', 'ctx-ben', `registry-publisher=${other}`);
    expect(registersAs(page)).toBe(artist);
    // A return path of another site goes to the front page.
    const back = await post('/context', 'ctx-ben', { publisherId: artist, returnTo: '//evil.example/' });
    expect(back.headers.get('location')).toBe('/');
  });
});

describe('the Account in the header', () => {
  test('shows the avatar Accounts serves, as the other services do', async () => {
    await registry.artistOf('avatar-owner', 'avatar_owner', 'Avatar Owner');
    const fallback = await text('/registrations', 'avatar-owner');
    expect(fallback).not.toContain('/profiles/avatar_owner/avatar');
    expect(fallback).toMatch(/class="avatar [^"]+"\s*>A<\/span\s*>/);
    const avatarURL = 'https://be-music.app/profiles/avatar_owner/avatar?v=g';
    registry.profiles.set('avatar-owner', { handle: 'avatar_owner', displayName: 'Avatar Owner', avatarURL });
    const response = await registry.request('/registrations', { as: 'avatar-owner' });
    expect(response.headers.get('content-security-policy')).toMatch(/img-src 'self' data: https:\/\/[^ ;]+;/);
    const page = await response.text();
    expect(page).toContain('class="avatar');
    expect(page).toContain(`src="${avatarURL}"`);
  });
});
