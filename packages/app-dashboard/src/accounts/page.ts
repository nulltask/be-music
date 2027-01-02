import { release } from '../release.ts';
import {
  html,
  localTimeTemplate,
  nothing,
  renderHTML,
  serviceHeaderTemplate,
  serviceFooterTemplate,
  serviceSkipLinkTemplate,
  authButtonTemplate,
  avatarTemplate,
  type TemplateResult,
} from '@be-music/service-web-theme/server';
import {
  configuredServiceOrigins,
  SERVICE_STYLESHEET_PATH,
  SERVICE_LABELS,
  SERVICE_FOOTER_LINK_CLASS,
  type BuildInfo,
  type Locale,
} from '@be-music/service-web-theme';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import { buttonIcon } from '../button-icon.ts';
import { IMAGES } from '../images.generated.ts';
import { serviceCards } from '../service-cards.ts';
import { clientMessages } from './client-messages.ts';
import { guestAction } from './guest-action.ts';
import type { HandleChange } from './profiles.ts';

const TEXT = {
  en: {
    guest: 'Guest',
    services: 'Services',
    signIn: 'Sign in',
    yourAccount: 'Your account',
    openServices: 'Open with this account',
    basics: 'Basic settings',
    basicsLead: 'Your display name appears in rankings. Your handle is part of your player page URL.',
    handleHelp: 'Use 3–15 English letters, digits or underscores. Letters are saved in lowercase.',
    handleInterval: 'Once you change your handle, you can’t change it again for 30 days.',
    handleWait: (date: TemplateResult, previous: string) =>
      html`You can change your handle again from ${date}. You can go back to @${previous} at any time.`,
    playerPage: 'Player page',
    chooseImage: 'Choose image',
    avatarHelp: 'Choose a PNG, JPEG or WebP image. The center square is saved immediately.',
    methods: 'Sign-in methods',
    guestHelp: 'You can then sign in on other devices.',
    passkeyTitle: 'Passkeys',
    passkeyHelp: 'Use your device’s screen lock, fingerprint or face recognition to sign in.',
    passkeys: (n: number) => (n === 1 ? '1 passkey added' : `${n} passkeys added`),
    providers: 'Linked accounts',
    providerHelp: 'You can sign in to this Be-Music account with any service you link here.',
    logout: 'Sign out',
    guestLogout: 'If you sign out now, you won’t be able to sign back in to this guest account.',

    signedIn: (name: string, guest: boolean) => `Signed in as ${name}${guest ? ' (guest)' : ''}.`,
    lead: 'No email address required.',
    continue: 'Continue with this account',
    passkey: 'Sign in with a passkey',
    signInWith: (label: string) => `Sign in with ${label}`,
    linkedButton: (label: string) => `${label} (linked)`,
    linked: (label: string) => `${label} is linked.`,
    link: (label: string) => `Link ${label}`,
    guestStart: 'Start a guest account',
    entry: 'Sign up or sign in',
    signUp: 'Sign up',
    signUpWith: (label: string) => `Sign up with ${label}`,
    passkeyStart: 'Sign up with a passkey',
    guestHint: 'Your guest account works only in this browser. Before signing out, open account settings. ',
    addPasskey: 'Add a passkey',
    signOut: 'Sign out of Accounts',
    profile: 'Profile',
    handle: 'Handle',
    displayName: 'Display name',
    profileLead: 'Edit the introduction and links each service shows.',
    editProfile: (service: string) => `${service} profile settings`,
    saveBasics: 'Save basic settings',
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
      'We couldn’t create a passkey. You’re signed in as a guest. You can try again after setting up your profile.',
    welcome: {
      title: 'Welcome to Be-Music',
      lead: 'Your account is ready.',
      steps: ['Profile', 'Done'],
      stepOf: (step: number, total: number) => `Step ${step} of ${total}`,
      profileTitle: 'What name would you like to play under?',
      profileLead: 'Your display name appears in the rankings and on your player page. You can change it later.',
      displayNameHint: 'Up to 32 characters, in any script.',
      handleHint: 'Use 3–15 letters, digits or underscores. Your player page URL is /players/your-handle.',
      customize: 'Set your handle and avatar',
      customizeAvatar: 'Set your avatar',
      profileLater: 'Set up later',
      avatarLead: 'Choose an image to replace your avatar. It saves immediately.',
      saveAndNext: 'Save and continue',
      doneTitle: 'You’re all set!',
      guestLead: 'Your guest account works only in this browser.',
      guestPlay: 'Play now',
      keepTitle: 'Keep using this account',
      keepLead: 'You can use the same account on other devices and choose your handle.',
      keepPasskey: 'Add a passkey',
      keepWith: (label: string) => `Link ${label}`,
      doneLead: 'One account gives you access to all Be-Music services.',
      continueBack: 'Continue',
      returnTo: (service: string) => `Return to ${service}`,
      services: { play: 'Play tracks', scoreboard: 'View rankings', registry: 'Find and publish tracks' },
      goDashboard: 'Open the dashboard',
    },
  },
  ja: {
    guest: 'ゲスト',
    services: 'サービス',
    signIn: 'ログイン',
    yourAccount: 'アカウント設定',
    openServices: 'このアカウントで開く',
    basics: '基本設定',
    basicsLead: '表示名はランキングに、ユーザー名はプレイヤーページの URL に使われます。',
    handleHelp: '半角英数字と「_」で 3〜15 文字。英字は小文字で保存されます。',
    handleInterval: 'ユーザー名を変更すると、そのあと 30 日間は変更できません。',
    handleWait: (date: TemplateResult, previous: string) =>
      html`次に変更できるのは ${date} 以降です。直前の @${previous} にはいつでも戻せます。`,
    playerPage: 'プレイヤーページ',
    chooseImage: '画像を選ぶ',
    avatarHelp: 'PNG・JPEG・WebP の画像を選ぶと、中央を正方形に切り抜いてすぐに保存します。',
    methods: 'ログイン方法',
    guestHelp: 'ほかの端末でもこのアカウントを使えます。',
    passkeyTitle: 'パスキー',
    passkeyHelp: '端末の画面ロックや指紋認証、顔認証でログインできます。',
    passkeys: (n: number) => `パスキーを ${n} 件登録済み`,
    providers: '外部アカウント連携',
    providerHelp: '連携すると、次回からそのサービスを使って Be-Music にログインできます。',
    logout: 'ログアウト',
    guestLogout: 'このままログアウトすると、このゲストアカウントに戻れなくなります。',

    signedIn: (name: string, guest: boolean) =>
      guest ? `${name}（ゲスト）でログイン中です。` : `${name} でログイン中です。`,
    lead: 'メールアドレスの入力は不要です。',
    continue: 'このアカウントで続ける',
    passkey: 'パスキーでログイン',
    signInWith: (label: string) => `${label} でログイン`,
    linkedButton: (label: string) => `${label}（連携済み）`,
    linked: (label: string) => `${label} は連携済みです。`,
    link: (label: string) => `${label} を連携`,
    guestStart: 'ゲストアカウントで始める',
    entry: '新規登録・ログイン',
    signUp: '新規登録',
    signUpWith: (label: string) => `${label} で新規登録`,
    passkeyStart: 'パスキーで新規登録',
    guestHint: 'ゲストアカウントはこのブラウザでのみ使えます。ログアウトする前に、アカウント設定で',
    addPasskey: 'パスキーを追加',
    signOut: 'Accounts からログアウト',
    profile: 'プロフィール',
    handle: 'ユーザー名',
    displayName: '表示名',
    profileLead: '各サービスで公開する自己紹介とリンクを編集できます。',
    editProfile: (service: string) => `${service} のプロフィール設定`,
    saveBasics: '基本設定を保存',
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
      'パスキーを作成できなかったため、ゲストとしてログインしました。プロフィール設定後に、もう一度パスキーを追加できます。',
    welcome: {
      title: 'Be-Music へようこそ',
      lead: 'アカウントを作成しました。',
      steps: ['プロフィール', '完了'],
      stepOf: (step: number, total: number) => `ステップ ${step} / ${total}`,
      profileTitle: 'どんな名前で遊びますか？',
      profileLead: '表示名はランキングやプレイヤーページに表示されます。あとから変更できます。',
      displayNameHint: '32 文字まで。日本語も使えます。',
      handleHint: '半角英数字と「_」で 3〜15 文字にしてください。プレイヤーページの URL は /players/ユーザー名 です。',
      customize: 'ユーザー名とアバターを設定する',
      customizeAvatar: 'アバターを設定する',
      profileLater: 'あとで設定する',
      avatarLead: '画像を選ぶと、すぐにアバターが変更されます。',
      saveAndNext: '保存して次へ',
      doneTitle: '準備ができました！',
      guestLead: 'ゲストアカウントは、このブラウザでのみ利用できます。',
      guestPlay: 'プレイする',
      keepTitle: 'このアカウントを引き続き使う',
      keepLead: 'ほかの端末でも同じアカウントを使えるようになり、ユーザー名も選べます。',
      keepPasskey: 'パスキーを追加',
      keepWith: (label: string) => `${label} と連携`,
      doneLead: 'Be-Music のすべてのサービスを、ひとつのアカウントで利用できます。',
      continueBack: '続ける',
      returnTo: (service: string) => `${service} に戻る`,
      services: { play: '楽曲をプレイする', scoreboard: 'ランキングを見る', registry: '楽曲を探す・公開する' },
      goDashboard: 'ダッシュボードを開く',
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
  /** When the player may change the handle, and the one they left last. */
  handleChange?: HandleChange;
}

/** When the handle can change: the date an account waits for, or the rule before it changes. */
function handleNote(t: (typeof TEXT)[Locale], locale: Locale, change: HandleChange | undefined) {
  if (change?.nextChangeAt === undefined || change.previousHandle === undefined) return t.handleInterval;
  const intlLocale = locale === 'ja' ? 'ja-JP' : 'en-GB';
  const utc = new Intl.DateTimeFormat(intlLocale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const date = localTimeTemplate({
    at: change.nextChangeAt.getTime(),
    fallback: `${utc.format(change.nextChangeAt)} UTC`,
    precision: 'datetime',
    locale: intlLocale,
  });
  return t.handleWait(date, change.previousHandle);
}

/** A service's own sign-in, which comes back to `path` there as this account. */
const signedInLink = (origin: string, path: string) => new URL(accountSignInPath(path), origin).href;

/** Where a player edits what each service adds to the profile. Nothing without a service, as for a guest. */
function serviceProfiles(
  t: (typeof TEXT)[Locale],
  handle: string,
  services: { scoreboard?: string; registry?: string },
): TemplateResult | typeof nothing {
  const { scoreboard, registry } = services;
  const link = (service: 'scoreboard' | 'registry', href: string) =>
    html`<a class="btn w-full justify-start whitespace-normal no-underline" data-variant="outline" href=${href}
      >${buttonIcon(service)}${t.editProfile(SERVICE_LABELS[service])}<span class="ms-auto" aria-hidden="true"
        >→</span
      ></a
    >`;
  if (!scoreboard && !registry) return nothing;
  return html`<section class="card" data-size="sm" aria-labelledby="profile-title">
    <header>
      <h2 id="profile-title">${t.profile}</h2>
      <p>${t.profileLead}</p>
    </header>
    <section class="grid gap-2">
      ${
        // The form is folded on the player page; the fragment unfolds it.
        scoreboard
          ? link('scoreboard', signedInLink(scoreboard, `/players/${encodeURIComponent(handle)}#player-bio`))
          : nothing
      }
      ${registry ? link('registry', signedInLink(registry, '/settings')) : nothing}
    </section>
  </section>`;
}

function profileControls(
  locale: Locale,
  profile: AccountProfile | undefined,
  guest: boolean,
  services: { scoreboard?: string; registry?: string },
) {
  if (!profile) return nothing;
  const t = TEXT[locale];
  const { scoreboard } = services;
  const playerPath = `/players/${encodeURIComponent(profile.handle)}`;
  return html`<div class="grid min-w-0 gap-5 md:row-span-2">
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
    <section class="card" data-size="sm" aria-labelledby="basics-title">
      <header>
        <h2 id="basics-title">${t.basics}</h2>
        <p>${t.basicsLead}</p>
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
              ?disabled=${guest}
              aria-describedby="handle-hint handle-status"
            />
            <p id="handle-hint" class="text-muted-foreground text-xs">
              ${guest ? clientMessages(locale).errors['guest-handle'] : html`${t.handleHelp}<br />${handleNote(t, locale, profile.handleChange)}`}
            </p>
            <p class="text-sm empty:hidden" id="handle-status" aria-live="polite"></p>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <button class="btn" type="submit">${t.saveBasics}</button>
            ${scoreboard ? html`<a class=${LINK_CLASS} href=${new URL(playerPath, scoreboard).href}>${t.playerPage} ↗</a>` : nothing}
          </div>
          <be-music-status class="text-destructive text-sm" id="profile-status" role="status"></be-music-status>
        </form>
      </section>
    </section>
    ${serviceProfiles(t, profile.handle, services)}
  </div>`;
}

function entryTab(id: 'register' | 'login', label: string, selected: boolean) {
  return html`<button
    type="button"
    role="tab"
    id=${id + '-tab'}
    aria-controls=${id + '-panel'}
    aria-selected=${String(selected)}
    tabindex=${selected ? '0' : '-1'}
    class=${`${id === 'login' ? 'peer col-start-2' : 'col-start-1'} relative z-10 row-start-1 min-h-10 cursor-pointer rounded-md text-sm font-medium text-muted-foreground aria-selected:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:aria-selected:bg-background motion-reduce:aria-selected:shadow-sm`}
  >
    ${label}
  </button>`;
}

function entryTabs(t: (typeof TEXT)[Locale], registering: boolean) {
  return html`<div
    class="group bg-muted grid grid-cols-2 rounded-lg p-1"
    role="tablist"
    aria-labelledby="accounts-title"
    data-entry-tabs
  >
    ${entryTab('register', t.signUp, registering)} ${entryTab('login', t.signIn, !registering)}
    <span
      aria-hidden="true"
      class="pointer-events-none col-start-1 row-start-1 rounded-md bg-background shadow-sm peer-aria-selected:translate-x-full motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-in-out group-has-[:focus-visible]:transition-none motion-reduce:hidden"
    ></span>
  </div>`;
}

const onboardingMain = 'mx-auto grid w-full max-w-5xl content-center px-4 py-6 md:min-h-[calc(100svh-11rem)] md:py-12';
const onboardingCard =
  'bg-card text-card-foreground mx-auto grid w-full max-w-lg overflow-hidden rounded-2xl border shadow-lg shadow-slate-900/5 md:min-h-[32rem] md:max-w-none md:grid-cols-[45%_55%]';
const onboardingHeader = 'bg-muted grid min-w-0 content-center gap-4 p-5 md:gap-6 md:px-8 md:py-12 md:text-center';
const onboardingBody = 'grid min-w-0 content-center p-5 sm:p-8 lg:p-12';

/** The record at sign-in and the player's avatar during setup share the same seven lanes. */
const playLanes = html`<svg
  class="absolute hidden h-full w-full text-foreground md:block"
  viewBox="0 0 336 240"
  fill="currentColor"
>
  <g class="opacity-[0.07]" stroke="currentColor" fill="none">
    <path d="M0 48h336M0 120h336M0 192h336" stroke-dasharray="4 4"></path>
    <path d="M24 12v216M72 12v216M120 12v216M168 12v216M216 12v216M264 12v216M312 12v216"></path>
  </g>
  <path
    class="opacity-30"
    d="M4 75h40v6H4zM4 183h40v6H4zM100 39h40v6h-40zM196 201h40v6h-40zM292 93h40v6h-40zM292 165h40v6h-40z"
  ></path>
  <path
    class="text-blue-600/70 dark:text-blue-400"
    d="M52 129h40v6H52zM52 201h40v6H52zM148 21h40v6h-40zM244 57h40v6h-40zM244 147h40v6h-40z"
  ></path>
</svg>`;

const entryRecord = html`<div class="relative hidden h-52 place-items-center md:grid lg:h-60" aria-hidden="true">
  ${playLanes}
  <svg class="relative size-28 lg:size-40" viewBox="0 0 160 160" fill="none">
    <circle cx="80" cy="80" r="78" fill="#16171c" stroke="#363840" stroke-width="2" />
    <g stroke="#34363e">
      ${[38, 43, 48, 53, 58, 63, 68, 73].map((radius) => html`<circle cx="80" cy="80" r=${radius}></circle>`)}
    </g>
    <path fill="#fff" opacity=".12" d="M80 80 21 33A76 76 0 0 1 47 12ZM80 80l59 47a76 76 0 0 1-26 21Z" />
    <circle cx="80" cy="80" r="31" fill="#4078ee" />
    <circle cx="80" cy="80" r="25" stroke="#fff" opacity=".35" />
    <circle cx="80" cy="80" r="5" fill="currentColor" class="text-muted" />
  </svg>
</div>`;

export function renderAccountPage(input: {
  signedIn: boolean;
  anonymous: boolean;
  name: string;
  login: boolean;
  register?: boolean;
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
      className: input.signedIn ? undefined : 'btn min-h-11 w-full whitespace-normal',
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
  const registering = input.register === true;
  const entryMethods = (register: boolean) => {
    const id = register ? 'register' : 'login';
    const label = register ? t.signUpWith : t.signInWith;
    return html`<section
      role="tabpanel"
      id=${id + '-panel'}
      aria-labelledby=${id + '-tab'}
      ?hidden=${register !== registering}
    >
      <div class="grid gap-2">
        ${register ? button('passkey-start', t.passkeyStart, true) : button('passkey', t.passkey, true)}
        <div
          class=${input.google && input.discord ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-2' : 'contents'}
        >
          ${input.google ? button('google', label('Google')) : nothing}
          ${input.discord ? button('discord', label('Discord')) : nothing}
        </div>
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
  const status = html`<be-music-status class="text-destructive text-sm" id="status" role="status" aria-live="polite"
    >${input.notice ?? ''}</be-music-status
  >`;
  if (account && !input.login) {
    const open = (service: 'play' | 'scoreboard' | 'registry') => {
      const origin = input.apps?.[service];
      return origin === undefined ? undefined : new URL('/api/auth/sign-in', origin).href;
    };
    const destinations = { play: open('play'), scoreboard: open('scoreboard'), registry: open('registry') };
    const services = Object.values(destinations).every((href) => href === undefined)
      ? nothing
      : html`<section class="mt-9" aria-labelledby="services-heading">
          <h2 class="mb-4 text-lg font-semibold tracking-tight" id="services-heading">${t.openServices}</h2>
          ${serviceCards({ locale, label: t.openServices, destinations })}
        </section>`;
    const profile = input.profile;
    const profileSettings = profileControls(
      locale,
      profile,
      input.anonymous,
      input.anonymous ? {} : { scoreboard: input.apps?.scoreboard, registry: input.apps?.registry },
    );
    const methods = html`<section class="card" data-size="sm" aria-labelledby="methods-title">
      <header>
        <h2 class="scroll-mt-24" id="methods-title">${t.methods}</h2>
        ${input.anonymous ? html`<p>${guestAction(locale, input)} ${t.guestHelp}</p>` : nothing}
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
        <p>
          ${input.anonymous ? html`${t.guestLogout} <a class=${LINK_CLASS} href="#methods-title">${locale === 'ja' ? 'ログアウトする前に設定する' : 'Set up access before signing out'}</a>` : t.footnote}
        </p>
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
        ${services}
      </main>`,
    });
  }
  return accountsDocument(input, {
    account,
    accountHref: input.signedIn ? '/account' : '/sign-in',
    requestPath: registering ? '/sign-up' : input.login ? '/sign-in' : '/account',
    // The account page belongs to the Dashboard, so its header keeps the Dashboard's title.
    headerTitle: input.login ? undefined : 'Be-Music Dashboard',
    main: html`<main class=${onboardingMain} id="main">
      <section class=${onboardingCard} aria-labelledby="accounts-title">
        <header class=${onboardingHeader}>
          <div>
            <h1 class="text-xl font-semibold tracking-tight lg:text-2xl" id="accounts-title">
              ${!input.signedIn ? t.entry : input.login ? t.signIn : t.yourAccount}
            </h1>
            <p class="mt-1 text-sm text-muted-foreground wrap-anywhere">
              ${input.signedIn ? t.signedIn(input.name || t.guest, input.anonymous) : t.lead}
            </p>
          </div>
          ${entryRecord}
        </header>
        <div class=${onboardingBody}>
          ${
            input.signedIn
              ? html`<section class="grid gap-3">
                  ${input.login ? button('continue', t.continue, true) : nothing}
                  ${input.login ? button('passkey', t.passkey) : nothing}
                  ${providerControl('discord', 'Discord', input.discord, input.linkedDiscord === true)}
                  ${providerControl('google', 'Google', input.google, input.linkedGoogle === true)}
                  ${button('add-passkey', t.addPasskey, !input.login)}${button('sign-out', t.signOut)}
                </section>`
              : html`<div class="grid gap-5">
                  ${entryTabs(t, registering)} ${entryMethods(true)} ${entryMethods(false)}
                  <section class="grid gap-2 border-t pt-4">
                    ${button('guest', t.guestStart)}
                    <p class="text-muted-foreground text-sm">${t.guestHint}${guestAction(locale, input)}</p>
                  </section>
                </div>`
          }
          ${status}
        </div>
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
    release,
    ...services,
    navLabel: t.services,
    siteLinks: [
      { href: '/', label: locale === 'ja' ? 'Be-Music について' : 'About Be-Music' },
      ...(input.showDonateLink && input.apps?.donate
        ? [{ href: new URL('/api/auth/sign-in', input.apps.donate).href, label: t.donate }]
        : []),
    ],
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
            accountMenu: {
              links: [
                { kind: 'dashboard', label: locale === 'ja' ? 'ダッシュボード' : 'Dashboard', href: '/dashboard' },
              ],
              signOut: { formAction: '/sign-out' },
            },
            requestURL: input.requestURL ?? page.requestPath,
          })}
          ${page.main} ${footer}
          <script type="module" src="/assets/client.js"></script>
        </body>
      </html>`,
  );
}

/** Seven play lanes frame the avatar. The outputs follow the player's profile fields. */
function welcomeIdentity(profile: { handle: string; displayName: string; avatarURL: string }) {
  return html`<div class="flex min-w-0 items-center gap-3 md:flex-col md:gap-4">
    <div class="relative grid size-16 shrink-0 place-items-center md:h-52 md:w-full lg:h-60" aria-hidden="true">
      ${playLanes}
      <div class="bg-muted relative size-16 rounded-full ring-8 ring-muted md:size-28 lg:size-32">
        ${avatarTemplate({ src: profile.avatarURL, size: 128, className: 'size-full! [&>img]:size-full!', alt: '' })}
      </div>
    </div>
    <div class="grid min-w-0 gap-0.5 [overflow-wrap:anywhere] md:w-full md:text-center">
      <output for="welcome-display-name" dir="auto" class="text-lg font-semibold tracking-tight md:text-2xl"
        >${profile.displayName}</output
      >
      <output for="welcome-handle" dir="ltr" class="text-sm text-muted-foreground">@${profile.handle}</output>
    </div>
  </div>`;
}

type WelcomeInput = Parameters<typeof renderWelcomePage>[0];

/** Only known service names appear on the button. The original sign-in request controls the destination. */
function returnButton(input: WelcomeInput) {
  const w = TEXT[input.locale ?? 'en'].welcome;
  const client = input.returnClient;
  const label =
    client === 'play' || client === 'scoreboard' || client === 'registry'
      ? w.returnTo(SERVICE_LABELS[client])
      : !input.continuing && input.next === '/dashboard'
        ? w.goDashboard
        : w.continueBack;
  return html`<button class="btn min-h-10 w-full whitespace-normal" type="button" data-action="welcome-finish">
    ${label}
  </button>`;
}

function serviceChoices(input: WelcomeInput) {
  const w = TEXT[input.locale ?? 'en'].welcome;
  const apps = input.apps ?? {};
  return html`<p class="text-muted-foreground text-sm leading-relaxed text-balance [word-break:auto-phrase]">
      ${w.doneLead}
    </p>
    ${
      input.continuing
        ? returnButton(input)
        : html`<nav class="grid gap-2" aria-label=${TEXT[input.locale ?? 'en'].services}>
            ${(['play', 'scoreboard', 'registry'] as const).map((service) => {
              const origin = apps[service];
              return !origin
                ? nothing
                : html`<a
                    class="group hover:bg-muted focus-visible:ring-ring flex items-center gap-3 rounded-lg border p-3 no-underline focus-visible:ring-2"
                    href=${new URL('/api/auth/sign-in', origin).href}
                  >
                    <span class="bg-muted grid size-9 shrink-0 place-items-center rounded-md"
                      >${buttonIcon(service)}</span
                    >
                    <span class="grid min-w-0 gap-0.5 text-sm">
                      <span class="font-semibold">${SERVICE_LABELS[service]}</span>
                      <span class="text-muted-foreground">${w.services[service]}</span>
                    </span>
                    <svg
                      aria-hidden="true"
                      class="text-muted-foreground group-hover:text-foreground ms-auto size-4 shrink-0"
                      viewBox="0 0 16 16"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                    >
                      <path d="m6 3 5 5-5 5"></path>
                    </svg>
                  </a>`;
            })}
            <a
              class="btn mt-2 min-h-10 w-full whitespace-normal"
              data-variant="outline"
              href=${apps.dashboard ?? '/dashboard'}
              >${buttonIcon('dashboard')}${w.goDashboard}</a
            >
          </nav>`
    }`;
}

/** Offer linking on the last screen without interrupting the return to the requesting app. */
function guestFinish(input: WelcomeInput) {
  const w = TEXT[input.locale ?? 'en'].welcome;
  const play = !input.continuing && input.next === '/account' && input.apps?.play;
  const link = (method: 'google' | 'discord' | 'passkey', label: string) =>
    authButtonTemplate({
      action: method === 'passkey' ? 'add-passkey' : `link-${method}`,
      method,
      label,
      variant: 'outline',
    });
  return html`
    <p class="text-muted-foreground text-sm leading-relaxed">${w.guestLead}</p>
    ${
      play
        ? html`<a class="btn min-h-10 w-full" href=${new URL('/api/auth/sign-in', play).href}>${w.guestPlay}</a>`
        : returnButton(input)
    }
    <div class="mt-2 grid gap-3 border-t pt-5">
      <p class="text-muted-foreground text-sm leading-relaxed">
        ${guestAction(input.locale ?? 'en', input)} ${w.keepLead}
      </p>
      <details class="group" data-guest-methods ?open=${input.step === 'finish' && !!input.notice}>
        <summary
          class="flex min-h-10 cursor-pointer list-none items-center justify-center gap-2 rounded-md border text-sm font-medium hover:bg-muted [&::-webkit-details-marker]:hidden"
        >
          ${w.keepTitle}
          <svg
            aria-hidden="true"
            class="size-4 group-open:rotate-180"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
          >
            <path d="m5 8 5 5 5-5"></path>
          </svg>
        </summary>
        <div class="grid gap-2 pt-3">
          ${link('passkey', w.keepPasskey)}
          ${input.google && !input.linkedGoogle ? link('google', w.keepWith('Google')) : nothing}
          ${input.discord && !input.linkedDiscord ? link('discord', w.keepWith('Discord')) : nothing}
        </div>
      </details>
    </div>
  `;
}

/** The profile and finish screens share the original destination, including a pending app sign-in. */
export function renderWelcomePage(input: {
  anonymous: boolean;
  name: string;
  discord: boolean;
  google: boolean;
  linkedDiscord?: boolean;
  linkedGoogle?: boolean;
  next: string;
  continuing: boolean;
  returnClient?: string;
  step: 'profile' | 'finish';
  notice?: string;
  locale?: Locale;
  requestURL?: string;
  profile?: AccountProfile;
  apps?: Record<string, string>;
  showDonateLink?: boolean;
  buildInfo?: BuildInfo;
}): string {
  const locale = input.locale ?? 'en';
  const t = TEXT[locale];
  const w = t.welcome;
  const steps = ['profile', 'finish'] as const;
  // The placeholder names (`Anonymous`, `Player`) are left out of the field, so the player types their own.
  const placeholderName = ['Anonymous', 'Player'].includes(input.profile?.displayName ?? '');
  const progress = (current: (typeof steps)[number]) => {
    const index = steps.indexOf(current) + 1;
    return html`<div class="flex items-center justify-between gap-2" data-welcome-progress>
      <p class="text-sm font-medium text-blue-700 dark:text-blue-300">
        ${w.stepOf(index, steps.length)} · ${w.steps[index - 1]}
      </p>
      <div aria-hidden="true" class="flex gap-1.5">
        ${steps.map((_, i) => html`<span class=${i < index ? 'h-1 w-6 rounded-full bg-blue-600 dark:bg-blue-400' : 'bg-muted h-1 w-6 rounded-full'}></span>`)}
      </div>
    </div>`;
  };
  const profileStep = input.profile
    ? html`<section class="grid min-w-0 gap-4" data-welcome-step="profile" ?hidden=${input.step !== 'profile'}>
        ${progress('profile')}
        <h2 class="text-2xl leading-tight font-semibold tracking-tight text-balance lg:text-[1.75rem]" tabindex="-1">
          ${w.profileTitle}
        </h2>
        <p class="text-muted-foreground text-sm leading-relaxed">${w.profileLead}</p>
        <form id="welcome-profile-form" class="grid min-w-0 gap-4" data-next="finish">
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
          <details class="group border-y">
            <summary
              class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden"
            >
              ${input.anonymous ? w.customizeAvatar : w.customize}
              <svg
                aria-hidden="true"
                class="size-5 shrink-0 group-open:rotate-180"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
              >
                <path d="m5 8 5 5 5-5"></path>
              </svg>
            </summary>
            <div class="grid min-w-0 gap-4 pb-4">
              ${
                input.anonymous
                  ? nothing
                  : html`<div class="field">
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
                        aria-describedby="welcome-handle-status welcome-handle-note"
                      />
                      <p class="text-xs" id="welcome-handle-status" aria-live="polite">${w.handleHint}</p>
                      <p class="text-xs" id="welcome-handle-note">
                        ${handleNote(t, locale, input.profile.handleChange)}
                      </p>
                    </div>`
              }
              <div class="flex items-center gap-4">
                ${avatarTemplate({ src: input.profile.avatarURL, size: 64, className: 'size-16', alt: t.yourAvatar })}
                <p class="text-muted-foreground text-sm leading-relaxed">${w.avatarLead}</p>
              </div>
              <div class="field">
                <label for="avatar-input">${t.uploadAvatar}</label
                ><input class="input" type="file" id="avatar-input" accept="image/png,image/jpeg,image/webp" />
              </div>
            </div>
          </details>
          <div class="mt-2 flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
            <button class="btn min-h-10 min-w-36 whitespace-normal" type="submit">${w.saveAndNext}</button>
            <button class="btn min-h-10 whitespace-normal" data-variant="ghost" type="button" data-welcome-go="finish">
              ${w.profileLater}
            </button>
          </div>
        </form>
      </section>`
    : nothing;
  const finishStep = html`<section class="grid gap-4" data-welcome-step="finish" ?hidden=${input.step !== 'finish'}>
    ${progress('finish')}
    <h2 class="text-2xl leading-tight font-semibold tracking-tight text-balance lg:text-[1.75rem]" tabindex="-1">
      ${w.doneTitle}
    </h2>
    ${input.anonymous ? guestFinish(input) : serviceChoices(input)}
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
    main: html`<main class=${onboardingMain} id="main" data-welcome data-welcome-next=${input.next}>
      <section class=${onboardingCard} aria-labelledby="welcome-title">
        <header class=${onboardingHeader}>
          <div>
            <h1 class="text-xl font-semibold tracking-tight lg:text-2xl" id="welcome-title">${w.title}</h1>
            <p class="mt-1 text-sm text-muted-foreground">${w.lead}</p>
          </div>
          ${input.profile ? welcomeIdentity(input.profile) : nothing}
        </header>
        <div class=${onboardingBody}>
          ${profileStep} ${finishStep}
          <be-music-status class="text-destructive text-sm" id="status" role="status" aria-live="polite"
            >${input.notice ?? ''}</be-music-status
          >
        </div>
      </section>
    </main>`,
  });
}
