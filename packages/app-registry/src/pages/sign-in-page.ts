import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';

/** What the sign-in page says: what needs the Account, and why a guest cannot go on. */
export interface SignInText {
  heading: string;
  lead: string;
  /** The heading a guest sees, where it differs. */
  guestHeading?: string;
  guestLead: string;
}

/** Where an Account adds a passkey or links another sign-in, as the account menu leads there. */
const ACCOUNT_SETTINGS_PATH = '/api/auth/manage';

const TEXT = {
  en: {
    heading: 'Sign in to continue',
    lead: 'Sign in to register and manage tracks and packages.',
    guestHeading: 'Set up your account first',
    guestLead: 'Guest accounts cannot register tracks. Add a passkey, or link Google or Discord to your account.',
    signIn: 'Sign in',
    accountSettings: 'Open account settings',
  },
  ja: {
    heading: 'ログインが必要です',
    lead: '楽曲やパッケージを登録・管理するには、ログインしてください。',
    guestHeading: 'アカウントの設定が必要です',
    guestLead:
      'ゲストアカウントでは、楽曲を登録できません。パスキーを追加するか、Google または Discord と連携してください。',
    signIn: 'ログイン',
    accountSettings: 'アカウント設定を開く',
  },
} as const satisfies Record<Locale, SignInText & { signIn: string; accountSettings: string }>;

/** The button that signs in and returns to `returnTo`. */
export const signInButton = (locale: Locale, returnTo: string, outline = false) =>
  html`<a class="btn" data-variant=${outline ? 'outline' : nothing} href=${accountSignInPath(returnTo)} data-sign-in
    >${TEXT[locale].signIn}</a
  >`;

/** The button that leads a guest to what makes the Account a full one. */
export const accountSettingsButton = (locale: Locale) =>
  html`<a class="btn" href=${ACCOUNT_SETTINGS_PATH} data-account-settings>${TEXT[locale].accountSettings}</a>`;

/** The heading of the sign-in page, which also names its tab. */
export const signInHeading = (locale: Locale, guest: boolean, text: SignInText = TEXT[locale]): string =>
  guest ? (text.guestHeading ?? text.heading) : text.heading;

/** Sign-in prompt for a signed-out visitor or a guest; signing in returns to `returnTo`. */
export function signInBody(
  locale: Locale,
  guest: boolean,
  returnTo = '/',
  text: SignInText = TEXT[locale],
): TemplateResult {
  return html`<div class="grid max-w-prose gap-4">
    <div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${signInHeading(locale, guest, text)}</h1>
      <p class="text-sm">${guest ? text.guestLead : text.lead}</p>
    </div>
    <div>${guest ? accountSettingsButton(locale) : signInButton(locale, returnTo)}</div>
  </div>`;
}
