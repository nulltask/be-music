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
import { INTRODUCTION_CHART, readChartLines, REST } from './chart-lines.ts';
import { IMAGES } from './images.generated.ts';
import { INTRODUCTION_COPY, type IntroductionCopy } from './introduction-copy.ts';
import { dashboardAccountMenu, type DashboardAccount } from './page.ts';

const SOURCE_URL = 'https://github.com/nulltask/be-music';

/** The host search engines may index. Previews and other deployments show the same page. */
const PUBLIC_HOSTNAME = 'be-music.app';

const CHART_LINES = readChartLines(INTRODUCTION_CHART);

/**
 * One measure of BMS source whose sounds turn into notes as the judge line passes them. The stylesheet
 * (`introduction.css` in service-web-theme) plays it once; without motion every note is already lit.
 */
function chartFigure(copy: IntroductionCopy) {
  return html`<figure class="mt-12">
    <div class="intro-chart max-sm:-mx-4" role="img" aria-label=${copy.chartLabel}>
      ${CHART_LINES.map(
        (line) =>
          html`<div class="intro-chart-line" data-lane=${line.lane}>
            <span class="intro-chart-label">${line.label}</span>
            ${line.objects.map((object, column) =>
              object === REST
                ? html`<span class="intro-chart-cell">${object}</span>`
                : html`<span class="intro-chart-cell"
                    ><span class="intro-chart-note" style=${`--column:${column}`}>${object}</span></span
                  >`,
            )}
          </div>`,
      )}
      <div class="intro-chart-sweep"></div>
    </div>
    <figcaption class="text-muted-foreground mt-3 text-sm">${copy.chartCaption}</figcaption>
  </figure>`;
}

/** A service's name, what it is for and its button, beside or above its features. */
function serviceIntroduction(input: { id: string; name: string; lead: string; open: string; href: string }) {
  return html`<div class="flex flex-col items-start">
    <h2 class="text-3xl font-semibold tracking-tight" id=${`${input.id}-heading`}>${input.name}</h2>
    <p class="mt-3 max-w-xl text-lg">${input.lead}</p>
    <a class="btn mt-6 no-underline" data-variant="outline" href=${input.href}>${input.open}</a>
  </div>`;
}

const SECTION_CLASS = 'mt-20 border-t pt-10 sm:mt-28';
const SPLIT_CLASS = 'grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16';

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
  return html`<section class=${SECTION_CLASS} aria-labelledby="faq-heading">
    <div class=${SPLIT_CLASS}>
      <h2 class="text-3xl font-semibold tracking-tight" id="faq-heading">${copy.faq.heading}</h2>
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
          <main class="mx-auto max-w-5xl px-4 pt-14 pb-24 [word-break:auto-phrase] sm:pt-20" id="main">
            <h1 class="text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">${copy.heading}</h1>
            <p class="mt-6 max-w-2xl text-lg text-pretty">${copy.lead}</p>
            <div class="mt-8">${actions}</div>
            <p class="text-muted-foreground mt-3 text-sm">${copy.cost}</p>
            ${chartFigure(copy)}

            <section class=${SECTION_CLASS} aria-labelledby="play-heading">
              ${serviceIntroduction({ id: 'play', name: 'Play', href: links.play, ...copy.services.play })}
              <figure class="mt-10">
                <img
                  class="block h-auto w-full max-sm:-mx-4 max-sm:w-screen max-sm:max-w-none"
                  src=${IMAGES.play960.path}
                  srcset=${`${IMAGES.play960.path} 960w, ${IMAGES.play1920.path} 1920w`}
                  sizes="(min-width: 64rem) 62rem, 100vw"
                  width="1920"
                  height="1080"
                  loading="lazy"
                  decoding="async"
                  alt=${copy.services.play.screenshotAlt}
                />
                <figcaption class="text-muted-foreground mt-3 text-sm">
                  ${copy.services.play.screenshotCaption}
                </figcaption>
              </figure>
              <dl class="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                ${copy.services.play.items.map(
                  (item) =>
                    html`<div>
                      <dt class="font-medium">${item.title}</dt>
                      <dd class="text-muted-foreground mt-1 text-sm leading-relaxed">${item.text}</dd>
                    </div>`,
                )}
              </dl>
            </section>

            <section class=${SECTION_CLASS} aria-labelledby="scoreboard-heading">
              <div class=${SPLIT_CLASS}>
                ${serviceIntroduction({
                  id: 'scoreboard',
                  name: 'Scoreboard',
                  href: links.scoreboard,
                  ...copy.services.scoreboard,
                })}
                <dl class="divide-y border-b">
                  ${copy.services.scoreboard.items.map(
                    (item) =>
                      html`<div class="grid gap-x-6 gap-y-1 py-4 lg:first:pt-1.5 sm:grid-cols-[12rem_1fr]">
                        <dt class="font-medium">${item.title}</dt>
                        <dd class="text-muted-foreground text-sm leading-6">${item.text}</dd>
                      </div>`,
                  )}
                </dl>
              </div>
            </section>

            <section class=${SECTION_CLASS} aria-labelledby="registry-heading">
              <div class=${SPLIT_CLASS}>
                ${serviceIntroduction({
                  id: 'registry',
                  name: 'Registry',
                  href: links.registry,
                  ...copy.services.registry,
                })}
                <div>
                  <ol class="grid gap-8 lg:pt-1.5">
                    ${copy.services.registry.items.map(
                      (item, index) =>
                        html`<li class="grid grid-cols-[1.5rem_1fr] gap-x-4">
                          <span class="text-muted-foreground font-medium" aria-hidden="true">${index + 1}</span>
                          <div>
                            <h3 class="font-medium">${item.title}</h3>
                            <p class="text-muted-foreground mt-1 text-sm leading-relaxed">${item.text}</p>
                          </div>
                        </li>`,
                    )}
                  </ol>
                  <p class="mt-8 border-t pt-6 text-sm leading-relaxed">${copy.services.registry.also}</p>
                </div>
              </div>
            </section>

            <section class=${`${SECTION_CLASS} grid gap-10 md:grid-cols-2 md:gap-16`}>
              ${copy.common.map(
                (item, index) =>
                  html`<div>
                    <h2 class="text-xl font-semibold tracking-tight">${item.title}</h2>
                    <p class="text-muted-foreground mt-3 leading-relaxed">${item.text}</p>
                    ${index === 1 ? html`<p class="mt-3"><a class="underline underline-offset-4" href=${SOURCE_URL}>${copy.sourceLink}</a></p>` : nothing}
                  </div>`,
              )}
            </section>

            ${questions(copy)}

            <section class=${SECTION_CLASS} aria-labelledby="start-heading">
              <h2 class="text-3xl font-semibold tracking-tight text-balance" id="start-heading">
                ${copy.closing.heading}
              </h2>
              <p class="mt-3 mb-8 max-w-xl text-lg">${copy.closing.text}</p>
              ${actions}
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
