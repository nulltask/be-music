import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vite-plus/test';
import { renderServiceHeader as renderHeader } from './server.ts';

// Source formatting is not part of the rendered header's contract.
const renderServiceHeader = (input: Parameters<typeof renderHeader>[0]) =>
  renderHeader(input)
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/\s+>/g, '>')
    .replace(/>\s*Sign in\s*<\/a>/g, '>Sign in</a>');

describe('renderServiceHeader', () => {
  test('shortens the Registry title on phones, where the whole name does not fit on one line', () => {
    const header = renderServiceHeader({
      locale: 'ja',
      title: 'Be-Music Registry',
      services: { hostname: 'registry.be-music.app', current: 'registry' },
      homeHref: '/',
      accountHref: '/account',
      requestURL: 'https://registry.be-music.app/',
    });
    expect(header).toMatch(
      /<a class="[^"]*whitespace-nowrap[^"]*" href="\/"><span class="max-\[430px\]:sr-only">Be-Music <\/span>Registry<\/a>/,
    );
  });

  test('keeps the brand fixed and trails the Scoreboard: account, Play, then language', () => {
    const html = renderServiceHeader({
      locale: 'ja',
      title: 'Be-Music Dashboard',
      homeHref: '/',
      playHref: 'https://play.be-music.app/',
      accountHref: '/account',
      account: {
        handle: 'alice',
        displayName: 'Alice',
        anonymous: false,
        avatarURL: 'https://accounts.be-music.app/profiles/alice/avatar?v=g',
      },
      requestURL: 'https://be-music.app/',
    });
    expect(html).toContain('class="mx-auto flex max-w-5xl items-center gap-x-3 px-4 py-2.5 sm:gap-x-6"');
    expect(html).toContain('>Be-Music Dashboard</a><span class="badge" data-variant="outline">Beta</span>');
    expect(html).not.toContain('>beta</span>');
    expect(html).not.toContain('ダッシュボード');
    expect(html).not.toContain('data-service-header="settings"');
    expect(html).not.toContain('data-service-header="fullscreen"');
    expect(html).toContain('class="ms-auto flex items-center gap-1 whitespace-nowrap sm:gap-2"');
    const account = html.indexOf('aria-label="@alice のアカウント"');
    const play = html.lastIndexOf('href="https://play.be-music.app/"');
    const language = html.indexOf('popovertarget="language-menu"');
    expect(account).toBeGreaterThan(-1);
    expect(account).toBeLessThan(play);
    expect(play).toBeLessThan(language);

    expect(html).toContain(
      '<span class="avatar bg-muted" style="inline-size:24px;block-size:24px"><img src="https://accounts.be-music.app/profiles/alice/avatar?v=g"',
    );
    // The avatar stands alone: the handle is in the tooltip, and the name is in the menu it opens.
    const trigger = html.slice(html.indexOf('popovertarget="account-menu"'), html.indexOf('id="account-menu"'));
    expect(trigger).toContain('aria-label="@alice のアカウント" data-tooltip="@alice" data-side="bottom"');
    expect(trigger).not.toMatch(/>\s*@alice/);
    expect(trigger).toContain('class="lucide lucide-chevron-down"');
    expect(trigger).not.toContain('>Alice</span>');
    expect(html).not.toContain('data-service-header="account"');

    // Below `md` the Play link is only an icon, so it names itself in a tooltip there.
    expect(html).toMatch(
      /class="btn md:before:hidden md:after:hidden"\s+data-size="sm"\s+href="https:\/\/play\.be-music\.app\/"\s+data-tooltip="プレイ"\s+data-side="bottom"\s+aria-label="プレイ"/,
    );
    expect(html).not.toContain('title="ブラウザでプレイ"');
    // The service switcher and the language menu are icons alone too.
    const tooltipOf = (target: string) =>
      new RegExp(`popovertarget="${target}"[^>]*data-tooltip="([^"]+)"`).exec(html)?.[1];
    expect(tooltipOf('service-switcher')).toBe('サービスを切り替える');
    expect(tooltipOf('language-menu')).toBe('言語: 日本語');
    expect(html).toContain('class="lucide lucide-play"');
    expect(html).toContain('M5 5a2 2 0 0 1 3.008-1.728');
    expect(html).toContain('<span class="hidden md:inline">プレイ</span>');
    expect(html).not.toContain('aria-label="ブラウザでプレイ"');

    expect(html).toContain('class="relative"');
    expect(html).toContain('class="lucide lucide-languages"');
    expect(html).not.toContain('data-tooltip="言語"');
    expect(html).not.toContain('title="言語"');
    expect(html).toContain('[&amp;&gt;svg]:size-4 text-muted-foreground');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('href="/?lang=en"');
    expect(html).toContain('position-area:block-end span-inline-start');
    expect(html).not.toContain('span-inline-end');
  });

  test('offers sign-in when signed out and marks a guest', () => {
    const signedOut = renderServiceHeader({
      locale: 'en',
      title: 'Be-Music Accounts',
      homeHref: '/account',
      accountHref: '/sign-in',
      requestURL: '/sign-in',
    });
    expect(signedOut).toContain('>Be-Music Accounts</a><span class="badge" data-variant="outline">Beta</span>');
    expect(signedOut).toContain(
      'class="btn" data-size="sm" data-variant="ghost" data-service-header="account" href="/sign-in">Sign in</a>',
    );
    expect(signedOut).not.toMatch(/<(?:a|button)[^>]*data-variant="outline"/);
    expect(signedOut).not.toContain('class="account-chip"');
    const guest = renderServiceHeader({
      locale: 'en',
      title: 'Be-Music Accounts',
      homeHref: '/account',
      playHref: 'https://play.example/',
      accountHref: '/account',
      account: { handle: 'x1', displayName: '<x>', anonymous: true, avatarURL: '/profiles/x1/avatar?v=g' },
      requestURL: '/account',
    });
    expect(guest).toContain('data-tooltip="@x1 (guest)"');
    const guestTrigger = guest.slice(guest.indexOf('popovertarget="account-menu"'), guest.indexOf('id="account-menu"'));
    expect(guestTrigger).not.toContain('>@x1</span>');
    expect(guestTrigger).not.toContain('>&lt;x&gt;</span>');
    expect(guest).toContain(
      '<span class="truncate font-medium">&lt;x&gt;</span><span class="badge" data-variant="outline">guest</span>',
    );
    expect(guest).toContain('src="/profiles/x1/avatar?v=g"');
    expect(guest).not.toContain('<x>');
    expect(guest.indexOf('aria-label="Account of @x1"')).toBeLessThan(guest.indexOf('href="https://play.example/"'));
    expect(guest.indexOf('href="https://play.example/"')).toBeLessThan(guest.indexOf('popovertarget="language-menu"'));
  });

  test('puts Settings in the Play slot and leaves the Play link out', () => {
    const html = renderServiceHeader({
      locale: 'ja',
      title: 'Be-Music Play',
      homeHref: '/',
      playHref: 'https://play.be-music.app/',
      settings: true,
      accountHref: '#sign-in',
      requestURL: '/',
    });
    expect(html).toContain('>Be-Music Play</a><span class="badge" data-variant="outline">Beta</span>');
    expect(html.match(/<span class="badge"/g)).toHaveLength(1);
    expect(html).toContain(
      'data-service-header="settings" data-tooltip="設定" data-side="bottom" aria-label="設定" aria-expanded="false"',
    );
    expect(html).toContain('class="lucide lucide-settings"');
    expect(html).not.toContain('<span class="hidden md:inline">設定</span>');
    expect(html).not.toContain('title="デバッグメニュー"');
    expect(html.slice(html.indexOf('data-service-header="account"'))).not.toContain(
      'href="https://play.be-music.app/"',
    );
    expect(html).not.toContain('aria-label="プレイ"');
    const account = html.indexOf('data-service-header="account"');
    const settings = html.indexOf('data-service-header="settings"');
    const language = html.indexOf('popovertarget="language-menu"');
    expect(account).toBeGreaterThan(-1);
    expect(account).toBeLessThan(settings);
    expect(settings).toBeLessThan(language);
    expect(html).not.toContain('data-service-header="fullscreen"');
  });

  test('adds an Install button in front of Help only while asked', () => {
    const base = {
      locale: 'en',
      title: 'Be-Music Play',
      homeHref: '/',
      help: true,
      settings: true,
      accountHref: '#sign-in',
      requestURL: '/',
    } as const;
    expect(renderServiceHeader(base)).not.toContain('data-service-header="install"');
    const html = renderServiceHeader({ ...base, install: true });
    expect(html).toContain(
      'data-service-header="install" data-tooltip="Install" data-side="bottom" aria-label="Install"',
    );
    expect(html).toContain('class="lucide lucide-download"');
    expect(html.indexOf('data-service-header="install"')).toBeLessThan(html.indexOf('data-service-header="help"'));
    expect(renderServiceHeader({ ...base, locale: 'ja', install: true })).toContain('aria-label="インストール"');
  });

  test('adds a Help button in front of Settings only when asked', () => {
    const base = {
      locale: 'en',
      title: 'Be-Music Play',
      homeHref: '/',
      settings: true,
      accountHref: '#sign-in',
      requestURL: '/',
    } as const;
    expect(renderServiceHeader(base)).not.toContain('data-service-header="help"');
    const html = renderServiceHeader({ ...base, help: true });
    expect(html).toContain(
      'data-service-header="help" aria-haspopup="dialog" aria-controls="help-modal" data-tooltip="Help" data-side="bottom" aria-label="Help"',
    );
    expect(html).toContain('class="lucide lucide-circle-help"');
    expect(html).not.toContain('md:inline">Help');
    expect(html.indexOf('data-service-header="account"')).toBeLessThan(html.indexOf('data-service-header="help"'));
    expect(html.indexOf('data-service-header="help"')).toBeLessThan(html.indexOf('data-service-header="settings"'));
    expect(renderServiceHeader({ ...base, locale: 'ja', help: true })).toContain('aria-label="ヘルプ"');
  });

  test('adds a fullscreen button beside Settings only when asked', () => {
    const windowed = renderServiceHeader({
      locale: 'en',
      title: 'Be-Music Play',
      homeHref: '/',
      settings: true,
      fullscreen: true,
      accountHref: '#sign-in',
      requestURL: '/',
    });
    expect(windowed).toContain(
      'data-service-header="fullscreen" data-tooltip="Full screen" data-side="bottom" aria-label="Full screen" aria-pressed="false"',
    );
    expect(windowed).toContain('class="lucide lucide-maximize"');
    expect(windowed).not.toContain('md:inline">Full screen');
    expect(windowed).not.toContain('lucide-minimize');
    expect(windowed).not.toContain('aria-label="Play"');
    const settings = windowed.indexOf('data-service-header="settings"');
    const fullscreen = windowed.indexOf('data-service-header="fullscreen"');
    const language = windowed.indexOf('popovertarget="language-menu"');
    expect(settings).toBeGreaterThan(-1);
    expect(settings).toBeLessThan(fullscreen);
    expect(fullscreen).toBeLessThan(language);

    const active = renderServiceHeader({
      locale: 'ja',
      title: 'Be-Music Play',
      homeHref: '/',
      settings: true,
      fullscreen: true,
      fullscreenActive: true,
      accountHref: '#sign-in',
      requestURL: '/',
    });
    expect(active).toContain(
      'data-service-header="fullscreen" data-tooltip="フルスクリーン解除" data-side="bottom" aria-label="フルスクリーン解除" aria-pressed="true"',
    );
    expect(active).toContain('class="lucide lucide-minimize"');
    expect(active).not.toContain('md:inline">フルスクリーン解除');
    expect(active).not.toContain('lucide-maximize');
    expect(active).toContain('>Be-Music Play</a><span class="badge" data-variant="outline">Beta</span>');
    expect(active.match(/<span class="badge"/g)).toHaveLength(1);
    expect(active).toContain('class="mx-auto flex max-w-5xl items-center gap-x-3 px-4 py-2.5 sm:gap-x-6"');
  });

  test('spans the viewport when asked and keeps the centered column otherwise', () => {
    const spanned = renderServiceHeader({
      locale: 'en',
      title: 'Be-Music Play',
      homeHref: '/',
      settings: true,
      fullscreen: true,
      spanViewport: true,
      accountHref: '#sign-in',
      requestURL: '/',
    });
    expect(spanned).toContain('class="flex items-center gap-x-3 px-4 py-2.5 sm:gap-x-6"');
    expect(spanned).not.toContain('max-w-5xl');
    expect(spanned).not.toContain('mx-auto');
    expect(spanned).toContain('data-service-header="settings"');
    expect(spanned).toContain('data-service-header="fullscreen"');
  });
});

test('header account, Play and language controls do not sink when pressed', () => {
  const css = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');
  const rule = /header nav :is\(a, button\)\.btn:active\s*\{([^}]*)\}/.exec(css);
  expect(rule?.[1]).toMatch(/translate:\s*none;/);
  expect(rule?.[1]).not.toMatch(/outline|box-shadow|scale|transform/);
});

test('a header still reading the account shows a placeholder in its box, never "Sign in" and never a link', () => {
  const html = renderServiceHeader({
    locale: 'en',
    title: 'Be-Music Play',
    homeHref: '/',
    accountHref: '#sign-in',
    account: { handle: 'alice', displayName: 'Alice', anonymous: false },
    accountLoading: true,
    requestURL: '/',
  });
  expect(html).not.toContain('Sign in');
  expect(html).not.toContain('@alice');
  expect(html).not.toContain('data-service-header="account"');
  expect(html).toContain(
    'class="btn pointer-events-none" data-size="sm" data-variant="ghost" data-service-header="account-loading"',
  );
  expect(html).toContain('role="status" aria-busy="true"');
  expect(html).toContain('<span class="be-music-skeleton-label">Checking account…</span>');
  expect(html).toContain('data-shape="circle" style="inline-size:24px;block-size:24px"');
  expect(html).not.toContain('data-shape="line"');
  expect(html).toContain('class="lucide lucide-chevron-down"');
  const ja = renderServiceHeader({
    locale: 'ja',
    title: 'Be-Music Play',
    homeHref: '/',
    accountHref: '#sign-in',
    accountLoading: true,
    requestURL: '/',
  });
  expect(ja).toContain('アカウントを確認しています…');
  expect(ja).not.toContain('ログイン');
});

test('opens a menu for a signed-in account: service links, Account settings, then Sign out', () => {
  const account = { handle: 'alice', displayName: 'Alice', anonymous: false };
  const html = renderServiceHeader({
    locale: 'en',
    title: 'Be-Music Registry',
    homeHref: '/',
    accountHref: '/api/auth/manage',
    account,
    accountMenu: {
      links: [
        { kind: 'registrations', label: 'Your registrations', href: '/studio/tracks' },
        { kind: 'settings', label: 'Profile and Teams', href: '/settings' },
      ],
      signOut: { formAction: '/api/auth/sign-out?returnTo=%2F' },
    },
    requestURL: '/',
  });
  const menu = html.slice(html.indexOf('id="account-menu"'));
  expect(menu).toContain('data-account-identity');
  const order = [
    'href="/studio/tracks"',
    'href="/settings"',
    '<hr',
    'href="/api/auth/manage"',
    'data-service-header="sign-out"',
  ];
  const positions = order.map((needle) => menu.indexOf(needle));
  expect(positions.every((position) => position > -1)).toBe(true);
  expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  expect(menu).toContain('<form method="post" action="/api/auth/sign-out?returnTo=%2F">');
  expect(menu).toMatch(
    /<button type="submit"[^>]*data-service-header="sign-out"><span[^>]*><svg class="lucide lucide-log-out"/,
  );
  expect(menu).toContain('lucide-folder-open');
  expect(menu).toContain('lucide-user-cog');
  expect(menu).not.toContain('target="_blank"');

  // A page that signs out in place gets a button to handle; a service without its own links still offers the Account.
  const inPlace = renderServiceHeader({
    locale: 'ja',
    title: 'Be-Music Play',
    homeHref: '/',
    accountHref: '/api/auth/manage',
    accountNewTab: true,
    account,
    accountMenu: { signOut: { button: true } },
    requestURL: '/',
  });
  expect(inPlace).toContain(
    'href="/api/auth/manage" data-account-menu="account-settings" target="_blank" rel="noopener"',
  );
  expect(inPlace).toMatch(/<button type="button"[^>]*data-service-header="sign-out">/);
  expect(inPlace).toContain('ログアウト');
  expect(inPlace).not.toContain('<form');
  const plain = renderServiceHeader({
    locale: 'en',
    title: 'T',
    homeHref: '/',
    accountHref: '/account',
    account,
    requestURL: '/',
  });
  expect(plain).not.toContain('<hr');
  expect(plain).toContain('data-account-menu="account-settings"');
  expect(plain).not.toContain('data-service-header="sign-out"');
});
