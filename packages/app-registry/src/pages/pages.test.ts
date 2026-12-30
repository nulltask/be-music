import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { DEFAULT_TERMS_VERSION } from '../drafts/rights.ts';
import { UPLOAD_RIGHTS_USES } from '../drafts/start.ts';
import type { Env } from '../env.ts';
import { sweepAndDispatch } from '../jobs/dispatch.ts';
import { DEFAULT_PREPARE_SLOTS } from '../prepare/slots.ts';
import { createTestRegistry, startTestBindings } from '../test-support/support.ts';
import { bpmLabel, draftFormError, keysLabel, lengthLabel, progressSteps, showsFileSection } from './draft-pages.ts';
import { SERVICE_CSS, SERVICE_STYLESHEET_PATH } from '@be-music/service-web-theme';
import { CREATE_ITEMS, pageCSP } from './layout.ts';

let env: Env;
let dispose: () => Promise<void>;
let registry: ReturnType<typeof createTestRegistry>;
let keyCounter = 0;

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
  registry = createTestRegistry({ ...env, SHOW_COURSES_AND_TABLES: 'true' });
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

describe('the chart list labels', () => {
  test('show a mode as its keys, a tempo as one number or its range, and a length as minutes', () => {
    expect([
      keysLabel('7'),
      keysLabel('14'),
      keysLabel('9-pms'),
      keysLabel('generic-6'),
      keysLabel('keyboard'),
    ]).toEqual(['7KEY', '14KEY', '9KEY', '6KEY', 'keyboard']);
    const stats = { notes: 1, durationSeconds: 1 };
    expect(bpmLabel({ bpm: 150 })).toBe('150');
    expect(
      bpmLabel({
        bpm: 150,
        stats: { ...stats, bpmMin: 150, bpmMax: 150, noteCountAlgorithm: 'be-music-unconditional-v0' },
      }),
    ).toBe('150');
    expect(
      bpmLabel({
        bpm: 150,
        stats: { ...stats, bpmMin: 75, bpmMax: 300.456, noteCountAlgorithm: 'be-music-unconditional-v0' },
      }),
    ).toBe('75–300.46');
    expect([lengthLabel(0), lengthLabel(59.6), lengthLabel(125)]).toEqual(['0:00', '1:00', '2:05']);
  });
});

describe('progressSteps', () => {
  test('place a draft on its way from the upload to a release that can be tried', () => {
    expect(progressSteps('UPLOADING')).toEqual({
      upload: 'current',
      scan: 'waiting',
      prepare: 'waiting',
      ready: 'waiting',
    });
    expect(progressSteps('SCANNING')).toEqual({
      upload: 'done',
      scan: 'current',
      prepare: 'waiting',
      ready: 'waiting',
    });
    expect(progressSteps('NEEDS_FIX').scan).toBe('failed');
    expect(progressSteps('PREPARING')).toEqual({ upload: 'done', scan: 'done', prepare: 'current', ready: 'waiting' });
    expect(progressSteps('READY')).toEqual({ upload: 'done', scan: 'done', prepare: 'done', ready: 'current' });
    expect(progressSteps('PUBLISHED').ready).toBe('done');
    expect(progressSteps('FAILED')).toEqual({
      upload: 'waiting',
      scan: 'waiting',
      prepare: 'waiting',
      ready: 'waiting',
    });
  });
});

describe('draftFormError', () => {
  test('tells a changed draft, changed terms and a locked state apart', () => {
    expect(draftFormError({ code: 'generation-mismatch' })).toEqual({ kind: 'stale', fields: [] });
    expect(draftFormError({ code: 'terms-changed' })).toEqual({ kind: 'terms-changed', fields: [] });
    expect(draftFormError({ code: 'invalid-state' })).toEqual({ kind: 'locked', fields: [] });
    expect(draftFormError({ code: 'intake-paused' })).toEqual({ kind: 'other', fields: [] });
  });

  test('names the form fields an invalid body points at, once each', () => {
    expect(
      draftFormError({
        code: 'invalid-body',
        issues: [
          { path: 'rights.licenseURL', message: 'Invalid URL' },
          { path: 'track.title', message: 'Too long' },
          { path: 'rights.licenseURL', message: 'Not https' },
        ],
      }),
    ).toEqual({ kind: 'invalid', fields: ['licenseURL', 'title'] });
    expect(draftFormError({ code: 'invalid-body', issues: [] })).toEqual({ kind: 'other', fields: [] });
  });

  test('explains the main BMS an add-on chart needs', () => {
    const issues = [{ path: 'sourceURL', message: 'An add-on chart needs the URL of the main BMS.' }];
    expect(draftFormError({ code: 'invalid-body', issues })).toEqual({ kind: 'addon-source', fields: ['sourceURL'] });
    expect(draftFormError({ code: 'invalid-body', issues: [{ path: 'sourceURL', message: 'Invalid URL' }] })).toEqual({
      kind: 'invalid',
      fields: ['sourceURL'],
    });
  });
});

describe('showsFileSection', () => {
  test('shows the files before the upload is done and when a scan sends them back', () => {
    for (const state of ['DRAFT', 'UPLOADING', 'NEEDS_FIX'] as const) expect(showsFileSection(state)).toBe(true);
  });

  test('hides the files once they are uploaded', () => {
    for (const state of ['UPLOADED', 'SCANNING', 'SCANNED', 'PREPARING', 'READY', 'FAILED', 'CANCELLED'] as const) {
      expect(showsFileSection(state)).toBe(false);
    }
    expect(showsFileSection('PUBLISHED')).toBe(false);
    expect(showsFileSection('YANKED')).toBe(false);
  });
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
    // Each kind's tile counts what the Publisher has and starts a new one.
    for (const kind of ['tracks', 'packages', 'courses', 'tables'])
      expect(studio).toContain(`data-studio-count="${kind}"`);
    expect(studio).toContain('href="/studio/tracks#new-track-dialog"');
    expect(studio).toContain(`href="/drafts/${id}"`);
    expect(studio).not.toContain('data-studio-attention');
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
      'href="/studio" data-account-menu="registrations"',
      'href="/artists/page-front" data-account-menu="player"',
      'href="/settings" data-account-menu="settings"',
      'href="/teams" data-account-menu="teams"',
      'href="/api/auth/manage" data-account-menu="account-settings"',
      'action="/api/auth/sign-out?returnTo=%2F"',
    ].map((entry) => menu.indexOf(entry));
    expect(entries.every((index) => index > -1)).toBe(true);
    expect([...entries].sort((a, b) => a - b)).toEqual(entries);
  });

  test('explain a problem in the page’s language and keep the API’s detail below it', async () => {
    const missing = await registry.request('/drafts/00000000-0000-4000-8000-000000000000', {
      as: 'page-ivy',
      headers: { 'accept-language': 'ja' },
    });
    expect(missing.status).toBe(404);
    const page = await missing.text();
    expect(page).toContain('<h1 class="text-2xl font-semibold tracking-tight">見つかりません</h1>');
    expect(page).toContain('ページが見つからないか、表示する権限がありません。');
    expect(page).toContain('<p lang="en">The draft');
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
    expect(dialog).toMatch(/lucide-chevron-right[^]*?My Collection[^]*?Northern Lights[^]*?Daybreak[^]*?Moonrise/);
    expect(dialog.match(/lucide-folder"/g)).toHaveLength(4);
    expect(dialog).toContain('type="file"');
    expect(dialog).toContain('href="/terms"');
    expect(dialog).toMatch(
      /data-bulk-terms[^]*?href="\/terms"[^>]*target="_blank"[^]*?lucide-external-link[^]*?declare your rights to each track[^]*?data-bulk-actions/,
    );
    expect(ja).toContain('選択した内容で作品の権利を申告したことになります。');
    expect(dialog).toContain('Only public tracks can accept new add-on charts.');
    expect(ja).toContain('ほかのクリエイターの公開パッケージに収録できるのは、公開中の楽曲だけです。');
    expect(dialog).not.toContain('name="title"');
    expect(dialog).not.toContain('name="artist"');
    expect(dialog).not.toContain('name="genre"');
    expect(dialog).toContain('data-bulk-form');
    expect(dialog).toMatch(/data-bulk-content[^]*?data-visibility-panel[^]*?data-bulk-actions/);
    expect(dialog).toContain('Rights and permissions');
    expect(dialog).toMatch(/name="addOnPolicy"[^]*?value="approval" selected[^>]*>Publish after approval/);
    expect(dialog).toContain('lucide-triangle-exclamation-point');
    expect(dialog).toContain('without your approval');
    expect(ja).toContain('新しい差分譜面の投稿を受け付けません。');
    expect(ja).toContain('処理が完了すると自動で公開されます。');
    expect(dialog).toMatch(/name="releaseVisibility"[^>]*value="public"[^>]*checked/);
    expect(dialog).toContain('Anyone with the link can play this track.');
    expect(ja).toContain('ほかのプレイヤーには公開されません。');
    expect(ja).toContain('公開パッケージへの収録を許可する');
    expect(dialog).toContain('Other creators can include this track in their public packages.');
    expect(dialog).toMatch(/data-package-permission[^]*?lucide-package[^]*?Allow inclusion in public packages/);
    expect(dialog).not.toMatch(/name="publicPackageAllowed"[^>]*checked/);
    expect(dialog).not.toContain('No declaration yet.');
    expect(dialog).not.toContain('redistribute the original audio');
    expect(dialog).toContain('BMS, BME and BML');
    expect(dialog).toMatch(/value="webPlayback"[^>]*checked[^>]*disabled/);
    expect(dialog).toContain('type="hidden" name="uses" value="webPlayback"');
    expect(ja).toContain('権利者から配布の許可を得ている');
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
    // The dialog's footer holds the button that sends the form, after the one that closes it.
    expect(staleForm).toMatch(
      /<footer>[\s\S]*method="dialog"[\s\S]*form="settings-form"[^>]*name="intent"[\s\S]*<\/footer>/,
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
    const registrations = async () => (await registry.request('/studio/tracks', { as })).text();
    expect(await registrations()).toContain('hx-target="#registration-list"');
    expect(await registrations()).toContain('registry-waiting-ring');
    const scanning = await page();
    expect(scanning).not.toContain('Register and apply visibility');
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
      expect(await page.text()).toContain('The release could not be created.');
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
    const bytes = new TextEncoder().encode('#TITLE Scanned\n#WAV01 missing.wav\n#00111:01');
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
    expect(running).toContain('Step 1 of 2: Reading the files');
    expect(running).toContain('3 of 8');
    expect(running).toMatch(/class="progress"[^>]* role="progressbar"[^>]* aria-valuemax="8"[^>]* aria-valuenow="3"/);
    expect(running).toContain('<span style="width:37.5%"></span>');
    expect(running).not.toContain('<progress');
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
    expect(page).toContain('Sounds the chart uses are missing.');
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
      'To prepare this track, enable playback in Be-Music Play under Rights and permissions.',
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
    await registry.runBackground();
    // Ready: the publish form starts as public, and the preparation can be run again by hand.
    expect(await pageOf()).toMatch(/name="releaseVisibility"[^>]*value="public"[^>]*checked/);
    expect(await pageOf()).toContain(`action="/drafts/${draft.id}/prepare"`);
    const prepared = await post(`/drafts/${draft.id}/prepare`, 'page-ivy', { generation: String(await generation()) });
    expect(prepared.status).toBe(303);
    expect(await pageOf()).toContain('http-equiv="refresh"');
    await registry.runBackground();
    const ready = await pageOf();
    expect(ready).toContain('1 playable chart, 2 files.');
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
    expect(page).toContain('2 playable charts');
    // The chart list: keys, tempo, notes, length and the chart's Scoreboard page.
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
    const list = async () => (await registry.request('/studio/tracks', { as })).text();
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
      expect(page).toContain('The Registry will start preparation when capacity is available.');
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
      const waiting = await read();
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
    expect((await post(`/drafts/${id}/delete`, 'page-gus', {})).status).toBe(400);
    expect((await post(`/drafts/${id}/delete`, 'page-hal', { confirm: 'yes' })).status).toBe(404);
    const deleted = await post(`/drafts/${id}/delete`, 'page-gus', { confirm: 'yes' });
    expect(deleted.status).toBe(303);
    expect(deleted.headers.get('location')).toBe('/studio/tracks?notice=deleted');
    expect((await registry.request(`/drafts/${id}`, { as: 'page-gus' })).status).toBe(404);
    expect(await (await registry.request('/studio/tracks?notice=deleted', { as: 'page-gus' })).text()).toContain(
      'The registration was deleted.',
    );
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
