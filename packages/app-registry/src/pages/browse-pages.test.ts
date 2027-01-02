import { renderHTML } from '@be-music/service-web-theme/server';
import { catalogStatsPage } from '../library/chart-stats.ts';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import {
  artistAvatarURL,
  browseArtists,
  browseTracks,
  metadataLabel,
  type PublicTrack,
  publisherPath,
  trackPath,
} from '../browse/browse.ts';
import { COUNTS_MAX_AGE_MS } from '../browse/counts.ts';
import { listedChartLinks } from '../browse/chart-links.ts';
import type { AppContext } from '../context.ts';
import type { Env } from '../env.ts';
import { draftSteps, TEST_CHART, WEB_ONLY } from '../test-support/drafts.ts';
import { refusedReportFields } from '../releases/reports.ts';
import { createTestRegistry, ORIGIN, startTestBindings } from '../test-support/support.ts';
import { embedCode, trackBody } from './browse-pages.ts';
import { listHref } from './list-pagination.ts';
import { authorSectionOf, sectionOf } from './layout.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let steps: ReturnType<typeof draftSteps>;
let keys = 0;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  env.SHOW_COURSES_AND_TABLES = 'true';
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
  files?: Record<string, string>,
) {
  const draft = await steps.readyDraft(as, {
    ...(publisherId === undefined ? {} : { publisherId }),
    ...(files === undefined ? {} : { files }),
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
    for (const path of ['/', '/studio/tracks', '/studio/courses', '/drafts/x', '/courses/x/edit', '/settings']) {
      expect(sectionOf(path)).toBeUndefined();
    }
  });

  test('names the author section of each author page, and none for a public page', () => {
    expect(authorSectionOf('/studio')).toBe('home');
    expect(authorSectionOf('/studio/tracks')).toBe('tracks');
    expect(authorSectionOf('/drafts/x')).toBe('tracks');
    expect(authorSectionOf('/studio/packages')).toBe('packages');
    expect(authorSectionOf('/studio/packages/add')).toBe('packages');
    expect(authorSectionOf('/packages/x/edit')).toBe('packages');
    expect(authorSectionOf('/packages/x/preview-embed')).toBe('packages');
    expect(authorSectionOf('/studio/courses')).toBe('courses');
    expect(authorSectionOf('/courses/x/edit')).toBe('courses');
    expect(authorSectionOf('/studio/tables')).toBe('tables');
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
    const teamTrack = await published('crew-ann', 'Crew Track', 'public', team.id);
    const editorPage = await registry.request(`/drafts/${teamTrack.draftId}`, { as: 'crew-ben' });
    expect(editorPage.status).toBe(200);
    expect(await editorPage.text()).not.toContain('data-destructive-form');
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
    expect(list).toContain('1 result');
    expect(list).toContain('placeholder="Search by name or handle"');
    const afterTeam = await text(`/artists?q=crew&cursor=${team.id}&lang=ja`);
    expect(afterTeam).toContain('検索結果 1件');
    expect(afterTeam).not.toContain('href="/teams/crew-team"');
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
    expect(artistList).toMatch(/全[0-9,]+件/);
    expect(artistList).toContain('placeholder="名前・ユーザー名で検索"');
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
    expect(tracks).toContain(`href="https://play.be-music.app/?release=${alpha.release.id}"`);
    // Each row says what its charts offer: their key modes, and no level where the charts give none.
    expect(tracks).toMatch(/>7KEY</);
    expect(tracks).not.toMatch(/>(?:Level|Lv\.) /);
    const leveled = await published('browse-ann', 'Leveled Kappa', 'public', undefined, undefined, {
      'song/easy.bms': `${TEST_CHART}\n#PLAYLEVEL 3`,
      'song/hard.bms': `${TEST_CHART}\n#PLAYLEVEL 12\n#BPM 120\n#00203:B4\n#00328:01`,
      'song/kick.wav': 'RIFF',
    });
    for (const lang of ['en', 'ja']) {
      const detail = await text(`/artists/browse-ann/tracks/${leveled.trackId}?lang=${lang}`);
      expect(detail).toContain(lang === 'ja' ? '2譜面' : '2 charts');
      expect(detail).toContain('Lv. 3–12');
      expect(detail).toContain('120–180');
      expect(detail).toContain('14KEY');
      const identifiers = detail.replaceAll(/<!--.*?-->/gs, '');
      expect(identifiers).toMatch(
        new RegExp(
          `MD5 [0-9a-f]{32}</code></div>\\s*<div><code class="break-all">SHA-256 [0-9a-f]{64}</code></div>\\s*<div><code class="break-all">Fingerprint bmfp0:[^<]+</code>`,
        ),
      );
      const result = await text('/tracks?q=leveled%20kappa&lang=' + lang);
      expect(result).toMatch(/>Lv\. 3–12</);
      expect(result).toContain('<time');
      expect(result).toContain(lang === 'ja' ? 'Be-Music Play で遊ぶ' : 'Open in Be-Music Play');
      expect(result).toContain(lang === 'ja' ? '>遊ぶ<' : '>Play<');
    }
    const searched = await text('/tracks?q=ｂｒｏｗｓｅ%20BETA');
    expect(searched).toContain('Browse Beta');
    expect(searched).not.toContain('Browse Alpha');
    const empty = await text('/tracks?q=nothing-like-it');
    expect(empty).toContain('No tracks found');
    expect(empty).toContain('Clear search');
    expect(empty).toContain('lucide-search-x');
    expect(await text('/tracks?q=nothing-like-it&lang=ja')).toContain('検索条件をクリア');

    const edited = await registry.request('/v0/me/artist', {
      as: 'browse-ann',
      method: 'PATCH',
      json: { bio: 'Making techno tracks.', links: ['https://example.org/ann', 'https://x.com/ann'] },
    });
    expect(edited.status).toBe(200);
    const profile = await text('/users/browse-ann');
    const sidebar = profile.slice(
      profile.indexOf('data-user-page'),
      profile.indexOf('</aside>', profile.indexOf('data-user-page')),
    );
    expect(sidebar).toContain('@browse-ann');
    expect(sidebar).toContain('View play stats on Scoreboard');
    expect(sidebar).toContain('Add a catalog URL to a compatible player to play tracks by this creator.');
    expect(sidebar.match(/data-catalog-row/g)).toHaveLength(2);
    expect(sidebar).toContain('lucide-chart-column');
    expect(profile).toContain('/assets/embed.js');
    expect(sidebar).toContain('3 tracks');
    expect(sidebar).toContain('0 packages');
    expect(sidebar).toContain('Making techno tracks.');
    expect(sidebar.indexOf('Making techno tracks.')).toBeLessThan(sidebar.indexOf('data-library='));
    expect(sidebar).toContain('href="https://example.org/ann"');
    expect(sidebar).toContain('lucide-external-link');
    expect(sidebar).toMatch(/href="https:\/\/x.com\/ann"[^>]*title="X: x.com\/ann"[^>]*aria-label="X: x.com\/ann"/);
    expect(sidebar.indexOf('aria-label="X: ')).toBeLessThan(sidebar.indexOf('>example.org/ann<'));
    const jaProfile = await text('/artists/browse-ann?lang=ja');
    expect(jaProfile).toContain('楽曲 3曲');
    expect(jaProfile).toContain('パッケージ 0件');
    expect(sidebar).toContain('library/add?type=artist');
    expect(sidebar).not.toContain('Browse Alpha');
    expect(profile.slice(profile.indexOf('data-publications'))).toContain('Browse Alpha');
    const artist = await text('/artists/browse-ann');
    expect(artist).toContain(`/creators/artist/${alpha.publisherId}`);
    for (const lang of ['en', 'ja']) {
      const detail = await text(alphaPath + '?lang=' + lang);
      expect(detail).toContain(`/creators/track/${alpha.trackId}`);
      expect(detail).toContain(lang === 'ja' ? 'Scoreboard でプレイ統計を見る' : 'View play stats on Scoreboard');
      expect(detail).toContain('lucide-chart-column');
      expect(detail).toContain('lucide-external-link');
      expect(detail).not.toContain('/v0/catalogs/track/');
    }
    const ctx = { env, now: Date.now };
    const catalog = await catalogStatsPage(ctx, 'artist', alpha.publisherId, 1);
    expect(catalog?.charts.length).toBeGreaterThan(0);
    expect(await catalogStatsPage(ctx, 'artist', alpha.publisherId, 2)).toBeNull();
    expect(await catalogStatsPage(ctx, 'artist', 'invalid', 1)).toBeNull();
    expect(artist).toContain('data-user-page');
    expect(artist).toContain(`library/add?type=artist&amp;id=${alpha.publisherId}`);
    expect(artist).toContain(`href="${alphaPath}"`);
    // Its tracks play in the player inside the creator's folder.
    expect(artist).toContain(`?release=${beta.release.id}&amp;from=creator%3A${alpha.publisherId}"`);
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
    // Play opens the release on Be-Music Play's select screen, and each chart has its own play link; adding the track
    // to the library is a separate button.
    expect(track).toContain(`href="https://play.be-music.app/?release=${alpha.release.id}"`);
    expect(track).toMatch(
      new RegExp(`href="https://play\\.be-music\\.app/\\?release=${alpha.release.id}&amp;chart=[0-9a-f-]{36}"`),
    );
    expect(track).toMatch(
      new RegExp(`href="[^"]*library/add\\?type=track&amp;id=${alpha.trackId}"\\s+data-library="add"`),
    );
    // The newest Release plays in Be-Music Play's embed on the page, and the page offers the code that embeds it.
    const embed = `https://play.be-music.app/embed/?release=${manifestOf(alpha.release)}`;
    expect(track).toMatch(new RegExp(`<iframe[^>]*src="${embed.replace(/[.?]/g, '\\$&')}"`));
    expect(track).toContain(`&lt;iframe src=&quot;${embed}&quot;`);
    expect(track).toContain('Track preview');
    expect(track).toContain('Embed on your website');
    expect(track).toMatch(/<details class="[^"]*" data-embed-code>/);
    expect(track).toContain('data-label="Copy code"');
    const script = track.match(/src="(\/assets\/embed\.js\?v=[a-f0-9]+)"/);
    expect(script).not.toBeNull();
    expect((await registry.request(script![1]!)).status).toBe(200);
    expect(await text(alphaPath + '?lang=ja')).toContain('Webサイトに埋め込む');
    const trackPage = await registry.request(alphaPath);
    expect(trackPage.headers.get('content-security-policy')).toMatch(/frame-src [^;]*https:\/\/play\.be-music\.app/);
    expect((await registry.request(`/tracks/${other.release.id}`)).status).toBe(404);

    // Once the Account adds them to its library, the pages say so and why; nobody else sees that.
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
    const subscribed = await text('/artists/browse-ann', 'browse-fan');
    expect(subscribed).toMatch(/data-library="in"[^>]*>[^]*?lucide-check[^]*?In your library/);
    expect(subscribed).toContain('New tracks by this creator appear in your library automatically.');
    const unsubscribed = await text('/artists/browse-ann', 'browse-ben');
    expect(unsubscribed).toMatch(/data-library="add"[^>]*>[^]*?Add all tracks to your library/);
    expect(unsubscribed).toContain('Add this creator’s published tracks');
    // The track is there twice over: through its Artist and on its own.
    expect(await text(alphaPath, 'browse-fan')).toMatch(/In your library \(Artist “[^”]+”, Track “Browse Alpha”\)/);
    expect(await text(alphaPath, 'browse-ben')).not.toContain('In your library');
    // A track of the same Artist is in it through the Artist alone.
    const betaPath = `/artists/browse-ann/tracks/${beta.trackId}`;
    expect(await text(betaPath, 'browse-fan')).toMatch(/In your library \(Artist “[^”]+”\)/);
    // In Japanese, the reason reads as the spec words it.
    expect(
      await (await registry.request(betaPath, { as: 'browse-fan', headers: { 'accept-language': 'ja' } })).text(),
    ).toMatch(/ライブラリにあります（Artist『[^』]+』）/);
  });

  test('offer Play on the charts the release delivers alone', async () => {
    const silent = TEST_CHART.replace('kick.wav', 'missing.wav').replace('#TITLE Song', '#TITLE Silent');
    const { release, trackId } = await published('browse-ann', 'Partly Silent', 'public', undefined, undefined, {
      'song/a.bms': TEST_CHART,
      'song/b.bms': silent,
      'song/kick.wav': 'RIFF',
    });
    const charts = await env.DB.prepare(
      `select rc.source_path, cr.chart_id, cr.md5 from release_charts rc
       join chart_revisions cr on cr.id = rc.chart_revision_id where rc.release_id = ? order by rc.source_path`,
    )
      .bind(release.id)
      .all<{ source_path: string; chart_id: string; md5: string }>();
    const [played, unplayed] = charts.results;
    expect(charts.results.map((chart) => chart.source_path)).toEqual(['song/a.bms', 'song/b.bms']);
    const page = await text(`/artists/browse-ann/tracks/${trackId}`);
    expect(page).toContain('song/b.bms');
    expect(page).toContain(`&amp;chart=${played!.chart_id}"`);
    expect(page).not.toContain(`chart=${unplayed!.chart_id}`);

    // Courses and tables name the track of such a chart without offering to play it.
    const links = await listedChartLinks(
      { env, req: { url: ORIGIN } } as unknown as AppContext,
      charts.results.map(({ md5 }) => ({ md5 })),
    );
    expect(links.of({ md5: played!.md5 })?.tryURL).toContain(`chart=`);
    expect(links.of({ md5: unplayed!.md5 })).toMatchObject({ trackId });
    expect(links.of({ md5: unplayed!.md5 })).not.toHaveProperty('tryURL');
  });

  test('search Artists by a text of any length, its wildcards taken literally', async () => {
    const as = 'browse-long';
    const name = 'とても長い名前のアーティストの名義です';
    const publisherId = await registry.artistOf(as, 'browse_long', name);
    await published(as, 'Browse Long', 'public', publisherId);
    const link = 'href="/artists/browse_long"';
    expect(await text(`/artists?q=${encodeURIComponent(name)}`)).toContain(link);
    expect(await text('/artists?q=BROWSE_LONG')).toContain(link);
    for (const q of ['あ'.repeat(64), 'a'.repeat(64), 'browse%long', 'browse-long']) {
      expect(await text(`/artists?q=${encodeURIComponent(q)}`)).not.toContain(link);
    }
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
    // A list row carries the badge twice: before its actions on a wide screen, leading its details on a narrow one.
    const badges = (page: string) => page.match(/data-proxy-upload="end"/g)?.length ?? 0;
    const narrow = (page: string) => page.match(/data-proxy-upload="details"/g)?.length ?? 0;
    expect(narrow(await text('/tracks?q=proxy%20zeta'))).toBe(1);
    expect(narrow(await text('/tracks?q=own%20eta'))).toBe(0);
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
    const trackURL = ORIGIN + trackPath({ kind: 'artist', slug: 'share-ada' }, shown.trackId);
    expect(page).toContain(`href="${trackURL}"`);
    expect(page).toContain(`readonly value="${trackURL}"`);
    expect(page.match(/data-share-row/g)).toHaveLength(2);
    expect(page).toContain('Copy link to the track page');
    const opening = (html: string) =>
      [...html.matchAll(/<a\s[^>]*aria-label="([^"]*opens in a new tab\))"[^>]*>/g)].map(([tag, name]) => [
        name,
        !tag.includes('data-variant'),
      ]);
    expect(opening(page)).toEqual([
      ['View track page (opens in a new tab)', true],
      ['Play in Be-Music Play (opens in a new tab)', false],
    ]);
    expect(page.indexOf('data-open-links')).toBeLessThan(page.indexOf('data-share-row'));
    expect(page).toContain('?release=');
    expect(page).toContain('Anyone can play it in Be-Music Play.');
    expect(page).toMatch(/data-open-links[^]*?href="([^"]+\?release=[^"]+)"[^]*?readonly value="\1"/);
    // A Package or a difficulty table names a release by its ID, so the pages show it.
    expect(page).toContain(`<code data-release-id>${shown.release.id}</code>`);
    const publicTrack = await text(trackPath({ kind: 'artist', slug: 'share-ada' }, shown.trackId));
    expect(publicTrack).toContain('Release details');
    expect(publicTrack).toContain(`data-copy="${shown.release.id}"`);
    expect(publicTrack).toContain('File details');
    expect(publicTrack).toContain(`<code data-release-id>${shown.release.id}</code>`);
    // Nothing is left to upload or prepare once the release is out.
    expect(page).not.toContain('files uploaded');
    expect(page).not.toContain(`action="/drafts/${shown.draftId}/prepare"`);

    const hidden = await published('share-ada', 'Shared Eta', 'unlisted');
    const unlisted = await draftPage('share-ada', hidden.draftId);
    expect(unlisted).toContain('?release=');
    expect(unlisted.match(/data-share-row/g)).toHaveLength(1);
    expect(unlisted).toContain('Copy link to Be-Music Play');
    expect(opening(unlisted)).toEqual([['Play in Be-Music Play (opens in a new tab)', true]]);
    expect(unlisted).not.toContain(`/tracks/${hidden.trackId}`);
  });

  test('take a release down only once the author confirms', async () => {
    const shown = await published('share-bea', 'Kept Theta');
    const page = await draftPage('share-bea', shown.draftId);
    expect(page).toContain('data-take-down');
    expect(page).toContain('data-focus-visibility');
    expect(page).toMatch(
      /id="take-down-dialog"[^]*?Kept Theta[^]*?Revision 1[^]*?data-destructive-form[^]*?disabled[^>]*data-confirm-action/,
    );
    expect(page).toContain('Taking down…');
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
    const start = () =>
      registry.request(`/drafts/${shown.draftId}/update`, {
        method: 'POST',
        as: 'share-cid',
        redirect: 'manual',
      });
    const [started, concurrent] = await Promise.all([start(), start()]);
    expect(concurrent.status).toBe(303);
    expect(concurrent.headers.get('location')).toBe(started.headers.get('location'));
    expect(page).toContain('Create update draft');
    expect(page).toContain('Current revision: 1');
    expect(page).toContain('Creating draft…');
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
    const resumed = await draftPage('share-cid', shown.draftId);
    expect(resumed).toContain(`href="/drafts/${next}"`);
    expect(resumed).toContain('Open update draft');
    expect(resumed).not.toContain(`action="/drafts/${shown.draftId}/update"`);
    expect((await start()).headers.get('location')).toBe(`/drafts/${next}`);
    const archiveEnabled = createTestRegistry({ ...env, SHOW_REGISTRATION_ARCHIVE: 'true' });
    const archived = await archiveEnabled.request(`/drafts/${next}/archive`, {
      method: 'POST',
      as: 'share-cid',
      redirect: 'manual',
    });
    expect(archived.status).toBe(303);
    expect(await draftPage('share-cid', shown.draftId)).toContain('Create update draft');
    const replacement = await start();
    expect(replacement.status).toBe(303);
    expect(replacement.headers.get('location')).not.toBe(`/drafts/${next}`);
    const path = replacement.headers.get('location')!;
    const updatePage = await (await registry.request(path, { as: 'share-cid' })).text();
    expect(updatePage).toMatch(
      /id="delete-draft-dialog"[^]*?Updated Iota[^]*?Deleting this draft won’t affect the current release/,
    );
    const deleted = await registry.request(`${path}/delete`, {
      as: 'share-cid',
      method: 'POST',
      body: new URLSearchParams({ confirm: 'yes' }),
      redirect: 'manual',
    });
    expect(deleted.status).toBe(303);
    expect((await registry.request(new URL(shown.release.manifestURL).pathname)).status).toBe(200);
    expect(await draftPage('share-cid', shown.draftId)).toContain('Create update draft');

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
      redirect: 'manual',
    });
  test('names the track, and keeps what was typed when a field is refused', async () => {
    const shown = await published('report-eve', 'Reported Kappa');
    const path = trackPath({ kind: 'artist', slug: 'report-eve' }, shown.trackId);
    expect(await text(path)).toContain(`href="/report/${shown.release.id}"`);
    const form = await text(`/report/${shown.release.id}`, 'report-fox');
    expect(form).toMatch(/data-report-target[^]*?Reported Kappa[^]*?Revision 1/);
    expect(form).toContain('name="category"');
    expect(form).toContain(`href="${path}"`);
    const fold = (page: string) => /<details[^>]*data-rights[^>]*>/.exec(page)![0];
    expect(fold(form)).not.toMatch(/\sopen/);

    const refused = await report('report-fox', shown.release.id, { category: 'rights', name: 'Fox', contact: 'ab' });
    expect(refused.status).toBe(400);
    const page = await refused.text();
    const errors = [...page.matchAll(/data-field-error="?(\w+)/g)].map((match) => match[1]);
    expect(errors).toEqual(['details', 'contact']);
    expect(page).toMatch(/name="details"[^>]*autofocus/);
    expect(fold(page)).toMatch(/\sopen/);
    expect(page).toMatch(/name="name"[^>]*value="Fox"/);
    const filed = await env.DB.prepare('select id from reports where release_id = ?').bind(shown.release.id).all();
    expect(filed.results).toEqual([]);
  });

  test('files a report once, and its answer leads back to the track', async () => {
    const shown = await published('report-hal', 'Broken Kappa');
    const sent = await report('report-fox', shown.release.id, { category: 'broken', details: 'No sound.' });
    expect(sent.status).toBe(303);
    const location = sent.headers.get('location')!;
    expect(location).toBe(`/report/${shown.release.id}?sent=broken`);
    const answer = await text(location, 'report-fox');
    expect(answer).toContain('We received your report.');
    expect(answer).toContain(`href="${trackPath({ kind: 'artist', slug: 'report-hal' }, shown.trackId)}"`);
    const filed = await env.DB.prepare('select category from reports where release_id = ?')
      .bind(shown.release.id)
      .all<{ category: string }>();
    expect(filed.results).toEqual([{ category: 'broken' }]);
  });

  test('takes a rights report without the rights holder’s items, which leaves the release served', async () => {
    const shown = await published('report-ivy', 'Claimed Kappa');
    const sent = await report('report-fox', shown.release.id, { category: 'rights', details: 'My song.' });
    expect(sent.status).toBe(303);
    const answer = await text(sent.headers.get('location')!, 'report-fox');
    expect(answer).toContain('Back to the track');
    const release = await env.DB.prepare('select held_at from releases where id = ?')
      .bind(shown.release.id)
      .first<{ held_at: number | null }>();
    expect(release).toEqual({ held_at: null });
  });

  test('takes a report of impersonation, which leaves the release served', async () => {
    const shown = await published('report-gus', 'Impersonated Kappa');
    const sent = await report('report-fox', shown.release.id, { category: 'impersonation', details: 'Not by Gus.' });
    expect(sent.status).toBe(303);
    const filed = await env.DB.prepare(
      'select category, releases.held_at from reports join releases on releases.id = release_id where release_id = ?',
    )
      .bind(shown.release.id)
      .all();
    expect(filed.results).toEqual([{ category: 'impersonation', held_at: null }]);
  });

  test('answers the same for a private track of someone else as for one that does not exist', async () => {
    const shown = await published('report-jan', 'Hidden Kappa');
    await env.DB.prepare(`update releases set visibility = 'private' where id = ?`).bind(shown.release.id).run();
    const ask = async (releaseId: string, as: string) => {
      const response = await registry.request(`/report/${releaseId}`, { as });
      return { status: response.status, page: await response.text() };
    };
    const hidden = await ask(shown.release.id, 'report-fox');
    const unknown = await ask('00000000-0000-4000-8000-000000000000', 'report-fox');
    for (const { status, page } of [hidden, unknown]) {
      expect(status).toBe(404);
      expect(page).toContain('Track not found');
      expect(page).not.toContain('Hidden Kappa');
      expect(page).not.toContain('name="category"');
    }
    expect((await report('report-fox', shown.release.id, { category: 'broken', details: 'x' })).status).toBe(404);
    expect((await ask(shown.release.id, 'report-jan')).page).toContain('Hidden Kappa');
  });

  test('asks a visitor to sign in to report', async () => {
    const shown = await published('report-kim', 'Visited Kappa');
    const page = await (await registry.request(`/report/${shown.release.id}`)).text();
    expect(page).toContain('Report this track');
    expect(page).toContain('Sign in to send a report.');
  });
});

describe('the fields a report is refused for', () => {
  test.each([
    [{}, ['category', 'details']],
    [{ category: 'nothing', details: 'x' }, ['category']],
    [{ category: 'other', details: 'x' }, []],
    [{ category: 'other', details: 'x', contact: 'ab' }, ['contact']],
    [{ category: 'other', details: 'x'.repeat(4001) }, ['details']],
    [{ category: 'rights', details: 'x' }, []],
    [{ category: 'rights', details: 'x', name: 'x'.repeat(201) }, ['name']],
  ])('%j', (typed, fields) => {
    expect([...refusedReportFields(typed)].sort()).toEqual(fields);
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
    expect(page).toContain('All tracks');
    expect(await text('/?lang=ja')).toContain('楽曲一覧');
  });

  test('counts each public list, and a new track adds one to its count', async () => {
    const countOf = (page: string, key: string) =>
      Number(
        new RegExp(`data-count="${key}"[\\s\\S]*?data-count-value\\s*>(?:<!--[\\s\\S]*?-->)*([\\d,]+)`)
          .exec(page)![1]!
          .replace(/,/g, ''),
      );
    const countAgain = async () => {
      registry.state.clock += COUNTS_MAX_AGE_MS;
      await text('/');
      await registry.runBackground();
    };
    await countAgain();
    const before = await text('/');
    for (const key of ['tracks', 'packages', 'courses', 'tables', 'artists']) {
      expect(before).toContain(`data-count="${key}"`);
    }
    await published('count-cal', 'Counted Kappa');
    // The page shows the stored counts until they are old, and then has them counted after the response.
    expect(countOf(await text('/'), 'tracks')).toBe(countOf(before, 'tracks'));
    await countAgain();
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

  test('finds the words of a search in the title and the artist, in any order', async () => {
    const shown = await published('fts-roop', 'colorbar');
    const link = `href="${trackPath({ kind: 'artist', slug: 'fts-roop' }, shown.trackId)}"`;
    for (const q of ['fts-roop colorbar', 'colorbar fts-roop', 'ba fts-roop', 'colorbar　fts-roop']) {
      expect(await text('/tracks?q=' + encodeURIComponent(q)), q).toContain(link);
      const answer = await registry.request('/v0/tracks?q=' + encodeURIComponent(q));
      expect(((await answer.json()) as { items: { id: string }[] }).items.map((item) => item.id)).toEqual([
        shown.trackId,
      ]);
      expect(await text('/studio/tracks?q=' + encodeURIComponent(q), 'fts-roop'), q).toContain('colorbar');
    }
    expect(await text('/tracks?q=' + encodeURIComponent('fts-roop ignition'))).not.toContain(link);
  });

  test("finds a track by its charts' subtitles and its Publisher's current name, with the words of its title", async () => {
    const shown = await published('fts-sub', 'Subtitled', 'public', undefined, undefined, {
      'song/a.bms': `${TEST_CHART}\n#SUBTITLE [Moonlit]`,
      'song/kick.wav': 'RIFF',
    });
    await env.DB.prepare('update publishers set display_name = ? where id = ?')
      .bind('ＤＪ Kestrel', shown.publisherId)
      .run();
    const finds = async (q: string) =>
      (
        (await (await registry.request('/v0/tracks?q=' + encodeURIComponent(q))).json()) as { items: { id: string }[] }
      ).items.some((item) => item.id === shown.trackId);
    for (const q of ['moonlit', 'moonlit subtitled', 'kestrel', 'subtitled KESTREL moonlit', 'ＤＪ subtitled']) {
      expect(await finds(q), q).toBe(true);
    }
    expect(await finds('kestrel ignition')).toBe(false);
    expect(await text('/studio/tracks?q=moonlit', 'fts-sub')).toContain('Subtitled');
    expect(await text('/studio/tracks?q=moonless', 'fts-sub')).not.toContain('>Subtitled<');

    // Publishing it anew, as from private, keeps the subtitles.
    await env.DB.prepare(`update releases set visibility = 'private' where id = ?`).bind(shown.release.id).run();
    const changed = await registry.request(`/v0/releases/${shown.release.id}/visibility`, {
      method: 'PUT',
      as: 'fts-sub',
      key: 'fts-sub-public',
      json: { visibility: 'public' },
    });
    expect(changed.status).toBeLessThan(300);
    expect(await finds('moonlit')).toBe(true);
  });

  test('finds tracks and artists across the lists, each linking the whole list', async () => {
    const shown = await published('search-sam', 'Searchable Sigma');
    const page = await text('/search?q=Searchable');
    expect(page).toContain('data-search-page');
    expect(page).toContain(`href="${trackPath({ kind: 'artist', slug: 'search-sam' }, shown.trackId)}"`);
    expect(page).toContain('data-home-list="found-tracks"');
    expect(page).not.toContain('data-home-list="found-packages"');
    const artist = await text('/search?q=search-sam');
    expect(artist).toContain('Creators (1)');
    expect(artist).toContain('data-home-list="found-artists"');
  });

  test('counts all public matches beyond the five preview rows', async () => {
    for (let i = 0; i < 6; i++) await published('result-count', `ManyMatches ${i}`);
    await published('result-count', 'ManyMatches hidden', 'unlisted');
    const page = await text('/search?q=ManyMatches&lang=ja');
    expect(page).toContain('楽曲（6件）');
    expect(page).toContain('すべての結果を見る');
    expect(page).not.toContain('ManyMatches hidden');
    const context = { env, req: { url: 'http://localhost/tracks' } } as unknown as AppContext;
    const read = (cursor?: string) => browseTracks(context, { q: 'ManyMatches', cursor }, 2, true);
    const first = await read();
    expect(first).toMatchObject({ page: 1, pages: 3, total: 6, previousCursor: null });
    const second = await read(first.nextCursor!);
    expect(second).toMatchObject({ page: 2, previousCursor: null });
    const third = await read(second.nextCursor!);
    expect(third).toMatchObject({ page: 3, nextCursor: null, previousCursor: first.nextCursor });
    expect((await read(third.previousCursor!)).items).toEqual(second.items);
    expect(await text('/tracks?q=ManyMatches&lang=ja')).toContain('検索結果 6曲');
    expect(await text('/tracks?q=ManyMatches&cursor=1.00000000-0000-4000-8000-000000000000')).toContain('6 results');
    expect(await text('/tracks?lang=ja')).toMatch(/全[0-9,]+曲/);
  });

  test('says when nothing matches, and asks for a search without one', async () => {
    expect(await text('/search?q=no-such-work-anywhere')).toContain('role="status"');
    const empty = await text('/search');
    expect(empty).toContain('Find BMS tracks');
    expect(empty).toContain('data-home-search');
    expect(empty).not.toContain('data-home-list');
  });
});

test('creator search suggests partial names and pages only matching creators', async () => {
  const missing = await text('/artists?q=unknown-creator-999&lang=ja');
  expect(missing).toContain('クリエイターが見つかりませんでした');
  expect(missing).toContain('名前やユーザー名の一部で検索してみてください。');
  expect(missing).toContain('href="/artists">検索条件をクリア');
  expect(missing).not.toContain('クリエイター一覧のページ移動');
  expect(await text('/artists?q=unknown-creator-999')).toContain('No creators found');
  for (const handle of ['pager-one', 'pager-two', 'pager-three']) await published(handle, handle);
  const ctx = { env, req: { url: 'http://localhost/artists' } } as unknown as AppContext;
  const read = (cursor?: string) => browseArtists(ctx, { q: 'pager-', cursor }, 1, true);
  const first = await read();
  expect(first).toMatchObject({ total: 3, pages: 3, page: 1, previousCursor: null });
  const second = await read(first.nextCursor!);
  expect(second).toMatchObject({ page: 2, previousCursor: null });
  const third = await read(second.nextCursor!);
  expect(third).toMatchObject({ page: 3, total: 3, nextCursor: null, previousCursor: first.nextCursor });
  expect((await read(third.previousCursor!)).items).toEqual(second.items);
});

test('a track’s page lists its charts by key mode and level, not by file name', () => {
  const chart = (
    sourcePath: string,
    mode: string,
    level: string,
  ): PublicTrack['releases'][number]['charts'][number] => ({
    chartId: sourcePath,
    md5: '',
    sha256: '',
    chartFingerprint: '',
    sourcePath,
    title: 'Night Drive',
    subtitle: null,
    mode,
    difficulty: null,
    level,
    bpm: '150',
    playable: true,
  });
  const { body } = trackBody('en', {
    track: {
      id: 't',
      title: 'Night Drive',
      artist: 'Haru',
      genre: null,
      publisher: { id: 'p', kind: 'artist', name: 'Haru', slug: 'haru' },
      releases: [
        {
          id: 'r',
          distributionId: 'd',
          revision: 1,
          manifestURL: '',
          publishedAt: '2027-01-01T00:00:00.000Z',
          filesModifiedAt: null,
          charts: [chart('a.bme', '7', '11'), chart('d.bme', '14', '3'), chart('h.bms', '7', '8')],
          summary: { modes: ['7', '14'], level: { min: 3, max: 11 } },
          bpm: '150',
        },
      ],
    },
    scoreboardOrigin: 'https://scoreboard.example/',
    library: { addURL: '', reasons: [] },
    playURL: () => '',
  });
  const files = [...renderHTML(body).matchAll(/<code class="break-all">(?:<!--.*?-->)*([a-z]\.bm[es])/g)];
  expect(files.map(([, path]) => path)).toEqual(['h.bms', 'a.bme', 'd.bme']);
});
