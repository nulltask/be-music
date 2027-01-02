import { html, nothing, type TemplateResult } from 'lit';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import type { BuildInfo } from './build-info.ts';
import { localTimeTemplate } from './local-time-template.ts';
import { publicBetaNotice } from './public-beta.ts';
import type { Locale } from './locale.ts';
import {
  serviceHrefs,
  SERVICE_NAMES,
  SERVICE_LABELS,
  SERVICE_COPYRIGHT,
  SERVICE_FOOTER_CLASS,
  SERVICE_FOOTER_COLUMNS_CLASS,
  SERVICE_FOOTER_NAV_CLASS,
  SERVICE_FOOTER_LINK_CLASS,
  type ServiceFooterInput,
} from './footer.ts';

export function buildInfoTemplate(info?: BuildInfo): TemplateResult {
  return buildLine({ buildInfo: info });
}

function buildLine({ buildInfo: info, hostname, release, locale }: ServiceFooterInput): TemplateResult {
  if (info === undefined) return html``;
  const date = new Date(info.builtAt);
  const valid = Number.isFinite(date.getTime());
  const timestamp = valid ? date.toISOString() : '';
  const label = valid ? `${timestamp.slice(0, 19).replace('T', ' ')} UTC` : 'unknown';
  const revision = info.revision || 'unknown';
  const production = /^(?:(?:accounts|play|scoreboard|registry)\.)?be-music\.app$/.test(hostname ?? '');
  const language = locale === 'ja' ? 'ja' : 'en';
  const heading = language === 'ja' ? '更新履歴' : 'Release notes';
  const close = language === 'ja' ? '閉じる' : 'Close';
  if (production && release) {
    return html`<span class="build-info">
        Built ${valid ? localTimeTemplate({ at: timestamp, fallback: label, precision: 'minute' }) : label} ·
        <button
          type="button"
          class="cursor-pointer underline underline-offset-4 hover:text-foreground"
          title=${revision}
          aria-label=${`v${release.version} · ${heading}`}
          popovertarget="service-releases"
        >
          v${release.version}
        </button></span
      >
      <section
        popover="auto"
        id="service-releases"
        aria-labelledby="service-releases-title"
        class="bg-background text-foreground fixed inset-0 m-auto max-h-[75dvh] w-[min(32rem,92vw)] overflow-y-auto rounded-xl border text-left text-sm shadow-xl backdrop:bg-black/40"
      >
        <div class="bg-background sticky top-0 flex items-center justify-between border-b px-5 py-3">
          <h2 class="text-lg font-semibold" id="service-releases-title">${heading}</h2>
          <button
            type="button"
            class="cursor-pointer p-2 underline underline-offset-4"
            popovertarget="service-releases"
            popovertargetaction="hide"
          >
            ${close}
          </button>
        </div>
        <ol class="divide-y px-5">
          ${[...release.changes, { version: release.initial, date: '2027-01-01', items: [] }].map(
            (change) =>
              html` <li class="py-4">
                <div class="flex items-baseline justify-between gap-3">
                  <strong>v${change.version}</strong>
                  <time class="text-muted-foreground text-xs" datetime=${change.date}>${change.date}</time>
                </div>
                ${
                  change.items.length
                    ? html`<ul class="mt-2 list-disc space-y-2 pl-5 leading-relaxed">
                        ${change.items.map((item) => html`<li>${item[language]}</li>`)}
                      </ul>`
                    : html`<p class="mt-1 leading-relaxed">Initial Release</p>`
                }
              </li>`,
          )}
        </ol>
      </section>`;
  }
  return html`<span class="build-info"
    >Built ${valid ? localTimeTemplate({ at: timestamp, fallback: label, precision: 'minute' }) : label} ·
    <span class="whitespace-nowrap">Revision <code title=${revision}>${revision.slice(0, 8)}</code></span></span
  >`;
}

export function publicBetaNoticeTemplate(locale: Locale | 'both'): TemplateResult {
  return locale === 'both'
    ? html`<p data-public-beta-notice="en" lang="en">${publicBetaNotice('en')}</p>
        <p data-public-beta-notice="ja" lang="ja" hidden>${publicBetaNotice('ja')}</p>`
    : html`<p lang=${locale}>${publicBetaNotice(locale)}</p>`;
}

/** One footer template serves both browser clients and server HTML. siteHTML is an explicit trusted boundary. */
export function serviceFooterTemplate(input: ServiceFooterInput = {}): TemplateResult {
  const hrefs = serviceHrefs(input);
  const columns = input.layout === 'columns';
  const baseClass = columns ? SERVICE_FOOTER_COLUMNS_CLASS : SERVICE_FOOTER_CLASS;
  const footerClass = input.className ? `${baseClass} ${input.className}` : baseClass;
  const ja = input.locale === 'ja';
  const notice =
    typeof input.publicBeta === 'string'
      ? html`<p lang=${ja ? 'ja' : 'en'}>${input.publicBeta}</p>`
      : publicBetaNoticeTemplate(input.locale ?? 'en');
  const related = input.siteLinks?.length
    ? html`<nav class=${SERVICE_FOOTER_NAV_CLASS} aria-label=${ja ? '関連リンク' : 'Related links'}>
        ${input.siteLinks.map((link) =>
          link.newTabTitle
            ? html`<a
                class=${SERVICE_FOOTER_LINK_CLASS}
                href=${link.href}
                target="_blank"
                rel="noopener noreferrer"
                title=${link.newTabTitle}
                >${link.label} <span aria-hidden="true">↗</span></a
              >`
            : html`<a class=${SERVICE_FOOTER_LINK_CLASS} href=${link.href}>${link.label}</a>`,
        )}
      </nav>`
    : nothing;
  const site = input.siteHTML ? unsafeHTML(input.siteHTML) : nothing;
  const copyright = input.copyright ?? SERVICE_COPYRIGHT;
  const nav = html`<nav
    class=${SERVICE_FOOTER_NAV_CLASS}
    aria-label=${input.navLabel ?? (ja ? 'サービス' : 'Services')}
  >
    ${SERVICE_NAMES.map((name) =>
      name === input.current
        ? html`<span aria-current="page">${SERVICE_LABELS[name]}</span>`
        : input.serviceLinksNewTab
          ? html`<a
              class=${SERVICE_FOOTER_LINK_CLASS}
              data-service=${name}
              href=${hrefs[name]}
              target="_blank"
              rel="noopener noreferrer"
              title=${ja ? '新しいタブで開きます' : 'Opens in a new tab'}
              >${SERVICE_LABELS[name]}</a
            >`
          : html`<a class=${SERVICE_FOOTER_LINK_CLASS} data-service=${name} href=${hrefs[name]}
              >${SERVICE_LABELS[name]}</a
            >`,
    )}
  </nav>`;
  return columns
    ? html`<footer class=${footerClass}>
        ${input.publicBeta === false ? nothing : html`<div class="order-first sm:col-span-2 lg:col-span-3">${notice}</div>`}
        <div class="sm:justify-self-start">${buildLine(input)}</div>
        <div
          class="flex flex-wrap justify-center gap-x-5 gap-y-1 order-first sm:col-span-2 lg:order-none lg:col-span-1"
        >
          ${nav}${related}
        </div>
        <p class="sm:justify-self-end">${input.siteHTML ? html`${site} · ` : nothing}${copyright}</p>
      </footer>`
    : html`<footer class=${footerClass}>
        <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 text-sm">
          ${nav}${related}${input.siteHTML ? html`<div class="space-y-2">${site}</div>` : nothing}
        </div>
        ${input.publicBeta === false ? nothing : html`<div class="text-pretty [word-break:auto-phrase]">${notice}</div>`}
        <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p>${copyright}</p>
          ${buildLine(input)}
        </div>
      </footer>`;
}
