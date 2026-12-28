import { accountSignInPath } from './account.ts';
import { html, render, type TemplateResult } from 'lit';
import { type ServiceAccountMenu, type ServiceHeaderAccount } from '@be-music/service-web-theme';
import { serviceHeaderTemplate, serviceSkipLinkTemplate } from '@be-music/service-web-theme/client';
import {
  enterTouchFullscreen,
  getFullscreenElement,
  playerFullscreenElement,
  toggleFullscreen,
  type FullscreenDocumentLike,
  type FullscreenElementLike,
} from './fullscreen.ts';
import { onPlayerLangChange, playerLang, playerText, setPlayerLang, type PlayerLang } from './player-copy.ts';
import { footerServiceOrigins, scoreboardAvatarURL, scoreboardLink } from './service-links.ts';

/** The signed-in account the header shows. */
export interface PlayerHeaderAccount {
  handle: string;
  displayName: string;
  anonymous: boolean;
  /** The avatar as the Scoreboard API reports it (a Scoreboard path or an absolute URL). */
  avatarUrl?: string;
}

export interface PlayerHeaderActions {
  /** Opens the Options dialog when it is closed, and closes it when it is open. `null` clears a binding. */
  toggleOptions?: (() => void) | null;
  /** Opens the Help dialog. `null` clears a binding. */
  openHelp?: (() => void) | null;
  /** Installs the player, or explains how; the button shows only while {@link setPlayerHeaderInstallable} says so. */
  install?: (() => void) | null;
  /** Opens the shared Accounts page. `null` clears a binding. */
  openSignIn?: (() => void) | null;
  /** Signs out, from the account menu. `null` clears a binding. */
  signOut?: (() => void) | null;
  /** Switches the player language in place, the same path as Help. */
  selectLanguage?: (lang: PlayerLang) => void;
}

const actions: {
  toggleOptions?: () => void;
  openHelp?: () => void;
  install?: () => void;
  openSignIn?: () => void;
  signOut?: () => void;
  selectLanguage: (lang: PlayerLang) => void;
} = {
  selectLanguage: (lang) => setPlayerLang(lang),
};

let account: PlayerHeaderAccount | undefined;
/** The account has not been read yet, so the header shows a placeholder rather than "Sign in". */
let accountLoading = true;
let host: HTMLElement | undefined;
/** An odd number of Settings clicks arrived before the menu existed, so the first bind should open it. */
let pendingMenu = false;
let pendingSignIn = false;
let pendingHelp = false;
/** Whether the Options dialog is open. The gear's `aria-expanded` follows it. */
let settingsOpen = false;
/** Whether the player can be installed here, so the header shows Install. */
let installable = false;

/** The document the header's fullscreen button reads. Fullscreen covers the play surface (`#main`) on every device. */
export interface PlayerHeaderFullscreenDocument extends FullscreenDocumentLike {
  documentElement: FullscreenElementLike & { classList: { contains(token: string): boolean } };
  querySelector(selector: string): FullscreenElementLike | null;
}

/**
 * The element the header toggles: the play surface (`#main`), the same target as a double-click and a phone's first
 * tap. The site header and the site footer sit outside it.
 */
export function playerHeaderFullscreenTarget(doc: PlayerHeaderFullscreenDocument): FullscreenElementLike {
  return playerFullscreenElement(doc);
}

/**
 * Enters or leaves fullscreen with the player's existing helpers. A phone that is still windowed uses
 * {@link enterTouchFullscreen} (the play surface, then landscape). Anything else uses {@link toggleFullscreen}.
 */
export async function togglePlayerHeaderFullscreen(
  doc: PlayerHeaderFullscreenDocument,
  screenLike?: { orientation?: { lock?: (orientation: string) => Promise<void> } },
): Promise<void> {
  const target = playerHeaderFullscreenTarget(doc);
  const enteringOnPhone = doc.documentElement.classList.contains('phone') && getFullscreenElement(doc) === null;
  if (enteringOnPhone) {
    if (screenLike === undefined) await enterTouchFullscreen(target, doc);
    else await enterTouchFullscreen(target, doc, screenLike);
    return;
  }
  await toggleFullscreen(target, doc);
}

/**
 * The shared header for Play: it spans the viewport, Settings sits where other services put the Play link, and
 * fullscreen sits beside Settings.
 */
export function playerServiceHeaderTemplate(input: {
  locale: PlayerLang;
  hostname: string;
  requestURL: string;
  account?: PlayerHeaderAccount;
  /** The account is still being read: a placeholder stands where it will show. */
  accountLoading?: boolean;
  /** The page is fullscreen, so the button offers to leave. */
  fullscreenActive?: boolean;
  /** The Options dialog is open, so the gear is expanded. */
  settingsOpen?: boolean;
  /** The player can be installed, so Install shows. */
  installable?: boolean;
}): TemplateResult {
  const signedIn: ServiceHeaderAccount | undefined =
    input.account === undefined
      ? undefined
      : {
          handle: input.account.handle,
          displayName: input.account.displayName,
          anonymous: input.account.anonymous,
          avatarURL:
            input.account.avatarUrl === undefined
              ? undefined
              : scoreboardAvatarURL(input.account.avatarUrl, input.hostname),
        };
  // Signed in, the avatar opens a menu: the player's Scoreboard page and Account settings in another tab, so the play
  // session stays, then Sign out, which the player runs in place.
  const accountHref = input.account === undefined ? accountSignInPath(input.requestURL) : '/api/auth/manage';
  const accountMenu: ServiceAccountMenu | undefined =
    input.account === undefined
      ? undefined
      : {
          links: [
            {
              kind: 'player',
              label: playerText().account.myPage,
              href: scoreboardLink(`/players/${encodeURIComponent(input.account.handle)}`, input.hostname),
              newTab: true,
            },
          ],
          signOut: { button: true },
        };
  return html`${serviceSkipLinkTemplate(input.locale)}${serviceHeaderTemplate({
    locale: input.locale,
    title: 'Be-Music Play',
    services: { hostname: input.hostname, origins: footerServiceOrigins(), current: 'play' },
    homeHref: '/',
    install: input.installable === true,
    help: true,
    settings: true,
    settingsOpen: input.settingsOpen === true,
    fullscreen: true,
    fullscreenActive: input.fullscreenActive === true,
    spanViewport: true,
    accountHref,
    account: signedIn,
    accountMenu,
    accountLoading: input.accountLoading === true,
    accountNewTab: true,
    requestURL: input.requestURL,
  })}`;
}

/** What a click in the header should do. `sign-in` only while signed out. */
export function classifyPlayerHeaderClick(
  target: { closest(selector: string): { lang?: string } | null },
  signedOut: boolean,
): 'install' | 'help' | 'settings' | 'fullscreen' | 'sign-in' | 'sign-out' | PlayerLang | undefined {
  if (target.closest('[data-service-header="install"]') !== null) return 'install';
  if (!signedOut && target.closest('[data-service-header="sign-out"]') !== null) return 'sign-out';
  if (target.closest('[data-service-header="help"]') !== null) return 'help';
  if (target.closest('[data-service-header="fullscreen"]') !== null) return 'fullscreen';
  if (target.closest('[data-service-header="settings"]') !== null) return 'settings';
  const language = target.closest('#language-menu a');
  if (language?.lang === 'en' || language?.lang === 'ja') return language.lang;
  if (signedOut && target.closest('[data-service-header="account"]') !== null) return 'sign-in';
  return undefined;
}

/** Remembers who is signed in (`undefined`: signed out), ends the loading placeholder and repaints the header. */
export function setPlayerHeaderAccount(next: PlayerHeaderAccount | undefined): void {
  account = next;
  accountLoading = false;
  paint();
}

/** Shows Install while the player can be installed here, and hides it once it is installed. */
export function setPlayerHeaderInstallable(next: boolean): void {
  if (installable === next) return;
  installable = next;
  paint();
}

/** The gear's `aria-expanded` follows the Options dialog. */
export function setPlayerHeaderSettingsOpen(open: boolean): void {
  if (settingsOpen === open) return;
  settingsOpen = open;
  paint();
}

/**
 * Wires Help, Settings, Sign in, Sign out and the language menu. Help, Settings and Sign in can arrive after the menu and the dialogs exist;
 * a click before that waits. A second Settings click before the menu exists cancels the first. Fullscreen calls
 * {@link togglePlayerHeaderFullscreen} itself.
 */
export function bindPlayerHeader(next: PlayerHeaderActions): void {
  if (next.toggleOptions === null) {
    actions.toggleOptions = undefined;
    pendingMenu = false;
  } else if (next.toggleOptions !== undefined) {
    actions.toggleOptions = next.toggleOptions;
    if (pendingMenu) {
      pendingMenu = false;
      next.toggleOptions();
    }
  }
  if (next.openHelp === null) {
    actions.openHelp = undefined;
    pendingHelp = false;
  } else if (next.openHelp !== undefined) {
    actions.openHelp = next.openHelp;
    if (pendingHelp) {
      pendingHelp = false;
      next.openHelp();
    }
  }
  if (next.install === null) actions.install = undefined;
  else if (next.install !== undefined) actions.install = next.install;
  if (next.openSignIn === null) {
    actions.openSignIn = undefined;
    pendingSignIn = false;
  } else if (next.openSignIn !== undefined) {
    actions.openSignIn = next.openSignIn;
    if (pendingSignIn) {
      pendingSignIn = false;
      next.openSignIn();
    }
  }
  if (next.signOut === null) actions.signOut = undefined;
  else if (next.signOut !== undefined) actions.signOut = next.signOut;
  if (next.selectLanguage !== undefined) actions.selectLanguage = next.selectLanguage;
}

/** Paints the header and keeps it on the player's language. Clicks stay on this element across repaints. */
export function mountPlayerHeader(root: HTMLElement): void {
  if (host === root) {
    paint();
    return;
  }
  // Adopt any server fallback once; subsequent updates belong to this render root.
  root.replaceChildren();
  host = root;
  root.addEventListener('click', onClick);
  onPlayerLangChange(() => paint());
  document.addEventListener('fullscreenchange', paint);
  document.addEventListener('webkitfullscreenchange', paint);
  paint();
}

function paint(): void {
  const root = host;
  if (root === undefined) return;
  const hostname = typeof location === 'undefined' ? 'localhost' : location.hostname;
  const requestURL = typeof location === 'undefined' ? '/' : `${location.pathname}${location.search}`;
  render(
    playerServiceHeaderTemplate({
      locale: playerLang(),
      hostname,
      requestURL,
      account,
      accountLoading,
      fullscreenActive: getFullscreenElement(document) !== null,
      settingsOpen,
      installable,
    }),
    root,
  );
}

function onClick(event: Event): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const kind = classifyPlayerHeaderClick(
    {
      closest: (selector) => {
        const match = target.closest(selector);
        return match === null ? null : { lang: match instanceof HTMLAnchorElement ? match.lang : undefined };
      },
    },
    account === undefined,
  );
  if (kind === undefined) return;
  event.preventDefault();
  const menu =
    kind === 'en' || kind === 'ja'
      ? host?.querySelector<HTMLElement>('#language-menu')
      : kind === 'sign-out'
        ? host?.querySelector<HTMLElement>('#account-menu')
        : undefined;
  if (menu?.matches(':popover-open')) menu.hidePopover();
  runPlayerHeaderAction(kind);
}

export function runPlayerHeaderAction(
  kind: 'install' | 'help' | 'settings' | 'fullscreen' | 'sign-in' | 'sign-out' | PlayerLang,
): void {
  if (kind === 'sign-out') {
    actions.signOut?.();
    return;
  }
  if (kind === 'install') {
    actions.install?.();
    return;
  }
  if (kind === 'help') {
    if (actions.openHelp !== undefined) actions.openHelp();
    else pendingHelp = true;
    return;
  }
  if (kind === 'fullscreen') {
    if (typeof document !== 'undefined') void togglePlayerHeaderFullscreen(document);
    return;
  }
  if (kind === 'settings') {
    if (actions.toggleOptions !== undefined) actions.toggleOptions();
    else pendingMenu = !pendingMenu;
    return;
  }
  if (kind === 'sign-in') {
    if (actions.openSignIn !== undefined) actions.openSignIn();
    else pendingSignIn = true;
    return;
  }
  actions.selectLanguage(kind);
}
