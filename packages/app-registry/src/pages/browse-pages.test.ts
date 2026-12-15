import { catalogStatsPage } from '../library/chart-stats.ts';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { artistAvatarURL, metadataLabel, publisherPath, trackPath } from '../browse/browse.ts';
import type { Env } from '../env.ts';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { embedCode, listHref } from './browse-pages.ts';
import { authorSectionOf, sectionOf } from './layout.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
let keys = 0;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry(env);
  steps = draftSteps(registry);
}, 60_000);

afterAll(async () => {
  await dispose();
});

/** A published Release of `as` with the given title; returns its IDs and its track's. */
async function published(
  as: string,
  title: string,
  visibility = 'public',
  publisherId?: string,
  role?: 'author' | 'licensed-distributor',
) {
  const draft = await steps.readyDraft(as, {
    ...(publisherId === undefined ? {} : { publisherId }),
    ...(role === undefined ? {} : { role }),
    rights: WEB_ONLY,
    config: { track: { title, artist: as, genre: 'TEST' } },
  });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: `browse-publish-${(keys += 1)}`,
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility },
  });
  await registry.runBackground();
  const release = (await response.json()) as { id: string; distributionId: string; manifestURL: string };
  const distribution = (await (
    await registry.request(`/v0/distributions/${release.distributionId}`, { as })
  ).json()) as { track: { id: string } };
  return { draftId: draft.id, publisherId: draft.publisherId, release, trackId: distribution.track.id };
}

const manifestOf = (release: { manifestURL: string }) =>
  encodeURIComponent(new URL(release.manifestURL, 'http://localhost').href);

const text = async (path: string, as?: string) => (await registry.request(path, as === undefined ? {} : { as })).text();
const redirect = async (path: string) => {
  const response = await registry.request(path, { redirect: 'manual' });
  return [response.status, response.headers.get('location')];
};

describe('listHref', () => {
  test('keeps the search and the cursor, and nothing when there is neither', () => {
    expect(listHref('/tracks', undefined)).toBe('/tracks');
    expect(listHref('/tracks', '  ')).toBe('/tracks');
    expect(listHref('/tracks', ' a b ')).toBe('/tracks?q=a+b');
    expect(listHref('/tracks', 'a&b', '12.x')).toBe('/tracks?q=a%26b&cursor=12.x');
    expect(listHref('/artists', undefined, null)).toBe('/artists');
  });
});

describe('embedCode', () => {
  test('escapes the source and the title into an iframe that may play sound and go full screen', () => {
    expect(embedCode('https://play.be-music.app/embed/?release=a&mode=play', 'A "B" <C>')).toBe(
      '<iframe src="https://play.be-music.app/embed/?release=a&amp;mode=play" title="A &quot;B&quot; &lt;C&gt;" ' +
        'width="854" height="480" allow="autoplay; fullscreen" allowfullscreen></iframe>',
    );
  });
});

describe('sectionOf', () => {
  test('names the section of each path', () => {
    expect(sectionOf('/artists')).toBe('artists');
    expect(sectionOf('/artists/ann')).toBe('artists');
    expect(sectionOf('/artists/ann/tracks/x')).toBe('tracks');
    expect(sectionOf('/teams/team/tracks/x')).toBe('tracks');
    expect(sectionOf('/tracks')).toBe('tracks');
    expect(sectionOf('/packages/pack')).toBe('packages');
    expect(sectionOf('/courses/x')).toBe('courses');
    expect(sectionOf('/difficulty-tables')).toBe('tables');
    expect(sectionOf('/tables/x/')).toBe('tables');
    expect(sectionOf('/teams/team')).toBe('artists');
    expect(sectionOf('/admin')).toBeUndefined();
    expect(sectionOf('/artistsx')).toBeUndefined();
    // The front page and the author pages belong to no public section.
    for (const path of ['/', '/registrations', '/registrations/courses', '/drafts/x', '/courses/x/edit', '/settings']) {
      expect(sectionOf(path)).toBeUndefined();
    }
  });

  test('names the author section of each author page, and none for a public page', () => {
    expect(authorSectionOf('/studio')).toBe('home');
    expect(authorSectionOf('/registrations')).toBe('tracks');
    expect(authorSectionOf('/drafts/x')).toBe('tracks');
    expect(authorSectionOf('/registrations/packages')).toBe('packages');
    expect(authorSectionOf('/packages/x/edit')).toBe('packages');
    expect(authorSectionOf('/packages/x/preview-embed')).toBe('packages');
    expect(authorSectionOf('/registrations/courses')).toBe('courses');
    expect(authorSectionOf('/courses/x/edit')).toBe('courses');
    expect(authorSectionOf('/registrations/tables')).toBe('tables');
    expect(authorSectionOf('/tables/x/edit')).toBe('tables');
    expect(authorSectionOf('/settings')).toBe('profile');
    expect(authorSectionOf('/teams')).toBe('teams');
    expect(authorSectionOf('/teams/x/manage')).toBe('teams');
    expect(authorSectionOf('/invitations/x')).toBe('teams');
    for (const path of [
      '/',
      '/tracks',
      '/packages',
      '/packages/pack',
      '/courses/x',
      '/tables/x/',
      '/admin',
      '/teams/x',
    ]) {
      expect(authorSectionOf(path)).toBeUndefined();
    }
  });
});

describe('paths and labels', () => {
  test('a track lives under its Publisher, whose slug is encoded', () => {
    expect(publisherPath({ kind: 'artist', slug: 'ann' })).toBe('/artists/ann');
    expect(trackPath({ kind: 'team', slug: 'a?b' }, 'id')).toBe('/teams/a%3Fb/tracks/id');
  });

  test('a manifest value reads as a text, a number or a range', () => {
    expect(metadataLabel(12)).toBe('12');
    expect(metadataLabel(' ')).toBeNull();
    expect(metadataLabel('7KEYS')).toBe('7KEYS');
    expect(metadataLabel({ initial: 150, min: 150, max: 150 })).toBe('150');
    expect(metadataLabel({ initial: 150, min: 75, max: 300 })).toBe('75–300');
    expect(metadataLabel(undefined)).toBeNull();
    expect(metadataLabel(Number.NaN)).toBeNull();
  });
});

describe('artistAvatarURL', () => {
  test('names the avatar Accounts serves for the handle, and none without Accounts', () => {
    expect(artistAvatarURL('https://accounts.example/', 'ann_1')).toBe(
      'https://accounts.example/profiles/ann_1/avatar',
    );
    expect(artistAvatarURL(undefined, 'ann')).toBeUndefined();
    expect(artistAvatarURL('', 'ann')).toBeUndefined();
  });
});

describe('public pages', () => {
  test('list Teams beside Artists with their members, and link each member from the Team page', async () => {
    const ownerArtist = await registry.artistOf('crew-ann');
    const team = (await (
      await registry.request('/v0/teams', {
        method: 'POST',
        as: 'crew-ann',
        key: `crew-team-${(keys += 1)}`,
        json: { slug: 'crew-team', displayName: 'Crew' },
      })
    ).json()) as { id: string };
    const member = await registry.artistOf('crew-ben');
    const invitation = (await (
      await registry.request(`/v0/teams/${team.id}/invitations`, {
        method: 'POST',
        as: 'crew-ann',
        key: `crew-invite-${(keys += 1)}`,
        json: { artistId: member, role: 'editor' },
      })
    ).json()) as { id: string; token: string };
    expect(await text('/users/crew-ben')).not.toContain('id="teams-heading"');
    expect(
      (
        await registry.request(`/v0/invitations/${invitation.id}/accept`, {
          method: 'POST',
          as: 'crew-ben',
          json: { token: invitation.token },
        })
      ).status,
    ).toBe(200);
    await published('crew-ann', 'Crew Track', 'public', team.id);
    expect(ownerArtist).not.toBe(member);
    for (const path of ['/users/crew-ben', '/artists/crew-ann']) {
      const profile = await text(path);
      const sidebar = profile.slice(profile.indexOf('data-user-page'), profile.indexOf('</aside>'));
      expect(sidebar).toContain('id="teams-heading"');
      expect(sidebar).toContain('href="/teams/crew-team"');
      expect(sidebar).toContain('Crew');
      expect(profile).not.toContain('Crew Track');
    }

    const list = await text('/artists?q=crew');
    expect(list).toContain('href="/teams/crew-team"');
    const row = list.slice(list.indexOf('href="/teams/crew-team"'));
    const avatars = row.slice(row.indexOf('data-team-members'), row.indexOf('</li>'));
    // The owner joined first; without Accounts each avatar is the name's first letter.
    expect(avatars.indexOf('href="/artists/crew-ann"')).toBeLessThan(avatars.indexOf('href="/artists/crew-ben"'));
    expect(avatars).toMatch(/aria-label="CREW-ANN"/);
    // An Artist of the team that published nothing itself is still not listed on its own.
    expect(list).not.toContain('href="/artists/crew-ben" data-row-link');

    const page = await text('/teams/crew-team');
    expect(page).toContain('data-team-page');
    expect(page).not.toContain('data-user-page');
    const sidebar = page.slice(page.indexOf('data-team-page'), page.indexOf('</aside>'));
    expect(sidebar).toContain('aria-labelledby="profile-name"');
    expect(sidebar).toContain('id="profile-name"');
    expect(sidebar).toContain('@crew-team');
    expect(sidebar).not.toContain('Crew Track');
    expect(page.slice(page.indexOf('data-publications'))).toContain('Crew Track');
    expect(sidebar).toContain('id="members-heading"');
    const members = sidebar.slice(sidebar.indexOf('id="members-heading"'));
    expect(members).toContain('href="/artists/crew-ann"');
    expect(members).toContain('href="/artists/crew-ben"');
    expect(page).toMatch(/href="\/artists"[^>]*>/);
  });

  test('list and search Artists and tracks, and show an Artist, its tracks and their charts', async () => {
    const alpha = await published('browse-ann', 'Browse Alpha');
    const beta = await published('browse-ann', 'Browse Beta');
    const other = await published('browse-ben', 'Other Gamma');
    // An Account that opened the Registry has an Artist, but nothing to list.
    await registry.artistOf('browse-idle');

    const artists = await registry.request('/artists', { headers: { 'accept-language': 'ja' } });
    expect(artists.status).toBe(200);
    expect(artists.headers.get('cache-control')).toBe('private, no-store');
    const artistList = await artists.text();
    expect(artistList).toContain('<html lang="ja"');
    expect(artistList).toContain('data-compact-list');
    expect(artistList).not.toContain('<table');
    const header = artistList.slice(artistList.indexOf('<header'), artistList.indexOf('</header>'));
    expect(header).toContain('popovertarget="registry-navigation"');
    expect(header).toMatch(/href="\/artists"\s+aria-current="page"/);
    expect(header).toContain('href="/studio"');
    for (const href of ['/tracks', '/packages', '/courses', '/difficulty-tables']) {
      expect(header).toContain(`href="${href}"`);
    }
    expect(artistList).toContain('href="/artists/browse-ann"');
    expect(artistList).toContain('href="/artists/browse-ben"');
    expect(artistList).not.toContain('browse-idle');
    expect(artistList).toContain('aria-current="page"');
    const found = await text('/artists?q=BROWSE-BE');
    expect(found).toContain('href="/artists/browse-ben"');
    expect(found).not.toContain('href="/artists/browse-ann"');
    expect((await registry.request('/artists?cursor=nope')).status).toBe(400);

    const tracks = await text('/tracks');
    const alphaPath = `/artists/browse-ann/tracks/${alpha.trackId}`;
    expect(tracks).toContain(`href="${alphaPath}"`);
    expect(tracks).toContain('Other Gamma');
    // Newest first, each with the link that opens its release in the player.
    expect(tracks.indexOf('Other Gamma')).toBeLessThan(tracks.indexOf('Browse Alpha'));
    expect(tracks).toContain(`href="https://play.be-music.app/?release=${manifestOf(alpha.release)}"`);
    const searched = await text('/tracks?q=ｂｒｏｗｓｅ%20BETA');
    expect(searched).toContain('Browse Beta');
    expect(searched).not.toContain('Browse Alpha');
    expect(await text('/tracks?q=nothing-like-it')).toContain('Nothing found.');

    const profile = await text('/users/browse-ann');
    const sidebar = profile.slice(
      profile.indexOf('data-user-page'),
      profile.indexOf('</aside>', profile.indexOf('data-user-page')),
    );
    expect(sidebar).toContain('@browse-ann');
    expect(sidebar).toContain('library/add?type=artist');
    expect(sidebar).not.toContain('Browse Alpha');
    expect(profile.slice(profile.indexOf('data-publications'))).toContain('Browse Alpha');
    const artist = await text('/artists/browse-ann');
    expect(artist).toContain(`/creators/artist/${alpha.publisherId}`);
    expect(await text(alphaPath)).toContain(`/creators/track/${alpha.trackId}`);
    const ctx = { env, now: Date.now };
    const catalog = await catalogStatsPage(ctx, 'artist', alpha.publisherId, 1);
    expect(catalog?.charts.length).toBeGreaterThan(0);
    expect(await catalogStatsPage(ctx, 'artist', alpha.publisherId, 2)).toBeNull();
    expect(await catalogStatsPage(ctx, 'artist', 'invalid', 1)).toBeNull();
    expect(artist).toContain('data-user-page');
    expect(artist).toContain(`library/add?type=artist&amp;id=${alpha.publisherId}`);
    expect(artist).toContain(`href="${alphaPath}"`);
    expect(artist).toContain(`release=${manifestOf(beta.release)}`);
    expect(artist).not.toContain('Other Gamma');
    expect(artist).not.toContain('In your library');
    // A link by ID, as the catalogs name the Artist, and the list of its tracks both lead to its page.
    expect(await redirect(`/artists/${alpha.publisherId}`)).toEqual([302, '/artists/browse-ann']);
    expect(await redirect('/artists/browse-ann/tracks')).toEqual([302, '/artists/browse-ann#tracks']);
    expect((await registry.request('/artists/browse-idle')).status).toBe(200);

    // One page per track, under its Publisher.
    expect(await redirect(`/tracks/${alpha.trackId}`)).toEqual([302, alphaPath]);
    expect(await redirect(`/artists/browse-ben/tracks/${alpha.trackId}`)).toEqual([302, alphaPath]);
    expect(await redirect(`/teams/browse-ann/tracks/${alpha.trackId}`)).toEqual([302, alphaPath]);
    const track = await text(alphaPath);
    expect(track).toContain('Browse Alpha');
    expect(track).toContain('href="/artists/browse-ann"');
    expect(track).toContain('song/a.bms');
    expect(track).toMatch(/MD5 [0-9a-f]{32}/);
    // One Play link, which asks a signed-in Account whether to add the track (the play dialog below).
    expect(track).not.toContain(`library/add?type=track`);
    expect(track).toContain(`href="https://play.be-music.app/?release=${manifestOf(alpha.release)}"`);
    // The newest Release plays in Be-Music Play's embed on the page, and the page offers the code that embeds it.
    const embed = `https://play.be-music.app/embed/?release=${manifestOf(alpha.release)}`;
    expect(track).toMatch(new RegExp(`<iframe[^>]*src="${embed.replace(/[.?]/g, '\\$&')}"`));
    expect(track).toContain(`&lt;iframe src=&quot;${embed}&quot;`);
    // The code shows without a click.
    expect(track).toMatch(/<details[^>]*\sopen[^>]*>\s*<summary[^>]*>Embed code</);
    const trackPage = await registry.request(alphaPath);
    expect(trackPage.headers.get('content-security-policy')).toMatch(/frame-src [^;]*https:\/\/play\.be-music\.app/);
    expect((await registry.request(`/tracks/${other.release.id}`)).status).toBe(404);

    // Once the Account follows them, the pages say so; nobody else sees that.
    for (const [type, id] of [
      ['artist', alpha.publisherId],
      ['track', alpha.trackId],
    ]) {
      const followed = await registry.request(`/v0/me/subscriptions/${type}/${id}`, {
        method: 'PUT',
        as: 'browse-fan',
      });
      expect(followed.status).toBe(201);
    }
    await registry.artistOf('browse-fan');
    // An Artist's page says so on its Follow button, under the avatar.
    expect(await text('/artists/browse-ann', 'browse-fan')).toMatch(
      /data-variant="secondary"[^>]*data-follow[^>]*>[^]*?Following/,
    );
    expect(await text('/artists/browse-ann', 'browse-ben')).toMatch(/data-follow[^>]*>[^]*?Follow\s*</);
    expect(await text(alphaPath, 'browse-fan')).toContain('In your library');
    expect(await text(alphaPath, 'browse-ben')).not.toContain('In your library');
  });

  test('show only releases anyone may find', async () => {
    const unlisted = await published('browse-cat', 'Hidden Delta', 'unlisted');
    const shown = await published('browse-cat', 'Shown Epsilon');
    expect(await text('/tracks?q=hidden')).not.toContain('Hidden Delta');
    expect((await registry.request(`/tracks/${unlisted.trackId}`)).status).toBe(404);
    expect((await registry.request(`/artists/browse-cat/tracks/${unlisted.trackId}`)).status).toBe(404);
    expect(await text('/artists/browse-cat')).not.toContain('Hidden Delta');
    expect(await text('/users/browse-cat')).not.toContain('Hidden Delta');
    expect(await text('/artists?q=browse-cat')).toContain('href="/artists/browse-cat"');

    const yanked = await registry.request(`/v0/releases/${shown.release.id}/yank`, {
      method: 'POST',
      as: 'browse-cat',
      json: {},
    });
    expect(yanked.status).toBe(200);
    await registry.runBackground();
    expect(await text('/tracks?q=shown')).not.toContain('Shown Epsilon');
    expect((await registry.request(`/tracks/${shown.trackId}`)).status).toBe(404);
    expect(await text('/artists/browse-cat')).not.toContain('Shown Epsilon');
    // With nothing left to find, the Artist leaves the list; its page stays.
    expect(await text('/artists?q=browse-cat')).not.toContain('href="/artists/browse-cat"');
  });

  test('badge the releases a licensed distributor uploaded on the rights holder’s behalf', async () => {
    const proxy = await published('browse-dist', 'Proxy Zeta', 'public', undefined, 'licensed-distributor');
    await published('browse-dist', 'Own Eta');
    const badges = (page: string) => page.match(/data-proxy-upload/g)?.length ?? 0;
    expect(badges(await text('/tracks?q=proxy%20zeta'))).toBe(1);
    expect(badges(await text('/tracks?q=own%20eta'))).toBe(0);
    expect(badges(await text('/artists/browse-dist'))).toBe(1);
    expect(await text(`/artists/browse-dist/tracks/${proxy.trackId}`)).toContain('data-proxy-upload');
    expect(await text(`/artists/browse-dist/tracks/${proxy.trackId}`, undefined)).toContain('Proxy upload');
  });
});

describe('the draft page of a published release', () => {
  const draftPage = async (as: string, draftId: string) =>
    (await registry.request(`/drafts/${draftId}`, { as })).text();
  const takeDown = (as: string, draftId: string, fields: Record<string, string>) =>
    registry.request(`/drafts/${draftId}/take-down`, {
      method: 'POST',
      as,
      body: new URLSearchParams(fields),
      redirect: 'manual',
    });

  test('share a public release by its track page and Be-Music Play, an unlisted one by Be-Music Play only', async () => {
    const shown = await published('share-ada', 'Shared Zeta');
    const page = await draftPage('share-ada', shown.draftId);
    expect(page).toContain(`href="${trackPath({ kind: 'artist', slug: 'share-ada' }, shown.trackId)}"`);
    expect(page).toContain('?release=');
    // A Package or a difficulty table names a release by its ID, so the pages show it.
    expect(page).toContain(`<code data-release-id>${shown.release.id}</code>`);
    expect(await text(trackPath({ kind: 'artist', slug: 'share-ada' }, shown.trackId))).toContain(
      `<code data-release-id>${shown.release.id}</code>`,
    );
    // Nothing is left to upload or prepare once the release is out.
    expect(page).not.toContain('files uploaded');
    expect(page).not.toContain(`action="/drafts/${shown.draftId}/prepare"`);

    const hidden = await published('share-ada', 'Shared Eta', 'unlisted');
    const unlisted = await draftPage('share-ada', hidden.draftId);
    expect(unlisted).toContain('?release=');
    expect(unlisted).not.toContain(`/tracks/${hidden.trackId}`);
  });

  test('take a release down only once the author confirms', async () => {
    const shown = await published('share-bea', 'Kept Theta');
    const page = await draftPage('share-bea', shown.draftId);
    expect(page).toContain('data-take-down');
    expect(page).toMatch(/<input[^>]*name="confirm"[^>]*required/);

    const unconfirmed = await takeDown('share-bea', shown.draftId, { releaseId: shown.release.id });
    expect(unconfirmed.status).toBe(400);
    expect((await registry.request(`/tracks/${shown.trackId}`)).status).toBe(302);

    const confirmed = await takeDown('share-bea', shown.draftId, { releaseId: shown.release.id, confirm: 'yes' });
    expect(confirmed.status).toBe(303);
    await registry.runBackground();
    expect((await registry.request(`/tracks/${shown.trackId}`)).status).toBe(404);
    const after = await draftPage('share-bea', shown.draftId);
    expect(after).not.toContain('data-take-down');
    expect(after).not.toContain('data-share');
  });

  test('start an update that publishes the next revision of the same track, with the settings carried over', async () => {
    const shown = await published('share-cid', 'Updated Iota');
    const page = await draftPage('share-cid', shown.draftId);
    expect(page).toContain(`action="/drafts/${shown.draftId}/update"`);
    // A published draft stays as the record of its release.
    expect(page).not.toContain(`action="/drafts/${shown.draftId}/delete"`);
    const started = await registry.request(`/drafts/${shown.draftId}/update`, {
      method: 'POST',
      as: 'share-cid',
      redirect: 'manual',
    });
    expect(started.status).toBe(303);
    const next = /\/drafts\/([0-9a-f-]+)$/.exec(started.headers.get('location')!)![1]!;
    const draft = (await (await registry.request(`/v0/drafts/${next}`, { as: 'share-cid' })).json()) as {
      distributionId: string;
      config: { track?: { title?: string }; rights?: Record<string, unknown> };
      rights: { declaration: unknown };
    };
    expect(draft.distributionId).toBe(shown.release.distributionId);
    expect(draft.config.track?.title).toBe('Updated Iota');
    expect(draft.config.rights?.['webPlayback']).toBe(true);
    expect(draft.rights.declaration).toBeNull();
    expect(await draftPage('share-cid', next)).toContain('data-update-of');
    expect(
      (
        await registry.request(`/drafts/${shown.draftId}/update`, {
          method: 'POST',
          as: 'share-dee',
          redirect: 'manual',
        })
      ).status,
    ).toBe(404);
    expect(
      (await registry.request(`/drafts/${next}/update`, { method: 'POST', as: 'share-cid', redirect: 'manual' }))
        .status,
    ).toBe(409);
  });
});

describe('the report form', () => {
  const report = (as: string, releaseId: string, fields: Record<string, string>) =>
    registry.request(`/report/${releaseId}`, {
      method: 'POST',
      as,
      body: new URLSearchParams(fields),
      headers: { 'accept-language': 'ja' },
    });

  test('files a report from the track page, and keeps what was typed when a rights report lacks a contact', async () => {
    const shown = await published('report-eve', 'Reported Kappa');
    const track = await text(trackPath({ kind: 'artist', slug: 'report-eve' }, shown.trackId));
    expect(track).toContain(`href="/report/${shown.release.id}"`);
    expect(await text(`/report/${shown.release.id}`, 'report-fox')).toContain('name="category"');

    const refused = await report('report-fox', shown.release.id, { category: 'rights', details: 'My song.' });
    expect(refused.status).toBe(400);
    const page = await refused.text();
    expect(page).toContain('連絡先が必要です');
    expect(page).toMatch(/name="details"[^>]*>\n?My song\.<\/textarea/);

    const sent = await report('report-fox', shown.release.id, { category: 'broken', details: 'No sound.' });
    expect(sent.status).toBe(200);
    expect(await sent.text()).toContain('通報を受け付けました');
    const filed = await env.DB.prepare('select category from reports where release_id = ?')
      .bind(shown.release.id)
      .all<{ category: string }>();
    expect(filed.results).toEqual([{ category: 'broken' }]);
  });
});

describe('the front page', () => {
  test('shows a visitor the newest tracks', async () => {
    const shown = await published('landing-gil', 'Landing Lambda');
    const page = await text('/');
    expect(page).toContain('data-landing');
    expect(page).toContain(`href="${trackPath({ kind: 'artist', slug: 'landing-gil' }, shown.trackId)}"`);
    expect(page).toContain('data-home-search');
    expect(page).toContain('action="/search"');
    expect(page).toContain('data-home-list="new-tracks"');
  });

  test('counts each public list, and a new track adds one to its count', async () => {
    const countOf = (page: string, key: string) =>
      Number(
        new RegExp(`data-count="${key}"[\\s\\S]*?data-count-value\\s*>(?:<!--[\\s\\S]*?-->)*([\\d,]+)`)
          .exec(page)![1]!
          .replace(/,/g, ''),
      );
    const before = await text('/');
    for (const key of ['tracks', 'packages', 'courses', 'tables', 'artists']) {
      expect(before).toContain(`data-count="${key}"`);
    }
    await published('count-cal', 'Counted Kappa');
    const after = await text('/');
    expect(countOf(after, 'tracks')).toBe(countOf(before, 'tracks') + 1);
    expect(countOf(after, 'artists')).toBe(countOf(before, 'artists') + 1);
  });
});

describe('the search page', () => {
  test('finds any part of a title through the index, and a two-character search without it', async () => {
    const shown = await published('fts-fay', '白い夜の歌');
    const link = `href="${trackPath({ kind: 'artist', slug: 'fts-fay' }, shown.trackId)}"`;
    expect(await text('/search?q=' + encodeURIComponent('夜の歌'))).toContain(link);
    expect(await text('/tracks?q=' + encodeURIComponent('い夜の'))).toContain(link);
    expect(await text('/search?q=' + encodeURIComponent('白い'))).toContain(link);
    expect(await text('/search?q=' + encodeURIComponent('夜の詩'))).not.toContain(link);
  });

  test('finds tracks and artists across the lists, each linking the whole list', async () => {
    const shown = await published('search-sam', 'Searchable Sigma');
    const page = await text('/search?q=Searchable');
    expect(page).toContain('data-search-page');
    expect(page).toContain(`href="${trackPath({ kind: 'artist', slug: 'search-sam' }, shown.trackId)}"`);
    expect(page).toContain('data-home-list="found-tracks"');
    expect(page).not.toContain('data-home-list="found-packages"');
    const artist = await text('/search?q=search-sam');
    expect(artist).toContain('data-home-list="found-artists"');
  });

  test('says when nothing matches, and asks for a search without one', async () => {
    expect(await text('/search?q=no-such-work-anywhere')).toContain('role="status"');
    const empty = await text('/search');
    expect(empty).toContain('data-home-search');
    expect(empty).not.toContain('data-home-list');
  });
});

describe('the play dialog', () => {
  const post = (fields: Record<string, string>, as?: string) =>
    registry.request('/play', {
      method: 'POST',
      ...(as === undefined ? {} : { as }),
      body: new URLSearchParams(fields),
      redirect: 'manual',
    });
  const following = async (as: string, trackId: string) => {
    const response = await registry.request('/v0/me/subscriptions', { as });
    const body = (await response.json()) as { items: { type: string; id: string }[] };
    return body.items.some((item) => item.type === 'track' && item.id === trackId);
  };

  test('asks a signed-in Account whether to add the track, and plays it either way', async () => {
    const shown = await published('browse-dj', 'Play Zeta');
    const manifest = new URL(shown.release.manifestURL, 'http://localhost').href;
    const playURL = `https://play.be-music.app/?release=${manifestOf(shown.release)}`;
    const path = trackPath({ kind: 'artist', slug: 'browse-dj' }, shown.trackId);

    // Only a signed-in Account's pages carry the dialog; the play link stays a link either way.
    await registry.artistOf('browse-gig');
    const page = await text(path, 'browse-gig');
    expect(page).toMatch(/<dialog[^>]*id="play-dialog"/);
    expect(page).toMatch(/<form[^>]*action="\/play"[\s\S]*?name="add"/);
    expect(page).toMatch(new RegExp(`href="${playURL.replace(/[.?]/g, '\\$&')}"\\s+data-play="Play Zeta"`));
    expect(await text(path)).not.toContain('id="play-dialog"');
    expect(await text('/tracks', 'browse-gig')).toContain('data-play="Play Zeta"');

    // Unchecked, it is a test play: Be-Music Play opens on the release, and the library stays as it was.
    const tried = await post({ release: manifest }, 'browse-gig');
    expect([tried.status, tried.headers.get('location')]).toEqual([303, playURL]);
    expect(await following('browse-gig', shown.trackId)).toBe(false);

    // Checked, the Registry follows the track first.
    const added = await post({ release: manifest, add: '1' }, 'browse-gig');
    expect([added.status, added.headers.get('location')]).toEqual([303, playURL]);
    expect(await following('browse-gig', shown.trackId)).toBe(true);
    expect(await text(path, 'browse-gig')).toMatch(/data-play="Play Zeta"\s+data-play-following/);

    // Adding asks a visitor to sign in, and takes only this Registry's releases.
    expect(await (await post({ release: manifest, add: '1' })).text()).toContain('Sign in');
    expect((await post({ release: 'https://elsewhere.example/manifest.json', add: '1' }, 'browse-gig')).status).toBe(
      404,
    );
    expect((await post({}, 'browse-gig')).status).toBe(400);
  });
});
