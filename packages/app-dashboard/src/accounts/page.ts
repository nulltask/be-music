import {
  html,
  nothing,
  renderHTML,
  serviceHeaderTemplate,
  serviceFooterTemplate,
  serviceSkipLinkTemplate,
  authButtonTemplate,
  avatarTemplate,
} from '@be-music/service-web-theme/server';
import {
  configuredServiceOrigins,
  SERVICE_STYLESHEET_PATH,
  SERVICE_FOOTER_LINK_CLASS,
  type BuildInfo,
  type Locale,
} from '@be-music/service-web-theme';
import { IMAGES } from '../images.generated.ts';

const TEXT = {
  en: {
    guest: 'Guest',
    services: 'Services',
    signIn: 'Sign in',
    yourAccount: 'Your account',
    openServices: 'Open with this account',
    profileLead: 'Your display name appears in rankings. Your handle is part of your player page URL.',
    handleHelp: 'Use 3–15 English letters, digits or underscores. Letters are saved in lowercase.',
    playerPage: 'Player page',
    chooseImage: 'Choose image',
    avatarHelp: 'Choose a PNG, JPEG or WebP image. The center square is saved immediately.',
    methods: 'Sign-in methods',
    guestHelp:
      'This guest account works only in this browser. Add a sign-in method to use this account on other devices.',
    passkeyTitle: 'Passkeys',
    passkeyHelp: 'Use your device’s screen lock, fingerprint or face recognition to sign in.',
    passkeys: (n: number) => (n === 1 ? '1 passkey added' : `${n} passkeys added`),
    providers: 'Linked accounts',
    providerHelp: 'You can sign in to this Be-Music account with any service you link here.',
    logout: 'Sign out',
    guestLogout:
      'If you sign out now, you won’t be able to sign back in to this guest account. Add a sign-in method first.',

    signedIn: (name: string, guest: boolean) => `Signed in as ${name}${guest ? ' (guest)' : ''}.`,
    lead: 'One account for all Be-Music services.',
    continue: 'Continue with this account',
    passkey: 'Sign in with a passkey',
    signInWith: (label: string) => `Sign in with ${label}`,
    linkedButton: (label: string) => `${label} (linked)`,
    linked: (label: string) => `${label} is linked.`,
    link: (label: string) => `Link ${label}`,
    guestStart: 'Start a guest account',
    entry: 'Sign up or sign in',
    signUp: 'New to Be-Music?',
    signUpWith: (label: string) => `Sign up with ${label}`,
    passkeyStart: 'Sign up with a passkey',
    returning: 'Already have an account?',
    guestHint: 'Guest accounts work only in this browser. You can add a sign-in method later.',
    addPasskey: 'Add a passkey',
    signOut: 'Sign out of Accounts',
    profile: 'Profile',
    handle: 'Handle',
    displayName: 'Display name',
    saveProfile: 'Save profile',
    avatar: 'Avatar',
    yourAvatar: 'Your avatar',
    uploadAvatar: 'Upload avatar',
    generatedAvatar: 'Restore default avatar',
    donate: 'Donate',
    footnote:
      'Signing out of Accounts also signs you out of each app within 10 minutes. To sign out immediately, sign out in each app.',
    noticeLinked: 'That account is already linked to another Be-Music account.',
    noticeCancelled: 'Linking was cancelled.',
    noticeFailed: 'Could not link that account.',
    noticeNoPasskey:
      'We couldn’t create a passkey. You’re signed in as a guest. You can add a sign-in method in the next step.',
    welcome: {
      title: 'Welcome to Be-Music',
      lead: 'Your account is ready. You can finish setup now or later.',
      steps: ['Profile', 'Sign-in method', 'Done'],
      stepOf: (step: number, total: number) => `Step ${step} of ${total}`,
      profileTitle: 'Name your account',
      profileLead:
        'Your display name and handle appear in the rankings and on your player page. You can change them later in your account settings.',
      displayNameHint: 'Up to 32 characters, in any script.',
      handleHint: 'Use 3–15 letters, digits or underscores. Your player page URL is /players/your-handle.',
      avatarLead: 'Upload an image to replace your automatically generated avatar.',
      saveAndNext: 'Save and continue',
      later: 'Later',
      keepTitle: 'Add a sign-in method',
      keepLead:
        'Your guest account works only in this browser. Add a passkey or link Google or Discord to play on other devices and join the rankings.',
      keepPasskey: 'Add a passkey',
      keepWith: (label: string) => `Link ${label}`,
      doneTitle: "You're all set",
      doneLead: 'You can change these settings later on your account page.',
      continueBack: 'Continue',
      goPlay: 'Play',
      goScoreboard: 'Scoreboard',
      goDashboard: 'Dashboard',
    },
  },
  ja: {
    guest: 'ゲスト',
    services: 'サービス',
    signIn: 'ログイン',
    yourAccount: 'アカウント設定',
    openServices: 'このアカウントで開く',
    profileLead: '表示名はランキングに、ユーザー名はプレイヤーページの URL に使われます。',
    handleHelp: '半角英数字と「_」で 3〜15 文字。英字は小文字で保存されます。',
    playerPage: 'プレイヤーページ',
    chooseImage: '画像を選ぶ',
    avatarHelp: 'PNG・JPEG・WebP の画像を選ぶと、中央を正方形に切り抜いてすぐに保存します。',
    methods: 'ログイン方法',
    guestHelp:
      'ゲストとして遊べるのは、このブラウザだけです。ログイン方法を追加すると、ほかの端末でも同じアカウントを使えます。',
    passkeyTitle: 'パスキー',
    passkeyHelp: '端末の画面ロックや指紋認証、顔認証でログインできます。',
    passkeys: (n: number) => `パスキーを ${n} 件登録済み`,
    providers: '外部アカウント連携',
    providerHelp: '連携すると、次回からそのサービスを使って Be-Music にログインできます。',
    logout: 'ログアウト',
    guestLogout: 'このゲストアカウントを引き続き使うには、ログアウトする前にログイン方法を追加してください。',

    signedIn: (name: string, guest: boolean) =>
      guest ? `${name}（ゲスト）でログイン中です。` : `${name} でログイン中です。`,
    lead: 'Be-Music 共通のアカウントです。',
    continue: 'このアカウントで続ける',
    passkey: 'パスキーでログイン',
    signInWith: (label: string) => `${label} でログイン`,
    linkedButton: (label: string) => `${label}（連携済み）`,
    linked: (label: string) => `${label} は連携済みです。`,
    link: (label: string) => `${label} を連携`,
    guestStart: 'ゲストアカウントで始める',
    entry: '新規登録・ログイン',
    signUp: '初めての方',
    signUpWith: (label: string) => `${label} で新規登録`,
    passkeyStart: 'パスキーで新規登録',
    returning: 'アカウントをお持ちの方',
    guestHint: 'ゲストで遊べるのはこのブラウザだけです。あとからログイン方法を追加できます。',
    addPasskey: 'パスキーを追加',
    signOut: 'Accounts からログアウト',
    profile: 'プロフィール',
    handle: 'ユーザー名',
    displayName: '表示名',
    saveProfile: 'プロフィールを保存',
    avatar: 'アバター',
    yourAvatar: 'あなたのアバター',
    uploadAvatar: 'アバターをアップロード',
    generatedAvatar: '自動生成の画像に戻す',
    donate: '寄付',
    footnote:
      'Accounts からログアウトすると、10 分以内に各アプリからもログアウトします。すぐにログアウトするには、各アプリで操作してください。',
    noticeLinked: 'そのアカウントは別の Be-Music アカウントにすでに連携されています。',
    noticeCancelled: '連携を取り消しました。',
    noticeFailed: 'アカウントを連携できませんでした。',
    noticeNoPasskey:
      'パスキーを作成できなかったため、いまはゲストアカウントです。次のステップでログイン方法を追加できます。',
    welcome: {
      title: 'Be-Music へようこそ',
      lead: 'アカウントを作成しました。設定はあとからでもできます。',
      steps: ['プロフィール', 'ログイン方法', '完了'],
      stepOf: (step: number, total: number) => `${total} 段階中 ${step}`,
      profileTitle: 'アカウントの名前を決める',
      profileLead: 'ランキングやプレイヤーページに表示されます。あとからアカウントページで変えられます。',
      displayNameHint: '32 文字まで。日本語も使えます。',
      handleHint: '半角英数字と「_」で 3〜15 文字にしてください。プレイヤーページの URL は /players/ユーザー名 です。',
      avatarLead: '画像をアップロードすると、自動生成されたアバターを変更できます。',
      saveAndNext: '保存して次へ',
      later: 'あとで',
      keepTitle: 'ログイン方法を追加',
      keepLead:
        'ゲストアカウントはこのブラウザでのみ使えます。パスキーを追加するか、Google または Discord と連携すると、ほかの端末でも遊べるようになり、ランキングにも参加できます。',
      keepPasskey: 'パスキーを追加',
      keepWith: (label: string) => `${label} と連携`,
      doneTitle: '準備ができました',
      doneLead: '設定はあとからアカウントページで変更できます。',
      continueBack: '続ける',
      goPlay: 'プレイ',
      goScoreboard: 'Scoreboard',
      goDashboard: 'ダッシュボード',
    },
  },
} as const;

export function accountNotice(code: string | null, locale: Locale = 'en'): string {
  const t = TEXT[locale];
  if (code === 'account_already_linked_to_different_user') return t.noticeLinked;
  if (code === 'access_denied') return t.noticeCancelled;
  if (code === 'passkey_not_created') return t.noticeNoPasskey;
  if (code) return t.noticeFailed;
  return '';
}

const LINK_CLASS = SERVICE_FOOTER_LINK_CLASS;

function requestHostname(requestURL: string | undefined): string {
  if (requestURL === undefined) return 'localhost';
  try {
    return new URL(requestURL).hostname;
  } catch {
    return 'localhost';
  }
}

interface AccountProfile {
  handle: string;
  displayName: string;
  avatarURL: string;
  customAvatar?: boolean;
}

function profileControls(t: (typeof TEXT)[Locale], profile: AccountProfile | undefined, scoreboard?: string) {
  if (!profile) return nothing;
  const playerPath = `/players/${encodeURIComponent(profile.handle)}`;
  return html`<div class="grid min-w-0 gap-5 md:row-span-2">
    <section class="card" data-size="sm" aria-labelledby="profile-title">
      <header>
        <h2 id="profile-title">${t.profile}</h2>
        <p>${t.profileLead}</p>
      </header>
      <section>
        <form id="profile-form" class="grid gap-4">
          <div class="field">
            <label for="profile-display-name">${t.displayName}</label>
            <input
              class="input"
              id="profile-display-name"
              name="displayName"
              value=${profile.displayName}
              required
              maxlength="64"
              autocomplete="nickname"
              aria-describedby="display-name-hint"
            />
            <p id="display-name-hint" class="text-muted-foreground text-xs">${t.welcome.displayNameHint}</p>
          </div>
          <div class="field">
            <label for="profile-handle">${t.handle}</label>
            <input
              class="input"
              id="profile-handle"
              name="handle"
              value=${profile.handle}
              required
              minlength="3"
              maxlength="15"
              pattern="[A-Za-z0-9_]{3,15}"
              autocomplete="username"
              aria-describedby="handle-hint handle-status"
            />
            <p id="handle-hint" class="text-muted-foreground text-xs">${t.handleHelp}</p>
            <p class="text-sm empty:hidden" id="handle-status" aria-live="polite"></p>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <button class="btn" type="submit">${t.saveProfile}</button>
            ${scoreboard ? html`<a class=${LINK_CLASS} href=${new URL(playerPath, scoreboard).href}>${t.playerPage} ↗</a>` : nothing}
          </div>
          <be-music-status class="text-destructive text-sm" id="profile-status" role="status"></be-music-status>
        </form>
      </section>
    </section>
    <section class="card" data-size="sm" aria-labelledby="avatar-title">
      <header>
        <h2 id="avatar-title">${t.avatar}</h2>
        <p id="avatar-help">${t.avatarHelp}</p>
      </header>
      <section class="flex min-w-0 items-center gap-4">
        ${avatarTemplate({ src: profile.avatarURL, size: 72, className: 'size-18 shrink-0', alt: t.yourAvatar })}
        <div class="grid min-w-0 flex-1 gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <label
              class="btn cursor-pointer focus-within:ring-2"
              data-size="sm"
              data-variant="outline"
              for="avatar-input"
              >${t.chooseImage}
              <input
                class="sr-only"
                type="file"
                id="avatar-input"
                accept="image/png,image/jpeg,image/webp"
                aria-describedby="avatar-help"
              />
            </label>
            ${profile.customAvatar ? html`<button class="btn" data-size="sm" data-variant="ghost" type="button" data-action="remove-avatar">${t.generatedAvatar}</button>` : nothing}
          </div>
          <be-music-status class="text-destructive text-sm" id="avatar-status" role="status"></be-music-status>
        </div>
      </section>
    </section>
  </div>`;
}

export function renderAccountPage(input: {
  signedIn: boolean;
  anonymous: boolean;
  name: string;
  login: boolean;
  discord: boolean;
  google: boolean;
  linkedDiscord?: boolean;
  linkedGoogle?: boolean;
  notice?: string;
  locale?: Locale;
  requestURL?: string;
  passkeyCount?: number;
  profile?: AccountProfile;
  apps?: Record<string, string>;
  showDonateLink?: boolean;
  buildInfo?: BuildInfo;
}): string {
  const button = (action: string, label: string, primary = false) =>
    authButtonTemplate({
      action,
      label,
      variant: primary ? undefined : 'outline',
      method:
        action === 'passkey' || action === 'add-passkey' || action === 'passkey-start'
          ? 'passkey'
          : action === 'google' || action === 'link-google'
            ? 'google'
            : action === 'discord' || action === 'link-discord'
              ? 'discord'
              : undefined,
    });
  const locale = input.locale ?? 'en';
  const t = TEXT[locale];
  const providerControl = (provider: 'discord' | 'google', label: string, configured: boolean, linked: boolean) => {
    if (!configured) return nothing;
    // On the sign-in page a guest signs in to another account, which takes the guest's plays along; linking, which
    // keeps the guest's own account, is on the account page.
    if (input.login && input.anonymous) return button(provider, t.signInWith(label));
    if (linked && !input.login) {
      return authButtonTemplate({
        method: provider,
        label: t.linkedButton(label),
        variant: 'outline',
        disabled: true,
        className: 'btn w-full whitespace-normal disabled:bg-muted disabled:opacity-100',
      });
    }
    if (linked) return html`<p class="text-muted-foreground text-sm">${t.linked(label)}</p>`;
    return button(`link-${provider}`, t.link(label));
  };
  // Social providers create an account on first use and return to the same account on later visits.
  const entryMethods = (register: boolean) => {
    const label = register ? t.signUpWith : t.signInWith;
    return html`<section class="grid gap-2" aria-labelledby=${register ? 'register-title' : 'login-title'}>
      <h2 class="text-base font-semibold" id=${register ? 'register-title' : 'login-title'}>
        ${register ? t.signUp : t.returning}
      </h2>
      ${register ? button('passkey-start', t.passkeyStart, true) : button('passkey', t.passkey, true)}
      <div class=${input.google && input.discord ? 'grid gap-2 sm:grid-cols-2' : 'contents'}>
        ${input.google ? button('google', label('Google')) : nothing}
        ${input.discord ? button('discord', label('Discord')) : nothing}
      </div>
    </section>`;
  };
  const account = input.signedIn
    ? {
        handle: input.profile?.handle ?? '',
        displayName: input.profile?.displayName || input.name || t.guest,
        anonymous: input.anonymous,
        avatarURL: input.profile?.avatarURL,
      }
    : undefined;
  const serviceEntries = Object.entries(input.apps ?? {}).filter(([serviceName]) => serviceName !== 'donate');
  const serviceLabel = account && !input.login ? t.openServices : t.services;
  const services =
    serviceEntries.length === 0
      ? nothing
      : html` <section class="grid gap-3 border-t pt-4">
          <h2 class="text-sm font-medium">${serviceLabel}</h2>
          <nav class="flex flex-wrap gap-3 text-sm" aria-label=${serviceLabel}>
            ${serviceEntries.map(([serviceName, origin]) => html`<a class=${LINK_CLASS} data-link href=${serviceName === 'dashboard' ? origin : new URL('/api/auth/sign-in', origin).href}>${serviceName.charAt(0).toUpperCase() + serviceName.slice(1)}</a>`)}
          </nav>
        </section>`;
  const status = html`<be-music-status class="text-destructive text-sm" id="status" role="status" aria-live="polite"
    >${input.notice ?? ''}</be-music-status
  >`;
  if (account && !input.login) {
    const profile = input.profile;
    const profileSettings = profileControls(t, profile, input.anonymous ? undefined : input.apps?.scoreboard);
    const methods = html`<section class="card" data-size="sm" aria-labelledby="methods-title">
      <header>
        <h2 id="methods-title">${t.methods}</h2>
        ${input.anonymous ? html`<p>${t.guestHelp}</p>` : nothing}
      </header>
      <section class="grid gap-4">
        <div class="grid gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-medium">${t.passkeyTitle}</h3>
            ${input.passkeyCount ? html`<span class="badge" data-variant="secondary">${t.passkeys(input.passkeyCount)}</span>` : nothing}
          </div>
          <p class="text-muted-foreground text-sm">${t.passkeyHelp}</p>
          ${button('add-passkey', t.addPasskey)}
        </div>
        ${
          input.discord || input.google
            ? html`<div class="grid gap-2 border-t pt-4">
                <h3 class="text-sm font-medium">${t.providers}</h3>
                <p class="text-muted-foreground text-sm">${t.providerHelp}</p>
                ${providerControl('google', 'Google', input.google, input.linkedGoogle === true)}
                ${providerControl('discord', 'Discord', input.discord, input.linkedDiscord === true)}
              </div>`
            : nothing
        }
        ${status}
      </section>
    </section>`;
    const logout = html`<section class="card" data-size="sm" aria-labelledby="logout-title">
      <header>
        <h2 id="logout-title">${t.logout}</h2>
        <p>${input.anonymous ? t.guestLogout : t.footnote}</p>
      </header>
      <section>${button('sign-out', t.signOut)}</section>
    </section>`;
    return accountsDocument(input, {
      account,
      accountHref: '/account',
      requestPath: '/account',
      headerTitle: 'Be-Music Dashboard',
      main: html`<main class="mx-auto max-w-5xl px-4 pt-8 pb-12" id="main">
        <div class="mb-6">
          <h1 class="text-2xl font-semibold tracking-tight" id="accounts-title">${t.yourAccount}</h1>
          <p class="text-muted-foreground text-sm wrap-anywhere">
            ${t.signedIn(profile ? `${account.displayName} @${profile.handle}` : account.displayName, account.anonymous)}
          </p>
        </div>
        <div class="grid content-start items-start gap-5 md:grid-cols-2 md:grid-rows-[auto_1fr]">
          ${input.anonymous ? methods : nothing} ${profileSettings} ${input.anonymous ? nothing : methods} ${logout}
        </div>
        <div class="mt-6">${services}</div>
      </main>`,
    });
  }
  return accountsDocument(input, {
    account,
    accountHref: input.signedIn ? '/account' : '/sign-in',
    requestPath: input.login ? '/sign-in' : '/account',
    // The account page belongs to the Dashboard, so its header keeps the Dashboard's title.
    headerTitle: input.login ? undefined : 'Be-Music Dashboard',
    main: html`<main class="mx-auto w-full max-w-lg px-4 pt-12 pb-12" id="main">
      <section class="card" data-size="sm" aria-labelledby="accounts-title">
        <header>
          <h1 class="text-2xl font-semibold tracking-tight" id="accounts-title">
            ${!input.signedIn ? t.entry : input.login ? t.signIn : t.yourAccount}
          </h1>
          <p class="text-muted-foreground text-sm">
            ${input.signedIn ? t.signedIn(input.name || t.guest, input.anonymous) : t.lead}
          </p>
        </header>
        ${
          input.signedIn
            ? html`<section class="grid gap-3">
                ${input.login ? button('continue', t.continue, true) : nothing}
                ${input.login ? button('passkey', t.passkey) : nothing}
                ${providerControl('discord', 'Discord', input.discord, input.linkedDiscord === true)}
                ${providerControl('google', 'Google', input.google, input.linkedGoogle === true)}
                ${button('add-passkey', t.addPasskey, !input.login)}${button('sign-out', t.signOut)}
              </section>`
            : html`<div class="grid gap-5 px-4">
                ${entryMethods(true)} ${entryMethods(false)}
                <section class="grid gap-2 border-t pt-4">
                  ${button('guest', t.guestStart)}
                  <p class="text-muted-foreground text-sm">${t.guestHint}</p>
                </section>
              </div>`
        }
        <section class="min-h-6">${status}</section>
        ${services}
      </section>
      ${input.signedIn ? html`<p class="text-muted-foreground mt-6 text-xs">${t.footnote}</p>` : nothing}
    </main>`,
  });
}

/** What every Accounts page shares: the head, the service header and footer, and the page script. */
function accountsDocument(
  input: {
    locale?: Locale;
    requestURL?: string;
    apps?: Record<string, string>;
    showDonateLink?: boolean;
    buildInfo?: BuildInfo;
  },
  page: {
    account: Parameters<typeof serviceHeaderTemplate>[0]['account'];
    accountHref: string;
    requestPath: string;
    /** The service name in the header; `Be-Music Accounts` when omitted. */
    headerTitle?: string;
    main: ReturnType<typeof html>;
  },
): string {
  const locale = input.locale ?? 'en';
  const t = TEXT[locale];
  const home = input.apps?.dashboard ?? '/dashboard';
  const donate =
    input.showDonateLink && input.apps?.donate
      ? html`<a class=${LINK_CLASS} href=${new URL('/api/auth/sign-in', input.apps.donate).href}>${t.donate}</a>`
      : nothing;
  const services = {
    hostname: requestHostname(input.requestURL),
    // Accounts runs in the Dashboard Worker; the other services are its OIDC clients (`OIDC_CLIENTS`).
    origins: configuredServiceOrigins({
      dashboard: input.requestURL,
      play: input.apps?.play,
      scoreboard: input.apps?.scoreboard,
      registry: input.apps?.registry,
    }),
  };
  const footer = serviceFooterTemplate({
    ...services,
    navLabel: t.services,
    siteHTML: input.showDonateLink && input.apps?.donate ? renderHTML(donate) : undefined,
    buildInfo: input.buildInfo,
    locale,
  });
  return renderHTML(
    html`<!doctype html>
      <html lang=${locale}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>
            ${page.requestPath === '/account' && page.account ? `${t.yourAccount} | Be-Music Dashboard` : 'Be-Music Accounts'}
          </title>
          <link rel="icon" type="image/svg+xml" href=${IMAGES.favicon.path} />
          <link rel="stylesheet" href=${SERVICE_STYLESHEET_PATH} />
        </head>
        <body
          class="bg-background text-foreground min-h-svh antialiased max-[380px]:[&>header>div:first-child]:flex-wrap"
        >
          ${serviceSkipLinkTemplate(locale)}
          ${serviceHeaderTemplate({
            services,
            locale,
            title: page.headerTitle ?? 'Be-Music Accounts',
            homeHref: home,
            playHref: input.apps?.play === undefined ? undefined : new URL('/api/auth/sign-in', input.apps.play).href,
            accountHref: page.accountHref,
            account: page.account,
            // The Dashboard's sign-out form: Accounts runs in the same Worker.
            accountMenu: { signOut: { formAction: '/sign-out' } },
            requestURL: input.requestURL ?? page.requestPath,
          })}
          ${page.main} ${footer}
          <script type="module" src="/assets/client.js"></script>
        </body>
      </html>`,
  );
}

/**
 * The welcome a new account sees after signing up (`/welcome`): name the account (display name, handle, avatar),
 * then, for a guest, keep it with a passkey, Google or Discord, then go on. Every step can be left for later; the page
 * script (`client.ts`) moves between the steps and records the welcome as done (`/api/profile/onboarded`). `next` is
 * where it goes afterwards, on this host; `continuing` means it returns to the app that asked for the sign-in.
 */
export function renderWelcomePage(input: {
  anonymous: boolean;
  name: string;
  discord: boolean;
  google: boolean;
  linkedDiscord?: boolean;
  linkedGoogle?: boolean;
  next: string;
  continuing: boolean;
  step: 'profile' | 'finish';
  notice?: string;
  locale?: Locale;
  requestURL?: string;
  profile?: { handle: string; displayName: string; avatarURL: string };
  apps?: Record<string, string>;
  showDonateLink?: boolean;
  buildInfo?: BuildInfo;
}): string {
  const locale = input.locale ?? 'en';
  const t = TEXT[locale];
  const w = t.welcome;
  // A guest gets the step that keeps the account; anyone else goes from the profile straight to the end.
  const steps = input.anonymous ? (['profile', 'keep', 'finish'] as const) : (['profile', 'finish'] as const);
  const labels = { profile: w.steps[0], keep: w.steps[1], finish: w.steps[2] } as const;
  // The placeholder names (`Anonymous`, `Player`) are left out of the field, so the player types their own.
  const placeholderName = ['Anonymous', 'Player'].includes(input.profile?.displayName ?? '');
  const button = (action: string, label: string, primary = false, method?: 'passkey' | 'google' | 'discord') =>
    authButtonTemplate({ action, label, variant: primary ? undefined : 'outline', method });
  const progress = (current: (typeof steps)[number]) => {
    const index = steps.indexOf(current as never) + 1;
    return html`<p class="text-muted-foreground text-xs" data-welcome-progress>
      ${w.stepOf(index, steps.length)} · ${labels[current]}
    </p>`;
  };
  const later = (to: string) =>
    html`<button class="btn w-full whitespace-normal" data-variant="ghost" type="button" data-welcome-go=${to}>
      ${w.later}
    </button>`;
  const afterProfile = steps[1];
  const profileStep = input.profile
    ? html`<section class="grid gap-4" data-welcome-step="profile" ?hidden=${input.step !== 'profile'}>
        ${progress('profile')}
        <h2 class="text-lg font-semibold" tabindex="-1">${w.profileTitle}</h2>
        <p class="text-muted-foreground text-sm">${w.profileLead}</p>
        <div class="flex items-center gap-4">
          ${avatarTemplate({ src: input.profile.avatarURL, size: 64, className: 'size-16', alt: t.yourAvatar })}
          <p class="text-muted-foreground text-sm">${w.avatarLead}</p>
        </div>
        <div class="field">
          <label for="avatar-input">${t.uploadAvatar}</label
          ><input class="input" type="file" id="avatar-input" accept="image/png,image/jpeg,image/webp" />
        </div>
        <form id="welcome-profile-form" class="grid gap-4" data-next=${afterProfile}>
          <div class="field">
            <label for="welcome-display-name">${t.displayName}</label
            ><input
              class="input"
              id="welcome-display-name"
              name="displayName"
              value=${placeholderName ? '' : input.profile.displayName}
              placeholder=${input.profile.displayName}
              maxlength="32"
              autocomplete="nickname"
              aria-describedby="welcome-display-name-hint"
            />
            <p class="text-xs" id="welcome-display-name-hint">${w.displayNameHint}</p>
          </div>
          <div class="field">
            <label for="welcome-handle">${t.handle}</label
            ><input
              class="input"
              id="welcome-handle"
              name="handle"
              value=${input.profile.handle}
              required
              minlength="3"
              maxlength="15"
              pattern="[A-Za-z0-9_]{3,15}"
              autocomplete="username"
              aria-describedby="welcome-handle-status"
            />
            <p class="text-xs" id="welcome-handle-status" aria-live="polite">${w.handleHint}</p>
          </div>
          <button class="btn w-full whitespace-normal" type="submit">${w.saveAndNext}</button>
        </form>
        ${later(afterProfile)}
      </section>`
    : nothing;
  const keepStep = input.anonymous
    ? html`<section class="grid gap-4" data-welcome-step="keep" hidden>
        ${progress('keep')}
        <h2 class="text-lg font-semibold" tabindex="-1">${w.keepTitle}</h2>
        <p class="text-muted-foreground text-sm">${w.keepLead}</p>
        ${button('add-passkey', w.keepPasskey, true, 'passkey')}
        ${input.google && input.linkedGoogle !== true ? button('link-google', w.keepWith('Google'), false, 'google') : nothing}
        ${
          input.discord && input.linkedDiscord !== true
            ? button('link-discord', w.keepWith('Discord'), false, 'discord')
            : nothing
        }
        ${later('finish')}
      </section>`
    : nothing;
  const apps = input.apps ?? {};
  const go = (href: string | undefined, label: string) =>
    href === undefined ? nothing : html`<a class="btn w-full" data-variant="outline" href=${href}>${label}</a>`;
  const finishStep = html`<section class="grid gap-4" data-welcome-step="finish" ?hidden=${input.step !== 'finish'}>
    ${progress('finish')}
    <h2 class="text-lg font-semibold" tabindex="-1">${w.doneTitle}</h2>
    <p class="text-muted-foreground text-sm">${w.doneLead}</p>
    <button class="btn w-full whitespace-normal" type="button" data-action="welcome-finish">${w.continueBack}</button>
    ${
      input.continuing
        ? nothing
        : html`<div class="grid gap-2 sm:grid-cols-3">
            ${go(apps.play === undefined ? undefined : new URL('/api/auth/sign-in', apps.play).href, w.goPlay)}
            ${go(
              apps.scoreboard === undefined ? undefined : new URL('/api/auth/sign-in', apps.scoreboard).href,
              w.goScoreboard,
            )}
            ${go(apps.dashboard ?? '/dashboard', w.goDashboard)}
          </div>`
    }
  </section>`;
  const displayName = input.profile?.displayName || input.name || t.guest;
  return accountsDocument(input, {
    account: {
      handle: input.profile?.handle ?? '',
      displayName,
      anonymous: input.anonymous,
      avatarURL: input.profile?.avatarURL,
    },
    accountHref: '/account',
    requestPath: '/welcome',
    main: html`<main
      class="mx-auto w-full max-w-lg px-4 pt-12 pb-12"
      id="main"
      data-welcome
      data-welcome-next=${input.next}
    >
      <section class="card" data-size="sm" aria-labelledby="welcome-title">
        <header>
          <h1 class="text-2xl font-semibold tracking-tight" id="welcome-title">${w.title}</h1>
          <p class="text-muted-foreground text-sm">${w.lead}</p>
        </header>
        ${profileStep} ${keepStep} ${finishStep}
        <section>
          <be-music-status class="text-destructive min-h-6 text-sm" id="status" role="status" aria-live="polite"
            >${input.notice ?? ''}</be-music-status
          >
        </section>
      </section>
    </main>`,
  });
}
