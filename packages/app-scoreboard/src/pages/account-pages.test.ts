import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { createApp } from '../app.ts';
import type { Env } from '../env.ts';
import { ORIGIN, signInAnonymously, startTestBindings } from '../test-support/support.ts';

let env: Env;
let dispose: () => Promise<void>;
const app = createApp({ chartsetLookup: async () => undefined });
const fetchApp = (path: string, init?: RequestInit): Promise<Response> =>
  Promise.resolve(app.request(`${ORIGIN}${path}`, init, env));
const html = async (path: string, cookie?: string) =>
  (await fetchApp(path, cookie !== undefined ? { headers: { cookie } } : undefined)).text();

beforeAll(async () => {
  ({ env, dispose } = await startTestBindings());
});

afterAll(async () => {
  await dispose();
});

describe('signing in on the site', () => {
  test('signed out, the header offers the passkey sign-in, and the settings page asks for it', async () => {
    const top = await html('/');
    expect(top).toContain('data-auth-action="sign-in"');
    expect(top).not.toContain('href="/settings"');
    // Sign in opens the dialog. Passkey, Google and Discord each start Accounts; none are marked coming soon.
    expect(top).toContain('data-account-action="open-sign-in"');
    expect(top).toContain('data-account-action="open-sign-up"');
    expect(top).toMatch(
      /id="sign-in".*?data-auth-action="open-sign-up".*?<\/dialog>.*?id="sign-up".*?data-auth-action="sign-up".*?<\/dialog>/s,
    );
    expect(top).toContain('data-auth-action="sign-in-google"');
    expect(top).toContain('data-auth-action="sign-up-discord"');
    expect(top).not.toContain('Coming soon');
    expect(top).not.toContain('coming soon');
    expect(top).not.toMatch(/data-auth-action="sign-in-google"[^>]*disabled/);
    const settings = await html('/settings');
    expect(settings).toContain('Sign in with a passkey');
    expect(settings).toMatch(
      /<main.*?Manage your profile.*?Set up your profile.*?You need an account to change your settings.*?data-account-action="open-sign-in".*?Sign up or sign in/s,
    );
    expect(settings).not.toContain('start as a guest');
    const japanese = await html('/settings?lang=ja');
    expect(japanese).toMatch(
      /<main.*?プロフィールを管理できます。.*?プロフィールを設定しよう.*?設定を変更するには、アカウントが必要です。.*?data-account-action="open-sign-in".*?新規登録・ログイン/s,
    );
    expect(japanese).not.toContain('ゲストで始める');
    expect(settings).not.toContain('data-profile-form');
  });

  test('reference scores are hidden unless the deployment shows them', async () => {
    expect((await fetchApp('/references')).status).toBe(404);
    expect(await html('/')).not.toContain('href="/references"');
  });

  test('reference scores stay local and the Japanese page serves a network-isolated reader', async () => {
    const shown = { ...env, SHOW_REFERENCE_SCORES: 'true' };
    const html = async (path: string) => (await app.request(`${ORIGIN}${path}`, undefined, shown)).text();
    expect(await html('/')).toContain('href="/references"');
    const page = await html('/references?lang=ja');
    expect(page).toContain('参考記録');
    expect(page).toContain('過去のスコアを読み込む');
    expect(page).toContain('ランキングには反映されません');
    expect(page).toContain('最大 64 MiB・10 万譜面');
    expect(page).toContain('ログアウト後も');
    expect(page).toContain('最高 EX スコアで上書き');
    const english = await html('/references?lang=en');
    expect(english).toContain('Import past scores');
    expect(english).toContain('Imported scores don’t affect the rankings.');
    expect(english).toContain('Up to 64 MiB and 100,000 charts');
    expect(english).toContain('even after you sign out');
    expect(english).toContain('replaces the saved reference score');
    expect(page).toContain('name="robots" content="noindex"');
    const src = /reader="(\/assets\/reference\.[0-9a-f]{12}\.js)"/.exec(page)?.[1];
    expect(src).toBeDefined();
    const worker = await fetchApp(src!);
    expect(worker.status).toBe(200);
    expect(worker.headers.get('content-security-policy')).toBe("connect-src 'none'");
    expect(worker.headers.get('content-type')).toContain('javascript');
  });

  test('the client script is linked and served', async () => {
    const top = await html('/');
    const src = /<script src="(\/assets\/client\.[0-9a-f]{12}\.js)" defer/.exec(top)?.[1];
    expect(src).toBeDefined();
    const script = await fetchApp(src!);
    expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect((await script.text()).length).toBeGreaterThan(1000);
  });

  test('signed in, the header shows the account and the settings page its profile', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const me = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
    const top = await html('/', cookie);
    expect(top).toContain(`@${me.handle}`);
    expect(top).toContain('href="/settings"');
    expect(top).toMatch(
      /data-account-action="open-guest-sign-out".*?id="guest-sign-out".*?Want to keep your play history.*?data-account-action="create-passkey".*?data-account-action="sign-out".*?Sign out without adding a sign-in method.*?Cancel.*?data-auth-status.*?<\/dialog>/s,
    );
    expect(await html('/?lang=ja', cookie)).toMatch(
      /プレイ記録を引き継ぎませんか？.*?アクセスできなくなる可能性.*?ログイン方法を追加.*?引き継がずにログアウト.*?キャンセル/s,
    );
    const settings = await html('/settings', cookie);
    expect(settings).toContain('data-profile-form');
    expect(settings).toContain(`value="${me.handle}"`);
    // An anonymous player is offered a passkey to save the account; it has no upload to remove yet.
    expect(settings).toContain('Add a sign-in method');
    expect(settings).toContain('Keep your play records');
    expect(settings).toMatch(
      /without losing your play history.*?Add a sign-in method.*?<\/button>.*?Choose a passkey, Google or Discord\./s,
    );
    const japanese = await html('/settings?lang=ja', cookie);
    expect(japanese).toMatch(
      /これまでのプレイ記録を残したまま.*?ログイン方法を追加.*?<\/button>.*?パスキー、Google、Discord から選べます。/s,
    );
    expect(settings).not.toContain('data-account-action="remove-avatar"');
  });

  test('passkey settings distinguish registration from management', async () => {
    const cookie = await signInAnonymously(fetchApp);
    const { user } = (await (await fetchApp('/api/auth/get-session', { headers: { cookie } })).json()) as {
      user: { id: string };
    };
    const setCount = (count: number) =>
      env.DB.prepare('UPDATE user SET is_anonymous=0, passkey_count=? WHERE id=?').bind(count, user.id).run();
    await setCount(0);
    const regular = await html('/', cookie);
    expect(regular).toContain('data-account-action="sign-out"');
    expect(regular).not.toContain('guest-sign-out');
    expect(regular).toMatch(
      /id="account-menu".*?href="\/rivals".*?<hr.*?\/dashboard".*?Dashboard.*?href="\/settings".*?Account settings.*?data-account-action="sign-out"/s,
    );
    expect(await html('/settings', cookie)).toContain('Register a passkey');
    expect(await html('/settings?lang=ja', cookie)).toContain('パスキーを登録');
    await setCount(2);
    const page = await html('/settings?lang=ja', cookie);
    expect(page).not.toContain('パスキー、Google、Discord から選べます。');
    expect(page).toContain('2件のパスキー');
    expect(page).toMatch(/パスキーを管理[^]*?lucide-external-link/);
    expect(await html('/settings', cookie)).toContain('Manage passkeys');
  });
});

test('only the owner can publish, edit and clear a Scoreboard bio', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const other = await signInAnonymously(fetchApp);
  const { handle } = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
  const path = '/players/' + handle;
  const save = (bio: string, session = cookie, origin: string = ORIGIN) =>
    fetchApp(path + '/bio', {
      method: 'POST',
      headers: { cookie: session, origin },
      body: new URLSearchParams({ bio }),
    });
  expect(await html(path + '?lang=ja', cookie)).toContain('自己紹介・リンクを追加');
  expect((await save('forbidden', other)).status).toBe(403);
  expect((await save('forbidden', '')).status).toBe(403);
  expect((await save('forbidden', cookie, 'https://other.example')).status).toBe(403);
  const saved = await save('  Hello\r\n</textarea><script>alert(1)</script>  ');
  expect(saved.status).toBe(303);
  expect(saved.headers.get('location')).toBe(path);
  const visitor = await html(path);
  expect(visitor).toContain('Hello\n&lt;/textarea&gt;&lt;script&gt;');
  expect(visitor).not.toContain('id="player-bio"');
  expect(await html(path, other)).not.toContain('id="player-bio"');
  const own = await html(path, cookie);
  expect(own).toContain('Edit bio');
  expect(own).toMatch(/<textarea[^>]*maxlength="2000"[^>]*>\n?Hello\n&lt;\/textarea&gt;&lt;script&gt;/);
  expect((await save('曲'.repeat(2000))).status).toBe(303);
  expect((await save('曲'.repeat(2001))).status).toBe(400);
  expect(await html(path)).toContain('曲'.repeat(2000));
  expect((await save('   ')).status).toBe(303);
  expect(await html(path)).not.toContain('曲'.repeat(10));
  expect(await html(path, cookie)).toContain('Add a bio');
});

test('publishes links with the bio, preserves them for older forms and clears them explicitly', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const { handle } = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
  const path = '/players/' + handle;
  const save = (fields: Record<string, string>) =>
    fetchApp(path + '/bio', { method: 'POST', headers: { cookie, origin: ORIGIN }, body: new URLSearchParams(fields) });
  const links = 'https://example.org/music?a=1&b=2\nhttps://example.net/@player';
  expect((await save({ bio: '', links })).status).toBe(303);
  const visitor = await html(path);
  expect(visitor).toMatch(
    /href="https:\/\/example.org\/music\?a=1&amp;b=2"\s+target="_blank"\s+rel="nofollow ugc noopener noreferrer"/,
  );
  expect(visitor.indexOf('example.net/@player')).toBeGreaterThan(visitor.indexOf('example.org/music'));
  expect(visitor).not.toContain('id="player-links"');
  expect((await save({ bio: 'Updated bio' })).status).toBe(303);
  expect((await save({ bio: 'Rejected bio', links: 'javascript:alert(1)' })).status).toBe(400);
  expect((await save({ bio: 'Rejected bio', links: 'https://example.org\n'.repeat(9) })).status).toBe(400);
  const own = await html(path + '?lang=ja', cookie);
  expect(own).toContain('外部リンク');
  expect(own).toContain('Updated bio');
  expect(own).not.toContain('Rejected bio');
  expect(own).toContain('https://example.org/music?a=1&amp;b=2\nhttps://example.net/@player');
  expect((await save({ bio: 'Updated bio', links: '' })).status).toBe(303);
  expect(await html(path)).not.toContain('example.org/music');
});

test('shows links to known services as named logos above the other links', async () => {
  const cookie = await signInAnonymously(fetchApp);
  const { handle } = (await (await fetchApp('/api/v0/me', { headers: { cookie } })).json()) as { handle: string };
  const path = '/players/' + handle;
  const links = 'https://example.org/music\nhttps://x.com/player?a=1&b=2\nhttps://www.youtube.com/@player';
  await fetchApp(path + '/bio', {
    method: 'POST',
    headers: { cookie, origin: ORIGIN },
    body: new URLSearchParams({ bio: '', links }),
  });
  const visitor = await html(path);
  expect(visitor).toMatch(
    /href="https:\/\/x.com\/player\?a=1&amp;b=2"\s+target="_blank"\s+rel="nofollow ugc noopener noreferrer"\s+title="X: x.com\/player\?a=1&amp;b=2"\s+aria-label="X: x.com\/player\?a=1&amp;b=2"/,
  );
  const order = ['aria-label="X: ', 'aria-label="YouTube: ', '>example.org/music<'].map((text) =>
    visitor.indexOf(text),
  );
  expect(order[0]).toBeGreaterThan(0);
  expect(order[1]).toBeGreaterThan(order[0]!);
  expect(order[2]).toBeGreaterThan(order[1]!);
});
