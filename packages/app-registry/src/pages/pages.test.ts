import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { TRACKS_PER_PAGE } from '../drafts/tracks.ts';
import { DEFAULT_TERMS_VERSION } from '../drafts/rights.ts';
import { UPLOAD_RIGHTS_USES } from '../drafts/start.ts';
import type { Env } from '../env.ts';
import { sweepAndDispatch } from '../jobs/dispatch.ts';
import { DEFAULT_PREPARE_SLOTS } from '../prepare/slots.ts';
import { draftSteps, TEST_CHART } from '../test-support/drafts.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { SERVICE_CSS, SERVICE_STYLESHEET_PATH } from '@be-music/service-web-theme';
import { CREATE_ITEMS, pageCSP } from './layout.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let keyCounter = 0;

/** A page without the dialog that makes a Team, which every author page brings along with its own waiting ring. */
const withoutTeamDialog = (page: string) => page.replace(/<dialog[^>]*id="new-team-dialog"[^]*?<\/dialog>/, '');

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry({ ...env, SHOW_COURSES_AND_TABLES: 'true', SHOW_REGISTRATION_ARCHIVE: 'true' });
}, 60_000);

afterAll(async () => {
  await dispose();
});

const key = () => `page-key-${(keyCounter += 1)}`;
const form = (fields: Record<string, string | string[]>) => {
  const body = new URLSearchParams();
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) body.append(name, item);
  }
  return body;
};
const post = (path: string, as: string, fields: Record<string, string | string[]>) =>
  registry.request(path, { method: 'POST', as, body: form(fields), redirect: 'manual' });

/** A draft with nothing declared yet, as the API starts one; returns its ID. */
async function draftThroughPage(as: string, title?: string) {
  const publisherId = await registry.artistOf(as);
  const response = await registry.request('/v0/drafts', {
    method: 'POST',
    as,
    key: key(),
    json: { publisherId, ...(title === undefined ? {} : { config: { track: { title } } }) },
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

test('an empty track list only offers sorting to reset an active order', async ({ onTestFinished }) => {
  const { env, dispose } = await startTestBindings();
  onTestFinished(dispose);
  const registry = createTestRegistry(env);
  expect(await (await registry.request('/tracks')).text()).not.toContain('data-sort');
  expect(await (await registry.request('/tracks?sort=modified')).text()).toContain('data-sort');
});

test('the initial release shows tracks and packages without course or difficulty table pages', async ({
  onTestFinished,
}) => {
  const { env, dispose } = await startTestBindings();
  onTestFinished(dispose);
  const initial = createTestRegistry(env);
  const as = 'initial-artist';
  await initial.artistOf(as);
  for (const path of ['/', '/search?q=initial', '/studio', '/studio/tracks', '/artists/initial-artist']) {
    const response = await initial.request(path, { as });
    expect(response.status, path).toBe(200);
    const html = await response.text();
    expect(html).toContain('/packages');
    expect(html).not.toMatch(
      /href="\/(studio\/)?(courses|tables|difficulty-tables)|data-(studio-)?count="(courses|tables)"|Difficulty tables|Courses/,
    );
  }
  for (const path of [
    '/courses',
    '/courses/dan',
    '/courses/x/edit',
    '/difficulty-tables',
    '/difficulty-tables/x',
    '/studio/courses',
    '/studio/tables',
    '/tables',
    '/tables/x/',
    '/tables/x/edit',
  ]) {
    expect((await initial.request(path, { as })).status, path).toBe(404);
  }
  for (const path of ['/courses', '/tables']) {
    expect((await initial.request(path, { as, method: 'POST' })).status, path).toBe(404);
  }
});

describe('author pages', () => {
  test('ask a visitor to sign in and a guest to keep their account', async () => {
    const signedOut = await registry.request('/', { headers: { 'accept-language': 'ja' } });
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers.get('content-security-policy')).toBe(
      pageCSP('https://play.be-music.app', 'https://be-music.app'),
    );
    expect(signedOut.headers.get('cache-control')).toBe('private, no-store');
    const page = await signedOut.text();
    expect(page).toContain('<html lang="ja"');
    // The stylesheet is a file of its own that browsers keep, not 240 KB inlined into every page.
    expect(page).toContain(`<link rel="stylesheet" href="${SERVICE_STYLESHEET_PATH}" />`);
    expect(page).not.toContain('<style>');
    const stylesheet = await registry.request(SERVICE_STYLESHEET_PATH);
    expect(stylesheet.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(stylesheet.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await stylesheet.text()).toBe(SERVICE_CSS);
    // A visitor sees what the Registry holds, with the way in for an author.
    expect(page).toContain('data-landing');
    expect(page).toContain('パッケージ');
    expect(page).toContain('href="/tracks"');
    expect(page).toContain('/api/auth/sign-in');
    expect(page).toContain('ログインして Studio を開く');
    const guest = await registry.request('/', { as: 'page-guest', headers: { 'x-test-guest': '1' } });
    const guestPage = await guest.text();
    expect(guestPage).toContain('data-landing');
    expect(guestPage).toContain('To publish your work, add a passkey');
    // An author page still asks a visitor to sign in and come back.
    const draft = await (await registry.request('/settings')).text();
    expect(draft).toContain(encodeURIComponent('/settings'));
    expect(draft).toContain('Sign in to edit your creator profile');
    for (const path of ['/studio/tracks', '/studio/packages', '/studio/courses']) {
      const asked = await (await registry.request(path)).text();
      expect(asked).toContain(encodeURIComponent(path));
      expect(asked).not.toContain('action="/drafts"');
      expect(asked).not.toContain('data-create-menu');
    }
  });

  test('hide only the publishing card while intake is paused', async () => {
    const intake = env.DB.prepare(
      `insert or replace into registry_settings (key, value_json, updated_at, updated_by_sub) values ('intake', ?, 0, 'mod')`,
    );
    await intake.bind(JSON.stringify({ paused: true })).run();
    try {
      const page = await (await registry.request('/')).text();
      expect(page).toContain('data-home-about');
      expect(page).not.toContain('data-home-publish');
      expect(page).toContain('Submissions are currently paused.');
      // The guide is still linked and read, without the way in to publish.
      expect(page).toContain('href="/guide"');
      const guide = await (await registry.request('/guide')).text();
      expect(guide).toContain('data-intake-paused');
      expect(guide).not.toContain('class="btn" href="/studio"');
    } finally {
      await intake.bind(JSON.stringify({ paused: false })).run();
    }
    expect(await (await registry.request('/')).text()).toContain('data-home-publish');
  });

  test("open Studio on the overview of the Publisher's work, apart from the front page", async () => {
    const id = await draftThroughPage('page-studio', 'Studio song');
    const studio = await (await registry.request('/studio', { as: 'page-studio' })).text();
    expect(studio).toContain('data-studio');
    expect(studio).toContain('data-author-nav');
    expect(studio).not.toContain('data-landing');
    expect(studio).not.toContain('data-home-search');
    // Each kind has its list, which offers to make the first one while it has none.
    for (const kind of ['tracks', 'packages', 'courses', 'tables'])
      expect(studio).toContain(`data-studio-list="${kind}"`);
    expect(studio).toMatch(/No packages yet\.[^]*?href="\/studio\/packages#new-package-dialog"/);
    expect(studio).toContain(`href="/drafts/${id}"`);
    expect(studio).not.toContain('data-studio-list="attention"');
    // The Studio scope link leads here from a page outside the categories.
    expect(studio).toMatch(/data-registry-scope[\s\S]*href="\/studio"[\s\S]*aria-current="true"/);
    const asked = await registry.request('/studio', { redirect: 'manual' });
    expect((await asked.text()) + (asked.headers.get('location') ?? '')).toContain(encodeURIComponent('/studio'));
  });

  test('keep the front page the same for a signed-in author, with the way to their registrations', async () => {
    const id = await draftThroughPage('page-front', 'Front song');
    const front = await (await registry.request('/', { as: 'page-front' })).text();
    expect(front).toContain('data-landing');
    expect(front).toContain('Open Studio');
    expect(front).toContain('href="/studio"');
    expect(front).not.toContain(`/drafts/${id}`);
    expect(front).not.toContain('action="/drafts"');
    // The author pages carry their own navigation; the public pages do not.
    expect(front).not.toContain('data-author-nav');
    const mine = await (await registry.request('/studio/tracks', { as: 'page-front' })).text();
    expect(mine).toContain('data-author-nav');
    expect(mine).toContain('data-compact-list');
    expect(mine).not.toContain('<table');
    expect(mine).toContain('href="/studio/packages"');
    // Studio puts the profile and Teams alongside the four categories.
    expect(mine).toMatch(
      /data-registry-sections[\s\S]*href="\/settings"[\s\S]*href="\/teams"[\s\S]*data-author-nav[\s\S]*href="\/artists\/page-front"\s+data-public-page/,
    );
    expect(await (await registry.request(`/drafts/${id}`, { as: 'page-front' })).text()).toContain('data-author-nav');
    // The avatar opens the author's menu rather than going straight to the Account.
    const menu = front.slice(front.indexOf('id="account-menu"'), front.indexOf('</header>')).replace(/\s+/g, ' ');
    const entries = [
      'href="/artists/page-front" data-account-menu="player"',
      'href="/studio" data-account-menu="registrations"',
      'href="/teams" data-account-menu="teams"',
      'href="/settings" data-account-menu="settings"',
      'data-account-menu="dashboard"',
      'href="/api/auth/manage" data-account-menu="account-settings"',
      'action="/api/auth/sign-out?returnTo=%2F"',
    ].map((entry) => menu.indexOf(entry));
    expect(entries.every((index) => index > -1)).toBe(true);
    expect([...entries].sort((a, b) => a - b)).toEqual(entries);
  });

  test('explain a problem in the page’s language and fold the API’s detail below it', async () => {
    const missing = await registry.request('/drafts/00000000-0000-4000-8000-000000000000', {
      as: 'page-ivy',
      headers: { 'accept-language': 'ja' },
    });
    expect(missing.status).toBe(404);
    const page = await missing.text();
    expect(page).toContain('<h1 class="text-2xl font-semibold tracking-tight">ページが見つかりません</h1>');
    expect(page).toContain('リンクが正しくないか、公開されていない可能性があります。');
    expect(page).toMatch(/<details[^>]*data-problem-detail\s*>[^]*?技術情報[^]*?lang="en">The draft/);
  });

  test('return a visitor to the page they asked for once signed in', async () => {
    const path = '/drafts/00000000-0000-4000-8000-000000000000?notice=saved';
    const page = await (await registry.request(path)).text();
    expect(page).toContain(`/api/auth/sign-in?returnTo=${encodeURIComponent(path)}`);
    const sent = await registry.request('/drafts/00000000-0000-4000-8000-000000000000/information', {
      method: 'POST',
      headers: { referer: 'http://localhost/drafts/00000000-0000-4000-8000-000000000000' },
      body: form({ title: 'x' }),
    });
    expect(await sent.text()).toContain(
      `/api/auth/sign-in?returnTo=${encodeURIComponent('/drafts/00000000-0000-4000-8000-000000000000')}`,
    );
    const elsewhere = await registry.request('/drafts/00000000-0000-4000-8000-000000000000/information', {
      method: 'POST',
      headers: { referer: 'https://example.com/drafts' },
      body: form({}),
    });
    expect(await elsewhere.text()).toContain('/api/auth/sign-in?returnTo=%2F"');
  });

  test('name a guest by its Accounts profile, never by its internal ID', async () => {
    registry.profiles.set('guest-internal-id', { handle: 'happy_note_0427', displayName: 'Chosen name' });
    const visit = async () =>
      (await registry.request('/', { as: 'guest-internal-id', headers: { 'x-test-guest': '1' } })).text();
    const named = await visit();
    expect(named).toContain('@happy_note_0427');
    expect(named).not.toContain('guest-internal-id');
    registry.state.accountsDown = true;
    try {
      expect(await visit()).not.toContain('guest-internal-id');
    } finally {
      registry.state.accountsDown = false;
    }
  });

  test('frame the page a renewed session lands on only in the Registry, and no other page', async () => {
    const renewed = await registry.request('/session-renewed', { headers: { 'accept-language': 'ja' } });
    expect(renewed.status).toBe(200);
    expect(renewed.headers.get('content-security-policy')).toBe(
      pageCSP('https://play.be-music.app', 'https://be-music.app', "'self'"),
    );
    expect(await renewed.text()).toContain('ログインし直しました');
    const list = await registry.request('/studio/tracks', { as: 'page-frame' });
    expect(list.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(list.headers.get('content-security-policy')).toContain(
      "frame-src 'self' https://be-music.app https://play.be-music.app;",
    );
  });

  test('give every signed-in page the client script that keeps its forms signed in, and none to a visitor', async () => {
    const script = /<script src="\/assets\/client\.js\?v=[0-9a-f]{12}" defer><\/script>/;
    for (const path of ['/', '/courses', '/packages', '/difficulty-tables']) {
      expect(await (await registry.request(path, { as: 'page-script' })).text()).toMatch(script);
      expect(await (await registry.request(path)).text()).not.toMatch(script);
    }
  });

  test('offers the New menu only in Studio, whose items open the list that holds their dialog', async () => {
    const as = 'page-create-menu';
    await registry.artistOf(as);
    const explore = await (await registry.request('/tracks', { as })).text();
    expect(explore).not.toContain('data-create-menu');
    expect(explore).not.toContain('publisher-context');
    expect(explore).toContain('Explore');
    expect(explore).toContain('Studio');
    const page = await (await registry.request('/studio/tracks', { as, headers: { 'accept-language': 'ja' } })).text();
    const menu = /<nav[^>]*data-create-menu[\s\S]*?<\/nav>/.exec(page)?.[0] ?? '';
    expect(page).toContain('新規作成');
    for (const [, path, dialog] of CREATE_ITEMS) {
      expect(menu).toContain(`href="${path}#${dialog}"`);
      expect(menu).toContain(`data-dialog-open="${dialog}"`);
      expect(await (await registry.request(path, { as })).text()).toMatch(new RegExp(`<dialog[^>]*id="${dialog}"`));
    }
    expect(menu).not.toContain('href="/studio/tracks"');
    const scope = /<nav[^>]*data-registry-scope[\s\S]*?<\/nav>/.exec(page)?.[0] ?? '';
    // Inside Studio, the scope link leads back to Studio's overview.
    expect(scope).toContain('href="/studio"');
    expect(scope).not.toContain('href="/studio/tracks"');
  });

  test('says what the track list is for, and how to fill it while it is empty', async () => {
    const as = 'page-empty-studio';
    await registry.artistOf(as);
    const read = async (lang: string) => (await registry.request(`/studio/tracks?lang=${lang}`, { as })).text();
    const ja = await read('ja');
    expect(ja).toContain('BMS をアップロードして公開したり、登録済みの楽曲を更新したりできます。');
    expect(ja).toContain('最初の楽曲を登録しましょう');
    expect(ja).toContain('BMS をアップロードすると、ここに表示されます。');
    expect(ja).toMatch(
      /data-empty-registrations[^]*?commandfor="new-track-dialog"[^>]*>[^]*?lucide-upload[^]*?BMS をアップロード\s*<\/button>/,
    );
    expect(ja.match(/commandfor="new-track-dialog"/g)).toHaveLength(1);
    const en = await read('en');
    expect(en).toMatch(/Upload and publish your BMS, or update tracks you(?:'|&#39;|&#x27;)ve already registered\./);
    expect(en).toContain('Register your first track');
    expect(en).toContain('Upload a BMS and it will appear here.');
    expect(en).not.toContain('data-registration-total');
    await draftThroughPage(as, 'Only one');
    const filled = await read('ja');
    expect(filled).toMatch(/data-registration-total>全1曲</);
    expect(filled).not.toContain('data-empty-registrations');
    expect(filled.match(/commandfor="new-track-dialog"/g)).toHaveLength(1);
    expect(await read('en')).toMatch(/data-registration-total>1 track</);
    expect(await read('en')).not.toContain('Pages of your tracks');
  });

  test('pages through the tracks beyond what one page holds', async () => {
    const as = 'page-many-registrations';
    const newest = await draftThroughPage(as, 'Newest');
    // Older copies share creation times in pairs, so a page may end between two drafts of the same moment.
    await env.DB.prepare(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ?)
       insert into drafts (id, publisher_id, created_by_account_sub, config_json, created_at, updated_at)
       select printf('00000000-0000-4000-8000-%012d', i), publisher_id, created_by_account_sub, '{}', i / 2, i / 2
       from n, drafts where drafts.id = ?`,
    )
      .bind(TRACKS_PER_PAGE * 2, newest)
      .run();
    const read = async (path: string) => (await registry.request(path, { as })).text();
    const rows = (html: string) => {
      const list = html.slice(html.indexOf('id="registration-list"'));
      return [...new Set([...list.matchAll(/href="\/drafts\/([0-9a-f-]{36})"/g)].map((match) => match[1]))];
    };
    const to = (html: string, rel: string) =>
      /href="([^"]*)"/
        .exec(html.match(/<a\b[^>]*>/g)?.find((tag) => tag.includes(`rel="${rel}"`)) ?? '')?.[1]
        ?.replaceAll('&amp;', '&');
    const first = await read('/studio/tracks');
    expect(first).toContain('401 tracks');
    expect(first).toContain('Page 1 of 3');
    const second = await read(to(first, 'next') ?? '');
    expect(second).toContain('Page 2 of 3');
    const third = await read(to(second, 'next') ?? '');
    expect(third).toContain('Page 3 of 3');
    expect(to(third, 'next')).toBeUndefined();
    const seen = [first, second, third].map(rows);
    expect(seen.map((ids) => ids.length)).toEqual([TRACKS_PER_PAGE, TRACKS_PER_PAGE, 1]);
    expect(new Set(seen.flat()).size).toBe(401);
    expect(rows(await read(to(third, 'prev') ?? ''))).toEqual(seen[1]);
    expect(rows(await read(to(second, 'prev') ?? '/studio/tracks'))).toEqual(seen[0]);
    // A page emptied since it was linked leads to the first one, and a malformed cursor is refused.
    const gone = await read('/studio/tracks?cursor=0.00000000-0000-4000-8000-000000000000');
    expect(gone).toContain('Page 1 of 3');
    expect((await registry.request('/studio/tracks?cursor=nope', { as })).status).toBe(400);
  });

  test('starts BMS registration with a BMS upload in the New dialog', async () => {
    const as = 'page-bms-upload-dialog';
    const publisherId = await registry.artistOf(as);
    const list = await (await registry.request('/studio/tracks', { as })).text();
    expect(list).toContain('commandfor="new-track-dialog"');
    const dialog = /<dialog[^>]*id="new-track-dialog"[\s\S]*?<\/dialog>/.exec(list)?.[0] ?? '';
    expect(dialog).toContain(`data-publisher-id="${publisherId}"`);
    expect(dialog).toContain(`data-terms-version="${DEFAULT_TERMS_VERSION}"`);
    expect(dialog).toContain('Upload a BMS');
    expect(dialog).toContain('review the track details and visibility settings');
    expect(dialog).not.toContain('To resume an interrupted upload');
    expect(dialog).toMatch(
      /data-drop-zone[^>]*>[^]*?lucide-upload[^]*?type="file" multiple[^]*?webkitdirectory[^]*?<details[^>]*>[^]*?Register multiple tracks at once/,
    );
    const ja = await (await registry.request('/studio/tracks?lang=ja', { as })).text();
    expect(ja).toContain('楽曲情報や公開範囲は、アップロード後に確認できます。');
    expect(ja).toContain('複数の楽曲をまとめて登録する');
    expect(ja).toContain('「My Collection」を選択すると、3曲をまとめて登録できます。');
    expect(dialog).toContain('select “My Collection” to register all three tracks');
    expect(dialog).toMatch(
      /<summary class="cursor-pointer py-1 font-medium">[^]*?My Collection[^]*?Northern Lights[^]*?Daybreak[^]*?Moonrise/,
    );
    expect(dialog.match(/lucide-folder"/g)).toHaveLength(4);
    expect(dialog).toContain('type="file"');
    expect(dialog).toContain('href="/terms"');
    expect(dialog).toMatch(
      /data-bulk-terms[^]*?href="\/terms"[^>]*target="_blank"[^]*?lucide-external-link[^]*?declare your rights to each track[^]*?data-bulk-actions/,
    );
    expect(ja).toContain('選択した内容で各楽曲の権利を申告したことになります。');
    expect(dialog).toContain('Set track visibility to Public to accept add-on charts.');
    expect(ja).toContain('パッケージへの収録を許可するには、楽曲の公開範囲を「公開」にしてください。');
    expect(dialog).not.toContain('name="title"');
    expect(dialog).not.toContain('name="artist"');
    expect(dialog).not.toContain('name="genre"');
    expect(dialog).toContain('data-bulk-form');
    expect(dialog).toMatch(/data-bulk-content[^]*?data-visibility-panel[^]*?data-bulk-actions/);
    expect(dialog).toContain('Track permissions');
    expect(dialog).toMatch(/name="addOnPolicy"[^]*?value="approval" selected[^>]*>Publish after approval/);
    expect(dialog).toContain('lucide-triangle-exclamation-point');
    expect(dialog).toContain('without your approval');
    expect(ja).toContain('新しい差分譜面の投稿を受け付けません。');
    expect(ja).toContain('ほかのクリエイターが投稿した差分譜面の公開方法を選んでください。');
    expect(ja).toContain('あなたの承認を待たずに公開されます。');
    expect(ja).toContain('差分譜面を受け付けるには、楽曲の公開範囲を「公開」にしてください。');
    expect(dialog).toMatch(/name="releaseVisibility"[^>]*value="public"[^>]*checked/);
    expect(dialog).toContain('Track visibility');
    expect(dialog).toContain('This track won’t appear in search results or lists. Anyone with the link can play it.');
    expect(ja).toContain('楽曲の公開範囲');
    expect(ja).toContain('この楽曲を誰に公開するか選んでください。');
    expect(ja).toContain('ほかのプレイヤーには公開されません。');
    expect(ja).toContain('ほかのクリエイターによる収録を許可する');
    expect(dialog).toContain('Other creators can add this track to public packages they create.');
    expect(dialog).toMatch(/data-package-permission[^]*?lucide-package[^]*?Allow other creators to include this track/);
    expect(dialog).not.toMatch(/name="publicPackageAllowed"[^>]*checked/);
    expect(dialog).not.toContain('No declaration yet.');
    expect(dialog).not.toContain('redistribute the original audio');
    expect(dialog).toContain('Players can also play supported charts in Bemuse.');
    expect(dialog).toMatch(/value="webPlayback"[^>]*disabled[^]*?Required[^]*?value="originalDownload"/);
    expect(dialog).toMatch(/value="webPlayback"[^>]*checked[^>]*disabled/);
    expect(dialog).toContain('type="hidden" name="uses" value="webPlayback"');
    expect(ja).toContain('自分で制作した楽曲');
    expect(ja).toContain('あなたの立場を選んでください。');
    expect(dialog).not.toMatch(/name="role"[^>]*\s(?:checked|required)/);
    expect(dialog).not.toContain('data-previous-role');
    expect(ja).toContain('権利者から配布の許可を得た楽曲');
    expect(ja).toContain('楽曲の利用許可');
    expect(ja).toContain('ファイルの変換とプレビューの生成');
    for (const name of ['role', 'uses', 'releaseVisibility', 'publicPackageAllowed', 'addOnPolicy']) {
      expect(dialog).toContain(`name="${name}"`);
    }
    expect(list).toContain('data-bulk-progress');
  });

  test.each([
    [
      '/studio/packages',
      'new-package-dialog',
      '/packages',
      { title: 'My Package', slug: 'my-dialog-package' },
      /^\/packages\/[^/]+\/edit$/,
    ],
    [
      '/studio/courses',
      'new-course-dialog',
      '/courses',
      { name: 'My Course', kind: 'grade', slug: 'my-dialog-course' },
      /^\/courses\/[^/]+\/edit$/,
    ],
    [
      '/studio/tables',
      'new-table-dialog',
      '/tables',
      { name: 'My Table', symbol: 'T', slug: 'my-dialog-table' },
      /^\/tables\/[^/]+\/edit$/,
    ],
  ] as const)('creates from a dialog on %s and opens its edit page', async (listPath, id, action, fields, editPath) => {
    const as = 'page-create-dialog';
    const publisherId = await registry.artistOf(as);
    const list = await (await registry.request(listPath, { as, headers: { 'accept-language': 'ja' } })).text();
    expect(list).toContain(`commandfor="${id}"`);
    expect(list).toContain(`data-dialog-open="${id}"`);
    const start = list.indexOf(`id="${id}"`);
    const dialog = list.slice(start, list.indexOf('</dialog>', start));
    expect(dialog).toContain(`action="${action}"`);
    expect(dialog).toContain('method="dialog"');
    expect(dialog).toContain(`form="${id}-form"`);

    const created = await post(action, as, { ...fields, ownerPublisherId: publisherId });
    expect(created.status).toBe(303);
    const editURL = created.headers.get('location')!;
    expect(editURL).toMatch(editPath);
    const editor = await registry.request(editURL, { as });
    expect(editor.status).toBe(200);
    const editorHTML = await editor.text();
    const header = editorHTML.slice(editorHTML.indexOf('<header'), editorHTML.indexOf('</header>'));
    expect(header).toContain('sticky top-0');
    expect(header).toContain('bg-muted/60 border-t');
    expect(header).toContain('data-breadcrumbs');
    expect(header).toContain(`href="${listPath}"`);
    expect(header).toContain('aria-current="page"');
    expect(editorHTML.match(/data-breadcrumbs/g)).toHaveLength(1);
  });

  test('keeps the language picked with ?lang= for the next pages, and sets no cookie without a pick', async () => {
    const picked = await registry.request('/terms?lang=ja');
    const cookie = picked.headers.get('set-cookie');
    expect(cookie).toContain('be-music-lang=ja; Path=/');
    const next = await registry.request('/terms', { headers: { cookie: cookie!.split(';')[0]! } });
    expect(await next.text()).toContain('<html lang="ja"');
    expect(next.headers.get('set-cookie')).toBeNull();
    for (const path of ['/terms', '/terms?lang=fr', '/v0/tracks?lang=ja']) {
      expect((await registry.request(path)).headers.get('set-cookie')).toBeNull();
    }
  });

  test('accepts uploads started with the registration API under the displayed terms', async () => {
    const publisherId = await registry.artistOf('page-up');
    const terms = await registry.request('/terms', { headers: { 'accept-language': 'ja' } });
    expect(terms.status).toBe(200);
    const termsPage = await terms.text();
    expect(termsPage).toContain(DEFAULT_TERMS_VERSION);
    expect(termsPage).toContain('解析系 BMS');
    const start = (json: Record<string, unknown>) =>
      registry.request('/v0/registrations', { method: 'POST', as: 'page-up', key: key(), json });
    expect((await start({ publisherId, termsVersion: 'older' })).status).toBe(409);
    const started = await start({ publisherId, termsVersion: DEFAULT_TERMS_VERSION });
    expect(started.status).toBe(201);
    const draft = (await started.json()) as Record<string, any>;
    // Uploading is the declaration: the author, with playing in the browser and its conversions granted.
    expect(draft.config).toEqual({
      rights: { webPlayback: true, derivatives: true, originalDownload: false, bemuseDistribution: false },
    });
    expect(draft.rights).toMatchObject({
      declaration: { role: 'author', termsVersion: DEFAULT_TERMS_VERSION },
      missingUses: [],
    });
    const page = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-up' })).text();
    expect(page).toContain(`data-draft-id="${draft.id}"`);
    expect(page).toContain('data-progress-steps');
    expect(page).toMatch(/data-step="upload"\s+data-step-state="current"/);
    // The registration waits for the scan to read the title and genre from the charts.
    expect(page).not.toContain('id="settings-dialog"');
    expect(page).not.toContain('name="licenseExpression"');
    expect(page).not.toContain('name="agree"');
  });

  test('list the drafts the Account may author', async () => {
    const id = await draftThroughPage('page-ann', 'First song');
    const list = await (await registry.request('/studio/tracks', { as: 'page-ann' })).text();
    expect(list).toContain(`href="/drafts/${id}"`);
    expect(list).toContain('First song');
    expect(list).toContain('PAGE-ANN');
    expect(await (await registry.request('/studio/tracks', { as: 'page-other' })).text()).not.toContain(id);
    const api = (await (await registry.request('/v0/drafts', { as: 'page-ann' })).json()) as {
      items: { id: string }[];
    };
    expect(api.items.map((item) => item.id)).toContain(id);
  });

  test('show a draft with its upload, information and rights, and hide it from others', async () => {
    const id = await draftThroughPage('page-ben', 'Song');
    const response = await registry.request(`/drafts/${id}`, { as: 'page-ben' });
    const page = await response.text();
    expect(page).toContain(`data-draft-id="${id}"`);
    expect(page).toMatch(/<script src="\/assets\/client\.js\?v=[0-9a-f]{12}" defer><\/script>/);
    // Before its files are scanned the draft offers no registration yet.
    expect(page).not.toContain(`action="/drafts/${id}/settings"`);
    const hidden = await registry.request(`/drafts/${id}`, { as: 'page-cid' });
    expect(hidden.status).toBe(404);
    expect(hidden.headers.get('content-type')).toContain('text/html');
  });

  test('save the information, and keep what was typed when the draft changed meanwhile', async () => {
    const id = await draftThroughPage('page-dee');
    const saved = await post(`/drafts/${id}/information`, 'page-dee', {
      generation: '1',
      title: 'Named',
      genre: 'Trance',
    });
    expect(saved.headers.get('location')).toBe(`/drafts/${id}?notice=saved`);
    const stale = await post(`/drafts/${id}/information`, 'page-dee', { generation: '1', title: 'Again' });
    expect(stale.status).toBe(409);
    const kept = await stale.text();
    expect(kept).toContain('data-form-error');
    expect(kept).toContain('What you entered is kept below');
    expect(kept).toMatch(/name="title"[^>]*value="Again"/);
    // What was sent replaces the saved values, so the genre left blank stays blank.
    expect(kept).not.toContain('value="Trance"');
    // The form posts against the draft as it is now, so sending it again saves it.
    expect(kept).toContain('name="generation" value="2"');
    const draft = (await (await registry.request(`/v0/drafts/${id}`, { as: 'page-dee' })).json()) as Record<
      string,
      any
    >;
    expect(draft).toMatchObject({ generation: 2, config: { track: { title: 'Named', genre: 'Trance' } } });
  });

  test('declare the rights with the uses the settings then ask for', async () => {
    const id = await draftThroughPage('page-eli');
    const addOn = await post(`/drafts/${id}/rights`, 'page-eli', {
      generation: '1',
      termsVersion: DEFAULT_TERMS_VERSION,
      role: 'addon-author',
      uses: ['derivatives'],
    });
    expect(addOn.status).toBe(400);
    const refused = await addOn.text();
    expect(refused).toContain('An add-on chart needs the URL where its main BMS is distributed.');
    expect(refused).not.toContain('name="sourceURL"');
    expect(refused).not.toContain('value="addon-author"');
    expect(refused).toMatch(/value="derivatives"[^>]*checked/);
    expect(refused).not.toMatch(/value="webPlayback"[^>]*checked/);
    const declared = await post(`/drafts/${id}/rights`, 'page-eli', {
      generation: '1',
      termsVersion: DEFAULT_TERMS_VERSION,
      role: 'addon-author',
      uses: ['webPlayback', 'derivatives'],
      sourceURL: 'https://example.com/main',
    });
    expect(declared.headers.get('location')).toBe(`/drafts/${id}?notice=saved`);
    const draft = (await (await registry.request(`/v0/drafts/${id}`, { as: 'page-eli' })).json()) as Record<
      string,
      any
    >;
    expect(draft.config.rights).toEqual({
      webPlayback: true,
      derivatives: true,
      originalDownload: false,
      bemuseDistribution: false,
    });
    expect(draft.rights).toMatchObject({
      declaration: { role: 'addon-author', sourceURL: 'https://example.com/main' },
      missingUses: [],
    });
    // The declaration shows in the registration, which waits for the scan.
    expect(await (await registry.request(`/drafts/${id}`, { as: 'page-eli' })).text()).not.toContain(
      'data-declaration',
    );
  });

  test('refuse a form from another origin', async () => {
    const id = await draftThroughPage('page-fox');
    const response = await registry.request(`/drafts/${id}/information`, {
      method: 'POST',
      as: 'page-fox',
      headers: { origin: 'https://evil.example' },
      body: form({ generation: '1', title: 'x' }),
    });
    expect(response.status).toBe(403);
  });

  test('collects the registration in one form, publishes while away, and includes the release', async () => {
    const as = 'page-jay';
    const publisherId = await registry.artistOf(as);
    const pkg = (await (
      await registry.request('/v0/packages', {
        method: 'POST',
        as,
        key: key(),
        json: { ownerPublisherId: publisherId, slug: 'page-jay-pack', title: 'Jay’s pack', visibility: 'public' },
      })
    ).json()) as { id: string };
    const draft = (await (
      await registry.request('/v0/registrations', {
        method: 'POST',
        as,
        key: key(),
        json: {
          publisherId,
          packageId: pkg.id,
          declareAfterUpload: true,
          termsVersion: DEFAULT_TERMS_VERSION,
        },
      })
    ).json()) as { id: string; rights: { declaration: unknown } };
    expect(draft.rights.declaration).toBeNull();
    const bytes = new TextEncoder().encode('#TITLE Back later\n#ARTIST Ann\n#00111:01');
    const session = (await (
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path: 'song.bms', size: bytes.length },
      })
    ).json()) as { id: string };
    const page = async () => (await registry.request(`/drafts/${draft.id}`, { as })).text();
    const read = async () => (await registry.request(`/v0/drafts/${draft.id}`, { as })).json();
    const partly = await page();
    expect(partly).toContain('1 file is partially uploaded.');
    // The registration waits for the scan to read the title and genre from the charts.
    expect(partly).not.toContain('id="settings-dialog"');
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
    const arrived = await page();
    expect(arrived).not.toContain(`action="/drafts/${draft.id}/settings"`);
    expect(arrived).not.toContain('name="packageId"');
    expect(await read()).toMatchObject({ state: 'UPLOADING', latestJob: null, rights: { declaration: null } });
    const values = {
      generation: '1',
      intent: 'process',
      title: 'One submission',
      role: 'licensed-distributor',
      uses: ['webPlayback'],
      termsVersion: DEFAULT_TERMS_VERSION,
      publicPackageAllowed: 'yes',
      releaseVisibility: 'public',
    };
    const submit = (patch: Record<string, string> = {}) =>
      post(`/drafts/${draft.id}/settings`, as, { ...values, ...patch });
    const stale = await submit({ generation: '9' });
    expect(stale.status).toBe(409);
    // A refused registration opens again with what to fix.
    const staleForm = await stale.text();
    expect(staleForm).toContain('data-open-on-load');
    expect(staleForm).toMatch(/name="title"[^>]*value="One submission"/);
    expect(staleForm).toContain('name="publicPackageAllowed"');
    expect(staleForm).toMatch(/name="addOnPolicy"[\s\S]*<option value="approval" selected/);
    // The header closes the dialog and the footer submits the settings form.
    expect(staleForm).toMatch(
      /<header[^>]*>[\s\S]*method="dialog"[\s\S]*<\/header>[\s\S]*<footer[^>]*>[\s\S]*form="settings-form"[^>]*name="intent"[\s\S]*<\/footer>/,
    );
    const incompatible = await submit({ releaseVisibility: 'private' });
    expect(incompatible.status).toBe(422);
    expect(await incompatible.text()).toMatch(/name="releaseVisibility"[^>]*aria-invalid="true"/);
    expect(await read()).toMatchObject({
      latestJob: null,
      package: { id: pkg.id },
      rights: { declaration: null },
    });

    // Other preparations can hold the publisher's slots until after the scan's workflow has finished.
    const other = await draftThroughPage(as);
    for (let slot = 0; slot < DEFAULT_PREPARE_SLOTS.perPublisher; slot += 1) {
      await env.DB.prepare(
        `insert into jobs (id, draft_id, generation, kind, state, attempts, progress_json, created_at, updated_at)
         values (?, ?, 1, 'prepare', 'running', 0, '{}', 0, 0)`,
      )
        .bind(`registration-test-slot-${slot}`, other)
        .run();
    }
    const finished = await submit();
    expect(finished.status).toBe(303);
    const registrations = async () =>
      withoutTeamDialog(await (await registry.request('/studio/tracks', { as })).text());
    expect(await registrations()).toContain('hx-target="#registration-list"');
    expect(await registrations()).toContain('registry-waiting-ring');
    const scanning = withoutTeamDialog(await page());
    expect(scanning).not.toContain('Register track');
    expect(scanning).not.toContain('Register and publish');
    expect(scanning).toContain('http-equiv="refresh"');
    expect(scanning).toContain('class="registry-waiting-ring" aria-hidden="true"');
    expect(scanning).not.toContain('id="settings-dialog"');

    await registry.runBackground();
    expect(await read()).toMatchObject({ state: 'SCANNED' });
    expect(await registrations()).toContain('registry-waiting-ring');
    await env.DB.prepare("delete from jobs where id like 'registration-test-slot-%'").run();
    await sweepAndDispatch(env, registry.scanRunner);
    expect(await registrations()).not.toContain('registry-waiting-ring');
    expect(await registrations()).not.toContain('hx-target="#registration-list"');
    expect(await read()).toMatchObject({
      state: 'PUBLISHED',
      config: { track: { title: 'One submission', artist: 'Ann' }, releaseVisibility: 'public' },
      package: { id: pkg.id },
      rights: { declaration: { role: 'licensed-distributor', uses: { webPlayback: true, derivatives: false } } },
    });

    const published = await page();
    expect(published).not.toContain(`action="/drafts/${draft.id}/publish"`);
    const release = await env.DB.prepare('select id, visibility from releases where draft_id = ?')
      .bind(draft.id)
      .first<{ id: string; visibility: string }>();
    expect(release?.visibility).toBe('public');
    const permission = await env.DB.prepare('select scope from release_package_grants where release_id = ?')
      .bind(release!.id)
      .first();
    expect(permission).toEqual({ scope: 'public_packages' });
    expect(await read()).not.toHaveProperty('config.publication');
    const entry = await env.DB.prepare('select release_id from package_draft_entries where package_id = ?')
      .bind(pkg.id)
      .first();
    expect(entry).toEqual({ release_id: release!.id });
  });

  test('takes the registration while the files upload, and carries on once they are committed', async () => {
    const as = 'page-kim';
    const publisherId = await registry.artistOf(as);
    const draft = (await (
      await registry.request('/v0/registrations', {
        method: 'POST',
        as,
        key: key(),
        json: { publisherId, declareAfterUpload: true, termsVersion: DEFAULT_TERMS_VERSION },
      })
    ).json()) as { id: string };
    const bytes = new TextEncoder().encode('#TITLE Sent early\n#ARTIST Kim\n#00111:01');
    const session = (await (
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path: 'song.bms', size: bytes.length },
      })
    ).json()) as { id: string };
    const read = async () => (await registry.request(`/v0/drafts/${draft.id}`, { as })).json();
    const sent = await post(`/drafts/${draft.id}/settings`, as, {
      generation: '1',
      intent: 'process',
      title: 'Sent early',
      role: 'author',
      uses: ['webPlayback'],
      termsVersion: DEFAULT_TERMS_VERSION,
      releaseVisibility: 'unlisted',
    });
    expect(sent.status).toBe(303);
    // Saved, not committed: the file is still on its way.
    expect(await read()).toMatchObject({
      state: 'UPLOADING',
      generation: 2,
      latestJob: null,
      rights: { declaration: { role: 'author' } },
    });
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
    // The upload commits the files when it finishes; the page is no longer needed after that.
    const committed = await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': '"2"' },
    });
    expect(committed.status).toBe(202);
    await registry.runBackground();
    await sweepAndDispatch(env, registry.scanRunner);
    expect(await read()).toMatchObject({
      state: 'PUBLISHED',
      config: { track: { title: 'Sent early', artist: 'Kim' }, releaseVisibility: 'unlisted' },
    });
  });

  test('takes the registration while the scan runs, and keeps it out of the page until the scan ends', async () => {
    const as = 'page-lou';
    const publisherId = await registry.artistOf(as);
    const draft = (await (
      await registry.request('/v0/registrations', {
        method: 'POST',
        as,
        key: key(),
        json: { publisherId, declareAfterUpload: true, termsVersion: DEFAULT_TERMS_VERSION },
      })
    ).json()) as { id: string };
    const bytes = new TextEncoder().encode('#TITLE Sent later\n#ARTIST Lou\n#00111:01');
    const session = (await (
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path: 'song.bms', size: bytes.length },
      })
    ).json()) as { id: string };
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
    await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': '"1"' },
    });
    const page = async () => (await registry.request(`/drafts/${draft.id}`, { as })).text();
    // The scan reloads the page until it has read the title and genre; the registration waits for it.
    const waiting = await page();
    expect(waiting).toContain('http-equiv="refresh"');
    expect(waiting).not.toContain('id="settings-dialog"');
    const sent = await post(`/drafts/${draft.id}/settings`, as, {
      generation: '1',
      intent: 'process',
      title: 'Sent later',
      role: 'author',
      uses: ['webPlayback'],
      termsVersion: DEFAULT_TERMS_VERSION,
      releaseVisibility: 'public',
    });
    expect(sent.status).toBe(303);
    // The scan's generation holds, so it goes on and keeps what was sent.
    const read = async () => (await registry.request(`/v0/drafts/${draft.id}`, { as })).json();
    expect(await read()).toMatchObject({ state: 'UPLOADED', generation: 1 });
    const scanning = await page();
    expect(scanning).toContain('http-equiv="refresh"');
    expect(scanning).not.toContain('id="settings-dialog"');
    await registry.runBackground();
    await sweepAndDispatch(env, registry.scanRunner);
    expect(await read()).toMatchObject({
      state: 'PUBLISHED',
      config: { track: { title: 'Sent later', artist: 'Lou' }, releaseVisibility: 'public' },
    });
  });

  test.each([
    ['private', true],
    ['unlisted', true],
    ['public', false],
  ] as const)('applies %s only while the submitter can publish', async (visibility, mayPublish) => {
    const as = `page-registration-${visibility}`;
    const draftId = await draftThroughPage(as);
    const bytes = '#TITLE Registered\n#ARTIST Ann\n#00111:01';
    const session = (await (
      await registry.request(`/v0/drafts/${draftId}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path: 'song.bms', size: bytes.length },
      })
    ).json()) as { id: string };
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });

    const submitted = await post(`/drafts/${draftId}/settings`, as, {
      generation: '1',
      intent: 'process',
      role: 'author',
      uses: ['webPlayback'],
      termsVersion: DEFAULT_TERMS_VERSION,
      releaseVisibility: visibility,
    });
    expect(submitted.status).toBe(303);
    if (!mayPublish) {
      await env.DB.prepare('update artists set account_sub = ? where account_sub = ?')
        .bind(`${as}-replacement`, as)
        .run();
    }
    await registry.runBackground();
    await sweepAndDispatch(env, registry.scanRunner);

    const release = await env.DB.prepare('select id, visibility from releases where draft_id = ?')
      .bind(draftId)
      .first<{ id: string; visibility: string }>();
    if (!mayPublish) {
      expect(release).toBeNull();
      const page = await registry.request(`/drafts/${draftId}`, { as: `${as}-replacement` });
      const blocked = await page.text();
      expect(blocked).toContain('We couldn’t apply your visibility settings.');
      expect(blocked).toContain('Review registration again');
      expect(blocked).toMatch(/Complete your track registration[^]*?lucide-globe[^]*?Public[^]*?role="alert"/);
      return;
    }
    expect(release?.visibility).toBe(visibility);
    const publicView = await registry.request(`/v0/releases/${release!.id}`);
    expect(publicView.status).toBe(visibility === 'private' ? 404 : 200);
  });

  test('show the scan results and refresh while the scan runs', async () => {
    const publisherId = await registry.artistOf('page-gus');
    const draft = (await (
      await registry.request('/v0/drafts', { method: 'POST', as: 'page-gus', key: key(), json: { publisherId } })
    ).json()) as { id: string };
    const bytes = new TextEncoder().encode('#TITLE Scanned\n#BMP01 missing.png\n#00104:01\n#00111:01');
    const session = (await (
      await registry.request(`/v0/drafts/${draft.id}/uploads`, {
        method: 'POST',
        as: 'page-gus',
        key: key(),
        json: { path: 'song.bms', size: bytes.length },
      })
    ).json()) as { id: string };
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as: 'page-gus',
      headers: { 'content-length': String(bytes.length) },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as: 'page-gus', key: key() });
    await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as: 'page-gus',
      key: key(),
      headers: { 'if-match': '"1"' },
    });
    const queued = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-gus' })).text();
    expect(queued).toContain('Waiting to check your files');
    expect(queued).toMatch(/<h1[^>]*>New track<\/h1>/);
    expect(queued).toContain('Once the check is complete');
    expect(queued).toContain('Upload complete');
    // The registration waits for the scan, so nothing typed is lost when the page reloads.
    expect(await (await registry.request(`/drafts/${draft.id}`, { as: 'page-gus' })).text()).toContain(
      'http-equiv="refresh"',
    );
    await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
      method: 'POST',
      as: 'page-gus',
      key: key(),
      json: { role: 'author', uses: UPLOAD_RIGHTS_USES, termsVersion: DEFAULT_TERMS_VERSION },
    });
    expect(await (await registry.request(`/drafts/${draft.id}`, { as: 'page-gus' })).text()).toContain(
      'http-equiv="refresh"',
    );
    // With the client script the page polls itself in place; only without it does it reload itself.
    const watched = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-gus' })).text();
    expect(watched).toContain('<noscript><meta http-equiv="refresh" content="5" /></noscript>');
    expect(watched).toMatch(
      new RegExp(
        `data-poll\\s+hx-get="/drafts/${draft.id}"\\s+hx-trigger="every 2s"\\s+hx-target="#main"\\s+hx-select="#main"\\s+hx-swap="outerMorph"`,
      ),
    );
    // A form that acts on the page sends itself in place too, and still posts the plain way without the script.
    expect(watched).toMatch(/action="\/jobs\/[^"]+\/cancel"\s+hx-post="\/jobs\/[^"]+\/cancel"\s+hx-target="#main"/);
    // A running scan shows the stage it reported and how far it is.

    await env.DB.prepare(`update jobs set state = 'running', progress_json = ? where draft_id = ?`)
      .bind(JSON.stringify({ stage: 'read', done: 3, total: 8 }), draft.id)
      .run();
    const running = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-gus' })).text();
    expect(running).toContain('Checking charts and audio files');
    expect(running).toContain('Step 1 of 2: Reading the files');
    expect(running).toContain('3 of 8');
    expect(running).toMatch(/class="progress"[^>]* role="progressbar"[^>]* aria-valuemax="8"[^>]* aria-valuenow="3"/);
    expect(running).toContain('<span style="width:37.5%"></span>');
    expect(running).not.toContain('<progress');
    await env.DB.prepare(`update jobs set state = 'failed', progress_json = ? where draft_id = ?`)
      .bind(JSON.stringify({ lastError: 'diagnostic <issue>' }), draft.id)
      .run();
    const failed = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-gus' })).text();
    expect(failed).toContain('Check files again');
    expect(failed).toMatch(/data-step="upload"\s+data-step-state="done"/);
    expect(failed).toMatch(/data-step="scan"\s+data-step-state="failed"/);
    expect(failed).toMatch(
      /<details class="text-muted-foreground">[^]*?Technical details[^]*?diagnostic &lt;issue&gt;[^]*?<\/details>/,
    );
    await env.DB.prepare(`update jobs set state = 'queued', progress_json = '{}' where draft_id = ?`)
      .bind(draft.id)
      .run();
    await registry.runBackground();
    const page = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-gus' })).text();
    expect(page).not.toContain('http-equiv="refresh"');
    expect(page).not.toContain('data-poll');
    expect(page).toContain('Scanned');
    // Once scanned, the registration starts from the title the charts carry.
    expect(page).toContain('id="settings-dialog"');
    expect(page).toMatch(/name="title"[^>]*value="Scanned"/);
    expect(page).toContain('Review track registration');
    expect(page).toMatch(
      /<footer[^>]*>[^]*?data-registration-notes[^]*?By registering[^]*?href="\/terms"[^>]*target="_blank"[^]*?lucide-external-link[^]*?published automatically once it is ready[^]*?Register and publish[^]*?Registering…[^]*?<\/footer>/,
    );
    expect(page).toContain('Choose how to publish add-on charts submitted by other creators.');
    expect(page).toMatch(/name="addOnPolicy"[^]*?value="approval" selected[^>]*>Publish after approval/);
    expect(page).toMatch(/id="policy-hint"[^]*?lucide-triangle-exclamation-point[^]*?without your approval/);
    expect(page).toContain('Choose who can access this track.');
    expect(page).toContain('Allow other creators to include this track');
    expect(page).toContain(
      'Set track visibility to Public to allow other creators to include this track in their packages.',
    );
    expect(page).not.toMatch(/name="publicPackageAllowed"[^>]*checked/);
    expect(page).toContain('This track appears in Registry search results and lists. Anyone can play it.');
    expect(page).toMatch(
      /data-rights-panel[^]*?Track permissions[^]*?value="webPlayback"[^]*?value="originalDownload"/,
    );
    expect(page).toContain('placeholder="Enter the track title"');
    expect(page).toContain('placeholder="Enter the artist name"');
    expect(page).toContain('placeholder="Enter the genre"');
    expect(page).toContain('If you leave a field blank');
    expect(page).toContain('Images the chart uses are missing. It can still be distributed.');
  });

  test('prepare a draft and open it in Be-Music Play', async () => {
    const publisherId = await registry.artistOf('page-ivy');
    const draft = (await (
      await registry.request('/v0/drafts', { method: 'POST', as: 'page-ivy', key: key(), json: { publisherId } })
    ).json()) as { id: string };
    for (const [path, text] of Object.entries({ 'a.bms': '#TITLE Ivy\n#WAV01 k.wav\n#00111:01', 'k.wav': 'RIFF' })) {
      const bytes = new TextEncoder().encode(text);
      const session = (await (
        await registry.request(`/v0/drafts/${draft.id}/uploads`, {
          method: 'POST',
          as: 'page-ivy',
          key: key(),
          json: { path, size: bytes.length },
        })
      ).json()) as { id: string };
      await registry.request(`/v0/uploads/${session.id}/parts/1`, {
        method: 'PUT',
        as: 'page-ivy',
        headers: { 'content-length': String(bytes.length) },
        body: bytes,
      });
      await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as: 'page-ivy', key: key() });
    }
    await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as: 'page-ivy',
      key: key(),
      headers: { 'if-match': '"1"' },
    });
    await registry.runBackground();
    const pageOf = async () => (await registry.request(`/drafts/${draft.id}`, { as: 'page-ivy' })).text();
    expect(await pageOf()).toContain(
      'We’ll start preparing this track once you review and submit its registration details.',
    );
    const generation = () =>
      registry
        .request(`/v0/drafts/${draft.id}`, { as: 'page-ivy' })
        .then(async (response) => ((await response.json()) as { generation: number }).generation);
    // Saving the rights that allow it queues the preparation: nothing else to press.
    await post(`/drafts/${draft.id}/rights`, 'page-ivy', {
      generation: String(await generation()),
      termsVersion: DEFAULT_TERMS_VERSION,
      role: 'author',
      uses: ['webPlayback'],
    });
    const preparing = await pageOf();
    expect(preparing).toContain('http-equiv="refresh"');
    expect(preparing).toMatch(/data-step="prepare"\s+data-step-state="current"/);
    expect(preparing).toContain('After preparation, review the registration');
    const setJob = (state: string, progress: object) =>
      env.DB.prepare("update jobs set state = ?, progress_json = ? where draft_id = ? and kind = 'prepare'")
        .bind(state, JSON.stringify(progress), draft.id)
        .run();
    await setJob('running', { stage: 'convert', done: 2, total: 5 });
    const processing = await pageOf();
    expect(processing).toContain('Preparing your track for distribution');
    expect(processing).toContain('2 of 5');
    expect(processing).toContain('aria-valuenow="2"');
    await setJob('failed', { lastError: 'conversion <error>' });
    const failure = await pageOf();
    expect(failure).toMatch(/data-step="prepare"\s+data-step-state="failed"/);
    expect(failure).toMatch(
      /<details class="text-muted-foreground">[^]*?Technical details[^]*?conversion &lt;error&gt;[^]*?<\/details>/,
    );
    await setJob('cancelled', {});
    expect(await pageOf()).toContain('Preparation cancelled.');
    await setJob('queued', {});
    await registry.runBackground();
    // Ready: the publish form starts as public, and the preparation can be run again by hand.
    expect(await pageOf()).toMatch(/name="releaseVisibility"[^>]*value="public"[^>]*checked/);
    expect(await pageOf()).toContain(`action="/drafts/${draft.id}/prepare"`);
    const prepared = await post(`/drafts/${draft.id}/prepare`, 'page-ivy', { generation: String(await generation()) });
    expect(prepared.status).toBe(303);
    expect(await pageOf()).toContain('http-equiv="refresh"');
    await registry.runBackground();
    const ready = await pageOf();
    expect(ready).toContain('1 chart · 2 files');
    expect(ready).toContain('Test your track');
    expect(ready).toMatch(
      /Complete your track registration[^]*?Review and submit your registration[^]*?command="show-modal"[^]*?Review registration/,
    );
    expect(ready).toMatch(
      /aria-describedby="preview-link-note"[^]*?Test in Be-Music Play[^]*?Anyone with the preview link can open it for one hour\.[^]*?<\/form>/,
    );
    expect(ready).not.toContain('We excluded the following charts');
    expect(preparing).not.toContain('preview-link-note');
    const tried = await post(`/drafts/${draft.id}/try`, 'page-ivy', {});
    expect(tried.status).toBe(303);
    const release = new URL(tried.headers.get('location')!).searchParams.get('release')!;
    expect((await registry.request(new URL(release).pathname)).status).toBe(200);

    // The page also plays the preparation in Be-Music Play's embed, through a path that hands out a fresh link.
    const frame = `/drafts/${draft.id}/preview-embed`;
    expect(ready).toMatch(new RegExp(`<iframe[^>]*src="${frame}"`));
    const embedded = await registry.request(frame, { as: 'page-ivy', redirect: 'manual' });
    expect(embedded.status).toBe(302);
    expect(embedded.headers.get('cache-control')).toBe('private, no-store');
    const embedURL = new URL(embedded.headers.get('location')!);
    expect(`${embedURL.origin}${embedURL.pathname}`).toBe('https://play.be-music.app/embed/');
    const embeddedRelease = embedURL.searchParams.get('release')!;
    expect((await registry.request(new URL(embeddedRelease).pathname)).status).toBe(200);
    expect((await registry.request(frame, { redirect: 'manual' })).status).toBe(404);
    expect((await registry.request(frame, { as: 'page-stranger', redirect: 'manual' })).status).toBe(404);
  });

  test('take an upload to a release that can be tried without another step', async () => {
    const publisherId = await registry.artistOf('page-auto');
    const draft = (await (
      await registry.request('/v0/registrations', {
        method: 'POST',
        as: 'page-auto',
        key: key(),
        json: { publisherId, termsVersion: DEFAULT_TERMS_VERSION },
      })
    ).json()) as { id: string };
    const files = {
      'n.bms': '#TITLE Auto [NORMAL]\n#ARTIST Ann\n#GENRE Trance\n#BPM 150\n#WAV01 k.wav\n#00111:01',
      'h.bms': '#TITLE Auto [HYPER]\n#ARTIST Ann / obj: Bo\n#GENRE Trance\n#BPM 150\n#WAV01 k.wav\n#00111:0101',
      'k.wav': 'RIFF',
    };
    for (const [path, text] of Object.entries(files)) {
      const bytes = new TextEncoder().encode(text);
      const session = (await (
        await registry.request(`/v0/drafts/${draft.id}/uploads`, {
          method: 'POST',
          as: 'page-auto',
          key: key(),
          json: { path, size: bytes.length },
        })
      ).json()) as { id: string };
      await registry.request(`/v0/uploads/${session.id}/parts/1`, {
        method: 'PUT',
        as: 'page-auto',
        headers: { 'content-length': String(bytes.length) },
        body: bytes,
      });
      await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as: 'page-auto', key: key() });
    }
    await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as: 'page-auto',
      key: key(),
      headers: { 'if-match': '"1"' },
    });
    // The scan fills in what the charts agree on and goes on to the preparation.
    await registry.runBackground();
    const ready = (await (await registry.request(`/v0/drafts/${draft.id}`, { as: 'page-auto' })).json()) as Record<
      string,
      any
    >;
    expect(ready).toMatchObject({
      state: 'READY',
      generation: 1,
      config: { track: { title: 'Auto', artist: 'Ann', genre: 'Trance' } },
    });
    const page = await (await registry.request(`/drafts/${draft.id}`, { as: 'page-auto' })).text();
    expect(page).toMatch(/name="title"[^>]*value="Auto"/);
    expect(page).toMatch(/data-step="ready"\s+data-step-state="current"/);
    expect(page).toContain('2 charts ·');
    // The chart list: keys, tempo, notes, length and the chart's Scoreboard page.
    expect(page).toContain('File check results');
    expect(page).toContain('0 errors');
    expect(page).toContain('0 warnings');
    expect(page).toContain('File check complete.');
    expect(page).not.toContain('data-severity=');
    expect(page).toMatch(/MD5 [0-9a-f]{32}/);
    expect(page).toContain('data-chart-list');
    expect(page).toMatch(/title="\d+KEY"/);
    expect(page).toContain('150 BPM');
    expect(page).toMatch(/href="https:\/\/scoreboard\.[^"/]+\/charts\/[^"/]+"/);
    // A name the author sets stays; saving it prepares the draft again.
    const saved = await post(`/drafts/${draft.id}/information`, 'page-auto', { generation: '1', title: 'Mine' });
    expect(saved.headers.get('location')).toBe(`/drafts/${draft.id}?notice=saved`);
    await registry.runBackground();
    const again = (await (await registry.request(`/v0/drafts/${draft.id}`, { as: 'page-auto' })).json()) as Record<
      string,
      any
    >;
    expect(again).toMatchObject({ state: 'READY', generation: 2, config: { track: { title: 'Mine' } } });
  });

  test('shows a localized warning when the chart references missing audio', async () => {
    const as = 'page-warning';
    const draft = await draftSteps(registry).scannedDraft(as, {
      files: { 'warning.bms': TEST_CHART, 'whole.bms': '#TITLE Whole\n#00111:01' },
    });
    const page = await (await registry.request(`/drafts/${draft.id}?lang=ja`, { as })).text();
    expect(page).toContain('公開前に警告の内容を確認してください。');
    expect(page).toContain('2 譜面のうち 1 譜面は配信されません');
    expect(page).toContain('kick.wav');
    expect(page).toContain('警告 1 件');
    expect(page).toContain('data-severity="warning"');
    expect(page).toContain('warning.bms');
  });

  test('serves the versioned client script and the ZIP worker', async () => {
    const page = await (
      await registry.request(`/drafts/${await draftThroughPage('page-hal')}`, { as: 'page-hal' })
    ).text();
    const src = /src="(\/assets\/client\.js\?v=[0-9a-f]+)"/.exec(page)![1]!.replaceAll('&amp;', '&');
    const script = await registry.request(src);
    expect(script.headers.get('content-type')).toContain('text/javascript');
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect((await script.text()).length).toBeGreaterThan(1000);
    const worker = await registry.request('/assets/upload-zip.js');
    expect(worker.status).toBe(200);
    expect(worker.headers.get('content-type')).toMatch(/^text\/javascript/);
    expect(worker.headers.get('cache-control')).toBe('no-cache');
    expect(await worker.text()).toContain('postMessage');
    const hasher = await registry.request('/assets/upload-hash.js');
    expect(hasher.status).toBe(200);
    expect(hasher.headers.get('content-type')).toMatch(/^text\/javascript/);
    expect(await hasher.text()).toContain('postMessage');
    const media = await registry.request('/assets/upload-media.js');
    expect(media.status).toBe(200);
    expect(media.headers.get('content-type')).toMatch(/^text\/javascript/);
    expect(await media.text()).toContain('postMessage');
  });
});

describe('managing a draft from its page', () => {
  async function upload(as: string, draftId: string, path: string, bytes = new Uint8Array([1, 2, 3])) {
    const session = (await (
      await registry.request(`/v0/drafts/${draftId}/uploads`, {
        method: 'POST',
        as,
        key: key(),
        json: { path, size: bytes.length },
      })
    ).json()) as { id: string };
    await registry.request(`/v0/uploads/${session.id}/parts/1`, {
      method: 'PUT',
      as,
      headers: { 'content-length': String(bytes.length), 'content-type': 'application/octet-stream' },
      body: bytes,
    });
    await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
    return session.id;
  }

  test('registers each folder with its own chart metadata and the same publication settings, one after another', async () => {
    const as = 'page-bulk';
    const settings = {
      intent: 'process',
      generation: '1',
      role: 'author',
      uses: ['webPlayback'],
      termsVersion: DEFAULT_TERMS_VERSION,
      releaseVisibility: 'unlisted',
      addOnPolicy: 'closed',
      publicPackageAllowed: 'yes',
    };
    const ids = [];
    const titles = ['Morning', 'Noon', 'Evening'];
    for (const title of titles) {
      const id = await draftThroughPage(as);
      ids.push(id);
      const bytes = new TextEncoder().encode(`#TITLE ${title}\n#ARTIST DJ ${title}\n#GENRE House\n#00111:01`);
      await upload(as, id, 'song.bms', bytes);
      const saved = await registry.request(`/drafts/${id}/settings`, {
        as,
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: form(settings),
      });
      expect(saved.status).toBe(204);
    }
    const list = async () => withoutTeamDialog(await (await registry.request('/studio/tracks', { as })).text());
    expect((await list()).match(/registry-waiting-ring/g)).toHaveLength(3);
    // Every folder is scanned before any is prepared, as when scans run side by side: they wait for the slot.
    const intake = env.DB.prepare(
      `insert or replace into registry_settings (key, value_json, updated_at, updated_by_sub) values ('intake', ?, 0, 'mod')`,
    );
    await intake.bind(JSON.stringify({ paused: true })).run();
    await registry.runBackground();
    await intake.bind(JSON.stringify({ paused: false })).run();
    for (const id of ids) {
      expect(await (await registry.request(`/v0/drafts/${id}`, { as })).json()).toMatchObject({ state: 'SCANNED' });
      // Each waits its turn: the page says so and offers no button that the Registry would refuse meanwhile.
      const page = await (await registry.request(`/drafts/${id}`, { as })).text();
      expect(page).toContain('Waiting for this track’s turn to be prepared.');
      expect(page).toContain('the visibility you selected will take effect automatically.');
      expect(page).not.toContain(`action="/drafts/${id}/prepare"`);
    }
    // A Publisher prepares one draft at a time; one sweep starts the first, and each that ends starts the next.
    await sweepAndDispatch(env, registry.scanRunner);
    for (const [index, id] of ids.entries()) {
      const title = titles[index]!;
      expect(await (await registry.request(`/v0/drafts/${id}`, { as })).json()).toMatchObject({
        state: 'PUBLISHED',
        config: {
          track: { title, artist: `DJ ${title}`, genre: 'House' },
          releaseVisibility: 'unlisted',
          addOnPolicy: 'closed',
          publicPackageAllowed: true,
          rights: { webPlayback: true, originalDownload: false },
        },
      });
    }
    expect(await list()).not.toContain('registry-waiting-ring');
  });

  test.each(['unlisted', 'private'])(
    'registers each folder of a Package page’s upload (%s) under the Package and adds every release to its draft',
    async (packageVisibility) => {
      const as = `page-package-bulk-${packageVisibility}`;
      const ownerPublisherId = await registry.artistOf(as);
      // A public Package lists public releases only, so its bulk settings offer no other visibility.
      const listed = await post('/packages', as, {
        ownerPublisherId,
        slug: `bulk-public-pack-${packageVisibility}`,
        title: 'Bulk Public Pack',
        visibility: 'public',
      });
      const publicForm = await (await registry.request(listed.headers.get('location')!, { as })).text();
      const visibilityCards = (page: string) =>
        /<form hidden data-bulk-form[^>]*>[\s\S]*?data-visibility-panel[\s\S]*?<\/fieldset>/.exec(page)?.[0] ?? '';
      expect(visibilityCards(publicForm)).toContain('value="public"');
      expect(visibilityCards(publicForm)).not.toContain('value="unlisted"');
      expect(visibilityCards(publicForm)).not.toContain('value="private"');

      const created = await post('/packages', as, {
        ownerPublisherId,
        slug: `bulk-pack-${packageVisibility}`,
        title: 'Bulk Pack',
        visibility: packageVisibility,
      });
      const edit = created.headers.get('location')!;
      const packageId = /\/packages\/([0-9a-f-]+)\/edit$/.exec(edit)![1]!;
      const read = async () => (await registry.request(edit, { as })).text();
      // The Package page offers the same bulk settings as the registrations page and a place for their progress.
      const fresh = await read();
      expect(visibilityCards(fresh)).toContain('value="unlisted"');
      expect(visibilityCards(fresh)).not.toContain('value="private"');
      expect(fresh).toContain('data-bulk-form');
      expect(fresh).toContain('data-bulk-progress');
      expect(fresh).toContain(`data-package-id="${packageId}"`);
      expect(fresh).not.toContain('data-poll');

      const settings = {
        intent: 'process',
        generation: '1',
        role: 'author',
        uses: ['webPlayback'],
        termsVersion: DEFAULT_TERMS_VERSION,
        releaseVisibility: 'unlisted',
        addOnPolicy: 'closed',
        publicPackageAllowed: 'yes',
      };
      const titles = ['Dawn', 'Dusk'];
      const ids = [];
      // What client/upload.ts sends for each chart folder: a registration under the Package, its files, the settings.
      for (const title of titles) {
        const started = await registry.request('/v0/registrations', {
          method: 'POST',
          as,
          key: key(),
          json: {
            publisherId: ownerPublisherId,
            declareAfterUpload: true,
            termsVersion: DEFAULT_TERMS_VERSION,
            packageId,
          },
        });
        expect(started.status).toBe(201);
        const id = ((await started.json()) as { id: string }).id;
        ids.push(id);
        await upload(as, id, 'song.bms', new TextEncoder().encode(`#TITLE ${title}\n#ARTIST DJ ${title}\n#00111:01`));
        const saved = await registry.request(`/drafts/${id}/settings`, {
          as,
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: form(settings),
        });
        expect(saved.status).toBe(204);
      }
      // The page lists them and polls while the Registry carries them on.
      const waiting = withoutTeamDialog(await read());
      expect(waiting.match(/New track/g)?.length).toBeGreaterThanOrEqual(2);
      for (const id of ids) expect(waiting).toContain(`href="/drafts/${id}"`);
      expect(waiting.match(/registry-waiting-ring/g)).toHaveLength(2);
      expect(waiting).toMatch(new RegExp(`data-poll\\s+hx-get="${edit}"[^>]*hx-select="#package-uploads"`));

      await registry.runBackground();
      await sweepAndDispatch(env, registry.scanRunner);
      for (const [index, id] of ids.entries()) {
        expect(await (await registry.request(`/v0/drafts/${id}`, { as })).json()).toMatchObject({
          state: 'PUBLISHED',
          config: { track: { title: titles[index] }, releaseVisibility: 'unlisted', addOnPolicy: 'closed' },
        });
      }
      const releases = await env.DB.prepare(
        `select id from releases where draft_id in (${ids.map(() => '?').join(', ')}) order by id`,
      )
        .bind(...ids)
        .all<{ id: string }>();
      const releaseIds = releases.results.map((row) => row.id);
      expect(releaseIds).toHaveLength(2);
      const packageDraft = (await (await registry.request(`/v0/packages/${packageId}/draft`, { as })).json()) as {
        entries: { releaseId: string }[];
      };
      expect(packageDraft.entries.map((entry) => entry.releaseId).sort()).toEqual(releaseIds);
      const done = await read();
      expect(done).not.toContain('data-package-uploads');
      expect(done).not.toContain('data-poll');
    },
  );

  test('call a track whose charts share no title the same on its page and in the list', async () => {
    const as = 'page-two-titles';
    const id = await draftThroughPage(as);
    await upload(as, id, 'a.bms', new TextEncoder().encode('#TITLE Dawn\n#00111:01'));
    await upload(as, id, 'b.bms', new TextEncoder().encode('#TITLE Rain\n#00111:01'));
    const committed = await registry.request(`/v0/drafts/${id}/inventory/commit`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': '"1"' },
    });
    expect(committed.status).toBe(202);
    await registry.runBackground();
    const page = await (await registry.request(`/drafts/${id}`, { as })).text();
    expect(page).toMatch(/<h1[^>]*>Title not set<\/h1>/);
    expect(await (await registry.request('/studio/tracks', { as })).text()).toContain('Title not set');
  });

  test('remove files sent by mistake, and only the draft’s own', async () => {
    const id = await draftThroughPage('page-fay', 'Files');
    const kept = await upload('page-fay', id, 'song/a.bms');
    const stray = await upload('page-fay', id, 'song/stray.txt');
    const other = await draftThroughPage('page-fay', 'Other');
    const foreign = await upload('page-fay', other, 'song/b.bms');
    const page = await (await registry.request(`/drafts/${id}`, { as: 'page-fay' })).text();
    expect(page).toContain('data-file-list');
    expect(page).toContain(`value="${stray}"`);
    expect((await post(`/drafts/${id}/files/remove`, 'page-fay', { upload: foreign })).status).toBe(404);
    expect((await post(`/drafts/${id}/files/remove`, 'page-fay', { upload: [stray] })).status).toBe(303);
    const uploads = (await (await registry.request(`/v0/drafts/${id}/uploads`, { as: 'page-fay' })).json()) as {
      items: { id: string }[];
    };
    expect(uploads.items.map((item) => item.id)).toEqual([kept]);
  });

  test('delete a draft only once the author confirms', async () => {
    const id = await draftThroughPage('page-gus', 'Gone');
    const page = await (await registry.request(`/drafts/${id}`, { as: 'page-gus' })).text();
    expect(page).toContain(`action="/drafts/${id}/delete"`);
    expect(page).toMatch(
      /id="delete-draft-dialog"[^]*?Delete this draft[^]*?Gone[^]*?name="confirm"[^>]*required[^]*?disabled[^>]*data-confirm-action/,
    );
    expect(page).not.toContain('Deleting this draft won’t affect the current release.');
    expect(page).toContain('lucide-trash');
    expect((await post(`/drafts/${id}/delete`, 'page-gus', {})).status).toBe(400);
    expect((await post(`/drafts/${id}/delete`, 'page-hal', { confirm: 'yes' })).status).toBe(404);
    const deleted = await post(`/drafts/${id}/delete`, 'page-gus', { confirm: 'yes' });
    expect(deleted.status).toBe(303);
    expect(deleted.headers.get('location')).toBe('/studio/tracks?notice=deleted');
    expect((await registry.request(`/drafts/${id}`, { as: 'page-gus' })).status).toBe(404);
    expect(await (await registry.request('/studio/tracks?notice=deleted', { as: 'page-gus' })).text()).toContain(
      'Draft deleted.',
    );
  });

  test('hides the registration archive by default in both languages', async () => {
    const initial = createTestRegistry(env);
    const as = 'page-archive-hidden';
    const id = await draftThroughPage(as, 'Hidden controls');
    for (const lang of ['en', 'ja']) {
      const read = async (path: string) =>
        (await initial.request(path, { as, headers: { 'accept-language': lang } })).text();
      const list = await read(`/studio/tracks?archived=${id}`);
      expect(list).toContain(`href="/drafts/${id}"`);
      expect(list).not.toContain('/studio/archived');
      expect(list).not.toContain('data-archived-notice');
      const detail = await read(`/drafts/${id}`);
      expect(detail).toContain('Hidden controls');
      expect(detail).not.toContain('data-archive');
      expect(detail).not.toContain('id="archive"');
    }
    expect((await initial.request('/studio/archived', { as })).status).toBe(404);
    for (const action of ['archive', 'restore'])
      expect(
        (await initial.request(`/drafts/${id}/${action}`, { as, method: 'POST', redirect: 'manual' })).status,
      ).toBe(404);
  });

  test('archive a registration from its page, offer to undo it on the list, and restore it from the archive', async () => {
    const id = await draftThroughPage('page-ivy', 'Typo');
    const read = async (path: string) => (await registry.request(path, { as: 'page-ivy' })).text();
    const row = `data-row-link href="/drafts/${id}"`;
    expect(await read('/studio/tracks')).not.toContain(`action="/drafts/${id}/archive"`);
    expect(await read(`/drafts/${id}`)).toContain(`action="/drafts/${id}/archive"`);
    expect((await post(`/drafts/${id}/archive`, 'page-hal', {})).status).toBe(404);

    const archived = await post(`/drafts/${id}/archive`, 'page-ivy', {});
    expect(archived.status).toBe(303);
    expect(archived.headers.get('location')).toBe(`/studio/tracks?archived=${id}`);
    const list = await read(`/studio/tracks?archived=${id}`);
    expect(list).not.toContain(row);
    expect(list).toContain(`action="/drafts/${id}/restore"`);
    expect(await read('/studio/tracks?archived=%22%3E')).not.toContain('data-archived-notice');
    expect(await read('/studio/archived')).toContain(row);
    expect(await read(`/drafts/${id}`)).toContain('data-archived');

    for (const [from, location] of [
      ['archived', '/studio/archived?notice=restored'],
      ['list', '/studio/tracks?notice=restored'],
      ['draft', `/drafts/${id}?notice=restored`],
    ] as const) {
      const restored = await post(`/drafts/${id}/restore`, 'page-ivy', { from });
      expect(restored.headers.get('location')).toBe(location);
      expect(await read(location)).toContain('The registration was restored.');
    }
    expect(await read('/studio/tracks')).toContain(row);
    expect(await read('/studio/archived')).not.toContain(row);
  });
});
