import {
  html,
  nothing,
  renderHTML,
  serviceHeaderTemplate,
  serviceFooterTemplate,
  serviceSkipLinkTemplate,
} from '@be-music/service-web-theme/server';
import {
  resolveLocale,
  SERVICE_STYLESHEET_PATH,
  SERVICE_FOOTER_LINK_CLASS,
  configuredServiceOrigins,
  serviceOrigins,
  serviceSite,
  type BuildInfo,
  type Locale,
  type ServiceAccountMenu,
  type ServiceAccountMenuLink,
} from '@be-music/service-web-theme';
import { IMAGES } from './images.generated.ts';

/** The public profile combined with the Accounts session's guest status. */
export interface DashboardAccount {
  handle: string;
  displayName: string;
  anonymous: boolean;
  avatarURL?: string;
}

export type { Locale };

/** Play and Scoreboard next to this Dashboard host. Preview stays on preview. */
export function serviceLinks(hostname: string): { play: string; scoreboard: string } {
  const origins = serviceOrigins(hostname);
  return { play: origins.play, scoreboard: origins.scoreboard };
}

/** The Registry next to this Dashboard host (`registry.be-music.app` beside `be-music.app`). */
export const registryLink = (hostname: string) => `https://registry.${serviceSite(hostname)}/`;

/** Japanese when the browser prefers it, English otherwise. `?lang=` and the language cookie win in `resolveLocale`. */
export function pickLocale(acceptLanguage: string | null): Locale {
  return resolveLocale({ acceptLanguage: acceptLanguage ?? undefined });
}

const TEXT = {
  ja: {
    title: 'Be-Music Dashboard',
    signedIn: (name: string, handle: string) => `${name}（@${handle}）でログイン中です。`,
    anonymous: (handle: string) =>
      `ゲストアカウント @${handle} でログイン中です。パスキーを追加するか、Google または Discord と連携すると、ほかの端末でも使えます。`,
    signedOut: 'ログインしていません。',
    play: 'プレイする',
    scoreboard: 'ランキングを見る',
  },
  en: {
    title: 'Be-Music Dashboard',
    signedIn: (name: string, handle: string) => `Signed in as ${name} (@${handle}).`,
    anonymous: (handle: string) =>
      `Signed in as a guest, @${handle}. Add a passkey or link Google or Discord to use this account on other devices.`,
    signedOut: 'Not signed in.',
    play: 'Play',
    scoreboard: 'Scoreboard',
  },
} as const;

export function escapeHTML(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * One service's card. The whole card opens the service: its link stretches over the card (`data-card-link`), and a
 * summary sits above that link so its own links stay clickable. A link inside a link is not valid HTML.
 */
function serviceCard(input: {
  id: string;
  href: string;
  title: string;
  description: string;
  open: string;
  summary?: unknown;
}) {
  return html`<section
    class="card relative hover:bg-accent has-[[data-card-link]:focus-visible]:ring-3 has-[[data-card-link]:focus-visible]:ring-ring/50"
    data-size="sm"
    aria-labelledby=${`${input.id}-heading`}
  >
    <header><h3 id=${`${input.id}-heading`} class="font-medium">${input.title}</h3></header>
    <section class="flex flex-1 flex-col gap-3">
      <p class="text-muted-foreground text-sm">${input.description}</p>
      ${input.summary === undefined ? nothing : html`<div class="relative z-10">${input.summary}</div>`}
      <a
        class="mt-auto font-medium no-underline outline-none after:absolute after:inset-0 after:content-['']"
        data-card-link
        data-link
        href=${input.href}
        >${input.open} <span aria-hidden="true">→</span></a
      >
    </section>
  </section>`;
}

/** The Registry card, with an empty root the page's script fills with the summary of `accountId`. */
function registryCard(locale: Locale, links: { registry: string; play: string }, accountId: string | undefined) {
  const ja = locale === 'ja';
  return serviceCard({
    id: 'registry',
    href: links.registry,
    title: 'Registry',
    description: ja
      ? '譜面、コース、難易度表を登録・公開できます。'
      : 'Register and publish charts, courses and difficulty tables.',
    open: ja ? 'Registry を開く' : 'Open the Registry',
    summary:
      accountId === undefined
        ? undefined
        : html`<div
            data-registry-summary
            data-registry-origin=${links.registry}
            data-play-origin=${links.play}
            data-account-id=${accountId}
          ></div>`,
  });
}

/**
 * The account menu on this host: the Dashboard when the page is another one (`dashboard`), the player's Scoreboard
 * page, then Account settings and the sign-out form.
 */
export function dashboardAccountMenu(
  locale: Locale,
  account: DashboardAccount | undefined,
  scoreboard: string,
  options: { dashboard?: boolean } = {},
): ServiceAccountMenu {
  const ja = locale === 'ja';
  const links: ServiceAccountMenuLink[] = [];
  if (options.dashboard === true)
    links.push({ kind: 'dashboard', label: ja ? 'ダッシュボード' : 'Dashboard', href: '/dashboard' });
  if (account !== undefined && account.handle !== '')
    links.push({
      kind: 'player',
      label: ja ? 'Scoreboard の自分のページ' : 'Your Scoreboard page',
      href: new URL(`/players/${encodeURIComponent(account.handle)}`, scoreboard).href,
    });
  return { links, signOut: { formAction: '/sign-out' } };
}

/** The Scoreboard card, with an empty root the page's script fills with the summary of `accountId`. */
function scoreboardCard(locale: Locale, scoreboard: string, accountId: string | undefined, open: string) {
  const ja = locale === 'ja';
  return serviceCard({
    id: 'scoreboard',
    href: scoreboard,
    title: 'Scoreboard',
    description: ja
      ? 'スコアやランキング、プレイヤーの記録を確認できます。'
      : 'Explore scores, rankings and player records.',
    open,
    summary:
      accountId === undefined
        ? undefined
        : html`<div data-scoreboard-summary data-scoreboard-origin=${scoreboard} data-account-id=${accountId}></div>`,
  });
}

export function renderDashboard(input: {
  account: DashboardAccount | undefined;
  /** The Accounts `sub` of the signed-in account; the Registry and Scoreboard cards show this account's summary only. */
  accountId?: string;
  hostname: string;
  locale: Locale;
  showDonateLink?: boolean;
  buildInfo?: BuildInfo;
  requestURL?: string;
  links?: { play: string; scoreboard: string; donate: string; registry?: string };
}): string {
  const t = TEXT[input.locale];
  const links = input.links ?? { ...serviceLinks(input.hostname), donate: `https://donate.${input.hostname}/` };
  const registry = links.registry ?? registryLink(input.hostname);
  const donate = input.showDonateLink
    ? html` ·
        <a class=${SERVICE_FOOTER_LINK_CLASS} href=${links.donate}>${input.locale === 'ja' ? '寄付' : 'Donate'}</a>`
    : nothing;
  const services = {
    current: 'dashboard' as const,
    hostname: input.hostname,
    // The Worker's own origin and its configured siblings: a workers.dev deployment shares no parent domain.
    origins: configuredServiceOrigins({
      dashboard: input.requestURL,
      play: links.play,
      scoreboard: links.scoreboard,
      registry,
    }),
  };
  const footer = serviceFooterTemplate({
    ...services,
    navLabel: input.locale === 'ja' ? 'サービス' : 'Services',
    siteHTML: renderHTML(
      html`<a class=${SERVICE_FOOTER_LINK_CLASS} href="/"
          >${input.locale === 'ja' ? 'Be-Music について' : 'About Be-Music'}</a
        >${donate}`,
    ),
    buildInfo: input.buildInfo,
    locale: input.locale,
  });
  const status =
    input.account === undefined
      ? t.signedOut
      : input.account.anonymous
        ? t.anonymous(input.account.handle)
        : t.signedIn(input.account.displayName, input.account.handle);
  const accountHref = input.account === undefined ? '/sign-in' : '/account';
  const accountLabel =
    input.account === undefined
      ? input.locale === 'ja'
        ? '新規登録・ログイン'
        : 'Sign up or sign in'
      : input.locale === 'ja'
        ? 'アカウント管理'
        : 'Manage account';
  return renderHTML(
    html`<!doctype html>
      <html lang=${input.locale}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>${t.title}</title>
          <link rel="icon" type="image/svg+xml" href=${IMAGES.favicon.path} />
          <link rel="stylesheet" href=${SERVICE_STYLESHEET_PATH} />
        </head>
        <body class="bg-background text-foreground min-h-svh antialiased">
          ${serviceSkipLinkTemplate(input.locale)}
          ${serviceHeaderTemplate({
            services,
            locale: input.locale,
            title: 'Be-Music Dashboard',
            homeHref: '/dashboard',
            playHref: links.play,
            accountHref,
            account: input.account,
            accountMenu: dashboardAccountMenu(input.locale, input.account, links.scoreboard),
            requestURL: input.requestURL ?? '/dashboard',
          })}
          <main class="mx-auto max-w-5xl px-4 pt-8 pb-12" id="main">
            <div class="mb-6">
              <h1 class="text-2xl font-semibold tracking-tight">
                ${input.locale === 'ja' ? 'ダッシュボード' : 'Dashboard'}
              </h1>
              <p class="text-muted-foreground text-sm">
                ${input.locale === 'ja' ? 'アカウント情報と各サービスの利用状況を確認できます。' : 'Your account and Be-Music services, in one place.'}
              </p>
            </div>
            <section class="card mb-8" data-size="sm" aria-labelledby="account-heading">
              <header><h2 id="account-heading">${input.locale === 'ja' ? 'アカウント' : 'Account'}</h2></header>
              <section class="grid gap-4">
                <p
                  class="text-muted-foreground text-sm"
                  data-state=${input.account === undefined ? 'signed-out' : input.account.anonymous ? 'anonymous' : 'signed-in'}
                >
                  ${status}
                </p>
                <div class="flex flex-wrap gap-2">
                  <a class="btn no-underline" data-size="sm" href=${accountHref}>${accountLabel}</a>
                  ${input.account === undefined ? nothing : html`<form method="post" action="/sign-out"><button class="btn" data-size="sm" data-variant="outline" type="submit">${input.locale === 'ja' ? 'ログアウト' : 'Sign out'}</button></form>`}
                </div>
              </section>
            </section>
            <section aria-labelledby="services-heading">
              <h2 class="mb-4 text-lg font-semibold tracking-tight" id="services-heading">
                ${input.locale === 'ja' ? 'サービス' : 'Services'}
              </h2>
              <nav class="grid gap-4" aria-label=${input.locale === 'ja' ? 'サービス' : 'Services'}>
                ${serviceCard({
                  id: 'play',
                  href: links.play,
                  title: 'Play',
                  description:
                    input.locale === 'ja'
                      ? 'BMS・bmson の譜面をブラウザで遊べます。'
                      : 'Play BMS and bmson charts in your browser.',
                  open: t.play,
                })}
                ${scoreboardCard(input.locale, links.scoreboard, input.accountId, t.scoreboard)}
                ${registryCard(input.locale, { registry, play: links.play }, input.accountId)}
              </nav>
            </section>
          </main>
          ${footer}
          ${input.accountId === undefined ? nothing : html`<script type="module" src="/assets/dashboard.js"></script>`}
        </body>
      </html>`,
  );
}
