import { expect, test } from 'vite-plus/test';
import { resolveServiceHeader } from './header-model.ts';

const base = {
  locale: 'en',
  title: 'Be-Music',
  homeHref: '/',
  accountHref: '/account',
  requestURL: '/?chart=1',
} as const;

test('orders optional actions and makes Settings replace Play without mutating input', () => {
  const input = {
    ...base,
    playHref: '/play',
    install: true,
    help: true,
    settings: true,
    settingsOpen: true,
    fullscreen: true,
    fullscreenActive: true,
  };
  const view = resolveServiceHeader(input);
  expect(view.actions.map((action) => action.key)).toEqual(['install', 'help', 'settings', 'fullscreen']);
  expect(view.actions[2]).toMatchObject({ expanded: true });
  expect(view.actions[3]).toMatchObject({ pressed: true, label: 'Exit full screen' });
  expect(input.playHref).toBe('/play');
  expect(resolveServiceHeader({ ...base, playHref: '/play' }).actions).toMatchObject([{ key: 'play', href: '/play' }]);
});

test('keeps unescaped account data for each renderer and localizes language links', () => {
  const view = resolveServiceHeader({
    ...base,
    locale: 'ja',
    accountNewTab: true,
    account: { handle: '', displayName: '<Alice & Bob>', anonymous: true },
  });
  expect(view.account).toMatchObject({
    label: '<Alice & Bob>',
    ariaLabel: '<Alice & Bob>',
    tooltip: '<Alice & Bob> (ゲスト)',
  });
  expect(view.account.menu.links).toMatchObject([
    { key: 'account-settings', label: 'アカウント設定', href: '/account', newTab: true },
  ]);
  expect(view.language.choices).toEqual([
    { locale: 'en', label: 'English', href: '/?chart=1&lang=en', current: false },
    { locale: 'ja', label: '日本語', href: '/?chart=1&lang=ja', current: true },
  ]);
});

test('puts the service links before Account settings, then Sign out', () => {
  const view = resolveServiceHeader({
    ...base,
    account: { handle: 'alice', displayName: 'Alice', anonymous: false },
    accountMenu: {
      links: [
        { kind: 'dashboard', label: 'Dashboard', href: '/dashboard' },
        { kind: 'registrations', label: 'Your registrations', href: '/studio/tracks' },
        { kind: 'player', label: 'Your page', href: 'https://scoreboard.example/players/alice', newTab: true },
        { kind: 'moderation', label: 'Moderation', href: '/admin' },
      ],
      signOut: { formAction: '/sign-out' },
    },
  });
  expect(view.account.menu.links.map((link) => [link.key, link.href, link.newTab])).toEqual([
    ['dashboard', '/dashboard', false],
    ['registrations', '/studio/tracks', false],
    ['player', 'https://scoreboard.example/players/alice', true],
    ['moderation', '/admin', false],
    ['account-settings', '/account', false],
  ]);
  expect(view.account.menu.links[0]?.iconHTML).toContain('lucide-layout-dashboard');
  expect(view.account.menu.links[1]?.iconHTML).toContain('lucide-folder-open');
  expect(view.account.menu.links[3]?.iconHTML).toContain('lucide-shield');
  expect(view.account.menu.signOut).toMatchObject({ label: 'Sign out', formAction: '/sign-out' });
  expect(view.account.menu.signOut?.iconHTML).toContain('lucide-log-out');
  const button = resolveServiceHeader({ ...base, accountMenu: { signOut: { button: true } } }).account.menu.signOut;
  expect(button).toMatchObject({ label: 'Sign out' });
  expect(button?.formAction).toBeUndefined();
  expect(resolveServiceHeader(base).account.menu.signOut).toBeUndefined();
});

test('keeps Dashboard on the configured service or preview site', () => {
  const account = { handle: 'alice', displayName: 'Alice', anonymous: false };
  const view = resolveServiceHeader({
    ...base,
    account,
    locale: 'ja',
    services: { current: 'play', origins: { dashboard: 'https://dashboard.example/' } },
    accountNewTab: true,
  });
  expect(view.account.menu.links[0]).toMatchObject({
    key: 'dashboard',
    label: 'ダッシュボード',
    href: 'https://dashboard.example/dashboard',
    newTab: true,
  });
  const preview = resolveServiceHeader({
    ...base,
    account,
    services: { current: 'registry', hostname: 'registry.preview.be-music.app' },
  });
  expect(preview.account.menu.links[0]?.href).toBe('https://preview.be-music.app/dashboard');
});
