import { expect, test } from 'vite-plus/test';
import { html } from 'lit';
import { html as serverHTML, renderHTML, popoverTemplate as serverPopoverTemplate } from './server.ts';
import { authButtonTemplate, authPanelTemplate } from './auth-template.ts';
import { accountIdentityTemplate, avatarTemplate } from './account-identity-template.ts';
import { resolveAccountIdentity } from './account-model.ts';
import {
  serviceSwitcherTemplate,
  languageLinksTemplate,
  languageMenuTemplate,
  popoverTemplate,
} from './popover-template.ts';

const compact = (value: unknown) => renderHTML(value).replace(/\s+/g, ' ').replace(/\s+>/g, '>');
const account = { handle: 'alice', displayName: 'Alice', anonymous: false, avatarURL: '/avatar' };
const choices = [
  { locale: 'en', current: true, href: '/lang/en?next=%2F%3Fa%3D1' },
  { locale: 'ja', current: false, href: '/lang/ja?next=%2F%3Fa%3D1' },
] as const;

test('auth actions escape caller text and emit one app-independent intent', () => {
  const output = compact(
    authButtonTemplate({ action: 'google"<script>', method: 'google', label: '<img src=x>', variant: 'outline' }),
  );
  expect(output).toContain('data-auth-action="google&quot;&lt;script&gt;"');
  expect(output).toContain('&lt;img src=x&gt;');
  expect(output).not.toContain('<script>');
  expect(output).not.toContain('<img');
  expect(output).toContain('<svg');
  expect(output).toContain('data-variant="outline"');
  const submit = compact(authButtonTemplate({ type: 'submit', label: 'Create', method: 'passkey' }));
  expect(submit).toContain('type="submit"');
  expect(submit).not.toContain('disabled');
  const linked = compact(authButtonTemplate({ method: 'google', label: 'Google (linked)', disabled: true }));
  expect(linked).toMatch(/<button[^>]* disabled/);
  expect(linked).not.toContain('data-auth-action=');
  expect(submit).not.toContain('data-auth-action=');
  expect(submit).not.toContain('data-variant=');
});

test('auth panels share localized providers, fallback status, and action intents', () => {
  const signIn = compact(authPanelTemplate({ id: 'login', locale: 'en', mode: 'sign-in' }));
  expect(signIn).toContain('id="login-title"');
  expect(signIn).toContain('data-auth-action="sign-in"');
  expect(signIn).toContain('data-auth-action="sign-in-google"');
  expect(signIn).toContain('data-auth-action="sign-in-discord"');
  expect(signIn).toContain('Use the same account across all Be-Music services.');
  expect(signIn).toMatch(/Don’t have an account\?.*?data-auth-action="open-sign-up"[^>]*>\s*Sign up\s*<\/button>/s);
  const japanese = compact(authPanelTemplate({ id: 'login', locale: 'ja', mode: 'sign-in' }));
  expect(japanese).toContain('Be-Music の共通アカウントでログインできます。');
  expect(japanese).toMatch(
    /アカウントをお持ちでない方は.*?data-auth-action="open-sign-up"[^>]*>\s*新規登録\s*<\/button>/s,
  );
  expect(signIn).toContain('data-auth-action="close"');
  expect(signIn).toContain('Sign in with a passkey');
  expect(signIn).toContain('<be-music-status');
  expect(signIn).toContain('data-auth-status role="status" hidden');
  // The close button's form sends nothing: it only closes the dialog.
  expect(signIn.match(/<form[^>]*>/g)).toEqual(['<form method="dialog" data-dialog-close>']);
  expect(signIn).toMatch(/data-dialog-close>.*?aria-label="Cancel"/s);
  const signUp = compact(authPanelTemplate({ id: 'register', locale: 'ja', mode: 'sign-up' }));
  expect(signUp).toMatch(
    /新規登録.*?プレイ記録を保存.*?ランキングに参加.*?パスキーで登録.*?メールアドレスは不要です。.*?Google で登録/s,
  );
  expect(signUp).toMatch(/アカウントをお持ちの方は.*?data-auth-action="open-sign-in"[^>]*>\s*ログイン/s);
  const english = compact(authPanelTemplate({ id: 'register', locale: 'en', mode: 'sign-up' }));
  expect(english).toMatch(
    /Sign up.*?save your play history.*?Sign up with a passkey.*?No email address required.*?Sign up with Google.*?Sign up with Discord/s,
  );
  expect(english).toMatch(/Already have an account\?.*?data-auth-action="open-sign-in"[^>]*>\s*Sign in/s);
  const keep = compact(authPanelTemplate({ id: 'keep', locale: 'en', mode: 'keep' }));
  expect(keep).not.toContain('open-sign-in');
  expect(keep).not.toContain('No email address required');
  expect(signUp).toContain('Google で登録');
  expect(signUp).toContain('Discord で登録');
  expect(signUp).toContain('data-auth-action="sign-up"');
  expect(signUp).toContain('パスキーで登録');
  // Accounts asks for the handle and the name, so the panel collects nothing it could not pass on.
  expect(signUp).not.toContain('<input');
  expect(compact(authPanelTemplate({ id: 'keep', locale: 'en', mode: 'keep' }))).toContain('Add a sign-in method');
  expect(compact(authPanelTemplate({ id: 'keep', locale: 'ja', mode: 'keep' }))).toContain('ログイン方法を追加');
});

test('identity decisions agree for named, anonymous, and handle-less accounts', () => {
  expect(resolveAccountIdentity(account, 'en')).toEqual({
    label: '@alice',
    ariaLabel: 'Account of @alice',
    tooltip: '@alice',
    guest: 'guest',
  });
  expect(resolveAccountIdentity({ ...account, anonymous: true }, 'ja')).toMatchObject({
    tooltip: '@alice (ゲスト)',
    ariaLabel: '@alice のアカウント',
  });
  expect(resolveAccountIdentity({ ...account, handle: '' }, 'en')).toMatchObject({
    label: 'Alice',
    ariaLabel: 'Alice',
  });
});

test('avatars are always round, cropped squares with lazy decorative defaults and an optional accessible name', () => {
  expect(compact(avatarTemplate({ size: 24 }))).toBe('');
  const decorative = compact(avatarTemplate({ src: '/avatar?a=1&b=2', size: 24 }));
  expect(decorative).toContain('src="/avatar?a=1&amp;b=2"');
  expect(decorative).toContain('width="24" height="24"');
  expect(decorative).toContain('alt="" loading="lazy" decoding="async"');
  expect(decorative).toContain('<span class="avatar bg-muted" style="inline-size:24px;block-size:24px"><img');
  const preview = compact(avatarTemplate({ src: '/avatar', size: 96, className: 'size-24', alt: '"Your avatar"' }));
  expect(preview).toContain('alt="&quot;Your avatar&quot;"');
  expect(preview).toContain('class="avatar bg-muted size-24"');
  expect(preview).not.toContain('rounded-lg');
});

test('compact and detailed identities retain escaping and anonymous presentation', () => {
  const unsafe = { ...account, displayName: '<img src=x>', handle: '"user"', anonymous: true };
  const detail = compact(accountIdentityTemplate({ account: unsafe, locale: 'ja' }));
  expect(detail).toContain('&lt;img src=x&gt;');
  expect(detail).not.toContain('<img src=x>');
  expect(detail).toContain('ゲスト');
  expect(detail).toContain('@&quot;user&quot;');
  expect(detail).toContain('width="40"');
  expect(compact(accountIdentityTemplate({ account, locale: 'en', showAvatar: false }))).not.toContain('<img');
  const small = compact(accountIdentityTemplate({ account, locale: 'en', variant: 'compact' }));
  expect(small).toContain('width="24"');
  expect(small).not.toContain('@alice');
  expect(
    compact(
      accountIdentityTemplate({ account: { ...account, avatarURL: undefined }, locale: 'en', variant: 'compact' }),
    ),
  ).toContain('lucide-circle-user');
  expect(small).not.toContain('data-account-identity');
});

test('popover frame owns native semantics and responsive anchoring without client transport', () => {
  const output = compact(
    popoverTemplate({
      id: 'rules',
      label: 'Rules "menu"',
      title: 'Pick rules',
      trigger: html`<span>LR2</span>`,
      content: html`<a href="/rules/lr2">LR2</a>`,
      width: 'w-72',
    }),
  );
  expect(output).toContain('popovertarget="rules"');
  expect(output).toContain('aria-label="Rules &quot;menu&quot;"');
  expect(output).toContain('id="rules" popover="auto"');
  expect(output).toContain('anchor-name:--rules');
  expect(output).toContain('position-anchor:--rules');
  expect(output).toContain('position-try-fallbacks:flip-inline,--header-menu-span');
  expect(output).toContain('w-72');
  expect(output).toContain('href="/rules/lr2"');
  expect(output).not.toContain('<script');
});

test('popover button is a quiet small button unless a list row asks for an outlined icon', () => {
  const header = compact(popoverTemplate({ id: 'a', label: 'A', trigger: 'A', content: 'A' }));
  expect(header).toContain('data-size="sm" data-variant="ghost"');
  const row = compact(
    popoverTemplate({
      id: 'b',
      label: 'B',
      trigger: 'B',
      content: 'B',
      buttonSize: 'icon',
      buttonVariant: 'outline',
    }),
  );
  expect(row).toContain('data-size="icon" data-variant="outline"');
});

test('language picker preserves caller URL policy and marks only the current locale', () => {
  const output = compact(languageMenuTemplate({ label: 'Language: English', choices }));
  expect(output).toContain('popovertarget="language-menu"');
  expect(output).toContain('aria-label="Language: English"');
  expect(output.match(/aria-current="true"/g)).toHaveLength(1);
  expect(output).toContain('href="/lang/ja?next=%2F%3Fa%3D1"');
  expect(output).toContain('lang="ja" hreflang="ja"');
  expect(output).toContain('日本語');
  const links = compact(languageLinksTemplate([{ ...choices[1], current: true, label: '<script>' }]));
  expect(links).toContain('&lt;script&gt;');
  expect(links).not.toContain('<script>');
  expect(links).not.toContain('<button');
});

test('server popovers accept server-only fragments through their rendering adapter', () => {
  const output = compact(
    serverPopoverTemplate({
      id: 'menu',
      label: 'Menu',
      trigger: serverHTML`<span>${'<button>'}</span>`,
      content: serverHTML`<p>${'<script>'}</p>`,
    }),
  );
  expect(output).toContain('&lt;button&gt;');
  expect(output).toContain('<p>&lt;script&gt;</p>');
  expect(output).not.toContain('<script>');
  expect(output).not.toContain('<!--lit-');
});

test('service switcher uses configured destinations and preview siblings with localized descriptions', () => {
  const menu = compact(
    serviceSwitcherTemplate({
      locale: 'ja',
      hostname: 'registry.preview.be-music.app',
      current: 'registry',
      origins: { play: 'https://player.example/' },
    }),
  );
  expect(menu).toContain('popovertarget="service-switcher"');
  expect(menu).toContain('▶︎');
  expect(menu).toContain('href="https://player.example/"');
  expect(menu).toContain('href="https://registry.preview.be-music.app/" aria-current="true"');
  expect(menu).toContain('href="https://preview.be-music.app/dashboard"');
  expect(menu).toContain('href="https://scoreboard.preview.be-music.app/"');
  expect(menu).toContain('アカウント設定を管理する');
  expect(menu).toContain('ブラウザで BMS をプレイする');
  const english = compact(serviceSwitcherTemplate({ locale: 'en' }));
  expect(english).toContain('Switch services');
  expect(english).toContain('Manage your account settings');
  expect(english).toContain('Compare scores on the leaderboards');
});
