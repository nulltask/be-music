import { release } from './release.ts';
import {
  html,
  nothing,
  renderHTML,
  avatarTemplate,
  serviceHeaderTemplate,
  serviceFooterTemplate,
  serviceSkipLinkTemplate,
} from '@be-music/service-web-theme/server';
import {
  resolveLocale,
  SERVICE_STYLESHEET_PATH,
  configuredServiceOrigins,
  serviceOrigins,
  serviceSite,
  type BuildInfo,
  type Locale,
  type ServiceAccountMenu,
  type ServiceAccountMenuLink,
} from '@be-music/service-web-theme';
import { guestAction } from './accounts/guest-action.ts';
import { buttonIcon } from './button-icon.ts';
import { IMAGES } from './images.generated.ts';
import { serviceCards } from './service-cards.ts';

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
    title: 'ダッシュボード',
    guest: 'ゲスト',
    guestHint: 'ほかの端末でもこのアカウントを使うには、',
    guestSettings: 'アカウント設定を開く',
    signedOut: 'ログインすると、Scoreboard のプレイ記録や Registry のライブラリをここで確認できます。',
    signIn: '新規登録・ログイン',
    play: 'プレイする',
    history: 'プレイの記録',
    collection: 'ライブラリと作品',
    services: 'サービス',
  },
  en: {
    title: 'Dashboard',
    guest: 'Guest',
    guestHint: 'To use this account on other devices, open account settings. ',
    guestSettings: 'Open account settings',
    signedOut: 'Sign in to see your Scoreboard play history and Registry library here.',
    signIn: 'Sign up or sign in',
    play: 'Play now',
    history: 'Play history',
    collection: 'Library and releases',
    services: 'Services',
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

function dashboardActivity(input: {
  locale: Locale;
  accountId: string;
  play: string;
  scoreboard: string;
  registry: string;
}) {
  const t = TEXT[input.locale];
  return html`<div class="grid gap-4 md:grid-cols-2">
    <section class="grid min-w-0 content-start gap-5 rounded-xl border p-5 sm:p-6" aria-labelledby="history-heading">
      <h2 class="text-lg font-semibold tracking-tight" id="history-heading">${t.history}</h2>
      <div
        data-scoreboard-summary
        data-scoreboard-origin=${input.scoreboard}
        data-play-origin=${input.play}
        data-account-id=${input.accountId}
      ></div>
    </section>
    <section class="grid min-w-0 content-start gap-5 rounded-xl border p-5 sm:p-6" aria-labelledby="collection-heading">
      <h2 class="text-lg font-semibold tracking-tight" id="collection-heading">${t.collection}</h2>
      <div
        data-registry-summary
        data-registry-origin=${input.registry}
        data-play-origin=${input.play}
        data-account-id=${input.accountId}
      ></div>
    </section>
  </div>`;
}

function profileLinks(
  locale: Locale,
  account: DashboardAccount | undefined,
  origins: { scoreboard: string; registry: string },
): ServiceAccountMenuLink[] {
  if (!account?.handle) return [];
  const handle = encodeURIComponent(account.handle);
  const links: ServiceAccountMenuLink[] = [
    {
      kind: 'player',
      label: locale === 'ja' ? 'Scoreboard のプロフィール' : 'Scoreboard profile',
      href: new URL(`/players/${handle}`, origins.scoreboard).href,
    },
  ];
  if (!account.anonymous)
    links.push({
      kind: 'artist',
      label: locale === 'ja' ? 'Registry のプロフィール' : 'Registry profile',
      href: new URL(`/artists/${handle}`, origins.registry).href,
    });
  return links;
}

export function dashboardAccountMenu(
  locale: Locale,
  account: DashboardAccount | undefined,
  origins: { scoreboard: string; registry: string },
  options: { dashboard?: boolean } = {},
): ServiceAccountMenu {
  const links = profileLinks(locale, account, origins);
  if (options.dashboard === true)
    links.push({ kind: 'dashboard', label: locale === 'ja' ? 'ダッシュボード' : 'Dashboard', href: '/dashboard' });
  return { links, signOut: { formAction: '/sign-out' } };
}

export function renderDashboard(input: {
  account: DashboardAccount | undefined;
  /** The Accounts `sub` of the signed-in account; the Registry and Scoreboard cards show this account's summary only. */
  accountId?: string;
  providers?: { google: boolean; discord: boolean };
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
    release,
    ...services,
    navLabel: input.locale === 'ja' ? 'サービス' : 'Services',
    siteLinks: [
      { href: '/', label: input.locale === 'ja' ? 'Be-Music について' : 'About Be-Music' },
      ...(input.showDonateLink ? [{ href: links.donate, label: input.locale === 'ja' ? '寄付' : 'Donate' }] : []),
    ],
    buildInfo: input.buildInfo,
    locale: input.locale,
  });
  const account = input.account;
  const accountHref = account === undefined ? '/sign-in' : '/account';
  const destinations = { play: links.play, scoreboard: links.scoreboard, registry };
  const accountMenu = dashboardAccountMenu(input.locale, account, destinations);
  const profiles = accountMenu.links ?? [];
  return renderHTML(
    html`<!doctype html>
      <html lang=${input.locale}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>Be-Music Dashboard</title>
          <link rel="icon" type="image/svg+xml" href=${IMAGES.favicon.path} />
          <link rel="stylesheet" href=${SERVICE_STYLESHEET_PATH} />
        </head>
        <body
          class="bg-background text-foreground min-h-svh antialiased max-[380px]:[&>header>div:first-child]:flex-wrap"
        >
          ${serviceSkipLinkTemplate(input.locale)}
          ${serviceHeaderTemplate({
            services,
            locale: input.locale,
            title: 'Be-Music Dashboard',
            homeHref: '/dashboard',
            playHref: links.play,
            accountHref,
            account: input.account,
            accountMenu,
            requestURL: input.requestURL ?? '/dashboard',
          })}
          <main class="mx-auto max-w-5xl px-4 pt-8 pb-12" id="main">
            <h1 class="text-2xl font-semibold tracking-tight">${t.title}</h1>
            <div
              class="my-7 flex flex-wrap items-center justify-between gap-5"
              data-state=${!account ? 'signed-out' : account.anonymous ? 'anonymous' : 'signed-in'}
            >
              ${
                account
                  ? html`
                      <div class="flex min-w-0 flex-1 basis-56 items-center gap-4">
                        ${avatarTemplate({ src: account.avatarURL, size: 64, className: 'shrink-0', alt: '' })}
                        <div class="min-w-0 [overflow-wrap:anywhere]">
                          <div class="flex flex-wrap items-center gap-2">
                            <bdi class="text-xl font-semibold">${account.displayName}</bdi>
                            ${account.anonymous ? html`<span class="badge" data-variant="outline">${t.guest}</span>` : nothing}
                          </div>
                          ${account.handle ? html`<p class="text-muted-foreground text-sm">@${account.handle}</p>` : nothing}
                          ${
                            profiles.length
                              ? html`<div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                                  ${profiles.map((link) => html`<a class="underline underline-offset-4" href=${link.href}>${link.label}</a>`)}
                                </div>`
                              : nothing
                          }
                          ${
                            account.anonymous
                              ? html`<p class="text-muted-foreground mt-1 text-sm">
                                    ${t.guestHint}${guestAction(input.locale, input.providers ?? { google: false, discord: false })}
                                  </p>
                                  <a class="mt-2 inline-block text-sm underline underline-offset-4" href=${accountHref}
                                    >${t.guestSettings}</a
                                  >`
                              : nothing
                          }
                        </div>
                      </div>
                    `
                  : html`<div class="grid justify-items-start gap-3">
                      <p class="text-muted-foreground text-sm">${t.signedOut}</p>
                      <a class="btn min-h-11 no-underline" href="/sign-in">${t.signIn}</a>
                    </div>`
              }
              ${account ? html`<a class="btn min-h-11 w-full no-underline sm:w-auto sm:min-w-36" href=${links.play}>${buttonIcon('play')}${t.play}</a>` : nothing}
            </div>
            ${account && input.accountId ? dashboardActivity({ locale: input.locale, accountId: input.accountId, ...destinations }) : nothing}
            <section class="mt-9" aria-labelledby="services-heading">
              <h2 class="mb-4 text-lg font-semibold tracking-tight" id="services-heading">${t.services}</h2>
              ${serviceCards({ locale: input.locale, label: t.services, destinations })}
            </section>
          </main>
          ${footer}
          ${input.accountId === undefined ? nothing : html`<script type="module" src="/assets/dashboard.js"></script>`}
        </body>
      </html>`,
  );
}
