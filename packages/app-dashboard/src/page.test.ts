import { describe, expect, test } from 'vite-plus/test';
import { escapeHTML, pickLocale, registryLink, renderDashboard as renderPage, serviceLinks } from './page.ts';

// Ignore template source indentation while preserving the existing markup/content assertions.
function renderDashboard(input: Parameters<typeof renderPage>[0]): string {
  return renderPage(input)
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/\s+>/g, '>')
    .replace(/>\s+([^<]*?)\s+</g, '>$1<');
}

describe('serviceLinks', () => {
  test('links the services of the same environment', () => {
    expect(serviceLinks('be-music.app')).toEqual({
      play: 'https://play.be-music.app/',
      scoreboard: 'https://scoreboard.be-music.app/',
    });
    expect(serviceLinks('preview.be-music.app').play).toBe('https://play.preview.be-music.app/');
    expect(registryLink('be-music.app')).toBe('https://registry.be-music.app/');
    expect(registryLink('preview.be-music.app')).toBe('https://registry.preview.be-music.app/');
  });
});

describe('pickLocale', () => {
  test('takes Japanese only when it comes first', () => {
    expect(pickLocale('ja,en-US;q=0.8')).toBe('ja');
    expect(pickLocale('ja-JP')).toBe('ja');
    expect(pickLocale('en-US,ja;q=0.5')).toBe('en');
    expect(pickLocale(null)).toBe('en');
  });
});

describe('renderDashboard', () => {
  test('shows who is signed in and links to the services', () => {
    const html = renderDashboard({
      account: { handle: 'alice', displayName: 'Alice', anonymous: false },
      hostname: 'be-music.app',
      locale: 'en',
    });
    expect(html).toContain('data-state="signed-in"');
    expect(html).toContain('>Alice</bdi>');
    expect(html).toContain('>@alice</p>');
    expect(html).toContain('href="https://play.be-music.app/"');
    expect(html).toContain('href="https://scoreboard.be-music.app/"');
    // Each service card's own link asks for the link colour, which its `no-underline` would otherwise leave out.
    expect(html.match(/data-card-link/g)).toHaveLength(3);
    expect(html).toContain('<form method="post" action="/sign-out">');
    expect(html).toContain('data-service-header="sign-out"');
    expect(html.split('<main')[1]!.split('</main>')[0]).not.toContain('action="/sign-out"');
  });

  test.each(['en', 'ja'] as const)('shows activity and service shortcuts for the current player in %s', (locale) => {
    const page = renderDashboard({
      account: { handle: 'alice', displayName: 'Alice', anonymous: false, avatarURL: '/avatar' },
      accountId: 'a1',
      hostname: 'be-music.app',
      locale,
    });
    const main = page.split('<main')[1]!.split('</main>')[0]!;
    expect(main).toContain('src="/avatar"');
    expect(main).toContain(locale === 'ja' ? 'プレイの記録' : 'Play history');
    expect(main).toContain(locale === 'ja' ? 'ライブラリと作品' : 'Library and releases');
    expect(main.match(/data-account-id="a1"/g)).toHaveLength(2);
    expect(main).not.toMatch(/コース|難易度表|courses|difficulty tables/i);
    expect(main.indexOf('data-scoreboard-summary')).toBeLessThan(main.indexOf('data-card-link'));
  });

  test("opens the header's account menu: the Scoreboard page, Account settings and Sign out", () => {
    const html = renderDashboard({
      account: { handle: 'alice', displayName: 'Alice', anonymous: false },
      hostname: 'be-music.app',
      locale: 'en',
    });
    const menu = html.slice(html.indexOf('id="account-menu"'), html.indexOf('</header>'));
    expect(menu).toContain('href="https://scoreboard.be-music.app/players/alice" data-account-menu="player"');
    expect(menu).toContain('>Scoreboard profile</a>');
    expect(menu).toContain('href="https://registry.be-music.app/artists/alice" data-account-menu="artist"');
    const profile = html.slice(html.indexOf('<main'), html.indexOf('data-card-link'));
    expect(profile).toContain('href="https://scoreboard.be-music.app/players/alice">Scoreboard profile</a>');
    expect(profile).toContain('href="https://registry.be-music.app/artists/alice">Registry profile</a>');
    expect(menu).toContain('href="/account" data-account-menu="account-settings"');
    expect(menu).toContain('<form method="post" action="/sign-out">');
    expect(menu.indexOf('/players/alice')).toBeLessThan(menu.indexOf('href="/account"'));
    expect(menu.indexOf('href="/account"')).toBeLessThan(menu.indexOf('data-service-header="sign-out"'));
    const signedOut = renderDashboard({ account: undefined, hostname: 'be-music.app', locale: 'en' });
    expect(signedOut).not.toContain('id="account-menu"');
    expect(signedOut).toContain('data-service-header="account" href="/sign-in"');
  });

  test('tells anonymous and signed-out visitors apart', () => {
    const anonymous = renderDashboard({
      account: { handle: 'x1', displayName: 'x1', anonymous: true },
      providers: { google: true, discord: true },
      hostname: 'preview.be-music.app',
      locale: 'ja',
    });
    expect(anonymous).toContain('data-state="anonymous"');
    expect(anonymous).toContain('lang="ja"');
    expect(anonymous).toContain('data-service-header="sign-out"');
    expect(anonymous).toContain('ログアウト');
    expect(anonymous).toContain('ゲスト');
    expect(anonymous).toContain('パスキーを追加するか');
    expect(anonymous).toContain('href="/account">アカウント設定を開く</a>');
    expect(anonymous).toContain('/players/x1');
    expect(anonymous).not.toContain('/artists/x1');
    const signedOut = renderDashboard({ account: undefined, hostname: 'be-music.app', locale: 'en' });
    expect(signedOut).toContain('data-state="signed-out"');
    expect(signedOut).not.toContain('/sign-out');
    expect(signedOut).not.toContain('>Play now</a>');
    expect(anonymous).toContain('>プレイする</a>');
  });

  test('keeps the skip target and localized service navigation', () => {
    const html = renderDashboard({
      account: undefined,
      hostname: 'preview.be-music.app',
      locale: 'ja',
      showDonateLink: true,
    });
    expect(html).toContain('href="#main"');
    expect(html).toContain('id="main"');
    expect(html).toContain('aria-label="サービス"');
    expect(html).toContain('href="https://donate.preview.be-music.app/"');
    expect(html.split('</main>')[0]).not.toContain('https://donate.');
    const footer = html.slice(html.lastIndexOf('<footer'));
    expect(footer).toContain(
      '<p lang="ja">パブリックベータのため、やむを得ない事情により、スコアや登録データを削除する場合があります。</p>',
    );
    expect(footer).toContain('<nav class="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="サービス">');
    expect(footer).toContain('<span aria-current="page">Dashboard</span>');
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" data-service="play" href="https://play.preview.be-music.app/">Play</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" data-service="scoreboard" href="https://scoreboard.preview.be-music.app/">Scoreboard</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" data-service="registry" href="https://registry.preview.be-music.app/">Registry</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" href="/">Be-Music について</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" href="https://donate.preview.be-music.app/">寄付</a>',
    );
    expect(footer).toContain('<p>© 2026 Be-Music Dev Team · MIT License</p>');
    expect(html).not.toContain('>Dashboard</a>');
    expect(html).toContain('>Be-Music Dashboard</a><span class="badge" data-variant="outline">Beta</span>');
    expect(html).not.toContain('>beta</span>');
    expect(html.slice(html.lastIndexOf('<footer'))).not.toContain('>Beta</span>');
    expect(html.slice(html.indexOf('<main'), html.indexOf('</main>'))).toContain(
      'href="/sign-in">新規登録・ログイン</a>',
    );
  });

  test('hides Donate unless explicitly enabled', () => {
    for (const showDonateLink of [undefined, false]) {
      const html = renderDashboard({ account: undefined, hostname: 'be-music.app', locale: 'en', showDonateLink });
      expect(html).not.toContain('https://donate.');
      expect(html).toContain('>Be-Music Dashboard</a><span class="badge" data-variant="outline">Beta</span>');
      const footer = html.slice(html.lastIndexOf('<footer'));
      expect(footer).toContain(
        '<p lang="en">Because Be-Music is in Public Beta, unavoidable circumstances may require us to delete scores and account data.</p>',
      );
      expect(footer).toContain('<nav class="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Services">');
      expect(footer).toContain('<span aria-current="page">Dashboard</span>');
      expect(footer).toContain(
        '<a class="underline underline-offset-4 hover:text-foreground" data-service="play" href="https://play.be-music.app/">Play</a>',
      );
      expect(footer).toContain(
        '<a class="underline underline-offset-4 hover:text-foreground" data-service="scoreboard" href="https://scoreboard.be-music.app/">Scoreboard</a>',
      );
      expect(footer).toContain(
        '<a class="underline underline-offset-4 hover:text-foreground" data-service="registry" href="https://registry.be-music.app/">Registry</a>',
      );
      expect(footer).toContain(
        '<a class="underline underline-offset-4 hover:text-foreground" href="/">About Be-Music</a>',
      );
      expect(footer).toContain('<p>© 2026 Be-Music Dev Team · MIT License</p>');
    }
  });

  test('escapes the display name', () => {
    const html = renderDashboard({
      account: { handle: 'a', displayName: '<script>x</script>', anonymous: false },
      hostname: 'be-music.app',
      locale: 'en',
    });
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('escapeHTML', () => {
  test('escapes markup and quotes', () => {
    expect(escapeHTML(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
});

test('includes stable build information in the dashboard footer', () => {
  const page = renderDashboard({
    account: undefined,
    hostname: 'be-music.app',
    locale: 'en',
    buildInfo: { builtAt: '2026-10-20T08:00:00Z', revision: '0123456789abcdef' },
  });
  expect(page.split('</main>')[1]).toContain('2026-10-20 08:00:00 UTC');
  expect(page).toContain('title="0123456789abcdef"');
  expect(page).toContain('Initial Release');
  expect(page).toContain('v0.5.1');
});
