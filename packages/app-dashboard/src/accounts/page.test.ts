import { describe, expect, test } from 'vite-plus/test';
import { accountNotice, renderAccountPage as renderPage, renderWelcomePage } from './page.ts';

// Ignore template source indentation while preserving the existing markup/content assertions.
function renderAccountPage(input: Parameters<typeof renderPage>[0]): string {
  return renderPage(input)
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .replace(/\s+>/g, '>')
    .replace(/>\s+([^<]*?)\s+</g, '>$1<');
}

function buttonHTML(page: string, action: string): string {
  const button = page.match(new RegExp(`<button[^>]*data-auth-action="${action}"[^>]*>[\\s\\S]*?</button>`));
  expect(button, action).not.toBeNull();
  return button![0];
}
describe('Accounts page', () => {
  const input = { signedIn: false, anonymous: false, name: '', login: true, discord: false, google: false };
  test('only offers configured providers and a guest account when signed out', () => {
    const page = renderAccountPage(input);
    expect(page).toContain('data-auth-action="passkey"');
    expect(page).toContain('data-auth-action="guest"');
    expect(page).not.toContain('data-auth-action="discord"');
    expect(renderAccountPage({ ...input, google: true })).toContain('data-auth-action="google"');
  });
  test.each(['en', 'ja'] as const)('separates registration, sign-in and guest access in %s', (locale) => {
    const page = renderAccountPage({ ...input, locale, google: true, discord: true });
    const [register, login] = page.split('id="login-panel"');
    expect(buttonHTML(register, 'passkey-start')).toContain(
      locale === 'ja' ? 'パスキーで新規登録' : 'Sign up with a passkey',
    );
    expect(buttonHTML(login, 'passkey')).toContain(locale === 'ja' ? 'パスキーでログイン' : 'Sign in with a passkey');
    for (const provider of ['Google', 'Discord']) {
      expect(buttonHTML(register, provider.toLowerCase())).toContain(
        locale === 'ja' ? `${provider} で新規登録` : `Sign up with ${provider}`,
      );
      expect(buttonHTML(login, provider.toLowerCase())).toContain(
        locale === 'ja' ? `${provider} でログイン` : `Sign in with ${provider}`,
      );
    }
    expect(register).not.toContain('data-auth-action="guest"');
    expect(login).toContain(locale === 'ja' ? 'このブラウザでのみ' : 'only in this browser');
  });
  test('keeps one decorative tab indicator after the controls and a static selection for reduced motion', () => {
    const page = renderAccountPage(input);
    const tabs = page.slice(page.indexOf('role="tablist"'), page.indexOf('role="tabpanel"'));
    expect(tabs.match(/aria-hidden="true"/g)).toHaveLength(1);
    expect(tabs.indexOf('aria-hidden="true"')).toBeGreaterThan(tabs.indexOf('id="login-tab"'));
    expect(tabs).toContain('peer-aria-selected:translate-x-full');
    expect(tabs).toContain('motion-reduce:hidden');
    expect(tabs.match(/motion-reduce:aria-selected:bg-background/g)).toHaveLength(2);
  });
  test.each(['ja', 'en'] as const)('keeps guest access outside the two entry panels in %s', (locale) => {
    for (const register of [true, false]) {
      const page = renderAccountPage({ ...input, register, locale });
      expect(page).toContain(locale === 'ja' ? 'メールアドレスの入力は不要です。' : 'No email address required.');
      for (const id of ['register', 'login']) {
        const selected = (id === 'register') === register;
        expect(page).toContain(
          `id="${id}-tab" aria-controls="${id}-panel" aria-selected="${selected}" tabindex="${selected ? 0 : -1}"`,
        );
        expect(page).toContain(
          `role="tabpanel" id="${id}-panel" aria-labelledby="${id}-tab"${selected ? '' : ' hidden'}>`,
        );
      }
      expect(page.match(/data-auth-action="guest"/g)).toHaveLength(1);
      expect(page.indexOf('data-auth-action="guest"')).toBeGreaterThan(
        page.indexOf('</section>', page.indexOf('id="login-panel"')),
      );
    }
  });
  test.each([false, true])(
    'uses the welcome layout and keeps service links in the footer (register=%s)',
    (register) => {
      const page = renderAccountPage({
        ...input,
        register,
        apps: { play: 'https://play.example', dashboard: '/dashboard' },
      });
      const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));
      expect(main).toContain('md:grid-cols-[45%_55%]');
      expect(main).toContain('id="accounts-title"');
      expect(main).toContain('data-entry-tabs');
      expect(main).not.toContain('<nav');
      expect(main).not.toContain('https://play.example');
      expect(page.slice(page.lastIndexOf('<footer'))).toContain('data-service="play" href="https://play.example/"');
    },
  );
  test('escapes names and offers account management and return links when signed in', () => {
    const page = renderAccountPage({
      ...input,
      signedIn: true,
      login: false,
      name: '<script>bad</script>',
      apps: { play: 'https://play.example' },
    });
    expect(page).toContain('&lt;script&gt;bad&lt;/script&gt;');
    expect(page).toContain('data-auth-action="add-passkey"');
    expect(page).toContain('href="https://play.example/api/auth/sign-in"');
    // Only the configured services have a card.
    expect(page.match(/data-card-link href="[^"]*"/gu)).toEqual([
      'data-card-link href="https://play.example/api/auth/sign-in"',
    ]);
    expect(page).not.toContain('data-auth-action="guest"');
  });
  test('keeps Donate in the footer when enabled', () => {
    const page = renderAccountPage({
      ...input,
      showDonateLink: true,
      apps: { play: 'https://play.example', donate: 'https://donate.example' },
    });
    expect(page.split('</main>')[0]).not.toContain('https://donate.example');
    // The footer links the configured Play; the rest follow the request's host.
    const footer = page.slice(page.lastIndexOf('<footer'));
    expect(footer).toContain(
      '<p lang="en">Because Be-Music is in Public Beta, unavoidable circumstances may require us to delete scores and account data.</p>',
    );
    expect(footer).toContain('<nav class="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Services">');
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" data-service="dashboard" href="https://be-music.app/dashboard">Dashboard</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" data-service="play" href="https://play.example/">Play</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" data-service="scoreboard" href="https://scoreboard.be-music.app/">Scoreboard</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" data-service="registry" href="https://registry.be-music.app/">Registry</a>',
    );
    expect(footer).toContain(
      '<a class="underline underline-offset-4 hover:text-foreground" href="https://donate.example/api/auth/sign-in">Donate</a>',
    );
    expect(footer).toContain('href="/">About Be-Music</a>');
    expect(footer).toContain('<p>© 2026 Be-Music Dev Team · MIT License</p>');
    expect(page).not.toContain('>Accounts</a>');
    expect(page).toContain('>Be-Music Accounts</a><span class="badge" data-variant="outline">Beta</span>');
    expect(page).not.toContain('>beta</span>');
    expect(page.slice(page.lastIndexOf('<footer'))).not.toContain('>Beta</span>');
    const japanese = renderAccountPage({ ...input, locale: 'ja' });
    expect(japanese).toContain('>Be-Music Accounts</a><span class="badge" data-variant="outline">Beta</span>');
    expect(japanese).toContain(
      '<p lang="ja">パブリックベータのため、やむを得ない事情により、スコアや登録データを削除する場合があります。</p>',
    );
    expect(japanese).toContain('lang="ja"');
    expect(japanese).not.toContain('Public Beta');
  });
  test('keeps the Dashboard title in the header of the account page', () => {
    for (const locale of ['en', 'ja'] as const) {
      for (const signedIn of [true, false]) {
        const header = renderAccountPage({ ...input, locale, signedIn, login: false }).split('<main')[0];
        expect(header).toContain('>Be-Music Dashboard</a>');
        expect(header).not.toContain('>Be-Music Accounts</a>');
      }
    }
  });
  test('links the configured services on workers.dev, which shares no parent domain', () => {
    const footer = renderAccountPage({
      ...input,
      requestURL: 'https://dashboard.someone.workers.dev/account',
      apps: { play: 'https://play.someone.workers.dev', scoreboard: 'https://scoreboard.someone.workers.dev' },
    }).split('<footer')[1];
    expect(footer).toContain('data-service="dashboard" href="https://dashboard.someone.workers.dev/dashboard"');
    expect(footer).toContain('data-service="play" href="https://play.someone.workers.dev/"');
    expect(footer).toContain('data-service="scoreboard" href="https://scoreboard.someone.workers.dev/"');
  });
  test('hides Donate unless explicitly enabled', () => {
    for (const showDonateLink of [undefined, false]) {
      const page = renderAccountPage({ ...input, showDonateLink, apps: { donate: 'https://donate.example' } });
      expect(page).not.toContain('https://donate.example');
      expect(page).not.toContain('>Donate<');
    }
  });
  test('shows a mark on Google, Discord, and passkey actions', () => {
    const page = renderAccountPage({ ...input, google: true, discord: true });
    expect(buttonHTML(page, 'passkey')).toContain('M2.586 17.414');
    expect(buttonHTML(page, 'google')).toContain('#4285F4');
    expect(buttonHTML(page, 'discord')).toContain('#5865F2');
    expect(buttonHTML(page, 'guest')).not.toContain('<svg');
    const linked = renderAccountPage({
      ...input,
      signedIn: true,
      login: false,
      discord: true,
      google: true,
    });
    expect(buttonHTML(linked, 'add-passkey')).toContain('M2.586 17.414');
    expect(buttonHTML(linked, 'link-google')).toContain('#4285F4');
    expect(buttonHTML(linked, 'link-discord')).toContain('#5865F2');
    expect(buttonHTML(linked, 'sign-out')).not.toContain('<svg');
  });
  test.each(['en', 'ja'] as const)('shows linked providers as disabled buttons with their logos in %s', (locale) => {
    const page = renderAccountPage({
      ...input,
      locale,
      signedIn: true,
      login: false,
      google: true,
      discord: true,
      linkedGoogle: true,
      linkedDiscord: true,
    });
    const buttons = page.match(/<button[^>]* disabled[^>]*>[\s\S]*?<\/button>/g) ?? [];
    for (const [provider, color] of [
      ['Google', '#4285F4'],
      ['Discord', '#5865F2'],
    ] as const) {
      const label = locale === 'ja' ? `${provider}（連携済み）` : `${provider} (linked)`;
      const button = buttons.find((value) => value.includes(label));
      expect(button).toContain(color);
      expect(button).not.toContain('data-auth-action=');
    }
  });
  test('lets a signed-in account link each configured provider once', () => {
    const linked = renderAccountPage({
      ...input,
      signedIn: true,
      login: false,
      discord: true,
      google: true,
      linkedDiscord: true,
    });
    expect(linked).toContain('data-auth-action="link-google"');
    expect(linked).toContain('data-auth-action="add-passkey"');
    expect(linked).toContain('Discord (linked)');
    expect(linked).not.toContain('data-auth-action="discord"');
    expect(linked).not.toContain('data-auth-action="link-discord"');
    expect(linked).not.toContain('data-auth-action="google"');
  });
  test.each(['ja', 'en'] as const)('explains profile changes and available sign-in methods in %s', (locale) => {
    const settings = {
      ...input,
      signedIn: true,
      login: false,
      locale,
      passkeyCount: 2,
      profile: { handle: 'haru_77', displayName: 'Haru', avatarURL: '/haru.png', customAvatar: true },
      apps: {
        dashboard: '/dashboard',
        play: 'https://play.example',
        scoreboard: 'https://scoreboard.example',
        registry: 'https://registry.example',
      },
    };
    const page = renderAccountPage(settings);
    const order = ['avatar-title', 'basics-title', 'profile-title'].map((id) => page.indexOf(`id="${id}"`));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(page).toContain(`id="basics-title">${locale === 'ja' ? '基本設定' : 'Basic settings'}<`);
    // Each service signs this account in and opens its profile form; the fragment unfolds the Scoreboard's.
    expect(page).toContain(
      'href="https://scoreboard.example/api/auth/sign-in?returnTo=%2Fplayers%2Fharu_77%23player-bio"',
    );
    expect(page).toContain('href="https://registry.example/api/auth/sign-in?returnTo=%2Fsettings"');
    // The services are the Dashboard's cards, opened as this account.
    expect([...page.matchAll(/data-card-link href="([^"]+)"/gu)].map(([, href]) => href)).toEqual(
      ['play', 'scoreboard', 'registry'].map((service) => `https://${service}.example/api/auth/sign-in`),
    );
    expect(page).toContain('href="https://scoreboard.example/players/haru_77"');
    expect(page).toContain('aria-describedby="display-name-hint"');
    expect(page).toContain('aria-describedby="handle-hint handle-status"');
    expect(page).toContain('aria-describedby="avatar-help"');
    expect(page).toContain('data-action="remove-avatar"');
    expect(page).toContain(locale === 'ja' ? 'パスキーを 2 件登録済み' : '2 passkeys added');
    expect(page).not.toContain(locale === 'ja' ? '外部アカウント連携' : 'Linked accounts');
    const guest = renderAccountPage({
      ...settings,
      anonymous: true,
      passkeyCount: 0,
      profile: { ...settings.profile, customAvatar: false },
    });
    expect(guest.indexOf('id="methods-title"')).toBeLessThan(guest.indexOf('id="basics-title"'));
    expect(guest).not.toContain('id="profile-title"');
    expect(guest).toContain(
      locale === 'ja'
        ? 'このゲストアカウントに戻れなくなります'
        : 'you won’t be able to sign back in to this guest account',
    );
    expect(guest).not.toContain('data-action="remove-avatar"');
    expect(guest).not.toContain('/players/haru_77');
  });
  test.each(['ja', 'en'] as const)('says when the handle can change in %s', (locale) => {
    const page = (settings: Partial<Parameters<typeof renderAccountPage>[0]> = {}) =>
      renderAccountPage({
        ...input,
        signedIn: true,
        login: false,
        locale,
        profile: { handle: 'haru_77', displayName: 'Haru', avatarURL: '/haru.png' },
        ...settings,
      }).replace(/\s+/g, ' ');
    const field = (html: string) => /<input class="input" id="profile-handle"[^>]*>/u.exec(html)![0];
    const rule = locale === 'ja' ? 'そのあと 30 日間は変更できません' : 'can’t change it again for 30 days';
    expect(page()).toContain(rule);
    expect(field(page())).not.toContain('disabled');

    const waiting = page({
      profile: {
        handle: 'haru_77',
        displayName: 'Haru',
        avatarURL: '/haru.png',
        handleChange: { previousHandle: 'haru_76', nextChangeAt: new Date('2027-01-28T03:00:00Z') },
      },
    });
    expect(waiting).not.toContain(rule);
    expect(waiting).toContain('datetime="2027-01-28T03:00:00.000Z"');
    expect(waiting).toContain('@haru_76');
    // The player can still go back to the previous handle.
    expect(field(waiting)).not.toContain('disabled');

    const guest = page({ anonymous: true });
    expect(field(guest)).toContain('disabled');
    expect(guest).toContain(
      locale === 'ja'
        ? 'ユーザー名を選ぶには、「ログイン方法」でパスキーを追加'
        : 'To choose your handle, add a passkey',
    );
    expect(guest).not.toContain(rule);
  });
  test('keeps continuation and account actions available in the shared shell', () => {
    const page = renderAccountPage({ ...input, signedIn: true, anonymous: true, name: 'Guest' });
    expect(page).toContain('href="#main"');
    expect(page).toContain('id="main"');
    expect(page).toMatch(/href="\/dashboard"\s+data-account-menu="dashboard"/);
    expect(page).toContain('data-auth-action="continue"');
    expect(page).toContain('data-auth-action="sign-out"');
    expect(page).toContain('aria-live="polite"');
    expect(page).not.toContain('data-auth-action="guest"');
  });
});

test('explains a failed provider link without echoing the query', () => {
  expect(accountNotice(null)).toBe('');
  expect(accountNotice('account_already_linked_to_different_user')).toContain('another Be-Music account');
  expect(accountNotice('passkey_not_created')).toContain('signed in as a guest');
  expect(accountNotice('passkey_not_created', 'ja')).toContain('ゲストとしてログインしました');
  expect(accountNotice('passkey_not_created', 'ja')).toContain('もう一度パスキーを追加');
  expect(accountNotice('<script>')).toBe('Could not link that account.');
  expect(accountNotice('access_denied', 'ja')).toBe('連携を取り消しました。');
  expect(accountNotice('account_already_linked_to_different_user', 'ja')).toContain('別の Be-Music アカウント');
});

test('renders the sign-in page in Japanese when the locale is ja', () => {
  const input = { signedIn: false, anonymous: false, name: '', login: true, discord: false, google: false };
  const page = renderAccountPage({ ...input, locale: 'ja' });
  expect(page).toContain('lang="ja"');
  expect(page).toContain('パスキーでログイン');
  expect(page).toContain('ゲストアカウントで始める');
  expect(page).toContain('>新規登録・ログイン</h1>');
  expect(page).not.toContain('Sign in with a passkey');
  expect(page).not.toContain('Start a guest account');
  const signedIn = renderAccountPage({
    ...input,
    locale: 'ja',
    signedIn: true,
    login: false,
    name: '太郎',
    discord: true,
    linkedDiscord: true,
    profile: { handle: 'taro', displayName: '太郎', avatarURL: '/a.png' },
  });
  expect(signedIn).toContain('ユーザー名');
  expect(signedIn).toContain('表示名');
  expect(signedIn).toContain('基本設定を保存');
  expect(signedIn).toContain('アバター');
  expect(signedIn).toContain('Discord（連携済み）');
  expect(signedIn).not.toContain('Discord (linked)');
});

test('includes stable build information in the account footer', () => {
  const page = renderAccountPage({
    signedIn: false,
    anonymous: false,
    name: '',
    login: true,
    discord: false,
    google: false,
    buildInfo: { builtAt: '2026-10-20T08:00:00Z', revision: '0123456789abcdef' },
  });
  expect(page.split('</main>')[1]).toContain('2026-10-20 08:00:00 UTC');
  expect(page).toContain('>01234567</code>');
});

describe('Sign-in page', () => {
  test('offers starting a new account with a passkey when signed out, and not when signed in', () => {
    const input = { signedIn: false, anonymous: false, name: '', login: true, discord: false, google: false };
    expect(renderAccountPage(input)).toContain('data-auth-action="passkey-start"');
    expect(renderAccountPage({ ...input, signedIn: true })).not.toContain('data-auth-action="passkey-start"');
  });
});

describe('Welcome page', () => {
  const welcome = (input: Partial<Parameters<typeof renderWelcomePage>[0]> = {}) =>
    renderWelcomePage({
      anonymous: false,
      name: 'Player',
      discord: true,
      google: true,
      next: '/account',
      continuing: false,
      step: 'profile',
      profile: { handle: 'happy_note_0427', displayName: 'Player', avatarURL: '/profiles/happy_note_0427/avatar' },
      apps: { dashboard: '/dashboard', play: 'https://play.example' },
      ...input,
    }).replace(/\s+/g, ' ');

  test('shows the profile step first and leaves the placeholder name out of the field', () => {
    const page = welcome();
    expect(page).toMatch(/data-welcome-step="profile"(?! hidden)/u);
    expect(page).toMatch(/name="displayName" value=""/u);
    expect(page).toContain('value="happy_note_0427"');
    expect(page).toContain('data-welcome-next="/account"');
  });

  test.each(['ja', 'en'] as const)('shows the display name before optional profile settings in %s', (locale) => {
    const page = welcome({ locale });
    const [before, after] = page.split('<details class="group border-y">');
    const [settings, actions] = after!.split('</details>');
    expect(before).toContain(locale === 'ja' ? 'どんな名前で遊びますか？' : 'What name would you like to play under?');
    expect(before).toContain('id="welcome-display-name"');
    expect(settings).toContain(locale === 'ja' ? 'ユーザー名とアバターを設定する' : 'Set your handle and avatar');
    expect(settings).toContain('id="welcome-handle"');
    expect(settings).toContain('id="avatar-input"');
    expect(actions).toContain('type="submit"');
    expect(actions).toContain(locale === 'ja' ? 'あとで設定する' : 'Set up later');
  });

  test.each(['ja', 'en'] as const)('leaves the handle out of a guest’s welcome in %s', (locale) => {
    const page = welcome({ locale, anonymous: true });
    expect(page).not.toContain('id="welcome-handle"');
    expect(page).toContain('id="avatar-input"');
    expect(page).toContain(locale === 'ja' ? 'アバターを設定する' : 'Set your avatar');
    expect(page).not.toContain(locale === 'ja' ? 'ユーザー名とアバターを設定する' : 'Set your handle and avatar');
  });

  test('pairs the welcome controls with the profile preview, including on the final step', () => {
    for (const step of ['profile', 'finish'] as const) {
      const page = welcome({ step, profile: { handle: 'haru', displayName: 'Haru & Co', avatarURL: '/avatar' } });
      expect(page).toMatch(/<output for="welcome-display-name"[^>]*>Haru &amp; Co<\/output/u);
      expect(page).toMatch(/<output for="welcome-handle"[^>]*>@haru<\/output/u);
      expect(page).toContain('aria-labelledby="welcome-title"');
    }
  });

  test('keeps a name the player chose in the field', () => {
    expect(welcome({ profile: { handle: 'taro', displayName: 'Taro', avatarURL: '/a' } })).toMatch(
      /name="displayName" value="Taro"/u,
    );
  });

  test('offers optional linking on the guest finish screen with only the providers not yet linked', () => {
    const page = welcome({ anonymous: true, linkedDiscord: true });
    expect(page).not.toContain('data-welcome-step="keep"');
    expect(page.indexOf('data-guest-methods')).toBeGreaterThan(page.indexOf('data-welcome-step="finish"'));
    expect(page).toContain('data-auth-action="add-passkey"');
    expect(page).toContain('data-auth-action="link-google"');
    expect(page).not.toContain('data-auth-action="link-discord"');
    expect(page).toContain('Step 1 of 2');
    expect(page).toContain('data-next="finish"');
  });

  test.each(['ja', 'en'] as const)('prioritizes Play for guests and preserves a pending return in %s', (locale) => {
    const guest = { locale, anonymous: true, step: 'finish' as const };
    const finish = welcome(guest).split('data-welcome-step="finish"')[1]!;
    expect(finish).toContain(locale === 'ja' ? '準備ができました！' : 'You’re all set!');
    expect(finish).toContain(locale === 'ja' ? 'プレイする' : 'Play now');
    expect(finish).toContain('href="https://play.example/api/auth/sign-in"');
    expect(finish).toContain('data-guest-methods');
    expect(finish).toContain(locale === 'ja' ? 'このアカウントを引き続き使う' : 'Keep using this account');
    expect(finish).not.toContain('data-guest-methods open');
    expect(finish).toContain('data-auth-action="link-discord"');
    for (const request of [{ continuing: true }, { next: '/dashboard' }, { apps: {} }]) {
      const back = welcome({ ...guest, ...request }).split('data-welcome-step="finish"')[1]!;
      expect(back).toContain('data-action="welcome-finish"');
      expect(back).not.toContain('href="https://play.example/api/auth/sign-in"');
    }
    expect(welcome({ ...guest, notice: 'Cancelled' })).toContain('data-guest-methods open');
    expect(welcome({ locale })).not.toContain('data-guest-methods');
  });

  test('takes anyone else from the profile straight to the end', () => {
    const page = welcome();
    expect(page).not.toContain('data-welcome-step="keep"');
    expect(page).toContain('Step 1 of 2');
    expect(page).toContain('data-next="finish"');
  });

  test('opens on the last step after a provider is linked, and offers the services unless an app is waiting', () => {
    const page = welcome({ step: 'finish' });
    expect(page).toMatch(/data-welcome-step="profile" hidden/u);
    expect(page).toMatch(/data-welcome-step="finish"(?! hidden)/u);
    const playLink = 'href="https://play.example/api/auth/sign-in"';
    expect(page.split('data-welcome-step="finish"')[1]).toContain(playLink);
    const returning = welcome({ step: 'finish', continuing: true }).split('data-welcome-step="finish"')[1]!;
    expect(returning).not.toContain(playLink);
    expect(returning).toContain('data-action="welcome-finish"');
  });

  test.each(['ja', 'en'] as const)('offers configured services and the dashboard after sign-up in %s', (locale) => {
    const apps = {
      play: 'https://play.example',
      scoreboard: 'https://scores.example',
      registry: 'https://registry.example',
    };
    const finish = welcome({ locale, apps }).split('data-welcome-step="finish"')[1]!.split('</section>')[0]!;
    expect(finish.match(/<svg /g)).toHaveLength(7);
    for (const origin of Object.values(apps)) expect(finish).toContain(`href="${origin}/api/auth/sign-in"`);
    for (const text of locale === 'ja'
      ? ['楽曲をプレイする', 'ランキングを見る', '楽曲を探す・公開する', 'ダッシュボードを開く']
      : ['Play tracks', 'View rankings', 'Find and publish tracks', 'Open the dashboard'])
      expect(finish).toContain(text);
    expect(finish).toContain('href="/dashboard"');
    expect(finish).not.toContain('data-action="welcome-finish"');
    expect(welcome({ locale, continuing: true, returnClient: 'registry' })).toContain(
      locale === 'ja' ? 'Registry に戻る' : 'Return to Registry',
    );
    expect(welcome({ locale, continuing: true, returnClient: 'untrusted' })).not.toContain('untrusted');
  });

  test('speaks Japanese', () => {
    expect(welcome({ locale: 'ja', anonymous: true })).toContain('Be-Music へようこそ');
  });
});
