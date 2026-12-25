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
  SERVICE_FOOTER_LINK_CLASS,
  SERVICE_STYLESHEET_PATH,
  withLocale,
  type BuildInfo,
  type Locale,
} from '@be-music/service-web-theme';
import { IMAGES } from './images.generated.ts';
import { INTRODUCTION_COPY, type IntroductionCopy, type ServiceCopy } from './introduction-copy.ts';
import { introductionLanes } from './introduction-lanes.ts';
import { dashboardAccountMenu, type DashboardAccount } from './page.ts';

const SOURCE_URL = 'https://github.com/nulltask/be-music';

/** The host search engines may index. Previews and other deployments show the same page. */
const PUBLIC_HOSTNAME = 'be-music.app';

/** The page's column. The header and the footer use the same one. */
const COLUMN_CLASS = 'mx-auto max-w-5xl px-4';

/**
 * A section's heading on the left and its contents on the right. The contents start where the Play screenshot's panels
 * do, 545 of its 1920 pixels in, so one line runs down the page from the lanes.
 */
const SECTION_CLASS = 'grid lg:grid-cols-[26.425%_1fr] lg:gap-0';
const SECTION_SPACE_CLASS = 'mt-24 sm:mt-32';
/** The same line for the words beside the lanes. */
const BESIDE_LANES_CLASS = 'md:ps-[26.425%]';

/** A section's left side. It stays in view beside contents taller than the screen. */
function sectionHead(contents: unknown) {
  return html`<div class="flex flex-col items-start lg:sticky lg:top-24 lg:self-start lg:pe-10">${contents}</div>`;
}

/** A service's name, what it is for and its button. */
function serviceHead(input: { id: string; name: string; lead: string; open: string; href: string }) {
  return sectionHead(
    html`<h2 class="text-3xl font-semibold tracking-tight" id=${`${input.id}-heading`}>${input.name}</h2>
      <p class="mt-3 max-w-xl leading-relaxed">${input.lead}</p>
      <a class="btn mt-6 no-underline" data-variant="outline" href=${input.href}>${input.open}</a>`,
  );
}

/** A page of a service, in the reader's language and colour scheme. */
function pageScreenshot(input: { page: 'scoreboard' | 'registry'; locale: Locale; height: number; copy: ServiceCopy }) {
  const image = (scheme: 'light' | 'dark') => IMAGES[`${input.page}-${input.locale}-${scheme}`].path;
  return html`<figure>
    <picture>
      <source srcset=${image('dark')} media="(prefers-color-scheme: dark)" />
      <img
        class="block h-auto w-full border"
        src=${image('light')}
        width="1460"
        height=${input.height}
        loading="lazy"
        decoding="async"
        alt=${input.copy.screenshotAlt}
      />
    </picture>
    <figcaption class="text-muted-foreground mt-3 text-sm">${input.copy.screenshotCaption}</figcaption>
  </figure>`;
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

function questions(copy: IntroductionCopy) {
  return html`<section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="faq-heading">
    ${sectionHead(html`<h2 class="text-3xl font-semibold tracking-tight" id="faq-heading">${copy.faq.heading}</h2>`)}
    <div class="divide-y border-b">
      ${copy.faq.items.map(
        (item) =>
          html`<details class="group">
            <summary
              class="w-full list-none justify-between gap-4 py-4 font-medium lg:group-first:pt-1.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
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

export function renderIntroduction(input: {
  account: DashboardAccount | undefined;
  locale: Locale;
  /** The address of this page, with its `lang` query when the reader chose a language. */
  requestURL: string;
  links: { play: string; scoreboard: string; registry: string; donate: string };
  showDonateLink?: boolean;
  buildInfo?: BuildInfo;
}): string {
  const copy = INTRODUCTION_COPY[input.locale];
  const { links } = input;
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
  const actions = html`<div class="flex flex-wrap gap-3">
    <a class="btn no-underline" data-size="lg" href=${links.play}>${copy.play}</a>
    ${
      input.account === undefined
        ? html`<a class="btn no-underline" data-size="lg" data-variant="outline" href="/sign-in">${copy.signUp}</a>`
        : html`<a class="btn no-underline" data-size="lg" data-variant="outline" href="/dashboard"
            >${copy.dashboard}</a
          >`
    }
  </div>`;
  const footerLink = (href: string, label: string) =>
    html`<a class=${SERVICE_FOOTER_LINK_CLASS} href=${href}>${label}</a>`;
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
            accountMenu: dashboardAccountMenu(input.locale, input.account, links.scoreboard, { dashboard: true }),
            requestURL: input.requestURL,
          })}
          <main class="[word-break:auto-phrase]" id="main">
            <div class="intro-stage">
              <div class=${COLUMN_CLASS}>
                <div class="relative">
                  ${introductionLanes('notes')}
                  <div class=${`relative pt-14 pb-32 md:pt-20 md:pb-16 ${BESIDE_LANES_CLASS}`}>
                    <h1 class="text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
                      ${copy.heading}
                    </h1>
                    <p class="mt-6 max-w-2xl text-lg text-pretty">${copy.lead}</p>
                    <div class="mt-8">${actions}</div>
                    <p class="text-muted-foreground mt-3 text-sm">${copy.cost}</p>
                  </div>
                </div>
              </div>
              <figure class="bg-[#010000]">
                <div class="intro-screen">
                  <div class=${COLUMN_CLASS}>
                    <img
                      src=${IMAGES.play960.path}
                      srcset=${`${IMAGES.play960.path} 960w, ${IMAGES.play1920.path} 1920w`}
                      sizes="(min-width: 64rem) 65.3rem, (min-width: 48rem) 102vw, 212vw"
                      width="1920"
                      height="1080"
                      decoding="async"
                      fetchpriority="high"
                      alt=${copy.services.play.screenshotAlt}
                    />
                  </div>
                </div>
                <figcaption class=${`${COLUMN_CLASS} pt-3 pb-6`}>
                  <p class=${`text-muted-foreground text-sm ${BESIDE_LANES_CLASS}`}>
                    ${copy.services.play.screenshotCaption}
                  </p>
                </figcaption>
              </figure>
            </div>

            <div class=${COLUMN_CLASS}>
              <section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="play-heading">
                ${serviceHead({ id: 'play', name: 'Play', href: links.play, ...copy.services.play })}
                <dl class="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:pt-1.5">
                  ${copy.services.play.items.map(
                    (item) =>
                      html`<div>
                        <dt class="font-medium">${item.title}</dt>
                        <dd class="text-muted-foreground mt-1 text-sm leading-relaxed">${item.text}</dd>
                      </div>`,
                  )}
                </dl>
              </section>

              <section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="scoreboard-heading">
                ${serviceHead({
                  id: 'scoreboard',
                  name: 'Scoreboard',
                  href: links.scoreboard,
                  ...copy.services.scoreboard,
                })}
                <div class="lg:pt-1.5">
                  ${pageScreenshot({ page: 'scoreboard', locale: input.locale, height: 820, copy: copy.services.scoreboard })}
                  <dl class="mt-6 divide-y border-y">
                    ${copy.services.scoreboard.items.map(
                      (item) =>
                        html`<div class="grid gap-x-6 gap-y-1 py-4 sm:grid-cols-[12rem_1fr]">
                          <dt class="font-medium">${item.title}</dt>
                          <dd class="text-muted-foreground text-sm leading-6">${item.text}</dd>
                        </div>`,
                    )}
                  </dl>
                </div>
              </section>

              <section class=${`${SECTION_CLASS} ${SECTION_SPACE_CLASS} gap-8`} aria-labelledby="registry-heading">
                ${serviceHead({ id: 'registry', name: 'Registry', href: links.registry, ...copy.services.registry })}
                <div>
                  <ol class="mb-10 grid gap-x-8 gap-y-6 sm:grid-cols-3 lg:pt-1.5">
                    ${copy.services.registry.items.map(
                      (item, index) =>
                        html`<li>
                          <h3 class="font-medium">
                            <span class="text-muted-foreground me-2" aria-hidden="true">${index + 1}</span>${item.title}
                          </h3>
                          <p class="text-muted-foreground mt-1 text-sm leading-relaxed">${item.text}</p>
                        </li>`,
                    )}
                  </ol>
                  ${pageScreenshot({ page: 'registry', locale: input.locale, height: 1322, copy: copy.services.registry })}
                  <p class="mt-6 border-t pt-6 text-sm leading-relaxed">${copy.services.registry.also}</p>
                </div>
              </section>

              ${copy.common.map(
                (item, index) =>
                  html`<section
                    class=${`${SECTION_CLASS} ${index === 0 ? SECTION_SPACE_CLASS : 'mt-12 sm:mt-14'} gap-3`}
                  >
                    ${sectionHead(html`<h2 class="text-xl font-semibold tracking-tight">${item.title}</h2>`)}
                    <div class="max-w-2xl leading-relaxed lg:pt-0.5">
                      <p>${item.text}</p>
                      ${index === 1 ? html`<p class="mt-3"><a class="underline underline-offset-4" href=${SOURCE_URL}>${copy.sourceLink}</a></p>` : nothing}
                    </div>
                  </section>`,
              )}
              ${questions(copy)}
            </div>

            <section class=${`intro-stage ${SECTION_SPACE_CLASS}`} aria-labelledby="start-heading">
              <div class=${COLUMN_CLASS}>
                <div class="relative">
                  ${introductionLanes('empty')}
                  <div class=${`relative pt-14 pb-32 md:py-24 ${BESIDE_LANES_CLASS}`}>
                    <h2 class="text-3xl font-semibold tracking-tight text-balance" id="start-heading">
                      ${copy.closing.heading}
                    </h2>
                    <p class="mt-3 mb-8 max-w-xl text-lg">${copy.closing.text}</p>
                    ${actions}
                  </div>
                </div>
              </div>
            </section>
          </main>
          ${serviceFooterTemplate({
            ...services,
            navLabel: input.locale === 'ja' ? 'サービス' : 'Services',
            siteHTML: renderHTML(
              html`${footerLink(SOURCE_URL, 'GitHub')}${input.showDonateLink ? html` · ${footerLink(links.donate, input.locale === 'ja' ? '寄付' : 'Donate')}` : nothing}`,
            ),
            buildInfo: input.buildInfo,
            locale: input.locale,
          })}
        </body>
      </html>`,
  );
}
