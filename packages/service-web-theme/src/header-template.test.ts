import { html } from 'lit';
import { render } from '@lit-labs/ssr';
import { collectResultSync } from '@lit-labs/ssr/lib/render-result.js';
import { expect, test } from 'vite-plus/test';
import { serviceHeaderTemplate } from './header-template.ts';
import { notificationBellTemplate } from './notification-bell-template.ts';

test('escapes client text and attributes while retaining only fixed icon markup as HTML', () => {
  const result = collectResultSync(
    render(
      html`${serviceHeaderTemplate({ locale: 'en', title: '<Be-Music>', homeHref: '/?a=1&b=2', accountHref: '/account', account: { handle: '"Alice" <script>', displayName: 'Alice', anonymous: false, avatarURL: '/avatar?a=1&b=2' }, accountNewTab: true, requestURL: '/', settings: true, settingsOpen: true })}`,
    ),
  );
  expect(result).toContain('&lt;Be-Music&gt;');
  expect(result).not.toContain('<script>');
  expect(result).toContain('data-tooltip="@&quot;Alice&quot; &lt;script&gt;"');
  expect(result).toContain('href="/?a=1&amp;b=2"');
  expect(result).toContain('target="_blank"');
  expect(result).toContain('rel="noopener"');
  expect(result).toContain('aria-expanded="true"');
  expect(result).toContain('<svg class="lucide lucide-settings"');
});

test('the bell counts the unread notifications in words and in figures, up to 99', () => {
  const bell = (locale: 'en' | 'ja', unread: number, current = false) =>
    collectResultSync(render(notificationBellTemplate(locale, { href: '/notifications', unread, current })));
  expect(bell('en', 0)).toContain('aria-label="Notifications"');
  expect(bell('en', 0)).not.toContain('bg-destructive');
  expect(bell('en', 0)).not.toContain('aria-current');
  expect(bell('en', 3, true)).toMatch(/aria-label="Notifications \(3 unread\)"[^]*aria-current="page"/);
  expect(bell('ja', 100)).toMatch(/aria-label="通知（未読 99\+ 件）"[^]*99\+/);
});

test('the bell opens the latest notifications in place, and is a plain link on their own page', () => {
  const bell = (current: boolean) =>
    collectResultSync(render(notificationBellTemplate('ja', { href: '/notifications', unread: 1, current })));
  expect(bell(false)).toContain('popovertarget="notifications-menu"');
  expect(bell(false)).toContain('<be-music-notification-list locale="ja">');
  // The way to every notification does not wait for the script.
  expect(bell(false)).toContain('href="/notifications"');
  expect(bell(true)).not.toContain('popover');
});
