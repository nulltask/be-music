import { release } from './release.ts';
import { buttonIcon } from './button-icon.ts';
import {
  html,
  nothing,
  renderHTML,
  serviceFooterTemplate,
  serviceHeaderTemplate,
  serviceSkipLinkTemplate,
} from '@be-music/service-web-theme/server';
import {
  configuredServiceOrigins,
  LOCALES,
  SERVICE_STYLESHEET_PATH,
  withLocale,
  type BuildInfo,
  type Locale,
} from '@be-music/service-web-theme';
import { IMAGES } from './images.generated.ts';
import {
  INTRODUCTION_COPY,
  type IntroductionCopy,
  type RegistryAudience,
  type ServiceCopy,
} from './introduction-copy.ts';
import { dashboardAccountMenu, type DashboardAccount } from './page.ts';

const SOURCE_URL = 'https://github.com/nulltask/be-music';
const ISSUES_URL = `${SOURCE_URL}/issues`;

/** The host search engines may index. Previews and other deployments show the same page. */
const PUBLIC_HOSTNAME = 'be-music.app';

/** The page's column. The header and the footer use the same one. */
const COLUMN_CLASS = 'mx-auto max-w-5xl px-4';

/** A section's heading on the left and its contents on the right. */
const SECTION_CLASS = 'grid lg:grid-cols-[17.5rem_1fr] lg:gap-0';
const SECTION_SPACE_CLASS = 'mt-16 sm:mt-24';

/** A section's left side. It stays in view beside contents taller than the screen. */
function sectionHead(contents: unknown) {
  return html`<div class="flex flex-col items-start lg:sticky lg:top-24 lg:self-start lg:pe-10">${contents}</div>`;
}

/** A service's name, what it is for and its button. */
function serviceHead(input: {
  id: 'play' | 'scoreboard' | 'registry';
  name: string;
  lead: string;
  open: string;
  href: string;
}) {
  return sectionHead(
    html`<h2 class="text-3xl font-semibold tracking-tight" id=${`${input.id}-heading`}>${input.name}</h2>
      <p class="mt-3 max-w-xl leading-relaxed">${input.lead}</p>
      <a class="btn mt-6 no-underline" data-variant="outline" href=${input.href}
        >${buttonIcon(input.id)}${input.open}</a
      >`,
  );
}

type ServicePage =
  | 'scoreboard'
  | 'scoreboard-plays'
  | 'scoreboard-score'
  | 'scoreboard-player'
  | 'registry'
  | 'registry-tracks'
  | 'registry-package'
  | 'registry-register';

/** Screens narrower than Tailwind's `sm` show the services as a phone does. */
const NARROW = '(max-width: 639.98px)';
const DARK = '(prefers-color-scheme: dark)';

/** A page of a service, in the reader's language and colour scheme and as a screen of this width shows it. */
function pageScreenshot(input: { page: ServicePage; locale: Locale; alt: string }) {
  const image = (page: ServicePage | `${ServicePage}-mobile`, scheme: 'light' | 'dark') =>
    IMAGES[`${page}-${input.locale}-${scheme}`];
  const source = (image: { path: string; width: number; height: number }, media: string) =>
    html`<source srcset=${image.path} media=${media} width=${image.width} height=${image.height} />`;
  const wide = image(input.page, 'light');
  return html`<picture>
    ${source(image(`${input.page}-mobile`, 'dark'), `${NARROW} and ${DARK}`)}
    ${source(image(`${input.page}-mobile`, 'light'), NARROW)} ${source(image(input.page, 'dark'), DARK)}
    <img
      class="block h-auto w-full"
      src=${wide.path}
      width=${wide.width}
      height=${wide.height}
      loading="lazy"
      decoding="async"
      alt=${input.alt}
    />
  </picture>`;
}

/** A smaller screenshot, and the same one enlarged in a popover. */
interface MoreScreenshot {
  id: string;
  small: unknown;
  large: unknown;
}

/** A white control over the dark backdrop of an enlarged screenshot, at the edge of the window. */
const ENLARGED_CONTROL_CLASS =
  'fixed grid size-12 cursor-pointer place-items-center rounded-full text-white outline-none hover:bg-white/15 focus-visible:ring-3 focus-visible:ring-white/70 [&>svg]:size-7';

/**
 * More screens of a service, side by side under its main one. Each opens enlarged in a popover, which needs no script:
 * the browser closes it on Escape and on a click outside, and loads its lazy image only once it is open. The buttons to
 * the screens beside it stay hidden until the page's script (introduction-client.ts) makes them work.
 */
function moreScreenshots(images: readonly MoreScreenshot[], widthClass: string, copy: IntroductionCopy['enlarged']) {
  const step = (direction: 'previous' | 'next', index: number) =>
    html`<button
      class=${`${ENLARGED_CONTROL_CLASS} bottom-2 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 ${direction === 'previous' ? 'left-2' : 'right-2'}`}
      type="button"
      aria-label=${copy[direction]}
      data-enlarged-step=${direction}
      data-enlarged-target=${images[(index + (direction === 'next' ? 1 : images.length - 1)) % images.length]!.id}
      hidden
    >
      ${buttonIcon(direction)}
    </button>`;
  return html`<div class="mt-4 grid grid-cols-3 gap-2 sm:gap-4" data-more-screenshots>
    ${images.map(
      ({ id, small, large }, index) =>
        html`<div>
          <button
            class="group focus-visible:ring-ring/50 relative block w-full cursor-zoom-in overflow-hidden rounded-md border outline-none focus-visible:ring-3"
            type="button"
            popovertarget=${id}
          >
            ${small}
            <span
              class="bg-background/80 text-foreground absolute right-1 bottom-1 grid size-5 place-items-center rounded-sm border opacity-100 motion-safe:transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-visible:opacity-100 sm:right-2 sm:bottom-2 sm:size-7 sm:rounded-md [&>svg]:size-3 sm:[&>svg]:size-4"
              >${buttonIcon('enlarge')}<span class="sr-only">${copy.open}</span></span
            >
          </button>
          <div
            class="m-auto bg-transparent backdrop:bg-black/90"
            id=${id}
            popover
            role="dialog"
            aria-label=${copy.title}
            data-enlarged
          >
            <div class=${widthClass}>${large}</div>
            ${step('previous', index)} ${step('next', index)}
            <button
              class=${`${ENLARGED_CONTROL_CLASS} top-2 right-2`}
              type="button"
              aria-label=${copy.close}
              popovertarget=${id}
              popovertargetaction="hide"
              autofocus
            >
              ${buttonIcon('close')}
            </button>
          </div>
        </div>`,
    )}
  </div>`;
}

/**
 * An enlarged 16:9 screenshot on a wide screen, between the controls at its sides. On a narrow one they are above and
 * below it, so each width there leaves out their height.
 */
const ENLARGED_WIDE_CLASS = 'sm:w-[min(calc(100vw-8rem),75rem,calc((100svh-2rem)*16/9))]';

/** Three screens of Play. Its skin looks the same in both colour schemes. */
function morePlayScreenshots(locale: Locale, copy: IntroductionCopy) {
  const screens = [`play-select-${locale}`, `play-practice-${locale}`, 'play-result'] as const;
  return moreScreenshots(
    screens.map((screen, index) => {
      const image = ({ path, width, height }: { path: string; width: number; height: number }) =>
        html`<img
          class="block h-auto w-full"
          src=${path}
          width=${width}
          height=${height}
          loading="lazy"
          decoding="async"
          alt=${copy.services.play.moreAlts[index]}
        />`;
      return {
        id: `${screen}-enlarged`,
        small: image(IMAGES[screen]),
        large: image(IMAGES[`${screen}-large`]),
      };
    }),
    `w-[min(100vw,calc((100svh-8rem)*16/9))] ${ENLARGED_WIDE_CLASS}`,
    copy.enlarged,
  );
}

/** Three pages of the Scoreboard or the Registry: 16:9 on a wide screen, 3:4 on a narrow one. */
function morePageScreenshots(
  pages: readonly [ServicePage, ServicePage, ServicePage],
  locale: Locale,
  copy: IntroductionCopy,
  alts: ServiceCopy['moreAlts'],
) {
  return moreScreenshots(
    pages.map((page, index) => {
      const image = pageScreenshot({ page, locale, alt: alts[index]! });
      return { id: `${page}-enlarged`, small: image, large: image };
    }),
    `w-[min(100vw,calc((100svh-8rem)*3/4))] ${ENLARGED_WIDE_CLASS}`,
    copy.enlarged,
  );
}

/** What the Registry offers to one audience: a column whose rows line up with the other audience's beside it. */
function registryAudience(audience: RegistryAudience) {
  return html`<div class="grid content-start gap-y-6 sm:row-span-5 sm:grid-rows-subgrid">
    <h3 class="border-b pb-3 text-lg font-semibold">${audience.heading}</h3>
    <dl class="grid content-start gap-y-6 sm:row-span-4 sm:grid-rows-subgrid">
      ${audience.items.map(
        (item) =>
          html`<div>
            <dt class="font-medium">${item.title}</dt>
            <dd class="text-muted-foreground mt-1 text-sm leading-relaxed">${item.text}</dd>
          </div>`,
      )}
    </dl>
  </div>`;
}

function pageHead(copy: IntroductionCopy, locale: Locale, page: URL) {
  const absolute = (path: string) => new URL(path, page.origin).href;
  const languageURL = (language: Locale) => absolute(withLocale('/', language));
  return html`<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    ${page.hostname === PUBLIC_HOSTNAME ? nothing : html`<meta name="robots" content="noindex" />`}
    <title>${copy.title}</title>
    <meta name="description" content=${copy.description} />
    <link rel="canonical" href=${page.searchParams.has('lang') ? languageURL(locale) : absolute('/')} />
    ${LOCALES.map((each) => html`<link rel="alternate" hreflang=${each} href=${languageURL(each)} />`)}
    <link rel="alternate" hreflang="x-default" href=${absolute('/')} />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Be-Music" />
    <meta property="og:title" content=${copy.title} />
    <meta property="og:description" content=${copy.description} />
    <meta property="og:url" content=${absolute('/')} />
    <meta property="og:image" content=${absolute(IMAGES.play1920.path)} />
    <meta property="og:image:width" content="1920" />
    <meta property="og:image:height" content="1080" />
    <meta property="og:image:alt" content=${copy.services.play.screenshotAlt} />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" type="image/svg+xml" href=${IMAGES.favicon.path} />
    <link rel="stylesheet" href=${SERVICE_STYLESHEET_PATH} />`;
}

/** What a reader can do without an account and with one. */
function accountTable(account: IntroductionCopy['account']) {
  const cell = (available: boolean) =>
    html`<td class="py-3 text-center">
      <span class=${available ? nothing : 'text-muted-foreground'} aria-hidden="true">${available ? '○' : '–'}</span>
      <span class="sr-only">${available ? account.available : account.unavailable}</span>
    </td>`;
  const [feature, without, withAccount] = account.columns;
  return html`<table class="w-full border-b text-sm">
    <thead>
      <tr class="border-b">
        <th class="py-3 pe-4 text-start font-medium" scope="col">${feature}</th>
        <th class="w-22 py-3 text-center text-xs min-[360px]:w-24 font-medium sm:w-32 sm:text-sm" scope="col">
          ${without}
        </th>
        <th class="w-22 py-3 text-center text-xs min-[360px]:w-24 font-medium sm:w-32 sm:text-sm" scope="col">
          ${withAccount}
        </th>
      </tr>
    </thead>
    <tbody class="divide-y">
      ${account.features.map(
        ({ label, withoutAccount }) =>
          html`<tr>
            <th class="py-3 pe-4 text-start font-normal" scope="row">${label}</th>
            ${cell(withoutAccount)}${cell(true)}
          </tr>`,
      )}
    </tbody>
  </table>`;
}

function questions(copy: IntroductionCopy) {
  return html`<section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="faq-heading">
    ${sectionHead(html`<h2 class="text-3xl font-semibold tracking-tight" id="faq-heading">${copy.faq.heading}</h2>`)}
    <div class="divide-y border-b">
      ${copy.faq.items.map(
        (item) =>
          html`<details class="group">
            <summary
              class="flex w-full cursor-pointer list-none items-center justify-between gap-4 py-4 text-start font-medium outline-none lg:group-first:pt-1.5 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
            >
              ${item.title}
              <span
                class="intro-disclosure text-muted-foreground group-open:rotate-45 motion-safe:transition-transform"
                aria-hidden="true"
              ></span>
            </summary>
            <p class="text-muted-foreground max-w-2xl pb-5 text-sm leading-relaxed">${item.text}</p>
          </details>`,
      )}
    </div>
  </section>`;
}

function browserFrame(host: string, image: ReturnType<typeof html>, agent = '') {
  const mobile = /Mobile|Android|iPhone|iPad|iPod/i.test(agent);
  const platform = mobile
    ? 'mobile'
    : /Windows NT/i.test(agent)
      ? 'windows'
      : /Macintosh/i.test(agent)
        ? 'macos'
        : 'generic';
  return html`<div class="bg-background overflow-hidden rounded-xl border shadow-md" data-browser-frame=${platform}>
    <div
      aria-hidden="true"
      class=${`bg-muted text-muted-foreground relative flex h-9 items-center justify-center border-b ${mobile ? 'px-10' : 'px-14 sm:h-11 sm:px-20'}`}
    >
      ${
        mobile
          ? html`<svg
              class="absolute left-3 size-4"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="m10 3-5 5 5 5"></path>
            </svg>`
          : platform === 'macos'
            ? html`<span class="absolute left-3 flex gap-1 sm:left-4 sm:gap-1.5">
                <span class="size-2 rounded-full bg-[#ff5f57] sm:size-2.5"></span>
                <span class="size-2 rounded-full bg-[#febc2e] sm:size-2.5"></span>
                <span class="size-2 rounded-full bg-[#28c840] sm:size-2.5"></span>
              </span>`
            : nothing
      }
      <span
        class=${`bg-background flex w-full max-w-xs items-center justify-center gap-1.5 px-2 py-1 text-[10px] sm:text-xs ${mobile ? 'rounded-full' : 'rounded-md'}`}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          class="shrink-0"
        >
          <rect x="5" y="10" width="14" height="11" rx="2"></rect>
          <path d="M8 10V7a4 4 0 0 1 8 0v3"></path>
        </svg>
        <span class="truncate">${host}</span>
      </span>
      ${
        mobile
          ? html`<svg class="absolute right-3 size-4" viewBox="0 0 16 16" fill="currentColor">
              <circle cx="3" cy="8" r="1.25"></circle>
              <circle cx="8" cy="8" r="1.25"></circle>
              <circle cx="13" cy="8" r="1.25"></circle>
            </svg>`
          : platform === 'windows'
            ? html`<svg
                class="absolute right-2 w-11 sm:right-4 sm:w-14"
                viewBox="0 0 56 12"
                fill="none"
                stroke="currentColor"
              >
                <path d="M0 6h10M24 2h8v8h-8zM47 2l8 8m0-8-8 8"></path>
              </svg>`
            : nothing
      }
    </div>
    ${image}
  </div>`;
}

export function renderIntroduction(input: {
  account: DashboardAccount | undefined;
  locale: Locale;
  /** The address of this page, with its `lang` query when the reader chose a language. */
  requestURL: string;
  links: { play: string; scoreboard: string; registry: string; donate: string };
  userAgent?: string;
  showDonateLink?: boolean;
  buildInfo?: BuildInfo;
}): string {
  const copy = INTRODUCTION_COPY[input.locale];
  const { links } = input;
  const screenshot = (service: keyof IntroductionCopy['services'], image: ReturnType<typeof html>) =>
    browserFrame(new URL(links[service], input.requestURL).host, image, input.userAgent);
  const page = new URL(input.requestURL);
  const services = {
    hostname: page.hostname,
    origins: configuredServiceOrigins({
      dashboard: page.origin,
      play: links.play,
      scoreboard: links.scoreboard,
      registry: links.registry,
    }),
  };
  const accountAction =
    input.account === undefined
      ? html`<a class="btn no-underline" data-size="lg" data-variant="outline" href="/sign-up"
          >${buttonIcon('signIn')}${copy.signUp}</a
        >`
      : html`<a class="btn no-underline" data-size="lg" data-variant="outline" href="/dashboard"
          >${buttonIcon('dashboard')}${copy.dashboard}</a
        >`;
  const actions = html`<div class="flex flex-wrap gap-3">
    <a class="btn no-underline" data-size="lg" href=${links.play}>${buttonIcon('play')}${copy.play}</a>
    ${accountAction}
  </div>`;
  return renderHTML(
    html`<!doctype html>
      <html lang=${input.locale}>
        <head>
          ${pageHead(copy, input.locale, page)}
        </head>
        <body class="bg-background text-foreground min-h-svh antialiased">
          ${serviceSkipLinkTemplate(input.locale)}
          ${serviceHeaderTemplate({
            services,
            locale: input.locale,
            title: 'Be-Music',
            homeHref: '/',
            playHref: links.play,
            accountHref: input.account === undefined ? '/sign-in' : '/account',
            account: input.account,
            accountMenu: dashboardAccountMenu(input.locale, input.account, links, { dashboard: true }),
            requestURL: input.requestURL,
          })}
          <main class="[word-break:auto-phrase]" id="main">
            <div class=${`${COLUMN_CLASS} pt-14 pb-24 sm:pt-20`}>
              <h1 class="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">${copy.heading}</h1>
              <p class="mt-5 max-w-2xl text-lg text-pretty">${copy.lead[0]}<br />${copy.lead[1]}</p>
              <div class="mt-8">${actions}</div>
              <p class="text-muted-foreground mt-3 text-sm">${copy.cost}</p>
              <section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="play-heading">
                ${serviceHead({ id: 'play', name: 'Play', href: links.play, ...copy.services.play })}
                <div class="lg:pt-1.5">
                  ${screenshot(
                    'play',
                    html`<img
                      class="block h-auto w-full"
                      src=${IMAGES.play960.path}
                      srcset=${`${IMAGES.play960.path} 960w, ${IMAGES.play1920.path} 1920w`}
                      sizes="(min-width: 64rem) 44.5rem, 100vw"
                      width="1920"
                      height="1080"
                      decoding="async"
                      alt=${copy.services.play.screenshotAlt}
                    />`,
                  )}
                  ${morePlayScreenshots(input.locale, copy)}
                  <dl class="grid gap-x-10 gap-y-8 sm:grid-cols-2 mt-10">
                    ${copy.services.play.items.map(
                      (item) =>
                        html`<div>
                          <dt class="font-medium">${item.title}</dt>
                          <dd class="text-muted-foreground mt-1 text-sm leading-relaxed">${item.text}</dd>
                        </div>`,
                    )}
                  </dl>
                </div>
              </section>

              <section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="scoreboard-heading">
                ${serviceHead({
                  id: 'scoreboard',
                  name: 'Scoreboard',
                  href: links.scoreboard,
                  ...copy.services.scoreboard,
                })}
                <div class="lg:pt-1.5">
                  ${screenshot('scoreboard', pageScreenshot({ page: 'scoreboard', locale: input.locale, alt: copy.services.scoreboard.screenshotAlt }))}
                  ${morePageScreenshots(
                    ['scoreboard-plays', 'scoreboard-score', 'scoreboard-player'],
                    input.locale,
                    copy,
                    copy.services.scoreboard.moreAlts,
                  )}
                  <dl class="mt-4 divide-y border-b">
                    ${copy.services.scoreboard.items.map(
                      (item) =>
                        html`<div class="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[12rem_1fr]">
                          <dt class="font-medium">${item.title}</dt>
                          <dd class="text-muted-foreground text-sm leading-6">${item.text}</dd>
                        </div>`,
                    )}
                  </dl>
                  <p class="text-muted-foreground mt-4 text-sm">${copy.services.scoreboard.submissionNote}</p>
                </div>
              </section>

              <section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="registry-heading">
                ${serviceHead({ id: 'registry', name: 'Registry', href: links.registry, ...copy.services.registry })}
                <div class="lg:pt-1.5">
                  ${screenshot('registry', pageScreenshot({ page: 'registry', locale: input.locale, alt: copy.services.registry.screenshotAlt }))}
                  ${morePageScreenshots(
                    ['registry-tracks', 'registry-package', 'registry-register'],
                    input.locale,
                    copy,
                    copy.services.registry.moreAlts,
                  )}
                  <div class="mt-10 grid gap-x-10 gap-y-12 sm:grid-cols-2 sm:gap-y-6">
                    ${copy.services.registry.audiences.map(registryAudience)}
                  </div>
                </div>
              </section>

              <section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-3`} aria-labelledby="account-heading">
                ${sectionHead(html`<h2 id="account-heading" class="text-xl font-semibold tracking-tight text-balance">${copy.account.title}</h2>`)}
                <div class="max-w-2xl space-y-4 leading-relaxed lg:pt-0.5">
                  ${accountTable(copy.account)}
                  <p>${copy.account.text}</p>
                  ${accountAction}
                </div>
              </section>
              <section class=${`${SECTION_CLASS} mt-12 gap-3 sm:mt-14`} aria-labelledby="source-heading">
                ${sectionHead(html`<h2 id="source-heading" class="text-xl font-semibold tracking-tight text-balance">${copy.source.title}</h2>`)}
                <div class="max-w-2xl leading-relaxed lg:pt-0.5">
                  <p>${copy.source.text}</p>
                  <p class="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                    <a class="underline underline-offset-4" href=${ISSUES_URL}>${copy.feedbackLink}</a>
                    <a class="underline underline-offset-4" href=${SOURCE_URL}>${copy.sourceLink}</a>
                  </p>
                </div>
              </section>
              ${questions(copy)}

              <section class=${SECTION_SPACE_CLASS} aria-labelledby="start-heading">
                <h2 class="text-3xl font-semibold tracking-tight text-balance" id="start-heading">
                  ${copy.closing.heading}
                </h2>
                <p class="mt-3 mb-8 max-w-2xl text-lg text-balance">${copy.closing.text}</p>
                ${actions}
              </section>
            </div>
          </main>
          ${serviceFooterTemplate({
            release,
            ...services,
            navLabel: input.locale === 'ja' ? 'サービス' : 'Services',
            siteLinks: [
              { href: SOURCE_URL, label: 'GitHub' },
              ...(input.showDonateLink
                ? [{ href: links.donate, label: input.locale === 'ja' ? '寄付' : 'Donate' }]
                : []),
            ],
            buildInfo: input.buildInfo,
            locale: input.locale,
          })}
          <script type="module" src="/assets/introduction.js"></script>
        </body>
      </html>`,
  );
}
