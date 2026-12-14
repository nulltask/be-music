import { publisherLabel, teamAvatar } from './publisher-label.ts';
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
  type TemplateResult,
} from '@be-music/service-web-theme/server';
import { accountSignInPath } from '@be-music/service-auth-client/social-sign-in';
import type { PublisherContext } from '../publishers/context.ts';
import { publisherPath } from '../browse/browse.ts';
import { breadcrumbs, type Crumb } from './breadcrumbs.ts';
import { browseText } from './browse-text.ts';
import { entityLabel, type EntityKind } from './entity-icon.ts';
import { publisherText, type PublisherText } from './publisher-text.ts';
import { pageText } from './text.ts';
import { playDialog } from './play-dialog.ts';

/** The header's sign-in link, which returns to the page it was followed from. */
export function signInHref(requestURL: string): string {
  const url = new URL(requestURL);
  return accountSignInPath(url.pathname + url.search);
}

export interface PageFrame {
  issuer?: string | undefined;
  locale: Locale;
  requestURL: string;
  account?: ServiceHeaderAccount;
  /** The Publisher the signed-in Account acts as, and the ones it can switch to (`publisherContextOf`). */
  context?: PublisherContext;
  buildInfo?: BuildInfo;
  /** The client script's URL, on the signed-in author's pages: it uploads and keeps forms signed in. */
  clientScript?: string;
  /**
   * Seconds between reads of the page while a job runs (polling, section 3.2). With the client script the page
   * polls itself in place (src/pages/in-place.ts); without it the page reloads itself.
   */
  refreshSeconds?: number;
  /** A difficulty table's header URL, which `<meta name="bmstable">` names for the tools that read tables. */
  bmstable?: string;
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
  `default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: ${accountsOrigin}; connect-src 'self'; frame-src 'self' ${accountsOrigin} ${playOrigin}; frame-ancestors ${frameAncestors}; base-uri 'none'; form-action 'self' ${playOrigin}`;

/** Where the author pages start: the list of the signed-in Account's own registrations. */
export const REGISTRATIONS_PATH = '/registrations';

/** The terms of use an upload is made under. */
export const TERMS_PATH = '/terms';

/** The sections of the public pages' navigation, in order, with the path each one starts at. */
export const SECTIONS = [
  ['artists', '/artists'],
  ['tracks', '/tracks'],
  ['packages', '/packages'],
  ['courses', '/courses'],
  ['tables', '/difficulty-tables'],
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

/** The sections of the author pages' navigation, in order: what an Account registers, then its profile and Teams. */
export const AUTHOR_SECTIONS = [
  ['tracks', REGISTRATIONS_PATH],
  ['packages', `${REGISTRATIONS_PATH}/packages`],
  ['courses', `${REGISTRATIONS_PATH}/courses`],
  ['tables', `${REGISTRATIONS_PATH}/tables`],
  ['profile', PROFILE_PATH],
  ['teams', TEAMS_PATH],
] as const;

export type AuthorSection = (typeof AUTHOR_SECTIONS)[number][0];

/**
 * What the header's New menu makes: the author list it is made on, and the dialog there that makes it. An item opens
 * the dialog in place when the page holds it (client/dialog.ts); otherwise its link opens the list, whose fragment
 * opens the dialog on load.
 */
export const CREATE_ITEMS = [
  ['tracks', REGISTRATIONS_PATH, 'new-track-dialog'],
  ['packages', `${REGISTRATIONS_PATH}/packages`, 'new-package-dialog'],
  ['courses', `${REGISTRATIONS_PATH}/courses`, 'new-course-dialog'],
  ['tables', `${REGISTRATIONS_PATH}/tables`, 'new-table-dialog'],
] as const;

/**
 * The section of the author pages a path belongs to, or `undefined` for a public page. The lists live under
 * `/registrations`; a draft, the edit page of a Package, a Course or a table, the profile, the Teams, managing a
 * Team and an invitation are author pages at their own paths.
 */
export function authorSectionOf(path: string): AuthorSection | undefined {
  if (path === REGISTRATIONS_PATH || path === `${REGISTRATIONS_PATH}/archived` || path.startsWith('/drafts/'))
    return 'tracks';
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
  if (path.startsWith('/users/')) return 'artists';
  if (path.startsWith('/tables/')) return 'tables';
  return SECTIONS.find(([, start]) => path === start || path.startsWith(`${start}/`))?.[0];
}

/**
 * The context switcher: who the Account acts as, and a menu that posts the Publisher to act as and returns here.
 * Nothing for an Account with one Publisher, which has nothing to switch to.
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
    trigger: html`<span class="font-medium"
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
  ${newTeamDialog(t, returnTo)}`;
}

const NEW_TEAM_DIALOG = 'new-team-dialog';

/**
 * The form that makes a Team, in a dialog the switcher opens (client/dialog.ts, or the browser's own `command`).
 * Making one acts as it at once and returns to the page the dialog was opened on.
 */
function newTeamDialog(t: PublisherText, returnTo: string) {
  return html`<dialog class="dialog" id=${NEW_TEAM_DIALOG} aria-labelledby="new-team-title">
    <div class="max-w-md">
      <header>
        <h2 id="new-team-title">${t.newTeam}</h2>
        <p>${t.newTeamLead}</p>
      </header>
      <section>
        <form class="grid gap-3" method="post" action="/teams" id="new-team-form">
          <input type="hidden" name="returnTo" value=${returnTo} />
          <label class="grid gap-1 text-sm"
            >${t.displayName} <input class="input" name="displayName" required maxlength="64" autocomplete="off"
          /></label>
          <label class="grid gap-1 text-sm"
            >${t.slug}
            <input
              class="input"
              name="slug"
              minlength="3"
              maxlength="40"
              pattern="[a-z0-9](?:-?[a-z0-9]){2,39}"
              autocomplete="off"
              aria-describedby="new-team-slug-hint"
          /></label>
          <p class="text-muted-foreground text-xs" id="new-team-slug-hint">${t.slugHint}</p>
        </form>
      </section>
      <footer>
        <form method="dialog"><button class="btn" data-variant="outline">${actionIcon('X')} ${t.cancel}</button></form>
        <button class="btn" type="submit" form="new-team-form">${actionIcon('Plus')} ${t.create}</button>
      </footer>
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
 * The author pages' navigation: what an Account registers, then its page, profile and Teams. On the Teams pages a
 * nested row lists each Team the Account belongs to and leads to its management page.
 */
function authorNavigation(frame: PageFrame, section: AuthorSection, pathname: string, returnTo: string) {
  const nav = browseText(frame.locale).nav;
  const t = publisherText(frame.locale);
  const myPage = myPagePath(frame);
  const labels: Record<AuthorSection, string> = { ...nav, profile: t.settings, teams: t.teamsTitle };
  const teams = frame.context?.options.filter((publisher) => publisher.kind === 'team') ?? [];
  // `active` marks the section the page belongs to; `page` the link to this very page.
  const link = (href: string, label: unknown, active: boolean, page = active) =>
    html`<a
      class="hover:text-foreground whitespace-nowrap ${navLinkClass(active)}"
      href=${href}
      aria-current=${page ? 'page' : nothing}
      >${label}</a
    >`;
  return html`<div class="grid gap-2 border-b pb-3" data-author-nav>
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <nav class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-label=${nav.register}>
        ${AUTHOR_SECTIONS.map(([name, href]) => {
          const current = name === section;
          const label =
            name === 'profile' || name === 'teams' ? labels[name] : entityLabel(SECTION_KINDS[name], labels[name]);
          return html`${name === 'profile' ? html`<span class="bg-border h-4 w-px" aria-hidden="true"></span>${myPage === undefined ? nothing : link(myPage, t.myPage, false)}` : nothing}${link(href, label, current, current && pathname === href)}`;
        })}
      </nav>
      ${contextSwitcher(frame.locale, frame.context, returnTo, frame.issuer)}
    </div>
    ${
      section !== 'teams' || teams.length === 0
        ? nothing
        : html`<nav
            class="flex flex-wrap items-center gap-x-4 gap-y-1 border-l-2 pl-3 text-sm"
            aria-label=${t.teams}
            data-team-nav
          >
            ${teams.map((team) => {
              const current = pathname === teamManagePath(team.id);
              return link(
                teamManagePath(team.id),
                html`<span class="inline-flex items-center gap-1.5">${teamAvatar(team, 18)}${team.displayName}</span>`,
                current,
              );
            })}
          </nav>`
    }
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
  const section = sectionOf(pathname);
  const authorSection = authorSectionOf(pathname);
  const pt = publisherText(frame.locale);
  const myPage = myPagePath(frame);
  return renderHTML(
    html`<!doctype html>
      <html lang=${frame.locale} class="scroll-pt-32">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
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
          <title>${title} · ${t.service}</title>
          <link rel="stylesheet" href=${SERVICE_STYLESHEET_PATH} />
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
              // What an author reaches from anywhere: their registrations and publisher settings, then the Account.
              accountMenu: {
                links: [
                  { kind: 'registrations', label: t.drafts, href: REGISTRATIONS_PATH },
                  ...(myPage === undefined ? [] : [{ kind: 'player' as const, label: pt.myPage, href: myPage }]),
                  { kind: 'settings', label: pt.settings, href: PROFILE_PATH },
                  { kind: 'teams', label: pt.teamsTitle, href: TEAMS_PATH },
                ],
                // The session ends on this host and, through the shared sign-in cookie, on the others; the author pages
                // need a sign-in, so the form returns to the top page.
                signOut: { formAction: '/api/auth/sign-out?returnTo=%2F' },
              },
              requestURL: frame.requestURL,
            },
            renderHTML(
              html`<div class="border-t">
                  <div class="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-1">
                    <nav class="hidden min-w-0 items-center gap-4 text-sm md:flex" aria-label=${nav.label}>
                      ${SECTIONS.map(
                        ([name, href]) =>
                          html`<a
                            class="hover:text-foreground whitespace-nowrap ${navLinkClass(name === section)}"
                            href=${href}
                            aria-current=${name === section ? 'page' : nothing}
                            >${entityLabel(SECTION_KINDS[name], nav[name])}</a
                          >`,
                      )}
                    </nav>
                    ${popoverTemplate({
                      id: 'registry-navigation',
                      label: nav.browse,
                      className: 'relative md:hidden',
                      trigger: html`<span
                          >${section === undefined ? nav.browse : entityLabel(SECTION_KINDS[section], nav[section])}</span
                        >
                        <span aria-hidden="true">▾</span>`,
                      content: html`<nav class="grid" aria-label=${nav.label}>
                        ${SECTIONS.map(
                          ([name, href]) =>
                            html`<a
                              class="hover:bg-muted rounded-md px-2 py-1.5 ${navLinkClass(name === section)}"
                              href=${href}
                              aria-current=${name === section ? 'page' : nothing}
                              >${entityLabel(SECTION_KINDS[name], nav[name])}</a
                            >`,
                        )}
                      </nav>`,
                    })}
                    ${popoverTemplate({
                      id: 'registry-create',
                      label: t.createNew,
                      className: 'relative shrink-0',
                      width: 'w-48',
                      trigger: html`<span>${t.createNew}</span> <span aria-hidden="true">▾</span>`,
                      content: html`<nav class="grid" aria-label=${t.createNew} data-create-menu>
                        ${CREATE_ITEMS.map(
                          ([name, href, dialog]) =>
                            html`<a
                              class="hover:bg-muted rounded-md px-2 py-1.5"
                              href=${`${href}#${dialog}`}
                              data-dialog-open=${dialog}
                              >${entityLabel(SECTION_KINDS[name], nav[name])}</a
                            >`,
                        )}
                        <hr class="my-1" />
                        <a
                          class="hover:bg-muted rounded-md px-2 py-1.5 ${navLinkClass(authorSection !== undefined)}"
                          href=${REGISTRATIONS_PATH}
                          aria-current=${pathname === REGISTRATIONS_PATH ? 'page' : nothing}
                          data-registrations-link
                          >${nav.register}</a
                        >
                      </nav>`,
                    })}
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
            ${authorSection === undefined ? nothing : authorNavigation(frame, authorSection, pathname, requestPath)}
            ${body}
          </main>
          ${frame.account?.anonymous === false ? playDialog(frame.locale) : nothing}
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
            current: 'registry',
            hostname,
            navLabel: frame.locale === 'ja' ? 'サービス' : 'Services',
            siteHTML: 'Be-Music',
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
