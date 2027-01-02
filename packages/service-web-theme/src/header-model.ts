import { serviceHrefs } from './footer.ts';
import { LOCALE_NAMES, LOCALES, withLocale, type Locale } from './locale.ts';

import type { NotificationBell } from './notification-bell-template.ts';
import { resolveAccountIdentity, type ServiceAccountIdentity } from './account-model.ts';

export type ServiceHeaderAccount = ServiceAccountIdentity;

/** A service's own entry in the account menu, above Account settings. `kind` picks the icon. */
export interface ServiceAccountMenuLink {
  kind: 'dashboard' | 'artist' | 'player' | 'registrations' | 'settings' | 'teams' | 'moderation';
  label: string;
  href: string;
  /** Opens in another tab, preserving the current application. */
  newTab?: boolean;
}

/**
 * What the signed-in account control opens: the service's own links, then Account settings (`accountHref`), then
 * Sign out. Sign out posts a form to `formAction`, or is a button the page handles (`data-service-header="sign-out"`).
 */
export interface ServiceAccountMenu {
  links?: readonly ServiceAccountMenuLink[];
  signOut?: { formAction: string } | { button: true };
}

export interface ServiceHeaderInput {
  locale: Locale;
  title: string;
  homeHref: string;
  services?: Pick<import('./footer.ts').ServiceFooterInput, 'hostname' | 'origins' | 'current'>;
  playHref?: string;
  /** Help button in front of the Play slot. The page opens its `#help-modal` from the click. */
  help?: boolean;
  /** Install button in front of Help, while the page can be installed. The page handles the click. */
  install?: boolean;
  /** Settings button in the Play slot. `playHref` is ignored. */
  settings?: boolean;
  /** The Settings button's menu is open. */
  settingsOpen?: boolean;
  /** Fullscreen toggle beside Settings. The page handles the click. */
  fullscreen?: boolean;
  /** The page is fullscreen, so the button offers to leave. */
  fullscreenActive?: boolean;
  /** The row fills the viewport. Other services keep the centered `max-w-5xl` column. */
  spanViewport?: boolean;
  /** Signed out: where Sign in goes. Signed in: the Account settings entry of the account menu. */
  accountHref: string;
  account?: ServiceHeaderAccount;
  /** The signed-in account menu's service links and Sign out. Account settings is always there. */
  accountMenu?: ServiceAccountMenu;
  /**
   * The page is still reading who is signed in. The account control is a placeholder in the signed-in control's box
   * until then, never "Sign in" for a player who turns out to be signed in. `account` is ignored.
   */
  accountLoading?: boolean;
  /** The signed-in account's notifications: a bell in front of the account control. */
  notifications?: NotificationBell;
  requestURL: string;
  /** Open Account settings in another tab, preserving the current application. */
  accountNewTab?: boolean;
}

/** Lucide icons, the same markup `lucide-static` gives the Scoreboard (`Icon` in app-scoreboard). */
const PLAY_ICON =
  '<svg class="lucide lucide-play" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/></svg>';
const SETTINGS_ICON =
  '<svg class="lucide lucide-settings" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/></svg>';
const HELP_ICON =
  '<svg class="lucide lucide-circle-help" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg>';
const INSTALL_ICON =
  '<svg class="lucide lucide-download" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg>';
const MAXIMIZE_ICON =
  '<svg class="lucide lucide-maximize" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
const MINIMIZE_ICON =
  '<svg class="lucide lucide-minimize" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>';

const DASHBOARD_ICON =
  '<svg class="lucide lucide-layout-dashboard" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>';
const PLAYER_ICON =
  '<svg class="lucide lucide-user" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
const REGISTRATIONS_ICON =
  '<svg class="lucide lucide-folder-open" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>';
const TEAMS_ICON =
  '<svg class="lucide lucide-users" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>';
const MODERATION_ICON =
  '<svg class="lucide lucide-shield" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>';
const ACCOUNT_SETTINGS_ICON =
  '<svg class="lucide lucide-user-cog" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 15H6a4 4 0 0 0-4 4v2"/><path d="m14.305 16.53.923-.382"/><path d="m15.228 13.852-.923-.383"/><path d="m16.852 12.228-.383-.923"/><path d="m16.852 17.772-.383.924"/><path d="m19.148 12.228.383-.923"/><path d="m19.53 18.696-.382-.924"/><path d="m20.772 13.852.924-.383"/><path d="m20.772 16.148.924.383"/><circle cx="18" cy="15" r="3"/><circle cx="9" cy="7" r="4"/></svg>';
const SIGN_OUT_ICON =
  '<svg class="lucide lucide-log-out" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/></svg>';

const MENU_LINK_ICONS: Record<ServiceAccountMenuLink['kind'], string> = {
  dashboard: DASHBOARD_ICON,
  artist: PLAYER_ICON,
  player: PLAYER_ICON,
  registrations: REGISTRATIONS_ICON,
  settings: SETTINGS_ICON,
  teams: TEAMS_ICON,
  moderation: MODERATION_ICON,
};

const CHEVRON_ICON =
  '<svg class="lucide lucide-chevron-down" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

const TEXT = {
  en: {
    nav: 'Site',
    signIn: 'Sign in',
    checkingAccount: 'Checking account…',
    play: 'Play',
    help: 'Help',
    install: 'Install',
    settings: 'Settings',
    dashboard: 'Dashboard',
    accountSettings: 'Account settings',
    signOut: 'Sign out',
    fullscreen: 'Full screen',
    fullscreenExit: 'Exit full screen',
    languageAria: (name: string) => `Language: ${name}`,
  },
  ja: {
    nav: 'サイト',
    signIn: 'ログイン',
    checkingAccount: 'アカウントを確認しています…',
    play: 'プレイ',
    help: 'ヘルプ',
    install: 'インストール',
    settings: '設定',
    dashboard: 'ダッシュボード',
    accountSettings: 'アカウント設定',
    signOut: 'ログアウト',
    fullscreen: 'フルスクリーン',
    fullscreenExit: 'フルスクリーン解除',
    languageAria: (name: string) => `言語: ${name}`,
  },
} as const;

export interface AccountMenuEntry {
  key: string;
  label: string;
  iconHTML: string;
  href: string;
  newTab: boolean;
}

export type AccountMenuSignOut =
  | { label: string; iconHTML: string; formAction: string }
  | { label: string; iconHTML: string; formAction?: undefined };

export interface HeaderAction {
  key: 'install' | 'help' | 'settings' | 'fullscreen' | 'play';
  label: string;
  iconHTML: string;
  href?: string;
  expanded?: boolean;
  pressed?: boolean;
  dialog?: string;
}

/** Shared presentation decisions for server markup and the Lit client view. */
export function resolveServiceHeader(input: ServiceHeaderInput) {
  const t = TEXT[input.locale];
  const actions: HeaderAction[] = [];
  if (input.install === true) actions.push({ key: 'install', label: t.install, iconHTML: INSTALL_ICON });
  if (input.help === true) actions.push({ key: 'help', label: t.help, iconHTML: HELP_ICON, dialog: 'help-modal' });
  if (input.settings === true)
    actions.push({
      key: 'settings',
      label: t.settings,
      iconHTML: SETTINGS_ICON,
      expanded: input.settingsOpen === true,
    });
  else if (input.playHref !== undefined)
    actions.push({ key: 'play', label: t.play, iconHTML: PLAY_ICON, href: input.playHref });
  if (input.fullscreen === true)
    actions.push({
      key: 'fullscreen',
      label: input.fullscreenActive === true ? t.fullscreenExit : t.fullscreen,
      iconHTML: input.fullscreenActive === true ? MINIMIZE_ICON : MAXIMIZE_ICON,
      pressed: input.fullscreenActive === true,
    });
  const loading = input.accountLoading === true;
  const account = loading ? undefined : input.account;
  const identity = account === undefined ? undefined : resolveAccountIdentity(account, input.locale);
  const menu = input.accountMenu;
  const links = [...(menu?.links ?? [])];
  if (
    (input.services?.current === 'play' || input.services?.current === 'registry') &&
    !links.some((link) => link.kind === 'dashboard')
  ) {
    links.push({
      kind: 'dashboard',
      label: t.dashboard,
      href: serviceHrefs(input.services).dashboard,
      newTab: input.accountNewTab === true,
    });
  }
  const menuLinks: AccountMenuEntry[] = [
    ...links.map((link) => ({
      key: link.kind,
      label: link.label,
      iconHTML: MENU_LINK_ICONS[link.kind],
      href: link.href,
      newTab: link.newTab === true,
    })),
    {
      key: 'account-settings',
      label: t.accountSettings,
      iconHTML: ACCOUNT_SETTINGS_ICON,
      href: input.accountHref,
      newTab: input.accountNewTab === true,
    },
  ];
  const signOut: AccountMenuSignOut | undefined =
    menu?.signOut === undefined
      ? undefined
      : 'formAction' in menu.signOut
        ? { label: t.signOut, iconHTML: SIGN_OUT_ICON, formAction: menu.signOut.formAction }
        : { label: t.signOut, iconHTML: SIGN_OUT_ICON };
  return {
    title: input.title,
    homeHref: input.homeHref,
    navLabel: t.nav,
    rowClass:
      input.spanViewport === true
        ? 'flex items-center gap-x-3 px-4 py-2.5 sm:gap-x-6'
        : 'mx-auto flex max-w-5xl items-center gap-x-3 px-4 py-2.5 sm:gap-x-6',
    badgeClass: input.spanViewport === true ? 'badge max-sm:hidden' : 'badge',
    account: {
      loading,
      loadingLabel: t.checkingAccount,
      signedIn: account !== undefined,
      href: input.accountHref,
      label: identity?.label ?? t.signIn,
      ariaLabel: identity?.ariaLabel,
      tooltip: identity?.tooltip,
      avatarURL: account?.avatarURL,
      iconHTML: CHEVRON_ICON,
      menu: { links: menuLinks, signOut },
    },
    actions,
    language: {
      label: t.languageAria(LOCALE_NAMES[input.locale]),
      choices: LOCALES.map((locale) => ({
        locale,
        label: LOCALE_NAMES[locale],
        href: withLocale(input.requestURL, locale),
        current: locale === input.locale,
      })),
    },
  };
}
export type ServiceHeaderView = ReturnType<typeof resolveServiceHeader>;
