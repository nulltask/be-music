import { release } from '../release.ts';
import { NOTIFICATIONS_PATH } from '@be-music/service-notifications';
import { TRANSFERS_PATH } from '../notifications/notices.ts';
import { adminText } from './admin-text.ts';
import { publisherLabel } from './publisher-label.ts';
import { actionIcon } from './action-icon.ts';
import {
  serviceOrigins,
  SERVICE_STYLESHEET_PATH,
  type BuildInfo,
  type Locale,
  type ServiceHeaderAccount,
} from '@be-music/service-web-theme';
import {
  html,
  nothing,
  popoverTemplate,
  renderHTML,
  serviceFooterTemplate,
  serviceHeaderTemplate,
  serviceSkipLinkTemplate,
  unsafeHTML,
  type NotificationBell,
  type TemplateResult,
  dialogCloseTemplate,
} from '@be-music/service-web-theme/server';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import type { PublisherContext } from '../publishers/context.ts';
import { publisherPath } from '../browse/browse.ts';
import { breadcrumbs, type Crumb } from './breadcrumbs.ts';
import { browseText } from './browse-text.ts';
import { entityIcon, entityLabel, type EntityKind } from './entity-icon.ts';
import { pageMetaTags, type PublicPageMeta } from './link-preview.ts';
import { WAITING_RING_CLASS } from './waiting-status.ts';
import { publisherText, type PublisherText } from './publisher-text.ts';
import { pageText } from './text.ts';

/** The header's sign-in link, which returns to the page it was followed from. */
export function signInHref(requestURL: string): string {
  const url = new URL(requestURL);
  return accountSignInPath(url.pathname + url.search);
}

export interface PageFrame {
  showCoursesAndTables?: boolean;
  issuer?: string | undefined;
  locale: Locale;
  requestURL: string;
  account?: ServiceHeaderAccount;
  /** Whether the signed-in Account moderates this Registry, whose account menu then leads to the moderators' page. */
  moderator?: boolean;
  /** The Publisher the signed-in Account acts as, and the ones it can switch to (`publisherContextOf`). */
  context?: PublisherContext;
  /** The header's bell, for a signed-in Account. */
  notifications?: NotificationBell;
  buildInfo?: BuildInfo;
  /** The client script's URL, on the signed-in author's pages: it uploads and keeps forms signed in. */
  clientScript?: string;
  embedScript?: string;
  /**
   * Seconds between reads of the page while a job runs (polling, section 3.2). With the client script the page
   * polls itself in place (src/pages/in-place.ts); without it the page reloads itself.
   */
  refreshSeconds?: number;
  /** A difficulty table's header URL, which `<meta name="bmstable">` names for the tools that read tables. */
  bmstable?: string;
  /** What a public page tells search engines and link previews; without it the page stays out of search engines. */
  publicMeta?: PublicPageMeta;
}

/**
 * The content security policy of the author pages: no inline script, the one client script from this origin, and
 * requests only back to the Registry. Forms post to the Registry; trying a draft redirects to `playOrigin`, which
 * `form-action` must allow too. The upload renews an ended session in a hidden frame that passes through Accounts
 * (`accountsOrigin`) and comes back to the Registry; only the page it lands on may be framed, and only by the Registry.
 * The header shows the Account's avatar, which Accounts serves, so `img-src` allows that origin.
 * A track page frames Be-Music Play's embed (`playOrigin`) to preview its newest Release.
 */
export const pageCSP = (playOrigin: string, accountsOrigin: string, frameAncestors = "'none'") =>
  `default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: ${accountsOrigin}; connect-src 'self'; frame-src 'self' ${accountsOrigin} ${playOrigin}; manifest-src 'self'; frame-ancestors ${frameAncestors}; base-uri 'none'; form-action 'self' ${playOrigin}`;

/** Where the author pages start: Studio's overview of what the Publisher the Account acts as is working on. */
export const STUDIO_PATH = '/studio';

/** Studio's list of the tracks the Publisher the Account acts as has registered. */
export const STUDIO_TRACKS_PATH = `${STUDIO_PATH}/tracks`;

/** Where the tracks selected in the track list go into a Package, a new one or one there is. */
export const ADD_TO_PACKAGE_PATH = `${STUDIO_PATH}/packages/add`;

/** The terms of use an upload is made under. */
export const TERMS_PATH = '/terms';

/** The guide for those who publish a BMS here. */
export const GUIDE_PATH = '/guide';

/** The web app manifest, with which a phone opens the Registry from its Home Screen as an app. */
export const MANIFEST_PATH = '/manifest.webmanifest';

/** The moderators' page, a 404 for anyone else. */
export const ADMIN_PATH = '/admin';

/** Where a moderator looks a Publisher up to read its Studio. */
export const ADMIN_STUDIO_PATH = `${ADMIN_PATH}/studio`;

/** A Publisher's Studio as a moderator reads it. */
export const moderatedStudioPath = (publisherId: string) => `${ADMIN_STUDIO_PATH}/${publisherId}`;

/** The sections of the public pages' navigation, in order, with the path each one starts at. */
export const SECTIONS = [
  ['tracks', '/tracks'],
  ['packages', '/packages'],
  ['courses', '/courses'],
  ['tables', '/difficulty-tables'],
  ['artists', '/artists'],
] as const;

export type Section = (typeof SECTIONS)[number][0];

/** What each section lists, for the icon beside its link. */
const SECTION_KINDS: Record<Section, EntityKind> = {
  artists: 'artist',
  tracks: 'track',
  packages: 'package',
  courses: 'course',
  tables: 'table',
};

/** The Account's Artist profile. */
export const PROFILE_PATH = '/settings';

/** The list of the Account's Teams, which a Team's management page sits under in the author navigation. */
export const TEAMS_PATH = '/teams';

/** Where a member manages Team `id`. */
export const teamManagePath = (id: string) => `${TEAMS_PATH}/${id}/manage`;

/**
 * What the Studio's New menu makes: the author list it is made on, and the dialog there that makes it. An item opens
 * the dialog in place when the page holds it (client/dialog.ts); otherwise its link opens the list, whose fragment
 * opens the dialog on load.
 */
export const CREATE_ITEMS = [
  ['tracks', STUDIO_TRACKS_PATH, 'new-track-dialog'],
  ['packages', `${STUDIO_PATH}/packages`, 'new-package-dialog'],
  ['courses', `${STUDIO_PATH}/courses`, 'new-course-dialog'],
  ['tables', `${STUDIO_PATH}/tables`, 'new-table-dialog'],
] as const;

/** The sections of the author pages' navigation, in order: what an Account registers, then its profile and Teams. */
export const AUTHOR_SECTIONS = [
  ...CREATE_ITEMS.map(([name, path]) => [name, path] as const),
  ['profile', PROFILE_PATH],
  ['teams', TEAMS_PATH],
] as const;

export type AuthorSection = (typeof AUTHOR_SECTIONS)[number][0];

/**
 * The section of the author pages a path belongs to, or `undefined` for a public page. The lists live under
 * `/studio`; a draft, the edit page of a Package, a Course or a table, the profile, the Teams, managing a
 * Team and an invitation are author pages at their own paths.
 */
export function authorSectionOf(path: string): AuthorSection | 'home' | undefined {
  if (path === STUDIO_PATH) return 'home';
  if (path === STUDIO_TRACKS_PATH || path === `${STUDIO_PATH}/archived` || path.startsWith('/drafts/')) return 'tracks';
  if (path === TRANSFERS_PATH || path.startsWith(`${TRANSFERS_PATH}/`)) return 'tracks';
  if (path === ADD_TO_PACKAGE_PATH) return 'packages';
  const list = AUTHOR_SECTIONS.find(([, start]) => path === start);
  if (list !== undefined) return list[0];
  const edit = /^\/(packages|courses|tables)\/[^/]+\/(?:edit|preview-embed)$/.exec(path);
  if (edit !== null) return edit[1] as AuthorSection;
  if (/^\/teams\/[^/]+\/manage$/.test(path) || path.startsWith('/invitations/')) return 'teams';
  return undefined;
}

/**
 * The section of the public pages a path belongs to, or `undefined` for the front page and the author pages. A
 * track's page lives under its Publisher but belongs to the tracks; a table is served under `/tables/`.
 */
export function sectionOf(path: string): Section | undefined {
  if (authorSectionOf(path) !== undefined) return undefined;
  if (/^\/(?:artists|teams)\/[^/]+\/tracks\//.test(path)) return 'tracks';
  if (path.startsWith('/users/') || /^\/teams\/[^/]+$/.test(path)) return 'artists';
  if (path.startsWith('/tables/')) return 'tables';
  return SECTIONS.find(([, start]) => path === start || path.startsWith(`${start}/`))?.[0];
}

/**
 * The context switcher: who the Account acts as, and a menu that posts the Publisher to act as and returns here.
 * An Account with one Publisher can still use the menu to create a Team.
 */
export function contextSwitcher(
  locale: Locale,
  context: PublisherContext | undefined,
  returnTo: string,
  issuer?: string,
) {
  if (context === undefined) return nothing;
  const t = publisherText(locale);
  const several = context.options.length > 1;
  return html`${popoverTemplate({
    id: 'publisher-context',
    label: t.context.switch,
    width: 'w-64',
    trigger: html`<span class="max-w-[min(48vw,20rem)] truncate font-medium"
        >${publisherLabel({ ...context.current, name: context.current.displayName }, issuer)}</span
      >
      <span aria-hidden="true">▾</span>`,
    content: html`${
        several
          ? html`<form class="grid" method="post" action="/context">
              <input type="hidden" name="returnTo" value=${returnTo} />
              ${context.options.map((publisher) => {
                const current = publisher.id === context.current.id;
                return html`<button
                  class="hover:bg-muted flex items-center gap-2 rounded-md px-2 py-1.5 text-left"
                  type="submit"
                  name="publisherId"
                  value=${publisher.id}
                  aria-current=${current ? 'true' : nothing}
                >
                  <span class=${current ? '' : 'invisible'} aria-hidden="true">✓</span>
                  <span class="grid min-w-0">
                    <span class="truncate"
                      >${publisherLabel({ ...publisher, name: publisher.displayName }, issuer)}</span
                    >
                    <span class="text-muted-foreground text-xs"
                      >${t.context.kinds[publisher.kind]}${
                        publisher.role === undefined ? '' : ` · ${t.roles[publisher.role]}`
                      }</span
                    >
                  </span>
                </button>`;
              })}
            </form>`
          : nothing
      }
      <div class=${several ? 'mt-1 border-t pt-1' : ''}>
        <button
          class="hover:bg-muted flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left"
          type="button"
          command="show-modal"
          commandfor=${NEW_TEAM_DIALOG}
          data-dialog-open=${NEW_TEAM_DIALOG}
        >
          <span aria-hidden="true">＋</span> ${t.newTeam}
        </button>
      </div>`,
  })}
  ${newTeamDialog(t)}`;
}

const NEW_TEAM_DIALOG = 'new-team-dialog';

/** Opens the dialog that makes a Team, which every author page's switcher brings along. */
export function newTeamButton(t: PublisherText): TemplateResult {
  return html`<button
    class="btn w-fit"
    type="button"
    aria-haspopup="dialog"
    command="show-modal"
    commandfor=${NEW_TEAM_DIALOG}
    data-dialog-open=${NEW_TEAM_DIALOG}
  >
    ${actionIcon('Plus')} ${t.newTeam}
  </button>`;
}

/**
 * The form that makes a Team, in a dialog the switcher and the Teams page open (client/dialog.ts, or the browser's own
 * `command`). Making one acts as it at once and opens its settings, where its members are invited.
 */
function newTeamDialog(t: PublisherText) {
  return html`<dialog class="dialog" id=${NEW_TEAM_DIALOG} aria-labelledby="new-team-title">
    <div class="max-w-md">
      <header>
        <h2 id="new-team-title">${t.newTeam}</h2>
        <p>${t.newTeamLead}</p>
      </header>
      <section>
        <form class="grid gap-3" method="post" action="/teams" id="new-team-form" data-update>
          <label class="grid gap-1 text-sm"
            >${t.displayName} <input class="input" name="displayName" required maxlength="64" autocomplete="off"
          /></label>
        </form>
      </section>
      <footer>
        <form method="dialog">
          <button class="btn max-sm:w-full" data-variant="outline">${actionIcon('X')} ${t.cancel}</button>
        </form>
        <button class="btn group/submit" type="submit" form="new-team-form">
          <span class="inline-flex items-center gap-2 group-aria-busy/submit:hidden"
            >${actionIcon('Plus')} ${t.create}</span
          >
          <span class="hidden items-center gap-2 group-aria-busy/submit:inline-flex"
            ><span class=${WAITING_RING_CLASS} aria-hidden="true"></span>${t.creating}</span
          >
        </button>
      </footer>
      ${dialogCloseTemplate(t.cancel)}
    </div>
  </dialog>`;
}

/**
 * The Publisher a create form starts under, in place of a choice: the context's, shown and sent as `name`. The form
 * keeps the Publisher its page showed even when the context changes in another tab meanwhile.
 */
export function contextPublisherField(
  label: string,
  name: string,
  context: PublisherContext | undefined,
  issuer?: string,
) {
  if (context === undefined) return nothing;
  return html`<div class="grid gap-1 text-sm">
    ${label}
    <span class="flex h-9 items-center font-medium"
      >${publisherLabel({ ...context.current, name: context.current.displayName }, issuer)}</span
    >
    <input type="hidden" name=${name} value=${context.current.id} />
  </div>`;
}

/** A navigation link's classes: the one for where the reader is stands out from the rest, on both rows. */
const navLinkClass = (current: boolean) => (current ? 'font-medium' : 'text-muted-foreground');

/** The signed-in Account's public Artist page, or `undefined` for a guest or an Account without one. */
export function myPagePath(frame: Pick<PageFrame, 'account' | 'context'>): string | undefined {
  const artist = frame.context?.options.find((publisher) => publisher.kind === 'artist');
  if (artist !== undefined) return publisherPath(artist);
  const account = frame.account;
  if (account === undefined || account.anonymous || account.handle === '') return undefined;
  return publisherPath({ kind: 'artist', slug: account.handle });
}

/**
 * The current link's underline runs under its icon and label at the row's bottom edge. The label carries the visual
 * weight, so the link sits closer to the icon side than to the label side and the line looks centred under the whole.
 * The transparent borders keep the content centred on the row and leave the room the underline is drawn in.
 */
const UNDERLINED =
  'relative inline-flex items-center gap-1.5 self-stretch whitespace-nowrap border-y-2 border-y-transparent';

/**
 * The current link's underline, drawn over its bottom border. It is an element of its own so that a page change slides
 * it from the old link to the new one (`data-nav-underline` in service-web-theme's theme.css).
 */
const navUnderline = (underline: 'scope' | 'section', colour: string) =>
  html`<span
    class="absolute inset-x-0 -bottom-0.5 h-0.5 ${colour}"
    data-nav-underline=${underline}
    aria-hidden="true"
  ></span>`;

/**
 * Keep the category when changing scope, including from a detail or edit page. Studio's own scope link leads to its
 * overview from anywhere inside Studio.
 */
function registryNavigation(frame: PageFrame, pathname: string, authorSection: AuthorSection | 'home' | undefined) {
  const { locale } = frame;
  const nav = browseText(locale).nav;
  const mine = authorSection !== undefined;
  // The guide is neither: it has a link of its own beside the two.
  const guide = pathname === GUIDE_PATH;
  const current = authorSection ?? sectionOf(pathname);
  const publicPath = SECTIONS.find(([name]) => name === current)?.[1] ?? '/';
  // From a public page, Studio opens on the same category; inside Studio, it leads back to Studio's overview.
  const authorPath = mine ? STUDIO_PATH : (CREATE_ITEMS.find(([name]) => name === current)?.[1] ?? STUDIO_PATH);
  const scope = (href: string, label: string, icon: 'Compass' | 'PanelsTopLeft' | 'BookOpen', active: boolean) =>
    html`<a
      class="${UNDERLINED} justify-center px-1.5 py-2.5 sm:ps-1.5 sm:pe-2.5 ${
        active ? 'font-semibold' : 'text-muted-foreground hover:text-foreground'
      }"
      href=${href}
      aria-current=${active ? 'true' : nothing}
      ><span class="hidden sm:inline-flex">${actionIcon(icon)}</span>${label}${
        active ? navUnderline('scope', 'bg-foreground') : nothing
      }</a
    >`;
  const publisher = publisherText(locale);
  const names = { ...nav, profile: publisher.settings, teams: publisher.teamsTitle };
  const kinds = { ...SECTION_KINDS, profile: 'artist', teams: 'team' } as const;
  const sections = (mine ? AUTHOR_SECTIONS : SECTIONS).filter(
    ([name]) => frame.showCoursesAndTables || (name !== 'courses' && name !== 'tables'),
  );
  const selected = sections.find(([name]) => name === current)?.[0];
  const links = (mobile: boolean) =>
    sections.map(
      ([name, href]) =>
        html`<a
          class="${
            mobile ? 'hover:bg-muted rounded-md px-2 py-1.5' : `${UNDERLINED} hover:text-foreground ps-1.5 pe-2.5`
          } ${navLinkClass(name === current)}"
          href=${href}
          aria-current=${pathname === href ? 'page' : name === current ? 'location' : nothing}
          >${
            mobile
              ? entityLabel(kinds[name], names[name])
              : html`${entityIcon(kinds[name])}${names[name]}${
                  name === current ? navUnderline('section', 'bg-muted-foreground') : nothing
                }`
          }</a
        >`,
    );
  const label = mine ? nav.studio : nav.explore;
  return html`<nav class="flex shrink-0 gap-1 text-sm sm:gap-3" aria-label=${nav.scope} data-registry-scope>
      ${scope(publicPath, nav.explore, 'Compass', !mine && !guide && pathname !== NOTIFICATIONS_PATH)}
      ${scope(authorPath, nav.studio, 'PanelsTopLeft', mine)} ${scope(GUIDE_PATH, nav.guide, 'BookOpen', guide)}
    </nav>
    <nav class="hidden self-stretch text-sm lg:flex" aria-label=${label} data-registry-sections>
      <span class="me-4.5 h-5 self-center border-l" aria-hidden="true"></span>${links(false)}
    </nav>
    ${popoverTemplate({
      id: 'registry-navigation',
      label: selected === undefined ? nav.categories : `${nav.categories} · ${names[selected]}`,
      className: 'relative ms-auto lg:hidden',
      trigger: html`<span
          >${selected === undefined ? nav.categories : entityLabel(kinds[selected], names[selected])}</span
        >
        <span aria-hidden="true">▾</span>`,
      content: html`<nav class="grid" aria-label=${label}>${links(true)}</nav>`,
    })}`;
}

/** Publisher controls stay separate from the shared category links. */
function authorNavigation(frame: PageFrame, returnTo: string) {
  const t = publisherText(frame.locale);
  const context = frame.context;
  if (context === undefined) return nothing;
  const nav = browseText(frame.locale).nav;
  const createNew = pageText(frame.locale).createNew;
  return html`<div class="grid gap-3 border-b pb-4" data-author-nav>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <div class="flex w-full items-center gap-1 sm:w-auto">
        <span class="text-muted-foreground">${t.context.publisher}</span>
        ${contextSwitcher(frame.locale, context, returnTo, frame.issuer)}
      </div>
      <a
        class="text-muted-foreground hover:text-foreground underline underline-offset-4"
        href=${publisherPath(context.current)}
        data-public-page
        >${t.viewPublicPage}</a
      >
      <div class="bg-muted ms-auto rounded-md">
        ${popoverTemplate({
          id: 'registry-create',
          label: createNew,
          className: 'relative shrink-0',
          width: 'w-48',
          trigger: html`${actionIcon('Plus')} <span>${createNew}</span> <span aria-hidden="true">▾</span>`,
          content: html`<nav class="grid" aria-label=${createNew} data-create-menu>
            ${CREATE_ITEMS.filter(
              ([name]) => frame.showCoursesAndTables || (name !== 'courses' && name !== 'tables'),
            ).map(
              ([name, href, dialog]) =>
                html`<a
                  class="hover:bg-muted rounded-md px-2 py-1.5"
                  href=${`${href}#${dialog}`}
                  data-dialog-open=${dialog}
                  >${entityLabel(SECTION_KINDS[name], nav[name])}</a
                >`,
            )}
          </nav>`,
        })}
      </div>
    </div>
  </div>`;
}

export interface PageContent {
  crumbs: readonly Crumb[];
  body: TemplateResult;
}

/** A Registry page in the shared service frame (header, footer, theme), rendered on the server. */
export function renderPage(frame: PageFrame, title: string, content: TemplateResult | PageContent): string {
  const { body, crumbs } = 'body' in content ? content : { body: content, crumbs: [] };
  const t = pageText(frame.locale);
  const hostname = new URL(frame.requestURL).hostname;
  const origins = serviceOrigins(hostname);
  const nav = browseText(frame.locale).nav;
  const requestPath = new URL(frame.requestURL).pathname + new URL(frame.requestURL).search;
  const pathname = new URL(frame.requestURL).pathname;
  const authorSection = authorSectionOf(pathname);
  // The upload terms concern authors, so the header places them in Studio; they only read, so no Publisher is chosen.
  const navSection = pathname === TERMS_PATH ? 'home' : authorSection;
  const pt = publisherText(frame.locale);
  const myPage = myPagePath(frame);
  const fullTitle = title === t.service ? title : `${title} · ${t.service}`;
  return renderHTML(
    html`<!doctype html>
      <html lang=${frame.locale} class="scroll-pt-40">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          ${pageMetaTags(frame.publicMeta, fullTitle, frame.locale, frame.requestURL)}
          ${
            frame.refreshSeconds === undefined
              ? nothing
              : frame.clientScript === undefined
                ? html`<meta http-equiv="refresh" content=${String(frame.refreshSeconds)} />`
                : // The page polls itself in place (src/pages/in-place.ts); only without the script does it reload.
                  unsafeHTML(
                    `<noscript><meta http-equiv="refresh" content="${Math.trunc(frame.refreshSeconds)}" /></noscript>`,
                  )
          }
          ${frame.bmstable === undefined ? nothing : html`<meta name="bmstable" content=${frame.bmstable} />`}
          <title>${fullTitle}</title>
          <link rel="stylesheet" href=${SERVICE_STYLESHEET_PATH} />
          <link rel="manifest" href=${MANIFEST_PATH} crossorigin="use-credentials" />
          ${frame.embedScript === undefined ? nothing : html`<script src=${frame.embedScript} defer></script>`}
          ${frame.clientScript === undefined ? nothing : html`<script src=${frame.clientScript} defer></script>`}
        </head>
        <body class="bg-background text-foreground min-h-svh antialiased">
          ${serviceSkipLinkTemplate(frame.locale)}
          ${serviceHeaderTemplate(
            {
              locale: frame.locale,
              title: t.service,
              services: { hostname, current: 'registry' },
              homeHref: '/',
              playHref: origins.play,
              accountHref: frame.account === undefined ? signInHref(frame.requestURL) : '/api/auth/manage',
              account: frame.account,
              ...(frame.notifications === undefined ? {} : { notifications: frame.notifications }),
              // What an author reaches from anywhere: their registrations and publisher settings, then the Account.
              accountMenu: {
                links: [
                  ...(myPage === undefined ? [] : [{ kind: 'player' as const, label: pt.myPage, href: myPage }]),
                  { kind: 'registrations', label: nav.studio, href: STUDIO_PATH },
                  { kind: 'teams', label: pt.teamsTitle, href: TEAMS_PATH },
                  { kind: 'settings', label: pt.editProfile, href: PROFILE_PATH },
                  ...(frame.moderator === true
                    ? [{ kind: 'moderation' as const, label: adminText(frame.locale).heading, href: ADMIN_PATH }]
                    : []),
                ],
                // The session ends on this host and, through the shared sign-in cookie, on the others; the author pages
                // need a sign-in, so the form returns to the top page.
                signOut: { formAction: '/api/auth/sign-out?returnTo=%2F' },
              },
              requestURL: frame.requestURL,
            },
            renderHTML(
              html`<div class="border-t">
                  <div class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-1 px-4 sm:gap-x-6">
                    ${registryNavigation(frame, pathname, navSection)}
                  </div>
                </div>
                ${
                  crumbs.length === 0
                    ? nothing
                    : html`<div class="bg-muted/60 border-t">
                        <div class="mx-auto max-w-5xl px-4 py-2">
                          ${breadcrumbs(frame.locale, crumbs, frame.issuer)}
                        </div>
                      </div>`
                }`,
            ),
          )}
          <main class="mx-auto grid max-w-5xl gap-8 px-4 pt-8 pb-12" id="main">
            ${authorSection === undefined ? nothing : authorNavigation(frame, requestPath)} ${body}
          </main>
          ${
            frame.clientScript === undefined
              ? nothing
              : // An upload that goes on while the author opens other pages, which the script moves here and htmx keeps
                // across page swaps (client/upload-dock.ts). It shows the upload's progress; choosing files is for its page.
                html`<aside
                  id="upload-dock"
                  hx-preserve
                  hidden
                  aria-label=${t.uploadDock}
                  class="bg-background fixed right-4 bottom-4 z-40 grid max-h-[60vh] w-[min(28rem,calc(100vw-2rem))] gap-4 overflow-y-auto rounded-lg border p-4 shadow-lg [&_[data-bulk-form]]:hidden [&_[data-upload-picker]]:hidden"
                ></aside>`
          }
          ${serviceFooterTemplate({
            release,
            current: 'registry',
            hostname,
            navLabel: frame.locale === 'ja' ? 'サービス' : 'Services',
            siteLinks: [
              { href: GUIDE_PATH, label: t.guide },
              {
                href: TERMS_PATH,
                label: frame.locale === 'ja' ? 'アップロードの利用規約' : 'Terms of use for uploads',
              },
            ],
            buildInfo: frame.buildInfo,
            locale: frame.locale,
          })}
        </body>
      </html>`,
  );
}

/** The response headers of a private author page served at `requestURL`. */
export function pageHeaders(requestURL: string, frameAncestors?: string): Record<string, string> {
  const origins = serviceOrigins(new URL(requestURL).hostname);
  return {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, no-store',
    vary: 'cookie, accept-language',
    'content-security-policy': pageCSP(new URL(origins.play).origin, new URL(origins.dashboard).origin, frameAncestors),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  };
}
