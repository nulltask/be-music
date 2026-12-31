import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { validateBMSLibraryCatalog } from '@be-music/registry-schema';
import type { AppContext } from '../context.ts';
import { searchPackages } from '../packages/packages.ts';
import type { Env } from '../env.ts';
import { draftSteps, WEB_ONLY } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { renderHTML } from '@be-music/service-web-theme/server';
import { packageEditBody } from './package-pages.ts';
import { changeEntries } from './package-routes.ts';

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

const post = (path: string, as: string, fields: Record<string, string>) =>
  registry.request(path, { method: 'POST', as, body: new URLSearchParams(fields), redirect: 'manual' });

async function published(as: string, title: string) {
  const draft = await steps.readyDraft(as, { rights: WEB_ONLY, config: { track: { title, artist: as } } });
  const response = await registry.request(`/v0/drafts/${draft.id}/publish`, {
    method: 'POST',
    as,
    key: `page-publish-${(keys += 1)}`,
    headers: { 'if-match': `"${draft.generation}"` },
    json: { visibility: 'public' },
  });
  await registry.runBackground();
  return { draft, release: (await response.json()) as { id: string } };
}

const generationOn = (page: string) => /name="generation" value="(\d+)"/.exec(page)![1]!;

describe('changeEntries', () => {
  const entries = [
    { releaseId: 'a', chartIds: null },
    { releaseId: 'b', chartIds: ['x'] },
  ];
  test('drops an entry at the target position and preserves chart selections', () => {
    const third = { releaseId: 'c', chartIds: ['z'] };
    const original = [...entries, third];
    expect(changeEntries(original, 'move', 'a', 'c')).toEqual([entries[1], third, entries[0]]);
    expect(changeEntries(original, 'move', 'c', 'a')).toEqual([third, ...entries]);
    expect(changeEntries(original, 'move', 'b', 'b')).toEqual(original);
    expect(changeEntries(original, 'move', 'b', 'missing')).toEqual(original);
  });
  test('adds once, removes and moves within bounds', () => {
    expect(changeEntries(entries, 'add', 'c').map((entry) => entry.releaseId)).toEqual(['a', 'b', 'c']);
    expect(changeEntries(entries, 'add', 'a')).toEqual(entries);
    expect(changeEntries(entries, 'remove', 'a')).toEqual([entries[1]]);
    expect(changeEntries(entries, 'down', 'a').map((entry) => entry.releaseId)).toEqual(['b', 'a']);
    expect(changeEntries(entries, 'up', 'a')).toEqual(entries);
    expect(changeEntries(entries, 'down', 'b')).toEqual(entries);
    expect(changeEntries(entries, 'remove', 'z')).toEqual(entries);
  });
});

describe('Package pages', () => {
  test('create, fill, publish and show a Package, with the public pages', async () => {
    const first = await published('cpage-ann', 'Page One');
    const second = await published('cpage-ann', 'Page Two');
    const ownerPublisherId = first.draft.publisherId;
    const created = await post('/packages', 'cpage-ann', {
      ownerPublisherId,
      slug: 'page-pack',
      title: 'Page Pack',
      visibility: 'public',
    });
    expect(created.status).toBe(303);
    const edit = created.headers.get('location')!;
    const id = /\/packages\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    const list = await (await registry.request('/studio/packages', { as: 'cpage-ann' })).text();
    expect(list).toContain(`href="/packages/${id}/edit"`);
    // The public list holds neither the author's unpublished Package nor the form that makes one.
    const publicList = await (await registry.request('/packages', { as: 'cpage-ann' })).text();
    expect(publicList).toContain('No packages have been published yet.');
    expect(publicList).not.toContain('Package list pages');
    expect(publicList).not.toContain(`/packages/${id}/edit`);
    expect(publicList).not.toContain('method="post" action="/packages"');
    expect(publicList).toContain('href="/studio/packages"');
    let page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
    // The Account's own releases are offered.
    expect(page).toContain(`value="${first.release.id}"`);
    // The editor's forms send themselves in place and still post the plain way without the script.
    for (const action of [`/packages/${id}/entries`, `/packages/${id}/draft`, `/packages/${id}/publish`]) {
      expect(page).toMatch(
        new RegExp(
          `action="${action}"\\s+hx-post="${action}"\\s+hx-target="#main"\\s+hx-select="#main"\\s+hx-swap="outerMorph"`,
        ),
      );
    }

    for (const release of [first.release, second.release]) {
      const added = await post(`/packages/${id}/entries`, 'cpage-ann', {
        op: 'add',
        ownReleaseId: release.id,
        generation: generationOn(page),
      });
      expect(added.headers.get('location')).toBe(`/packages/${id}/edit?notice=saved`);
      page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
    }
    expect(page).toContain('data-package-move');
    expect(page).toMatch(/data-entry-total>2 tracks</);
    expect(page).toContain('Updating a track does not change the revision already in the package.');
    expect(page).toContain('aria-label="Move up: Page Two"');
    expect(page).not.toMatch(/· r1\b|, r1\)/);
    expect(page).toContain(`data-package-release="${second.release.id}"`);
    const drop = async (releaseId: string, targetId: string) => {
      const result = await post(`/packages/${id}/entries`, 'cpage-ann', {
        op: 'move',
        releaseId,
        targetId,
        generation: generationOn(page),
      });
      expect(result.headers.get('location')).toContain('notice=saved');
      page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
      expect(page.indexOf(`data-package-release="${targetId}"`)).toBeLessThan(
        page.indexOf(`data-package-release="${releaseId}"`),
      );
    };
    await drop(first.release.id, second.release.id);
    await drop(second.release.id, first.release.id);
    const moved = await post(`/packages/${id}/entries`, 'cpage-ann', {
      op: 'up',
      releaseId: second.release.id,
      generation: generationOn(page),
    });
    expect(moved.headers.get('location')).toContain('notice=saved');
    // A form from an older read says the Package changed.
    const stale = await post(`/packages/${id}/entries`, 'cpage-ann', {
      op: 'remove',
      releaseId: first.release.id,
      generation: generationOn(page),
    });
    expect(stale.headers.get('location')).toContain('notice=stale');
    page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
    expect(page.indexOf('Page Two')).toBeLessThan(page.indexOf('Page One'));

    // The field that adds a registered Release suggests public ones by part of a title or an artist, to authors only.
    const suggestions = `/packages/${id}/release-suggestions`;
    expect(page).toContain(`data-suggest-url="${suggestions}"`);
    const suggest = async (q: string) =>
      (
        (await (await registry.request(`${suggestions}?q=${encodeURIComponent(q)}`, { as: 'cpage-ann' })).json()) as {
          items: { id: string; label: string }[];
        }
      ).items;
    expect((await suggest('page')).map((item) => item.id).sort()).toEqual([first.release.id, second.release.id].sort());
    const [two] = await suggest('PAGE tw');
    expect(two).toMatchObject({ id: second.release.id });
    expect(two!.label).toMatch(/^Page Two — .* · Revision 1\)$/);
    expect(await suggest('')).toEqual([]);
    expect(await suggest('nothing-like-it')).toEqual([]);
    expect((await registry.request(`${suggestions}?q=page`)).status).toBe(404);
    expect((await registry.request(`${suggestions}?q=page`, { as: 'cpage-other' })).status).toBe(404);
    // Sent without the page's script, a title that finds one Release adds it; one that finds several is refused.
    await post(`/packages/${id}/entries`, 'cpage-ann', {
      op: 'remove',
      releaseId: second.release.id,
      generation: generationOn(page),
    });
    page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
    const vague = await post(`/packages/${id}/entries`, 'cpage-ann', {
      op: 'add',
      releaseId: 'page',
      generation: generationOn(page),
    });
    expect(vague.status).toBeGreaterThanOrEqual(400);
    const byTitle = await post(`/packages/${id}/entries`, 'cpage-ann', {
      op: 'add',
      releaseId: 'page two',
      generation: generationOn(page),
    });
    expect(byTitle.headers.get('location')).toContain('notice=saved');
    page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
    expect(page.indexOf('Page One')).toBeLessThan(page.lastIndexOf('Page Two'));
    await post(`/packages/${id}/entries`, 'cpage-ann', {
      op: 'up',
      releaseId: second.release.id,
      generation: generationOn(page),
    });
    page = await (await registry.request(edit, { as: 'cpage-ann' })).text();

    // Before it is published, the edit page plays the draft's entries in Be-Music Play's embed, through a path that
    // hands out a fresh link to a catalog of the draft.
    const frame = `/packages/${id}/preview-embed`;
    expect(page).toMatch(new RegExp(`<iframe[^>]*src="${frame}"`));
    const embedded = await registry.request(frame, { as: 'cpage-ann', redirect: 'manual' });
    expect(embedded.status).toBe(302);
    expect(embedded.headers.get('cache-control')).toBe('private, no-store');
    const embedURL = new URL(embedded.headers.get('location')!);
    expect(`${embedURL.origin}${embedURL.pathname}`).toBe('https://play.be-music.app/embed/');
    const previewCatalog = new URL(embedURL.searchParams.get('catalog')!).pathname;
    expect(previewCatalog).toMatch(/^\/preview\/packages\/[^/]+\/catalog\.json$/);
    const catalogResponse = await registry.request(previewCatalog);
    expect(catalogResponse.status).toBe(200);
    expect(catalogResponse.headers.get('access-control-allow-origin')).toBe('*');
    const draftCatalog = validateBMSLibraryCatalog(await catalogResponse.json());
    if (!draftCatalog.ok) throw new Error(draftCatalog.issues[0]?.message);
    expect(draftCatalog.catalog.target).toMatchObject({ type: 'package', id, name: 'Page Pack' });
    expect(draftCatalog.catalog.entries.map((entry) => [entry.title, entry.position])).toEqual([
      ['Page Two', 0],
      ['Page One', 1],
    ]);
    expect((await registry.request(frame, { redirect: 'manual' })).status).toBe(404);
    expect((await registry.request(frame, { as: 'cpage-stranger', redirect: 'manual' })).status).toBe(404);
    expect((await registry.request(previewCatalog.replace('catalog.json', 'x/catalog.json'))).status).toBe(404);

    // Unpublished, the public page sends an editor to the edit page and is not there for anyone else.
    expect((await registry.request('/packages/page-pack', { as: 'cpage-ann', redirect: 'manual' })).status).toBe(303);
    expect((await registry.request('/packages/page-pack')).status).toBe(404);

    const publishing = await post(`/packages/${id}/publish`, 'cpage-ann', { generation: generationOn(page) });
    expect(publishing.headers.get('location')).toContain('notice=saved');
    await registry.runBackground();
    const publicPage = await (await registry.request('/packages/page-pack')).text();
    expect(publicPage).toContain('Page Pack');
    expect(publicPage).toContain('Revision 1');
    expect(publicPage).toContain('Preview tracks');
    expect(publicPage).toContain('Choose a track to listen to it here.');
    expect(publicPage).toContain('choose and preview tracks from this package');
    expect(publicPage).toMatch(/<details class="[^"]*" data-embed-code>/);
    expect(publicPage).toContain('data-label="Copy code"');
    expect(publicPage).toContain('Use with other players');
    expect(publicPage).toContain('data-label="Copy URL"');
    for (const path of [`/v0/catalogs/package/${id}`, `/bemuse/packages/${id}/index.json`]) {
      const url = 'http://localhost' + path;
      expect(publicPage).toContain(`value="${url}"`);
      expect(publicPage).toMatch(new RegExp(`href="${url}"\\s+target="_blank"`));
    }
    expect(publicPage).toContain('2 tracks');
    expect(publicPage).toContain('Included tracks');
    expect(publicPage).toMatch(/>01<[^]*?Page Two[^]*?>02<[^]*?Page One/);
    expect(publicPage).toContain('7KEY');
    expect(publicPage).toContain('Published');
    const japaneseDetail = await (await registry.request('/packages/page-pack?lang=ja')).text();
    expect(japaneseDetail).toContain('リビジョン 1');
    expect(japaneseDetail).toContain('収録曲をプレビュー');
    expect(japaneseDetail).toContain('曲を選んで、その場で試聴できます。');
    expect(japaneseDetail).toContain('収録曲を選んで試聴できるプレイヤー');
    expect(japaneseDetail).not.toContain('あなたのWebサイトでも楽曲をプレビュー');
    expect(japaneseDetail).toContain('外部プレイヤーとの連携');
    expect(japaneseDetail).toContain('data-label="URLをコピー"');
    expect(japaneseDetail).toContain('2曲');
    expect(japaneseDetail).toContain('aria-label="収録曲"');
    expect(japaneseDetail).toContain('まとめてライブラリに追加');
    expect(japaneseDetail).toContain('収録曲をまとめてライブラリに追加');
    expect(japaneseDetail).toContain('1曲ずつ遊べます。');
    expect(japaneseDetail).not.toContain('どの端末でも');
    expect(japaneseDetail).toContain('公開');
    expect(publicPage.indexOf('Page Two')).toBeLessThan(publicPage.indexOf('Page One'));
    // The public page embeds every entry; the draft's preview link stops once the draft changes.
    page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
    await post(`/packages/${id}/entries`, 'cpage-ann', {
      op: 'down',
      releaseId: second.release.id,
      generation: generationOn(page),
    });
    expect((await registry.request(previewCatalog)).status).toBe(410);
    expect(publicPage).toContain(
      `src="https://play.be-music.app/embed/?catalog=http%3A%2F%2Flocalhost%2Fv0%2Fcatalogs%2Fpackage%2F${id}"`,
    );
    expect(publicPage).toContain(`https://play.be-music.app/library/add?type=package&amp;id=${id}`);
    // Each entry links its track and plays its release in the player, in the Package's folder.
    expect(publicPage).toMatch(/href="\/tracks\/[0-9a-f-]{36}"/);
    expect(publicPage).toMatch(
      new RegExp(`href="https://play\\.be-music\\.app/\\?release=[0-9a-f-]{36}&amp;from=package%3A${id}"`),
    );
    // Each entry's row also adds its track to the library.
    expect(publicPage).toMatch(
      /library\/add\?type=track&amp;id=[0-9a-f-]{36}"[^>]*aria-label="Add only this track to your library"/,
    );
    // A visitor has nothing in a library, so the Package only offers to be added.
    expect(publicPage).toMatch(/data-library="add"[^>]*>[\s\S]*?Add all tracks to your library/);
    // Anyone finds the published Package in the list; only its author sees the link that edits it.
    const listed = await (await registry.request('/packages?q=page')).text();
    expect(listed).toContain('href="/packages/page-pack"');
    expect(listed).toContain('1 result');
    const after = await (await registry.request(`/packages?q=page&cursor=${id}`)).text();
    expect(after).not.toContain('href="/packages/page-pack"');
    expect(after).toContain('1 result');
    expect(listed).toContain('placeholder="Search packages by name"');
    const japanese = await (await registry.request('/packages?lang=ja')).text();
    expect(japanese).toContain('全1件');
    expect(japanese).toContain('placeholder="パッケージ名で検索"');
    // Its row adds it to the library in Be-Music Play; it has no Download menu while none of its entries may be downloaded.
    expect(listed).toMatch(
      new RegExp(`href="https://play.be-music.app/library/add\\?type=package&amp;id=${id}"[^>]*data-library="add"`),
    );
    expect(listed).not.toContain(`download-package-${id}`);
    const profile = await (await registry.request('/users/cpage-ann')).text();
    expect(profile).toContain('href="/packages/page-pack"');
    expect(profile).toMatch(/href="#tracks"[\s\S]*href="#package"/);
    expect(profile).toMatch(/id="tracks"[\s\S]*id="package"/);
    expect(listed).not.toContain(`href="/packages/${id}/edit"`);
    const missing = await (await registry.request('/packages?q=nothing-like-it&lang=ja')).text();
    expect(missing).toContain('パッケージが見つかりませんでした');
    expect(missing).toContain('検索条件をクリア');
    expect(missing).not.toContain('パッケージ一覧のページ移動');
    expect(await (await registry.request('/packages?q=nothing-like-it')).text()).not.toContain('page-pack');

    const artist = await (await registry.request('/artists/cpage-ann')).text();
    expect(artist).toContain(`library/add?type=artist&amp;id=${ownerPublisherId}`);
    expect(artist).toContain('Page One');
    expect((await registry.request('/artists/nobody-here')).status).toBe(404);
    const manifest = (await (await registry.request(`/v0/packages/${id}/editions/1`)).json()) as {
      entries: { distributionId: string }[];
    };
    expect(manifest.entries).toHaveLength(2);

    // Once an Account adds the Package to its library, its page and the pages of its tracks say so and why.
    await registry.artistOf('cpage-fan');
    expect(
      (await registry.request(`/v0/me/subscriptions/package/${id}`, { method: 'PUT', as: 'cpage-fan' })).status,
    ).toBe(201);
    const following = await (await registry.request('/packages/page-pack', { as: 'cpage-fan' })).text();
    expect(following).toMatch(/data-library="in"[^>]*>[\s\S]*?In your library/);
    expect(following).toContain('New tracks in this package');
    expect(following).not.toContain('You can play individual tracks');
    expect(following).not.toContain('In your library (Package “Page Pack”)');
    const trackId = /href="\/tracks\/([0-9a-f-]{36})"/.exec(publicPage)![1]!;
    const trackPage = (await registry.request(`/tracks/${trackId}`, { redirect: 'manual' })).headers.get('location')!;
    const track = await (await registry.request(trackPage, { as: 'cpage-fan' })).text();
    expect(track).toContain('In your library (Package “Page Pack”)');
    expect(publicPage).toContain('Play this track in Be-Music Play');
    expect(japaneseDetail).toContain('この楽曲だけをライブラリに追加');
    expect(publicPage).not.toContain('data-row-archive');
    expect(following.match(/aria-label="This track is in your library"/g)).toHaveLength(2);
    expect(following).not.toContain('Add only this track');
    await registry.artistOf('cpage-single');
    expect(
      (await registry.request(`/v0/me/subscriptions/track/${trackId}`, { method: 'PUT', as: 'cpage-single' })).status,
    ).toBe(201);
    const single = await (await registry.request('/packages/page-pack', { as: 'cpage-single' })).text();
    expect(single.match(/aria-label="This track is in your library"/g)).toHaveLength(1);
    expect(single.match(/aria-label="Add only this track to your library"/g)).toHaveLength(1);
    expect(single).toContain('Add all tracks to your library');
    expect(
      (await registry.request(`/v0/me/subscriptions/artist/${ownerPublisherId}`, { method: 'PUT', as: 'cpage-single' }))
        .status,
    ).toBe(201);
    const byArtist = await (await registry.request('/packages/page-pack?lang=ja', { as: 'cpage-single' })).text();
    expect(byArtist.match(/aria-label="この楽曲はライブラリに追加済みです"/g)).toHaveLength(2);

    // Its edit page changes its visibility at once, to private and back.
    expect(await (await registry.request(`/packages/${id}/edit`, { as: 'cpage-ann' })).text()).toContain(
      `action="/packages/${id}/visibility"`,
    );
    expect((await post(`/packages/${id}/visibility`, 'cpage-ann', { visibility: 'private' })).status).toBe(303);
    await registry.runBackground();
    expect((await registry.request('/packages/page-pack')).status).toBe(404);
    expect((await post(`/packages/${id}/visibility`, 'cpage-ann', { visibility: 'public' })).status).toBe(303);
    expect((await registry.request('/packages/page-pack')).status).toBe(200);
    // Its details save without a visibility and keep the one it has.
    page = await (await registry.request(edit, { as: 'cpage-ann' })).text();
    const details = { generation: generationOn(page), title: 'Page Pack', description: 'New words' };
    expect((await post(`/packages/${id}/draft`, 'cpage-ann', details)).headers.get('location')).toContain(
      'notice=saved',
    );
    const kept = await registry.request(`/v0/packages/${id}/draft`, { as: 'cpage-ann' });
    expect(await kept.json()).toMatchObject({ description: 'New words', visibility: 'public' });

    expect((await post(`/packages/${id}/take-down`, 'cpage-ann', {})).status).toBe(400);
    expect((await registry.request('/packages/page-pack')).status).toBe(200);
    const takeDown = await post(`/packages/${id}/take-down`, 'cpage-ann', { confirm: 'yes' });
    expect(takeDown.status).toBe(303);
    await registry.runBackground();
    expect((await registry.request('/packages/page-pack')).status).toBe(404);
    expect(await (await registry.request('/packages')).text()).not.toContain('page-pack');
  });

  test('refuse an edit form opened before the visibility changed, which would change it back', async () => {
    const as = 'cpage-stale';
    const { draft, release } = await published(as, 'Stale Form');
    const created = await post('/packages', as, {
      ownerPublisherId: draft.publisherId,
      title: 'Stale Pack',
      visibility: 'public',
    });
    const edit = created.headers.get('location')!;
    const id = /\/packages\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    const generation = async () => generationOn(await (await registry.request(edit, { as })).text());
    await post(`/packages/${id}/entries`, as, {
      op: 'add',
      ownReleaseId: release.id,
      generation: await generation(),
    });
    await post(`/packages/${id}/publish`, as, { generation: await generation() });

    // Another tab has the edit page open: its form holds the visibility and the generation of that read.
    const opened = await generation();
    const changed = await post(`/packages/${id}/visibility`, as, { visibility: 'private' });
    expect(changed.headers.get('location')).toBe(`${edit}?notice=saved`);
    const saved = await post(`/packages/${id}/draft`, as, {
      title: 'Stale Pack, renamed',
      description: '',
      visibility: 'public',
      generation: opened,
    });
    expect(saved.headers.get('location')).toBe(`${edit}?notice=stale`);

    // The next Edition keeps the Package private.
    const again = await post(`/packages/${id}/publish`, as, { generation: await generation() });
    expect(again.headers.get('location')).toBe(`${edit}?notice=saved`);
    expect((await registry.request(`/v0/packages/${id}`)).status).toBe(404);
  });

  test('let every public Package list a Release from its draft page', async () => {
    const { draft, release } = await published('cpage-ben', 'Shared Page');
    let page = await (await registry.request(`/drafts/${draft.id}`, { as: 'cpage-ben' })).text();
    expect(page).not.toContain(`action="/drafts/${draft.id}/package-grant"`);
    expect(page).toMatch(/data-visibility-control[^]*?name="publicPackageAllowed"[^]*?Save changes/);
    const allowed = await post(`/drafts/${draft.id}/visibility`, 'cpage-ben', {
      releaseId: release.id,
      visibility: 'public',
      editPublicSettings: 'yes',
      publicPackageAllowed: 'yes',
    });
    expect(allowed.status).toBe(303);
    const grants = (await (
      await registry.request(`/v0/releases/${release.id}/package-grants`, { as: 'cpage-ben' })
    ).json()) as { items: { scope: string }[] };
    expect(grants.items).toEqual([expect.objectContaining({ scope: 'public_packages' })]);
    page = await (await registry.request(`/drafts/${draft.id}`, { as: 'cpage-ben' })).text();
    expect(page).toMatch(/name="publicPackageAllowed"[^>]*checked/);
    await post(`/drafts/${draft.id}/package-grant`, 'cpage-ben', { releaseId: release.id, allow: '0' });
    const after = (await (
      await registry.request(`/v0/releases/${release.id}/package-grants`, { as: 'cpage-ben' })
    ).json()) as { items: unknown[] };
    expect(after.items).toEqual([]);
  });

  test('start a registration from a Package, listed there and linked back', async () => {
    const ownerPublisherId = await registry.artistOf('cpage-reg');
    const created = await post('/packages', 'cpage-reg', {
      ownerPublisherId,
      slug: 'reg-page-pack',
      title: 'Reg Page Pack',
      visibility: 'public',
    });
    const edit = created.headers.get('location')!;
    const id = /\/packages\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
    // The page starts with the tracks and offers both ways to add the first: a registered track, or an upload that
    // starts a registration for the Package under its owner.
    const fresh = await (await registry.request(edit, { as: 'cpage-reg' })).text();
    expect(fresh).toMatch(
      new RegExp(
        `data-upload\\s+data-publisher-id="${ownerPublisherId}"\\s+data-terms-version="([^"]+)"\\s+data-package-id="${id}"`,
      ),
    );
    expect(fresh).toContain('href="/terms"');
    expect(fresh).toContain('Add your first track');
    expect(fresh).not.toContain('data-entry-total');
    expect(fresh.indexOf('id="entries"')).toBeLessThan(fresh.indexOf('id="details"'));
    expect(fresh).toMatch(/commandfor="add-registered-dialog"[^]*?Add a registered track\s*<\/button>/);
    expect(fresh).toMatch(/commandfor="upload-entry-dialog"[^]*?Upload a new track\s*<\/button>/);
    expect(fresh).toContain('A public package can include public tracks only.');
    expect(fresh).toContain('You have no other tracks to add.');
    const ja = await (await registry.request(`${edit}?lang=ja`, { as: 'cpage-reg' })).text();
    expect(ja).toContain('最初の楽曲を追加しましょう');
    expect(ja).toContain(
      '公開した楽曲は、収録曲の最後に追加されます。公開パッケージには、公開中の楽曲だけを収録できます。',
    );
    expect(fresh).not.toContain(`action="/packages/${id}/drafts"`);
    expect(fresh).not.toContain('data-package-uploads');

    const termsVersion = /data-terms-version="([^"]+)"/.exec(fresh)![1]!;
    const started = await registry.request('/v0/registrations', {
      method: 'POST',
      as: 'cpage-reg',
      key: 'cpage-reg-start',
      json: { publisherId: ownerPublisherId, packageId: id, termsVersion },
    });
    expect(started.status).toBe(201);
    const draftURL = `/drafts/${((await started.json()) as { id: string }).id}`;
    const draftPage = await (await registry.request(draftURL, { as: 'cpage-reg' })).text();
    expect(draftPage).toContain(`href="/packages/${id}/edit"`);
    expect(draftPage).toContain('Reg Page Pack');
    const editPage = await (await registry.request(edit, { as: 'cpage-reg' })).text();
    expect(editPage).toContain(`href="${draftURL}"`);
    expect(editPage).toContain('data-package-uploads');
    // An archived draft leaves the Package's list too.
    const archive = `/v0${draftURL}/archive`;
    expect((await registry.request(archive, { method: 'PUT', as: 'cpage-reg' })).status).toBe(204);
    expect(await (await registry.request(edit, { as: 'cpage-reg' })).text()).not.toContain(`href="${draftURL}"`);

    // Someone who cannot author the owner's drafts cannot start one.
    const refused = await registry.request('/v0/registrations', {
      method: 'POST',
      as: 'cpage-other',
      key: 'cpage-other-start',
      json: { publisherId: ownerPublisherId, packageId: id, termsVersion },
    });
    expect([403, 404]).toContain(refused.status);
  });
});

describe('the edit page of a Package', () => {
  const release = (id: string, visibility: 'public' | 'unlisted') => ({
    id,
    title: `Track ${id}`,
    artist: 'Ann',
    revision: 2,
    publisherName: 'Ann',
    publisherKind: 'artist' as const,
    publisherSlug: 'ann',
    visibility,
    state: 'published' as const,
    held: false,
  });
  const edit = (
    locale: 'en' | 'ja',
    visibility: 'public' | 'unlisted',
    state: 'draft' | 'published' | 'yanked' = 'draft',
    options: { entries?: string[]; mayPublish?: boolean } = {},
  ) =>
    renderHTML(
      packageEditBody(locale, {
        package: {
          id: 'k',
          slug: 'k',
          title: 'K',
          description: '',
          visibility,
          state,
          owner: { id: 'p', kind: 'artist', slug: 'ann', name: 'Ann' },
          currentEdition:
            state === 'draft' ? null : { id: 'e', revision: 1, digest: 'd', publishedAt: '2026-10-13T20:00:00.000Z' },
          catalogURL: null,
          bemuseURL: null,
          createdAt: '2026-10-13T20:00:00.000Z',
          updatedAt: '2026-10-13T20:00:00.000Z',
        },
        draft: {
          generation: 1,
          title: 'K',
          description: '',
          visibility,
          entries: (options.entries ?? []).map((releaseId, position) => ({ releaseId, position, chartIds: null })),
        } as never,
        releases: new Map([['a', release('a', 'public')]]),
        candidates: [release('a', 'public'), release('b', 'unlisted')],
        uploads: [],
        mayPublish: options.mayPublish ?? true,
        locale,
        termsVersion: '1',
        draftStates: {} as never,
      }).body,
    );

  test('offer an unlisted track to a public Package only as one it cannot take', () => {
    const open = edit('ja', 'public');
    expect(open).toMatch(/<option value="b"\s+disabled/);
    expect(open).not.toMatch(/<option value="a"\s+disabled/);
    expect(open).toContain('（限定公開のため追加できません）');
    const unlisted = edit('en', 'unlisted');
    expect(unlisted).not.toMatch(/<option value="b"\s+disabled/);
    expect(unlisted).toContain('This package can include public and unlisted tracks.');
  });

  test('names the revision it publishes, and what keeps it from publishing', () => {
    const publish = (page: string) => page.slice(page.indexOf('id="publish"'));
    const empty = publish(edit('ja', 'public'));
    expect(empty).toMatch(/type="submit"\s+disabled[^>]*aria-describedby="publish-blocked"[^]*?リビジョン 1 を公開/);
    expect(empty).toContain('公開するには、楽曲を 1 曲以上追加してください。');
    expect(empty).not.toContain('<iframe');
    const ready = publish(edit('en', 'public', 'draft', { entries: ['a'] }));
    expect(ready).toContain('Publish Revision 1');
    expect(ready).not.toContain('publish-blocked');
    expect(ready).toMatch(/<dialog[^>]*id="preview-dialog"[^]*?<iframe[^>]*loading="lazy"/);
    const editor = publish(edit('en', 'public', 'published', { entries: ['a'], mayPublish: false }));
    expect(editor).toContain('Only the team’s owners and admins can publish this package.');
    expect(editor).toMatch(/<fieldset[^>]*disabled/);
    expect(editor).not.toContain('data-take-down');
  });

  test('keeps one visibility field, and taking down apart from publishing', () => {
    const draft = edit('en', 'public', 'draft', { entries: ['a'] });
    expect(draft.match(/name="visibility"/g)).toHaveLength(1);
    expect(draft).not.toContain('id="take-down"');
    const published = edit('ja', 'public', 'published', { entries: ['a'] });
    const at = ['entries', 'details', 'publish', 'take-down'].map((id) => published.indexOf(`id="${id}"`));
    expect(at.every((index) => index > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(published.match(/name="visibility"/g)).toHaveLength(1);
    expect(published.indexOf('name="visibility"')).toBeGreaterThan(at[2]!);
    expect(published).toContain('リビジョン 1 を公開中です。');
    expect(published).toContain('次のリビジョンを公開すると反映されます。');
    expect(published).toContain('リビジョン 2 を公開');
    const down = edit('ja', 'public', 'yanked', { entries: ['a'] });
    expect(down).toContain('このパッケージは取り下げ済みです。');
    expect(down).toContain('リビジョン 2 を公開');
  });

  test('close uploads to a taken-down Package and say why', () => {
    const down = edit('ja', 'public', 'yanked');
    expect(down).not.toContain('data-upload');
    expect(down).toMatch(/disabled[^>]*aria-describedby="upload-closed"/);
    expect(down).toContain('取り下げ済みのパッケージには、新しい楽曲をアップロードできません。');
  });
});

test('package search keeps the filter and restores the preceding page', async () => {
  const as = 'pack-pager';
  const { draft, release } = await published(as, 'Paging');
  for (const title of ['Pager A', 'Pager B', 'Other', 'Pager C']) {
    const write = async (path: string, json: unknown, generation?: number) => {
      const response = await registry.request('/v0/packages' + path, {
        method: path.endsWith('/draft') ? 'PATCH' : 'POST',
        as,
        key: `pager-request-${++keys}`,
        headers: generation ? { 'if-match': `"${generation}"` } : {},
        json,
      });
      expect(response.ok).toBe(true);
      await registry.runBackground();
      return (await response.json()) as { id: string };
    };
    const { id } = await write('', { ownerPublisherId: draft.publisherId, title });
    await write('/' + id + '/draft', { entries: [{ releaseId: release.id }] }, 1);
    await write('/' + id + '/publish', undefined, 2);
  }
  const context = { env, req: { url: 'http://localhost/packages' } } as unknown as AppContext;
  const read = (cursor?: string) => searchPackages(context, { q: 'Pager', limit: 1, cursor }, true);
  const first = await read();
  expect(first).toMatchObject({ page: 1, pages: 3, total: 3, previousCursor: null });
  const second = await read(first.nextCursor!);
  expect(second).toMatchObject({ page: 2, previousCursor: null });
  const third = await read(second.nextCursor!);
  expect(third).toMatchObject({ page: 3, previousCursor: first.nextCursor, nextCursor: null });
  expect((await read(third.previousCursor!)).items).toEqual(second.items);
});
