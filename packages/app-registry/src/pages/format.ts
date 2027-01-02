import type { Locale } from '@be-music/service-web-theme';
import { html, localTimeTemplate, type TemplateResult } from '@be-music/service-web-theme/server';

/** A file size as the pages show it: bytes, KiB or MiB with one decimal. */
export const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : bytes < 1024 ** 3
        ? `${(bytes / 1024 ** 2).toFixed(1)} MiB`
        : `${(bytes / 1024 ** 3).toFixed(1)} GiB`;

const intlLocale = (locale: Locale) => (locale === 'ja' ? 'ja-JP' : 'en-GB');

/**
 * A date the pages show, with the time unless `dateOnly`. The server writes it in UTC, so a cached page reads the same
 * everywhere, and the browser shows it in the viewer's zone (`<be-music-local-time>`).
 */
export function formatDate(iso: string, locale: Locale, dateOnly = false): TemplateResult {
  const fallback = new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: 'medium',
    timeStyle: dateOnly ? undefined : 'short',
    timeZone: 'UTC',
  }).format(new Date(iso));
  return localTimeTemplate({
    at: iso,
    fallback: `${fallback} UTC`,
    precision: dateOnly ? 'date' : 'datetime',
    locale: intlLocale(locale),
  });
}

/**
 * When something in a list happened: the browser reads a time within a week as relative (`3 days ago`) and an older
 * one as a date in the page's language. Without script the UTC date shows.
 */
export function formatRecent(iso: string, locale: Locale): TemplateResult {
  const fallback = new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(iso),
  );
  return localTimeTemplate({
    at: iso,
    fallback: `${fallback} UTC`,
    text: fallback,
    precision: 'recent',
    locale: intlLocale(locale),
  });
}

/** Puts `value` where a message's text would take a string, as `message` words it around it. */
export function withValue(message: (value: string) => string, value: TemplateResult): TemplateResult {
  const marker = '\u0000';
  const [before = '', after = ''] = message(marker).split(marker);
  return html`${before}${value}${after}`;
}
